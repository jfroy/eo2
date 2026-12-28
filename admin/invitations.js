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

export async function listInvitations(db) {
  const { results } = await db
    .prepare(
      `SELECT i.id,i.email,i.name,i.state,i.sent_at,i.attempted_at,i.delivery_status,r.going
 FROM invitations i LEFT JOIN rsvps r ON i.email=r.email
 WHERE i.archived_at IS NULL
 ORDER BY i.queued_at IS NOT NULL,i.queued_at,i.id`,
    )
    .all();
  const { remaining } = await db
    .prepare(`SELECT ? - ${budget} AS remaining`)
    .bind(dailyLimit)
    .first();
  return { invitations: results, remaining, dailyLimit };
}

export function previewTicket() {
  return new Response(invitationEmail({}).html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function recipient(row) {
  const email = guestEmail(row?.email);
  const name = typeof row?.name === "string" ? row.name.trim() : "";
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
  if (name.length > 90 || /[\r\n]/.test(name))
    return { error: "Use a name of up to 90 characters on one line." };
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
  if (columns.includes("email")) data.shift();
  else if (columns.length === 1) columns = ["email"];
  else return { error: "Use an email column and an optional name column." };
  if (
    !data.length ||
    data.length > 100 ||
    new Set(columns).size !== columns.length ||
    columns.some((c) => !["email", "name"].includes(c))
  )
    return {
      error: "Use 1–100 rows with email and optionally name as headers.",
    };
  const existing = await db
    .prepare("SELECT email FROM invitations UNION SELECT email FROM rsvps")
    .all();
  const seen = new Set(existing.results.map((r) => r.email.toLowerCase()));
  const guests = [];
  for (const [i, cells] of data.entries()) {
    const item = recipient({
      email: cells[columns.indexOf("email")],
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
    if (seen.has(item.email)) continue;
    seen.add(item.email);
    guests.push(item);
  }
  return { guests, skipped: data.length - guests.length };
}

async function add(db, guests) {
  const result = await db
    .prepare(
      `
 INSERT INTO invitations(email,name)
 SELECT json_extract(value,'$.email'),json_extract(value,'$.name') FROM json_each(?)
 WHERE NOT EXISTS(SELECT 1 FROM rsvps WHERE email=json_extract(value,'$.email'))
 ON CONFLICT(email) DO NOTHING`,
    )
    .bind(JSON.stringify(guests))
    .run();
  return { added: result.meta.changes };
}

const activeFailure =
  "id=? AND delivery_status='failed' AND archived_at IS NULL";

async function correctAddress(db, data) {
  if (!Number.isSafeInteger(data.id)) return stale;
  const guest = recipient(data);
  if (guest.error) return guest;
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
        : { error: "That email is already on the invitation or RSVP list." };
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
 UPDATE invitations SET state='queued',queued_at=unixepoch()
 WHERE id IN (SELECT id FROM eligible)
 AND (SELECT count(*) FROM eligible)=? AND ${budget}+?<=?`,
    )
    .bind(JSON.stringify(ids), ids.length, ids.length, dailyLimit)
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
 RETURNING id,email,name`,
    )
    .bind(dailyLimit)
    .first();
  if (!row) return;
  let receipt;
  try {
    const token = env.RSVP_LINK_KEY
      ? await sealReply(env.RSVP_LINK_KEY, { email: row.email, name: row.name })
      : null;
    receipt = await env.EMAIL.send(invitationEmail(row, token));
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
