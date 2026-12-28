import { validateGuest } from "./guest.js";
import { serveAdmin } from "./admin/api.js";
import { confirmation, openReply, sealReply } from "./email.js";
import { deliverInvitation, trackDeliveries } from "./admin/invitations.js";

export { confirmation };

const reply = (message, status = 200) => Response.json({ message }, { status });
export default {
  queue: trackDeliveries,
  async scheduled(event, env) {
    await deliverInvitation(env);
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/admin/api/")) return serveAdmin(request, env);
    const prefill = url.pathname === "/api/rsvp/prefill";
    if (!prefill && url.pathname !== "/api/rsvp")
      return new Response("Not found", { status: 404 });
    if (request.method !== "POST") return reply("POST required", 405);
    if (
      request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type") !== "application/json"
    )
      return reply("Invalid request", 403);
    if (Number(request.headers.get("Content-Length")) > 4096)
      return reply("Request too large", 413);
    const { success } = await env.LIMIT.limit({
      key: request.headers.get("CF-Connecting-IP") || "local",
    });
    if (!success) return reply("Please wait a minute and try again.", 429);
    const data = await request.json().catch(() => null);
    if (prefill) {
      try {
        const fields = await openReply(env.RSVP_LINK_KEY, data?.token);
        return Response.json(fields, {
          headers: { "Cache-Control": "no-store" },
        });
      } catch {
        return reply("Invalid RSVP link.", 400);
      }
    }
    const guest = validateGuest(data);
    if (guest.error) return reply(guest.error, 400);
    const { name, email, phone, going, adults, kids } = guest;
    let fields;
    try {
      fields = await env.DB.prepare(
        `INSERT INTO rsvps(email,name,going,adults,kids,phone) VALUES(?,?,?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET name=excluded.name, going=excluded.going,
        adults=excluded.adults,kids=excluded.kids,
        phone=CASE WHEN ? THEN excluded.phone ELSE rsvps.phone END,
        updated_at=CURRENT_TIMESTAMP
        RETURNING name,email,phone,going,adults,kids`,
      )
        // Older forms omit phone. An explicitly blank field clears it.
        .bind(email, name, going, adults, kids, phone, Number("phone" in data))
        .first();
    } catch {
      return reply("Couldn’t save your RSVP. Please try again.", 503);
    }
    const saved =
      going === "yes"
        ? "All aboard! Your RSVP is saved."
        : "We’ll miss you! Your reply is saved.";
    if (env.EMAIL) {
      try {
        const token = env.RSVP_LINK_KEY
          ? await sealReply(env.RSVP_LINK_KEY, fields)
          : null;
        await env.EMAIL.send(confirmation(fields, token));
        return reply(saved + " Check your email for confirmation.");
      } catch {
        console.error("Email provider unavailable");
      }
    }
    return reply(saved + " We couldn’t send a confirmation email.");
  },
};
