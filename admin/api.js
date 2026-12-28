import { createRemoteJWKSet, jwtVerify } from "jose";
import { validateGuest } from "../guest.js";
import { exportCsv, planImport, applyImport } from "./csv.js";

// Public identifiers for the EO guest-list Access application. Its email
// allowlist lives in Cloudflare, so the Worker needs no policy write token.
const issuer = "https://example.cloudflareaccess.com";
const audience =
  "0000000000000000000000000000000000000000000000000000000000000000";
const keys = createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"));
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (data, status = 200) => Response.json(data, { status, headers });
const error = (message, status = 400) => json({ error: message }, status);
const stale = () =>
  error("The guest list changed. Refresh and review your changes again.", 409);
const list = async (db) =>
  (
    await db
      .prepare(
        "SELECT name,email,going,adults,kids,phone,updated_at FROM rsvps ORDER BY name COLLATE NOCASE,email",
      )
      .all()
  ).results;
const values = (g) => [g.email, g.name, g.going, g.adults, g.kids, g.phone];
const match =
  "email=? AND name=? AND going=? AND adults=? AND kids=? AND phone IS ? AND updated_at=?";

export async function serveAdmin(request, env) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return error("Sign in to manage RSVPs.", 401);
  let email;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "email"],
    });
    if (
      payload.type !== "app" ||
      typeof payload.email !== "string" ||
      !payload.email
    )
      return error("Sign in with a host account.", 403);
    email = payload.email;
  } catch {
    return error("Your session expired. Sign in again.", 401);
  }
  try {
    return await manage(request, env.DB, email);
  } catch (e) {
    if (e.message?.includes("UNIQUE constraint failed: rsvps.email"))
      return error(
        "That email already has a reply. Edit the existing reply instead.",
        409,
      );
    return error("Couldn’t access the guest list. Try again.", 503);
  }
}

async function manage(request, db, email) {
  const url = new URL(request.url);
  const action = url.pathname.slice("/admin/api/".length);
  const method = request.method;
  if (method === "GET") {
    if (action === "guests") return json({ email, guests: await list(db) });
    if (action === "export.csv")
      return new Response(exportCsv(await list(db)), {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="eo-rsvps.csv"',
        },
      });
    return error("Unknown action.", 404);
  }
  if (
    request.headers.get("Origin") !== url.origin ||
    request.headers.get("Content-Type") !== "application/json"
  )
    return error("Invalid request.", 403);
  const max = action === "import" ? 1024 * 1024 : 8192;
  if (Number(request.headers.get("Content-Length")) > max)
    return error("File too large.", 413);
  const raw = await request.text();
  if (raw.length > max) return error("File too large.", 413);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return error("Invalid request.");
  }
  if (action === "import" && method === "POST") {
    const plan = planImport(data?.csv, await list(db));
    if (plan.error) return error(plan.error);
    if (!data.apply) return json(plan);
    if (JSON.stringify(data.apply) !== JSON.stringify(plan.changes))
      return stale();
    if (!(await applyImport(db, plan.changes))) return stale();
    return json({ saved: plan.changes.length });
  }
  if (action !== "guests") return error("Unknown action.", 404);
  if (!["POST", "PUT", "DELETE"].includes(method))
    return error("Unsupported action.", 405);
  const guest = validateGuest(data?.guest);
  if (method !== "DELETE" && guest.error) return error(guest.error);
  if (method === "POST") {
    await db
      .prepare(
        "INSERT INTO rsvps(email,name,going,adults,kids,phone) VALUES(?,?,?,?,?,?)",
      )
      .bind(...values(guest))
      .run();
    return json({ saved: true }, 201);
  }
  const before = data?.before;
  if (!before?.email || !before.updated_at)
    return error("Choose an existing reply.");
  const condition = [...values(before), before.updated_at];
  const statement =
    method === "DELETE"
      ? db.prepare("DELETE FROM rsvps WHERE " + match).bind(...condition)
      : db
          .prepare(
            "UPDATE rsvps SET email=?,name=?,going=?,adults=?,kids=?,phone=?,updated_at=CURRENT_TIMESTAMP WHERE " +
              match,
          )
          .bind(...values(guest), ...condition);
  if (!(await statement.run()).meta.changes) return stale();
  return json({ saved: true });
}
