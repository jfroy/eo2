import { calendarPath } from "./public/party.js";
import { calendarResponse } from "./calendar.js";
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
    if (url.pathname === calendarPath)
      return calendarResponse(request, url.searchParams.get("lang"));
    if (url.pathname.startsWith("/admin/api/")) return serveAdmin(request, env);
    const prefill = url.pathname === "/api/rsvp/prefill";
    if (!prefill && url.pathname !== "/api/rsvp")
      return new Response("Not found", { status: 404 });
    // The page sends its resolved language, including any preview override.
    const es = /^es(?:[-,;]|$)/i.test(
      request.headers.get("Accept-Language") || "",
    );
    const lang = es ? "es" : "en";
    if (request.method !== "POST")
      return reply(
        es ? "Se requiere una solicitud POST." : "POST required",
        405,
      );
    if (
      request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type") !== "application/json"
    )
      return reply(es ? "Solicitud no válida." : "Invalid request", 403);
    if (Number(request.headers.get("Content-Length")) > 4096)
      return reply(
        es ? "La solicitud es demasiado grande." : "Request too large",
        413,
      );
    const { success } = await env.LIMIT.limit({
      key: request.headers.get("CF-Connecting-IP") || "local",
    });
    if (!success)
      return reply(
        es
          ? "Espera un minuto y vuelve a intentarlo."
          : "Please wait a minute and try again.",
        429,
      );
    const data = await request.json().catch(() => null);
    if (prefill) {
      try {
        // Text links carry an opaque reference, never the phone number.
        const token = data?.token;
        const fields =
          typeof token === "string" && /^t_[a-f0-9]{32}$/.test(token)
            ? await env.DB.prepare(
                "SELECT name,phone FROM text_invitations WHERE token=?",
              )
                .bind(token.slice(2))
                .first()
            : await openReply(env.RSVP_LINK_KEY, token);
        if (!fields) throw new Error("Unknown invitation");
        return Response.json(fields, {
          headers: { "Cache-Control": "no-store" },
        });
      } catch {
        return reply(
          es ? "El enlace no es válido." : "Invalid RSVP link.",
          400,
        );
      }
    }
    const guest = validateGuest(data, lang);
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
      return reply(
        es
          ? "No pudimos guardar tu respuesta. Vuelve a intentarlo."
          : "Couldn’t save your RSVP. Please try again.",
        503,
      );
    }
    const saved = es
      ? going === "yes"
        ? "¡Todos a bordo! Guardamos tu respuesta."
        : "¡Te vamos a extrañar! Guardamos tu respuesta."
      : going === "yes"
        ? "All aboard! Your RSVP is saved."
        : "We’ll miss you! Your reply is saved.";
    if (env.EMAIL) {
      try {
        const token = env.RSVP_LINK_KEY
          ? await sealReply(env.RSVP_LINK_KEY, fields)
          : null;
        await env.EMAIL.send(confirmation(fields, token, lang));
        return Response.json({
          confirmationSent: true,
          message:
            saved +
            (es
              ? " Revisa tu correo para ver la confirmación."
              : " Check your email for confirmation."),
        });
      } catch {
        console.error("Email provider unavailable");
      }
    }
    return Response.json({
      confirmationSent: false,
      message:
        saved +
        (es
          ? " No pudimos enviar el correo de confirmación."
          : " We couldn’t send a confirmation email."),
    });
  },
};
