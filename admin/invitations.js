import Papa from "papaparse";
import { guestEmail } from "../guest.js";
import { invitationEmail, sealReply } from "../email.js";

const dailyLimit = 40;
const budget = `(SELECT count(*) FROM invitations
 WHERE state='queued' OR attempted_at > unixepoch()-86400)`;
const stale = {
  error:
    "The list or sending allowance changed. Refresh and review the recipients again.",
};

export async function listInvitations(db, host) {
  const { results } = await db
    .prepare(
      `SELECT i.id,i.email,i.name,i.state,i.language,i.sent_at,i.attempted_at,i.delivery_status,r.going
 FROM invitations i LEFT JOIN rsvps r ON i.email=r.email
 WHERE i.archived_at IS NULL
 ORDER BY i.queued_at IS NOT NULL,i.queued_at,i.id`,
    )
    .all();
  const { remaining } = await db
    .prepare(`SELECT ? - ${budget} AS remaining`)
    .bind(dailyLimit)
    .first();
  const { results: texts } = await db
    .prepare(
      "SELECT id,phone,name,sent_at,token FROM text_invitations ORDER BY sent_at IS NOT NULL,id",
    )
    .all();
  for (const text of texts) {
    if (host.owner) text.url = "https://eo2.lesroy.net/#invite=t_" + text.token;
    delete text.token;
  }
  const { body, body_es } = await db
    .prepare("SELECT body,body_es FROM text_template WHERE id=1")
    .first();
  return {
    invitations: results,
    texts,
    textTemplate: body,
    textTemplateEs: body_es,
    remaining,
    dailyLimit,
  };
}

export function previewTicket(lang) {
  return new Response(invitationEmail({}, null, lang).html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Only a single international number can reach a messaging URI. Reject
// extensions, multiple recipients and URL delimiters before storing it.
export function phoneNumber(value) {
  if (typeof value !== "string") return "";
  const phone = value.trim().replace(/[ ().-]/g, "");
  if (/^1?[2-9]\d{2}[2-9]\d{6}$/.test(phone)) return "+1" + phone.slice(-10);
  if (phone.startsWith("+1"))
    return /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone) ? phone : "";
  return /^\+[2-9]\d{6,14}$/.test(phone) ? phone : "";
}

function recipient(row) {
  const email = guestEmail(row?.email);
  const name = typeof row?.name === "string" ? row.name.trim() : "";
  if (name.length > 90 || /[\r\n]/.test(name))
    return { error: "Use a name of up to 90 characters on one line." };
  if (row?.phone != null && row.phone !== "") {
    if (
      row.email != null &&
      (typeof row.email !== "string" || row.email.trim())
    )
      return { error: "Choose either email or phone for each guest." };
    const phone = phoneNumber(row.phone);
    return phone
      ? { phone, name }
      : {
          error: "Use a 10-digit US number or include the country code with +.",
        };
  }
  const [local, domain] = email.split("@");
  if (
    !email ||
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    email.includes("..") ||
    domain
      .split(".")
      .some(
        (part) =>
          part.length > 63 || part.startsWith("-") || part.endsWith("-"),
      )
  )
    return { error: "Enter a valid email address." };
  return { email, name };
}

async function plan(db, csv) {
  if (typeof csv !== "string" || new TextEncoder().encode(csv).length > 65536)
    return { error: "Choose a CSV up to 64 KB." };
  const { data, errors } = Papa.parse(csv, {
    delimiter: ",",
    skipEmptyLines: "greedy",
  });
  if (!data.length || errors.length)
    return { error: "Check the file and quotation marks." };
  let columns = data[0].map((v) => v.trim().toLowerCase());
  if (columns.includes("email") || columns.includes("phone")) data.shift();
  else if (columns.length === 1) columns = ["email"];
  else
    return {
      error: "Use an email or phone column and an optional name column.",
    };
  if (
    !data.length ||
    data.length > 100 ||
    new Set(columns).size !== columns.length ||
    columns.some((c) => !["email", "phone", "name"].includes(c))
  )
    return {
      error: "Use 1–100 rows with email or phone and an optional name.",
    };
  const existing = await db
    .prepare(
      "SELECT email FROM invitations UNION SELECT email FROM rsvps UNION SELECT phone FROM text_invitations",
    )
    .all();
  const seen = new Set(existing.results.map((r) => r.email.toLowerCase()));
  const guests = [];
  for (const [i, cells] of data.entries()) {
    const item = recipient({
      email: cells[columns.indexOf("email")],
      phone: cells[columns.indexOf("phone")]?.trim(),
      name: cells[columns.indexOf("name")],
    });
    if (cells.length !== columns.length || item.error)
      return {
        error:
          "Entry " +
          (i + 1) +
          " · " +
          (item.error || "Check the number of columns."),
      };
    const key = item.phone ?? item.email;
    if (seen.has(key)) continue;
    seen.add(key);
    guests.push(item);
  }
  return { guests, skipped: data.length - guests.length };
}

async function add(db, guests) {
  const rows = JSON.stringify(
    guests.map((g) =>
      g.phone ? { ...g, token: crypto.randomUUID().replaceAll("-", "") } : g,
    ),
  );
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO invitations(email,name)
      SELECT json_extract(value,'$.email'),json_extract(value,'$.name') FROM json_each(?)
      WHERE json_extract(value,'$.email') IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM rsvps WHERE email=json_extract(value,'$.email'))
      ON CONFLICT(email) DO NOTHING`,
      )
      .bind(rows),
    db
      .prepare(
        `INSERT INTO text_invitations(phone,name,token)
      SELECT json_extract(value,'$.phone'),json_extract(value,'$.name'),json_extract(value,'$.token') FROM json_each(?)
      WHERE json_extract(value,'$.phone') IS NOT NULL
      ON CONFLICT(phone) DO NOTHING`,
      )
      .bind(rows),
  ]);
  return { added: results.reduce((n, r) => n + r.meta.changes, 0) };
}

const activeFailure =
  "id=? AND delivery_status='failed' AND archived_at IS NULL";

async function correctAddress(db, data) {
  if (!Number.isSafeInteger(data.id)) return stale;
  const guest = recipient(data);
  if (guest.error) return guest;
  if (!guest.email) return { error: "Enter a corrected email address." };
  // D1 runs the batch in one transaction. Only archive the failure if the
  // preceding INSERT actually created a draft, including on a duplicate race.
  const [insert] = await db.batch([
    db
      .prepare(
        `INSERT INTO invitations(email,name)
      SELECT ?,? FROM invitations i WHERE ${activeFailure} AND i.email<>?
      AND NOT EXISTS(SELECT 1 FROM rsvps WHERE email IN (i.email,?))
      ON CONFLICT(email) DO NOTHING`,
      )
      .bind(guest.email, guest.name, data.id, guest.email, guest.email),
    db
      .prepare(
        `UPDATE invitations SET archived_at=unixepoch()
      WHERE ${activeFailure} AND changes()=1`,
      )
      .bind(data.id),
  ]);
  if (insert.meta.changes) return { corrected: true };
  return {
    error:
      "Use a different address. If the correct address is already on the invitation or RSVP list, cancel and choose Remove on the failed invitation.",
  };
}

export async function changeInvitations(db, host, data) {
  switch (data?.action) {
    case "remove-text": {
      if (!Number.isSafeInteger(data.id)) return stale;
      const result = await db
        .prepare("DELETE FROM text_invitations WHERE id=? AND sent_at IS NULL")
        .bind(data.id)
        .run();
      return result.meta.changes ? { removed: true } : stale;
    }
    case "correct":
      return correctAddress(db, data);
    case "archive": {
      if (!Number.isSafeInteger(data.id)) return stale;
      const result = await db
        .prepare(
          `UPDATE invitations SET archived_at=unixepoch() WHERE ${activeFailure}`,
        )
        .bind(data.id)
        .run();
      return result.meta.changes ? { archived: true } : stale;
    }
    case "add": {
      const guest = recipient(data);
      if (guest.error) return guest;
      const result = await add(db, [guest]);
      return result.added
        ? result
        : {
            error: guest.phone
              ? "That number is already on the text list."
              : "That email is already on the invitation or RSVP list.",
          };
    }
    case "import": {
      const preview = await plan(db, data.csv);
      if (preview.error || !data.apply) return preview;
      if (JSON.stringify(preview.guests) !== JSON.stringify(data.apply))
        return stale;
      return add(db, preview.guests);
    }
    case "remove": {
      if (!Number.isSafeInteger(data.id)) return stale;
      const r = await db
        .prepare("DELETE FROM invitations WHERE id=? AND state='draft'")
        .bind(data.id)
        .run();
      return r.meta.changes ? { removed: true } : stale;
    }
  }
  if (!host.owner)
    return { error: "Only parents can send or cancel invitations." };
  const lang = data?.lang === undefined ? "en" : data.lang;
  if (!["en", "es"].includes(lang))
    return { error: "Choose English or Spanish." };
  if (data?.action === "text-template") {
    const column = lang === "es" ? "body_es" : "body";
    const body = typeof data.body === "string" ? data.body.trim() : "";
    if (!body || body.length > 500 || typeof data.previous !== "string")
      return { error: "Enter a message of up to 500 characters." };
    const result = await db
      .prepare(
        `UPDATE text_template SET ${column}=? WHERE id=1 AND ${column}=?`,
      )
      .bind(body, data.previous)
      .run();
    return result.meta.changes ? { updated: true } : stale;
  }
  if (data?.action === "mark-text") {
    if (
      !Number.isSafeInteger(data.id) ||
      typeof data.sent !== "boolean" ||
      (data.sent
        ? data.previous !== null
        : !Number.isSafeInteger(data.previous))
    )
      return stale;
    const result = await db
      .prepare(
        "UPDATE text_invitations SET sent_at=CASE WHEN ? THEN unixepoch() END WHERE id=? AND sent_at IS ?",
      )
      .bind(Number(data.sent), data.id, data.previous)
      .run();
    return result.meta.changes ? { updated: true } : stale;
  }
  if (data?.action === "cancel") {
    const r = await db
      .prepare(
        "UPDATE invitations SET state='draft',queued_at=NULL WHERE state='queued'",
      )
      .run();
    return { cancelled: r.meta.changes };
  }
  if (data?.action !== "queue") return { error: "Unknown invitation action." };
  const ids = data.ids;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > dailyLimit ||
    !ids.every(Number.isSafeInteger)
  )
    return { error: "Choose up to " + dailyLimit + " draft invitations." };
  // Match exactly the immutable draft IDs reviewed by the parent. Count queued
  // work against the same budget as attempts, even across browser sessions.
  const r = await db
    .prepare(
      `
 WITH eligible AS MATERIALIZED (
 SELECT id FROM invitations i WHERE state='draft' AND id IN (SELECT value FROM json_each(?))
 AND NOT EXISTS (SELECT 1 FROM rsvps WHERE email=i.email))
 UPDATE invitations SET state='queued',queued_at=unixepoch(),language=?
 WHERE id IN (SELECT id FROM eligible)
 AND (SELECT count(*) FROM eligible)=? AND ${budget}+?<=?`,
    )
    .bind(JSON.stringify(ids), lang, ids.length, ids.length, dailyLimit)
    .run();
  return r.meta.changes ? { queued: r.meta.changes } : stale;
}

// Only the scheduled Worker sends mail. A single conditional write claims one
// address, spending its allowance before the network call, even on failure.
export async function deliverInvitation(env) {
  const db = env.DB;
  const pending = await db
    .prepare(
      "SELECT 1 FROM invitations WHERE state IN ('queued','sending') LIMIT 1",
    )
    .first();
  if (!pending) return;
  const stuck = await db
    .prepare(
      "SELECT id FROM invitations WHERE state='sending' AND attempted_at<=unixepoch()-300 LIMIT 1",
    )
    .first();
  if (stuck) return stopBatch(db, stuck.id);
  await db
    .prepare(
      `UPDATE invitations SET state='draft',queued_at=NULL WHERE state='queued'
 AND EXISTS(SELECT 1 FROM rsvps WHERE email=invitations.email)`,
    )
    .run();
  const row = await db
    .prepare(
      `
 UPDATE invitations SET state='sending',attempted_at=unixepoch()
 WHERE id=(SELECT id FROM invitations i WHERE state='queued'
  AND NOT EXISTS (SELECT 1 FROM rsvps WHERE email=i.email) ORDER BY queued_at,id LIMIT 1)
 AND NOT EXISTS (SELECT 1 FROM invitations WHERE attempted_at>unixepoch()-60 OR state='sending')
 AND (SELECT count(*) FROM invitations WHERE attempted_at>unixepoch()-86400) < ?
 RETURNING id,email,name,language`,
    )
    .bind(dailyLimit)
    .first();
  if (!row) return;
  let receipt;
  try {
    const token = env.RSVP_LINK_KEY
      ? await sealReply(env.RSVP_LINK_KEY, { email: row.email, name: row.name })
      : null;
    receipt = await env.EMAIL.send(invitationEmail(row, token, row.language));
  } catch (error) {
    const rejected = [
      "E_RECIPIENT_SUPPRESSED",
      "E_RECIPIENT_NOT_ALLOWED",
      "E_RECIPIENT_PLAN_RESTRICTED",
    ].includes(error?.code);
    await stopBatch(db, row.id, rejected);
    console.error(
      "Invitation delivery stopped. Check email provider activity before continuing.",
    );
    return;
  }
  await db
    .prepare(
      "UPDATE invitations SET state='sent',sent_at=unixepoch(),message_id=? WHERE id=? AND state='sending'",
    )
    .bind(messageId(receipt?.messageId), row.id)
    .run();
}

// An interrupted send may have succeeded. Never silently retry or continue
// sending after an unexpected provider error.
async function stopBatch(db, id, rejected = false) {
  await db
    .prepare(
      `UPDATE invitations SET state=CASE WHEN id=? THEN 'check' ELSE 'draft' END,queued_at=NULL,
 delivery_status=CASE WHEN id=? THEN ? END
 WHERE (id=? AND state='sending') OR state='queued'`,
    )
    .bind(id, id, rejected ? "failed" : null, id)
    .run();
}

function messageId(value) {
  return typeof value === "string"
    ? value.trim().replace(/^<|>$/g, "") || null
    : null;
}

const outcomes = new Map([
  ["cf.email.sending.message.deferred", "deferred"],
  ["cf.email.sending.message.delivered", "delivered"],
  ["cf.email.sending.message.bounced", "failed"],
  ["cf.email.sending.message.failed", "failed"],
  ["cf.email.sending.message.rejected", "failed"],
]);

// The subscription covers the sending domain, including unrelated mail and
// RSVP confirmations. Never infer delivery from the address alone.
export async function trackDeliveries(batch, env) {
  if (batch.queue !== "eo2-invitation-delivery") return;
  for (const message of batch.messages) {
    const { source, type, payload } = message.body ?? {};
    const status = outcomes.get(type);
    const id = messageId(payload?.messageId);
    if (
      !status ||
      !id ||
      source?.type !== "email.sending" ||
      source.domain !== "lesroy.net" ||
      payload.sender !== "parents@lesroy.net" ||
      typeof payload.recipient !== "string"
    )
      continue;
    const email = payload.recipient.trim().toLowerCase();
    const row = await env.DB.prepare(
      "SELECT state,message_id FROM invitations WHERE email=?",
    )
      .bind(email)
      .first();
    if (row?.state === "sending") {
      // A fast delivery can beat the write of the send receipt. Retry only
      // this notification, never the invitation itself.
      message.retry({ delaySeconds: 15 });
      continue;
    }
    if (row?.message_id !== id) continue;
    // Queue events can arrive twice or out of order. A late bounce supersedes
    // acceptance, and a deferral cannot overwrite either final outcome.
    await env.DB.prepare(
      `UPDATE invitations SET delivery_status=?
      WHERE state='sent' AND email=? AND message_id=?
      AND (delivery_status IS NULL OR (delivery_status='deferred' AND ?!='deferred')
           OR (delivery_status='delivered' AND ?='failed'))`,
    )
      .bind(status, email, id, status, status)
      .run();
  }
}
