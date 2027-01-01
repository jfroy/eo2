import { eventDetails, calendarLinks, invitation } from "./public/party.js";

// Keep the ticket readable with remote images and embedded styles disabled.
const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const bodyFont = "Arial, Helvetica, sans-serif";
const label =
  "font:bold 12px/18px 'Courier New',monospace;letter-spacing:1.5px;color:#385570;text-transform:uppercase";
const value = "font:bold 18px/24px " + bodyFont + ";color:#153859";

// Keep the same palette for clients that use media queries and Outlook's
// dark-mode attributes. Inline styles below are the standalone light ticket.
const nightTicket = {
  "ticket-page": "background-color:#101e34 !important",
  "ticket-paper": "background-color:#1c304b !important",
  "ticket-ink": "color:#fff4d9 !important",
  "ticket-label": "color:#bed2ea !important",
  "ticket-line": "border-color:#456080 !important",
  "ticket-stub": "background-color:#284364 !important",
  "ticket-gold": "color:#ffce37 !important",
  "ticket-dash": "border-top-color:#ffce37 !important",
  "ticket-bar": "border-left-color:#ffce37 !important",
  "ticket-button":
    "background-color:#ec412a !important;color:#fffdf9 !important",
  headline: "color:#ff7962 !important",
  "day-train": "display:none !important",
  "night-train": "display:block !important;max-height:none !important",
};
const nightStyles = Object.entries(nightTicket)
  .map(([name, css]) => `.${name} {${css}}`)
  .join("\n");
const outlookStyles = Object.entries(nightTicket)
  .map(([name, css]) => `[data-ogsc] .${name}, [data-ogsb] .${name} {${css}}`)
  .join("\n");

// Two quarter circles at each edge form the ticket's tear-off notches.
function perforation(bottom) {
  const notch = (left) => {
    const corner =
      "border-" + (bottom ? "bottom" : "top") + (left ? "-right" : "-left");
    return `<td width="14" height="14" style="font-size:0;line-height:0"><div class="ticket-page" style="height:14px;background-color:#d5eff9;${corner}-radius:14px">&nbsp;</div></td>`;
  };
  return `<tr aria-hidden="true" class="${bottom ? "ticket-stub" : "ticket-paper"}" bgcolor="${bottom ? "#ffce37" : "#fff9e8"}">
    ${notch(true)}<td class="ticket-dash" style="font-size:0;line-height:0;${bottom ? "border-top:2px dashed #153859" : ""}">&nbsp;</td>${notch(false)}
  </tr>`;
}

// Decorative only. The bars encode no guest information.
const barcode = [2, 1, 4, 2, 1, 3, 1, 5, 2, 1, 3, 3, 1, 2, 4, 1, 1, 3]
  .map(
    (w) =>
      `<td class="ticket-bar" height="23" width="2" style="border-left:${w}px solid #153859;font-size:0;line-height:0">&nbsp;</td>`,
  )
  .join("");

// Only the Worker holds the key. The encrypted snapshot travels in the URL
// fragment, so it stays out of page requests and referrer headers.
function linkKey(secret, usage) {
  const bytes = Uint8Array.from(atob(secret), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [usage]);
}

export async function sealReply(secret, fields) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await linkKey(secret, "encrypt"),
    new TextEncoder().encode(JSON.stringify(fields)),
  );
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(ciphertext)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export async function openReply(secret, token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,2048}$/.test(token))
    throw new Error("Invalid link");
  const bytes = Uint8Array.from(
    atob(token.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12) },
    await linkKey(secret, "decrypt"),
    bytes.slice(12),
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

export function confirmation(guest, token, lang = "en") {
  return ticket(guest, token, false, lang);
}

export function invitationEmail(guest, token, lang) {
  return ticket(guest, token, true, lang);
}

function ticket({ email, going, adults, kids }, token, inviting, lang) {
  const es = lang === "es";
  const { date, time, birthday, place, city, meetingPoint, activities, gifts } =
    eventDetails(lang);
  const trainName = "The EO Express";
  const attending = going === "yes";
  const count = (n, s) => n + " " + s + (n === 1 ? "" : "s");
  const passengers = es
    ? count(adults, "adulto") + " y " + count(kids, "niño")
    : count(adults, "adult") + " and " + count(kids, "kid");
  const url =
    invitation +
    (inviting
      ? (es ? "/?lang=es" : lang === "en" ? "/?lang=en" : "/") +
        (token ? "#invite=" + token : "")
      : (es ? "/?lang=es#rsvp" : "/#rsvp") + (token ? "=" + token : ""));
  const { title, subject, description, summary, update, stub, party, action } =
    inviting
      ? es
        ? {
            title: "¡Te invitamos!",
            subject:
              "¡Todos a bordo! 🚂 Invitación al segundo cumpleaños de EO",
            description: "Invitación de cumpleaños",
            summary:
              "¡Todos a bordo de The EO Express! Ven a Balboa Park a celebrar los dos años de EO.",
            update:
              "¡Nos encantaría verte! Consulta los detalles de la fiesta y cuéntanos si puedes venir.",
            stub: "Pase de abordaje",
            party: "Tú y tu familia",
            action: "Ver invitación",
          }
        : {
            title: "You’re invited!",
            subject: "You’re invited! 🚂 All aboard for EO’s 2nd birthday",
            description: "Birthday invitation",
            summary:
              "All aboard The EO Express! Join us at Balboa Park to celebrate EO turning two.",
            update:
              "We’d love to see you there! Take a look at the party details and let us know if you can make it.",
            stub: "Boarding pass",
            party: "You and your family",
            action: "View party &amp; RSVP",
          }
      : es
        ? {
            title: attending ? "¡Todos a bordo!" : "¡Te vamos a extrañar!",
            subject: "¡EO cumple 2 años! 🚂 Confirmación de tu respuesta",
            description: "Confirmación de tu respuesta",
            summary: attending
              ? `Confirmamos tu asistencia al segundo cumpleaños de EO para ${passengers}.`
              : "Guardamos tu respuesta. Sentimos que no puedas venir. ¡Gracias por avisarnos!",
            update: token
              ? "Este enlace completa tus datos. No lo compartas. Para cambiar tu respuesta, usa el mismo correo electrónico."
              : "¿Cambiaron tus planes? Usa el mismo correo electrónico para cambiar tu respuesta.",
            stub: attending ? "Asistencia confirmada" : "Respuesta recibida",
            party: attending ? passengers : "No asistirás",
            action: "Cambiar respuesta",
          }
        : {
            title: attending ? "All aboard!" : "We’ll miss you!",
            subject: "EO turns 2! 🚂 Your RSVP confirmation",
            description: "RSVP confirmation",
            summary: attending
              ? `Your RSVP for ${birthday} is confirmed for ${passengers}.`
              : "We saved your reply as unable to attend. Thanks for letting us know!",
            update: token
              ? "This link fills in your details. Keep it private and use the same email to update your reply."
              : "Plans changed? Use the same email to update your reply.",
            stub: attending ? "RSVP confirmed" : "RSVP received",
            party: attending ? passengers : "Unable to attend",
            action: "Update RSVP",
          };
  // Keep each Spanish time with its meridiem on narrow mail clients.
  const ticketTime = es
    ? time
        .split(" – ")
        .map((hour) => hour.replaceAll(" ", "&nbsp;"))
        .join(" – ")
    : time;
  const calendar = attending && !inviting ? calendarLinks(lang) : [];
  const calendarTitle = es ? "Añadir al calendario" : "Add to calendar";
  return {
    from: "parents@lesroy.net",
    to: [email],
    subject,
    text: [
      trainName + " — " + title,
      summary,
      date,
      time,
      place + ", " + city + " — " + meetingPoint,
      activities + "\n" + gifts,
      ...(calendar.length
        ? [calendarTitle, ...calendar.map(([name, href]) => name + ": " + href)]
        : []),
      update,
      url,
    ].join("\n\n"),
    html: `<!doctype html>
<html lang="${es ? "es" : "en"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${trainName} · ${description}</title>
  <style>
    :root {color-scheme:light dark;supported-color-schemes:light dark}
    a[x-apple-data-detectors] {color:inherit !important;text-decoration:none !important}
    @media (prefers-color-scheme: dark) {
      ${nightStyles}
    }
    ${outlookStyles}
  </style>
  <style>
    @media only screen and (max-width:500px) {
      .outer {padding:14px 8px !important}
      .nameplate {font-size:16px !important;letter-spacing:1px !important}
      .inset {padding-left:16px !important;padding-right:16px !important}
      .field {display:block !important;width:auto !important}
      .hours {padding:0 0 12px !important;border:0 !important}
      .headline {font-size:34px !important;line-height:40px !important}
    }
  </style>
</head>
<body class="ticket-page" style="margin:0;padding:0;background-color:#d5eff9">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${summary}</div>
<table ${table} class="ticket-page" width="100%" bgcolor="#d5eff9">
<tr><td class="outer" align="center" style="padding:28px 12px">
<!--[if mso]><table role="presentation" width="540" align="center"><tr><td><![endif]-->
<table ${table} width="100%" style="max-width:540px">
  <tr><td bgcolor="#153859" style="border-radius:18px 18px 0 0;border-bottom:4px solid #ffce37;padding:13px 10px">
    <table ${table} width="100%">
      <tr>
        <td width="10%" align="center" aria-hidden="true" style="font:20px Arial;color:#ffce37">★</td>
        <td class="nameplate" align="center" style="font:900 21px/26px ${bodyFont};color:#fff9e8;letter-spacing:2px">${trainName}</td>
        <td width="10%" align="center" aria-hidden="true" style="font:20px Arial;color:#ffce37">★</td>
      </tr>
    </table>
  </td></tr>
  <tr><td class="ticket-paper" bgcolor="#fff9e8">
    <img class="day-train" src="${invitation}/ticket-train.png" alt="" width="540" style="display:block;border:0;width:100%;height:auto">
    <!--[if !mso]><!-->
    <div class="night-train" style="display:none;max-height:0;overflow:hidden;mso-hide:all">
      <img src="${invitation}/ticket-train-night.png" alt="" width="540" style="display:block;border:0;width:100%;height:auto">
    </div>
    <!--<![endif]-->
  </td></tr>
  <tr><td class="ticket-paper ticket-ink" bgcolor="#fff9e8" align="center" style="padding:16px 12px 18px;font:bold 18px/26px ${bodyFont};color:#153859">
    <h1 class="headline" style="margin:0 0 2px;font:900 40px/46px 'Trebuchet MS',${bodyFont};color:#cd321e">${title}</h1>
    ${birthday}
  </td></tr>
  <tr><td class="inset ticket-paper" bgcolor="#fff9e8" style="padding:0 28px 4px">
    <table ${table} width="100%">
      <tr><td class="ticket-line" style="border-top:2px solid #153859;padding:12px 0">
        <table ${table} width="100%">
          <tr>
            <td width="54" valign="middle">
              <table ${table} width="42" aria-hidden="true"><tr>
                <td align="center" height="42" bgcolor="#ce341f" style="border-radius:50%;font:900 30px/42px ${bodyFont};color:#fff9e8">2</td>
              </tr></table>
            </td>
            <td class="ticket-ink" style="font:16px/22px ${bodyFont};color:#153859">
              <div class="ticket-label" style="${label}">${es ? "Destino" : "Destination"}</div>
              <div class="ticket-ink" style="${value}">${place}, <span style="white-space:nowrap">${city}</span></div>
              ${meetingPoint}
            </td>
          </tr>
        </table>
      </td></tr>
      <tr><td class="ticket-line" style="border-top:1px solid #b9bbaf;padding:0">
        <table ${table} width="100%">
          <tr>
            <td class="field ticket-ink" width="56%" valign="top" style="${value};padding:12px 8px 12px 0">
              <div class="ticket-label" style="${label}">${es ? "Fecha" : "Party date"}</div>${date}
            </td>
            <td class="field hours ticket-ink ticket-line" valign="top" style="${value};${es ? "font-size:16px;" : ""}border-left:1px solid #b9bbaf;padding:12px 0 12px 18px">
              <div class="ticket-label" style="${label}">${es ? "Horario" : "Party time"}</div>${ticketTime}
            </td>
          </tr>
        </table>
      </td></tr>
      <tr><td class="ticket-line ticket-ink" style="border-top:1px solid #b9bbaf;padding:12px 0 6px;font:16px/22px ${bodyFont};color:#153859">
        ${inviting || attending ? activities : es ? "¡Gracias por avisarnos!" : "Thanks for letting us know!"}
        <div style="margin-top:4px;font:14px/20px ${bodyFont}">${gifts}</div>
      </td></tr>
      ${
        calendar.length
          ? `<tr><td class="ticket-line" style="border-top:1px solid #b9bbaf;padding:12px 0 0">
        <div class="ticket-label" style="${label}">${calendarTitle}</div>
        ${calendar.map(([name, href]) => `<a class="ticket-ink" href="${href.replaceAll("&", "&amp;")}" style="display:inline-block;padding:9px 14px 9px 0;color:#153859;font:bold 15px/22px ${bodyFont};text-decoration:underline">${name}</a>`).join(" ")}
      </td></tr>`
          : ""
      }
    </table>
  </td></tr>
  <tr><td><table ${table} width="100%">${perforation(false)}${perforation(true)}</table></td></tr>
  <tr><td class="inset ticket-stub" bgcolor="#ffce37" style="padding:4px 28px 18px;border-radius:0 0 18px 18px">
    <table ${table} width="100%">
      <tr>
        <td class="ticket-ink" style="${value};font-size:21px;line-height:26px">
          <div class="ticket-gold" style="${label};color:#153859">${stub}</div>
          ${party}
        </td>
        <td class="ticket-gold" width="90" align="center" aria-hidden="true" style="font:bold 12px/18px 'Courier New',monospace;letter-spacing:1px;color:#153859">
          <table ${table}><tr>${barcode}</tr></table>
          Nº EO-002
        </td>
      </tr>
    </table>
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
<p class="ticket-ink" style="max-width:500px;margin:20px 6px 16px;font:16px/22px ${bodyFont};color:#153859">${update}</p>
<table ${table} align="center">
  <tr><td align="center" bgcolor="#ec412a" style="border-radius:40px;border-bottom:6px solid #af2a1a;mso-padding-alt:13px 32px">
    <a class="ticket-button" href="${url}" style="display:inline-block;padding:13px ${es ? 22 : 32}px;border-radius:40px;background-color:#ec412a;color:#fffdf9;font:900 ${es ? 20 : 22}px/26px 'Arial Rounded MT Bold','Trebuchet MS',${bodyFont};text-decoration:none">${action}&nbsp;→</a>
  </td></tr>
</table>
</td></tr></table>
</body></html>`,
  };
}
