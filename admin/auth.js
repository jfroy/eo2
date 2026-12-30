import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";

const rpID = "eo2.lesroy.net";
const origin = "https://" + rpID;
export const parents = "parents@lesroy.net";
const cookie = "__Host-eo";
const lifetime = 12 * 3600;
const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(token) {
  return encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
    ),
  );
}
const validToken = (t) => typeof t === "string" && /^[\w-]{43}$/.test(t);
const response = (data, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
const fail = (error, status = 400) => response({ error }, status);
const invalid = () =>
  fail(
    "We couldn’t verify that passkey. Try again or request a new setup link.",
  );
function session(value, seconds) {
  return response({ ok: true }, 200, {
    "Set-Cookie":
      cookie +
      "=" +
      value +
      "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" +
      seconds,
  });
}
async function sessionDigest(req) {
  const value = req.headers
    .get("Cookie")
    ?.split(/;\s*/)
    .find((c) => c.startsWith(cookie + "="))
    ?.slice(cookie.length + 1);
  return validToken(value) ? digest(value) : null;
}
export async function currentHost(req, db) {
  const hash = await sessionDigest(req);
  if (!hash || new URL(req.url).origin !== origin) return null;
  return db
    .prepare(
      "SELECT handle,label,owner FROM host_keys k JOIN host_sessions s ON s.key_id=k.id WHERE s.digest=? AND s.expires>unixepoch()",
    )
    .bind(hash)
    .first();
}

async function issueLink(db, owner) {
  const token = random();
  // Bound inbox traffic across IPs. A setup request never invalidates a previous link.
  const result = await db
    .prepare(
      `INSERT INTO host_links(digest,owner,expires)
 SELECT ?,?,unixepoch()+? WHERE ?=0 OR NOT EXISTS
 (SELECT 1 FROM host_links WHERE owner=1 AND created>unixepoch()-60)`,
    )
    .bind(
      await digest(token),
      Number(owner),
      owner ? 900 : 86400,
      Number(owner),
    )
    .run();
  return result.meta.changes ? origin + "/admin#setup=" + token : null;
}
function setupEmail(url) {
  return {
    from: parents,
    to: [parents],
    subject: "The EO Express · Set up a parent passkey",
    text:
      "Use this private link within 15 minutes to create one parent passkey for EO’s guest list.\n\n" +
      url +
      "\n\nAnyone with this link can manage hosts and RSVPs. Don’t forward it. If you didn’t ask for it, ignore this email.",
    html: `<div style="background:#fff9e8;color:#153859;padding:28px;font:16px/1.55 Arial,sans-serif"><div style="max-width:460px;margin:auto"><b>🚂 THE EO EXPRESS</b><h2>Parent passkey</h2><p>Open this link on the device where you want to create a passkey for EO’s guest list. It works once and expires in 15 minutes.</p><p><a href="${url}" style="display:inline-block;padding:12px 22px;background:#d83220;border-radius:32px;color:white;font-weight:bold;text-decoration:none">Create a passkey →</a></p><p>Keep this link private. Anyone with it can manage hosts and RSVPs. If you didn’t request it, ignore this email.</p></div></div>`,
  };
}
async function begin(db, token) {
  const link = validToken(token) ? await digest(token) : null;
  if (
    token &&
    (!link ||
      !(await db
        .prepare(
          "SELECT 1 FROM host_links WHERE digest=? AND expires>unixepoch()",
        )
        .bind(link)
        .first()))
  )
    return fail(
      "This setup link has expired or was used. Request another link.",
    );
  const options = link
    ? await generateRegistrationOptions({
        rpID,
        rpName: "The EO Express",
        userName: "EO host",
        userDisplayName: "EO guest list",
        attestationType: "none",
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
        supportedAlgorithmIDs: [-7, -257],
      })
    : await generateAuthenticationOptions({
        rpID,
        userVerification: "required",
      });
  await db.batch([
    db.prepare("DELETE FROM host_challenges WHERE expires<=unixepoch()"),
    db.prepare("DELETE FROM host_links WHERE expires<=unixepoch()"),
    db.prepare("DELETE FROM host_sessions WHERE expires<=unixepoch()"),
    db
      .prepare(
        "INSERT INTO host_challenges(challenge,link,handle,expires) VALUES(?,?,?,unixepoch()+300)",
      )
      .bind(options.challenge, link, options.user?.id ?? null),
  ]);
  return response(options);
}
async function finish(db, { challenge, credential, token, label }) {
  if (typeof challenge !== "string" || typeof credential?.id !== "string")
    return invalid();
  // Claim the challenge before verification. A registration also needs a
  // still-valid private setup link, consumed only after successful verification.
  const pending = await db
    .prepare(
      "DELETE FROM host_challenges WHERE challenge=? AND expires>unixepoch() RETURNING link,handle",
    )
    .bind(challenge)
    .first();
  if (!pending) return invalid();
  const checks = {
    response: credential,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  };
  let id;
  if (pending.link) {
    if (
      !validToken(token) ||
      (await digest(token)) !== pending.link ||
      typeof label !== "string" ||
      !label.trim() ||
      label.length > 50
    )
      return invalid();
    const verified = await verifyRegistrationResponse({
      ...checks,
      supportedAlgorithmIDs: [-7, -257],
    }).catch(() => null);
    if (!verified?.verified) return invalid();
    const key = verified.registrationInfo.credential;
    const link = await db
      .prepare(
        "DELETE FROM host_links WHERE digest=? AND expires>unixepoch() RETURNING owner",
      )
      .bind(pending.link)
      .first();
    if (!link) return invalid();
    id = key.id;
    await db
      .prepare(
        "INSERT INTO host_keys(id,handle,label,owner,public_key,counter) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        id,
        pending.handle,
        label.trim(),
        link.owner,
        key.publicKey,
        key.counter,
      )
      .run();
  } else {
    const key = await db
      .prepare("SELECT * FROM host_keys WHERE id=?")
      .bind(credential.id)
      .first();
    if (!key || credential.response?.userHandle !== key.handle)
      return invalid();
    const verified = await verifyAuthenticationResponse({
      ...checks,
      credential: {
        id: key.id,
        publicKey: new Uint8Array(key.public_key),
        counter: key.counter,
      },
    }).catch(() => null);
    if (!verified?.verified) return invalid();
    id = key.id;
    const changed = await db
      .prepare("UPDATE host_keys SET counter=? WHERE id=? AND counter=?")
      .bind(verified.authenticationInfo.newCounter, id, key.counter)
      .run();
    if (!changed.meta.changes) return invalid();
  }
  const secret = random();
  await db
    .prepare("INSERT INTO host_sessions VALUES(?,?,unixepoch()+?)")
    .bind(await digest(secret), id, lifetime)
    .run();
  return session(secret, lifetime);
}
export async function auth(request, env, action) {
  if (
    request.method !== "POST" ||
    request.headers.get("Origin") !== origin ||
    new URL(request.url).origin !== origin ||
    request.headers.get("Content-Type") !== "application/json"
  )
    return fail("Invalid request.", 403);
  if (Number(request.headers.get("Content-Length")) > 32768)
    return fail("Request too large.", 413);
  const data = await request.json().catch(() => null);
  if (!data || typeof data !== "object") return fail("Invalid request.");
  const db = env.DB;
  if (action === "logout") {
    const hash = await sessionDigest(request);
    if (hash)
      await db
        .prepare("DELETE FROM host_sessions WHERE digest=?")
        .bind(hash)
        .run();
    return session("", 0);
  }
  if (["setup", "begin", "finish"].includes(action)) {
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    if (!(await env.LIMIT.limit({ key: "host:" + action + ":" + ip })).success)
      return fail("Please wait a minute and try again.", 429);
    if (action === "setup") {
      if (
        typeof data.email === "string" &&
        data.email.trim().toLowerCase() === parents
      ) {
        const link = await issueLink(db, true);
        if (link) await env.EMAIL.send(setupEmail(link));
      }
      return response({ ok: true });
    }
    return action === "begin" ? begin(db, data.token) : finish(db, data);
  }
  const host = await currentHost(request, db);
  if (!host) return fail("Sign in to continue.", 401);
  if (!host.owner) return fail("Only parents can manage host access.");
  if (action === "invite") return response({ url: await issueLink(db, false) });
  if (action === "list") {
    const keys = await db
      .prepare(
        "SELECT handle,label,owner,created FROM host_keys ORDER BY created",
      )
      .all();
    const links = await db
      .prepare(
        "SELECT digest,owner,expires FROM host_links WHERE expires>unixepoch() ORDER BY expires",
      )
      .all();
    return response({ keys: keys.results, links: links.results });
  }
  if (action === "revoke") {
    if (data.handle && data.handle !== host.handle)
      await db
        .prepare("DELETE FROM host_keys WHERE handle=?")
        .bind(data.handle)
        .run();
    else if (data.link)
      await db
        .prepare("DELETE FROM host_links WHERE digest=?")
        .bind(data.link)
        .run();
    else return fail("You can’t remove your current passkey.");
    return response({ ok: true });
  }
  return fail("Unknown action.", 404);
}
