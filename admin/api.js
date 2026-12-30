import {
  listInvitations,
  changeInvitations,
  previewTicket,
  phoneNumber,
} from "./invitations.js";
import { invitationEmail } from "../email.js";
import { auth, currentHost, parents } from "./auth.js";
import { validateGuest } from "../guest.js";
import { exportCsv, planImport, applyImport } from "./csv.js";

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
  try {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/admin/api/auth/"))
      return await auth(request, env, path.slice("/admin/api/auth/".length));
    const host = await currentHost(request, env.DB);
    if (!host) return error("Sign in to manage RSVPs.", 401);
    return await manage(request, env, host);
  } catch (e) {
    if (e.message?.includes("UNIQUE constraint failed: rsvps.email"))
      return error(
        "That email already has a reply. Edit the existing reply instead.",
        409,
      );
    return error("Couldn’t access the guest list. Try again.", 503);
  }
}

async function manage(request, env, host) {
  const db = env.DB;
  const url = new URL(request.url);
  const action = url.pathname.slice("/admin/api/".length);
  const method = request.method;
  if (method === "GET") {
    if (action === "invitations") return json(await listInvitations(db, host));
    if (action === "invitations/preview")
      return previewTicket(url.searchParams.get("lang"));
    if (action === "guests") return json({ host, guests: await list(db) });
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
  const max = ["import", "invitations"].includes(action) ? 1024 * 1024 : 8192;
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
  if (action === "invitations/test" && method === "POST") {
    if (!host.owner) return error("Only parents can test invitations.", 403);
    if (!["en", "es"].includes(data?.lang))
      return error("Choose English or Spanish.");
    if (data.channel === "phone") {
      const phone = phoneNumber(data.phone);
      if (!phone)
        return error(
          "Use a 10-digit US number or include the country code with +.",
        );
      return json({ phone });
    }
    if (data.channel !== "email") return error("Choose email or text.");
    // Only the shared parent inbox can receive a test. Never enqueue it or
    // include a real guest token, even if the client supplies an address.
    if (!(await env.LIMIT.limit({ key: "parent-invitation-tests" })).success)
      return error("Please wait a minute before sending another test.", 429);
    const mail = invitationEmail({ email: parents }, null, data.lang);
    mail.subject = "[Test] " + mail.subject;
    try {
      await env.EMAIL.send(mail);
    } catch {
      return error(
        "Couldn’t send the test. Check email delivery before retrying.",
        503,
      );
    }
    return json({ recipient: parents });
  }
  if (action === "invitations" && method === "POST") {
    const result = await changeInvitations(db, host, data);
    return json(result, result.error ? 400 : 200);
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
