import { start, end, stamp, calendarEvent } from "./public/party.js";

// RFC 5545 folds at 75 octets, counting the continuation space.
function fold(line) {
  let bytes = 0,
    result = "";
  const encoder = new TextEncoder();
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}
const escapeText = (text) =>
  text.replace(/[\\,;]/g, "\\$&").replaceAll("\n", "\\n");

export function calendarResponse(request, lang) {
  if (!["GET", "HEAD"].includes(request.method))
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const { title, location, details, url } = calendarEvent(lang);
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//The EO Express//Birthday//EN",
    "BEGIN:VEVENT",
    "UID:second-birthday@eo2.lesroy.net",
    "DTSTAMP:" + stamp(new Date()),
    "DTSTART:" + stamp(start),
    "DTEND:" + stamp(end),
    "SUMMARY:" + escapeText(title),
    "LOCATION:" + escapeText(location),
    "DESCRIPTION:" + escapeText(details),
    "URL:" + url,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="eo-express.ics"',
    },
  });
}
