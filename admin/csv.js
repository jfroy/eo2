import Papa from "papaparse";
import { validateGuest } from "../guest.js";

const fields = [
  "name",
  "email",
  "going",
  "adults",
  "kids",
  "phone",
  "updated_at",
];
// Spreadsheet applications may evaluate cells as formulas even inside quotes.
// Also escape literal leading apostrophes so a round trip remains lossless.
const unsafe = /^[=+@'\-\t\r\n＝＋－＠]/u;
export function exportCsv(guests) {
  const data = guests.map((row) =>
    fields.map((field) => {
      const value = String(row[field] ?? "");
      return unsafe.test(value) ? "'" + value : value;
    }),
  );
  return "\uFEFF" + Papa.unparse({ fields, data }, { quotes: true }) + "\r\n";
}

export function planImport(csv, guests) {
  if (typeof csv !== "string") return { error: "Choose a CSV file." };
  if (new TextEncoder().encode(csv).length > 256 * 1024)
    return { error: "Choose a CSV no larger than 256 KB." };
  // Count records after removing blank lines. A parser preview limit can
  // otherwise truncate a file before the last nonempty record.
  const { data, errors } = Papa.parse(csv, {
    delimiter: ",",
    skipEmptyLines: "greedy",
  });
  if (errors.length) return { error: "Check the quotation marks in your CSV." };
  const header = data.shift()?.map((field) => field.trim().toLowerCase()) ?? [];
  if (
    !fields.slice(0, 5).every((field) => header.includes(field)) ||
    header.some((field) => !fields.includes(field)) ||
    new Set(header).size !== header.length
  )
    return {
      error:
        "Use name, email, going, adults and kids as column headers. Only phone and updated_at are optional.",
    };
  if (!data.length || data.length > 500)
    return { error: "Choose a CSV with 1 to 500 replies." };
  const existing = new Map(guests.map((g) => [g.email.toLowerCase(), g]));
  const seen = new Set(),
    changes = [];
  for (const [i, cells] of data.entries()) {
    const fail = (message) => ({ error: "Row " + (i + 2) + " · " + message });
    if (cells.length !== header.length)
      return fail("The number of columns differs from the header.");
    const values = {};
    cells.forEach((cell, j) => {
      const raw = cell.trim();
      values[header[j]] =
        raw.startsWith("'") && unsafe.test(raw.slice(1)) ? raw.slice(1) : raw;
    });
    values.going = values.going.toLowerCase();
    const guest = validateGuest(values);
    if (guest.error) return fail(guest.error);
    if (seen.has(guest.email))
      return fail("Each email address must appear only once.");
    seen.add(guest.email);
    const before = existing.get(guest.email) ?? null;
    if (before && !header.includes("phone")) guest.phone = before.phone;
    if (!before || Object.keys(guest).some((k) => guest[k] !== before[k]))
      changes.push({ before, guest });
  }
  return { changes, unchanged: data.length - changes.length };
}

// One statement applies the entire validated file or none of it. An email
// collision on a new row can't silently overwrite an existing registration.
export async function applyImport(db, changes) {
  if (!changes.length) return true;
  const result = await db
    .prepare(
      `
    WITH incoming AS (SELECT
      json_extract(value,'$.guest.email') AS email,
      json_extract(value,'$.guest.name') AS name,
      json_extract(value,'$.guest.going') AS going,
      json_extract(value,'$.guest.adults') AS adults,
      json_extract(value,'$.guest.kids') AS kids,
      json_extract(value,'$.guest.phone') AS phone,
      json_extract(value,'$.before') AS prior
      FROM json_each(?))
    INSERT INTO rsvps(email,name,going,adults,kids,phone)
    SELECT email,name,going,adults,kids,phone FROM incoming
    WHERE NOT EXISTS (
      SELECT 1 FROM incoming i LEFT JOIN rsvps r ON r.email=i.email
      WHERE r.email IS NOT json_extract(i.prior,'$.email')
        OR r.updated_at IS NOT json_extract(i.prior,'$.updated_at')
        OR r.name IS NOT json_extract(i.prior,'$.name')
        OR r.going IS NOT json_extract(i.prior,'$.going')
        OR r.adults IS NOT json_extract(i.prior,'$.adults')
        OR r.kids IS NOT json_extract(i.prior,'$.kids')
        OR r.phone IS NOT json_extract(i.prior,'$.phone')
    )
    ON CONFLICT(email) DO UPDATE SET name=excluded.name,going=excluded.going,
      adults=excluded.adults,kids=excluded.kids,phone=excluded.phone,updated_at=CURRENT_TIMESTAMP
  `,
    )
    .bind(JSON.stringify(changes))
    .run();
  return result.meta.changes === changes.length;
}
