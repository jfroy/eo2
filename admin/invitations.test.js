import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setup } from "./fixture.js";
import worker from "../worker.js";
import { openReply } from "../email.js";

const origin = "https://eo2.lesroy.net";
async function fixture(t) {
  const { DB, session, handle, mail, close } = await setup();
  t.after(close);
  const owner = await session(),
    helper = await session(false);
  const env = {
    DB,
    EMAIL: { send: (m) => mail.push(m) },
    RSVP_LINK_KEY: randomBytes(32).toString("base64"),
  };
  const api = (data, cookie = owner, site = origin, path = "") =>
    handle(
      new Request(origin + "/admin/api/invitations" + path, {
        method: data ? "POST" : "GET",
        headers: {
          Cookie: cookie,
          Origin: site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      }),
    );
  const run = async (data, cookie) => (await api(data, cookie)).json();
  const list = async () => (await run()).invitations;
  const tick = () => worker.scheduled({}, env);
  const advance = () =>
    DB.prepare("UPDATE invitations SET attempted_at=attempted_at-61").run();
  const add = async (n) => {
    const csv =
      "email\n" +
      Array.from({ length: n }, (_, i) => "user" + i + "@example.org").join(
        "\n",
      );
    const { guests } = await run({ action: "import", csv });
    assert.equal(
      (await run({ action: "import", csv, apply: guests })).added,
      n,
    );
    return (await list()).map((g) => g.id);
  };
  return { DB, mail, env, api, run, helper, list, tick, advance, add };
}

test("Passkey gate, CSV review, duplicates and individual party tickets", async (t) => {
  const { DB, mail, env, api, run, helper, list, tick, advance } =
    await fixture(t);
  assert.equal((await api(undefined, "")).status, 401);
  assert.equal((await api(undefined, "", origin, "/preview")).status, 401);
  assert.equal(
    (await api({ action: "add" }, helper, "https://example.org")).status,
    403,
  );
  assert.equal(
    (await api({ action: "add", email: "JAY@example.org" }, helper)).status,
    200,
  );
  assert.equal(
    (await api({ action: "add", email: "jay@EXAMPLE.org" })).status,
    400,
  );
  DB.prepare(
    "INSERT INTO rsvps(email,name,going,adults,kids) VALUES('a@example.org','A','no',0,0)",
  ).run();
  for (const csv of [
    "email\nbad",
    "email\na@-test.org",
    "name\nA",
    "email,name\nb@example.org,D\nnot-an-email,E",
  ]) {
    assert.equal((await api({ action: "import", csv })).status, 400);
  }
  const csv =
    'name,email\r\n"Alex, Jr.",alex@example.org\r\n,Alex@example.org\r\nA,a@example.org\r\n,Jay@example.org';
  const preview = await run({ action: "import", csv });
  assert.deepEqual(preview, {
    guests: [{ name: "Alex, Jr.", email: "alex@example.org" }],
    skipped: 3,
  });
  assert.equal((await list()).length, 1);
  assert.equal(
    (await run({ action: "import", csv, apply: preview.guests })).added,
    1,
  );
  await tick();
  assert.equal(mail.length, 0);
  const ids = (await list()).map((r) => r.id);
  assert.equal((await api({ action: "queue", ids }, helper)).status, 400);
  assert.equal((await api({ action: "queue", ids: [1, 1] })).status, 400);
  assert.equal((await run({ action: "queue", ids })).queued, 2);
  assert.ok((await run({ action: "queue", ids })).error);
  assert.equal(mail.length, 0);
  await Promise.all([tick(), tick(), tick()]);
  assert.equal(mail.length, 1);
  await tick();
  assert.equal(mail.length, 1);
  const ticket = mail[0];
  assert.deepEqual(ticket.to, ["jay@example.org"]);
  assert.equal(ticket.from, "parents@lesroy.net");
  assert.match(ticket.subject, /invited/);
  assert.match(ticket.html, /The EO Express · Birthday invitation/);
  assert.match(ticket.html, /View party &amp; RSVP/);
  assert.doesNotMatch(
    ticket.html + ticket.text,
    /confirmed|Unable to attend|Update RSVP|alex@example.org/,
  );
  const token = ticket.text.split("#invite=")[1];
  assert.ok(ticket.html.includes("#invite=" + token));
  assert.deepEqual(await openReply(env.RSVP_LINK_KEY, token), {
    email: "jay@example.org",
    name: "",
  });
  assert.ok((await run({ action: "remove", id: ids[0] })).error);
  DB.prepare(
    "INSERT INTO rsvps(email,name,going,adults,kids) VALUES('alex@example.org','Alex','yes',1,1)",
  ).run();
  advance();
  await tick();
  assert.equal(mail.length, 1);
  assert.equal(
    (await list()).find((g) => g.email === "alex@example.org").going,
    "yes",
  );
  assert.ok((await run({ action: "queue", ids: [ids[1]] })).error);
});
test("30 guests, rolling 24h limit, stale selections and queue cancellation", async (t) => {
  const { DB, mail, run, tick, advance, add } = await fixture(t);
  const ids = await add(42);
  assert.equal(
    (await run({ action: "queue", ids: ids.slice(0, 30) })).queued,
    30,
  );
  assert.ok((await run({ action: "queue", ids: ids.slice(30) })).error);
  for (let i = 0; i < 30; i++) {
    await tick();
    advance();
  }
  assert.equal(mail.length, 30);
  assert.equal(new Set(mail.map((m) => m.to[0])).size, 30);
  assert.equal((await run()).remaining, 10);
  assert.equal(
    (await run({ action: "queue", ids: ids.slice(30, 40) })).queued,
    10,
  );
  assert.equal((await run({ action: "cancel" })).cancelled, 10);
  assert.equal((await run({ action: "remove", id: ids[30] })).removed, true);
  assert.ok((await run({ action: "queue", ids: ids.slice(30, 32) })).error);
  await tick();
  assert.equal(mail.length, 30);
  DB.prepare("UPDATE invitations SET attempted_at=attempted_at-86400").run();
  assert.equal((await run()).remaining, 40);
});
test("No repeated delivery or continued sending after provider errors or interrupted attempts", async (t) => {
  const { DB, env, run, tick, advance, add, list } = await fixture(t);
  const ids = await add(4);
  await run({ action: "queue", ids });
  let attempts = 0;
  env.EMAIL.send = async () => {
    attempts++;
    throw Error("Provider unavailable");
  };
  t.mock.method(console, "error", () => {});
  await tick();
  advance();
  await tick();
  assert.equal(attempts, 1);
  assert.equal((await list()).filter((g) => g.state === "draft").length, 3);
  assert.equal((await list()).filter((g) => g.state === "check").length, 1);
  assert.ok((await run({ action: "queue", ids })).error);
  await run({ action: "queue", ids: ids.slice(1) });
  DB.prepare(
    "UPDATE invitations SET state='sending',attempted_at=unixepoch()-301 WHERE id=2",
  ).run();
  await tick();
  assert.equal(attempts, 1);
  assert.equal((await list()).filter((g) => g.state === "check").length, 2);
  assert.equal((await list()).filter((g) => g.state === "draft").length, 2);
});

test("Delivery notifications are matched to a receipt, tolerate races and never resend", async (t) => {
  const { env, run, list, tick, add, advance } = await fixture(t);
  const ids = await add(3);
  await run({ action: "queue", ids });
  const status = async () => (await list()).map((r) => r.delivery_status);
  let retries = 0,
    attempts = 0;
  const event = (type, index = 0, overrides = {}) => ({
    body: {
      source: { type: "email.sending", domain: "lesroy.net" },
      type: "cf.email.sending.message." + type,
      payload: {
        messageId: "invite" + index + "@lesroy.net",
        sender: "parents@lesroy.net",
        recipient: "USER" + index + "@example.org",
        ...overrides,
      },
    },
    retry(options) {
      assert.equal(options.delaySeconds, 15);
      retries++;
    },
  });
  const notify = (...messages) =>
    worker.queue({ queue: "eo2-invitation-delivery", messages }, env);
  env.EMAIL.send = async () => {
    if (!attempts) await notify(event("deferred"));
    return { messageId: "<invite" + attempts++ + "@lesroy.net>" };
  };
  for (const id of ids) {
    await tick();
    advance();
  }
  assert.equal(retries, 1);
  assert.equal("message_id" in (await list())[0], false);
  await notify(
    { body: null },
    event("unknown"),
    event("failed", 0, { messageId: "reply@lesroy.net" }),
    event("failed", 0, { recipient: "user1@example.org" }),
    event("failed", 0, { sender: "another@lesroy.net" }),
  );
  assert.deepEqual(await status(), [null, null, null]);
  await notify(event("deferred"), event("failed", 1), event("rejected", 2));
  assert.deepEqual(await status(), ["deferred", "failed", "failed"]);
  await notify(event("delivered"), event("delivered"), event("deferred"));
  assert.deepEqual(await status(), ["delivered", "failed", "failed"]);
  await notify(event("bounced"), event("delivered"), event("deferred"));
  assert.deepEqual(await status(), ["failed", "failed", "failed"]);
  assert.ok((await run({ action: "queue", ids })).error);
  assert.equal((await run()).remaining, 37);
  await tick();
  assert.equal(attempts, 3);
});

test("Suppressed recipient is marked failed and the remaining batch returns to drafts", async (t) => {
  const { env, run, list, tick, add } = await fixture(t);
  await run({ action: "queue", ids: await add(2) });
  t.mock.method(console, "error", () => {});
  env.EMAIL.send = async () => {
    throw Object.assign(Error("Suppressed"), {
      code: "E_RECIPIENT_SUPPRESSED",
    });
  };
  await tick();
  assert.deepEqual(
    (await list()).map((r) => [r.state, r.delivery_status]),
    [
      ["check", "failed"],
      ["draft", null],
    ],
  );
});

test("Corrections replace only the active failure and retain the attempt for limits and duplicate checks", async (t) => {
  const { DB, run, api, list, mail, tick, add } = await fixture(t);
  const [id, other] = await add(2);
  await run({ action: "queue", ids: [id] });
  await tick();
  DB.prepare("UPDATE invitations SET delivery_status='failed' WHERE id=?")
    .bind(id)
    .run();
  DB.prepare(
    "INSERT INTO rsvps(email,name,going,adults,kids) VALUES('reply@example.org','Reply','yes',1,1)",
  ).run();
  const correct = {
    action: "correct",
    id,
    email: "corrected@example.org",
    name: "Leo",
  };
  for (const email of [
    "bad",
    "USER0@example.org",
    "user1@example.org",
    "reply@example.org",
  ]) {
    assert.equal((await api({ ...correct, email })).status, 400);
    assert.equal((await list()).length, 2);
    assert.equal(
      (await list()).find((r) => r.id === id).delivery_status,
      "failed",
    );
  }
  assert.equal((await api({ ...correct, id: other })).status, 400);
  assert.deepEqual(await run(correct), { corrected: true });
  assert.equal(
    (await api({ ...correct, email: "stale@example.org" })).status,
    400,
  );
  assert.equal((await api({ action: "archive", id })).status, 400);
  assert.equal(
    (await api({ action: "add", email: "user0@example.org" })).status,
    400,
  );
  assert.equal(
    (await run({ action: "import", csv: "email\nuser0@example.org" })).skipped,
    1,
  );
  const rows = await list();
  assert.equal(rows.length, 2);
  assert.ok(!rows.some((r) => r.id === id));
  const draft = rows.find((r) => r.email === correct.email);
  assert.equal(draft.name, correct.name);
  assert.equal(draft.state, "draft");
  assert.equal(draft.delivery_status, null);
  assert.equal((await run()).remaining, 39);
  await tick();
  assert.equal(mail.length, 1);
});

test("Remove archives only confirmed failures, including failures with an RSVP", async (t) => {
  const { DB, run, api, list, mail, add } = await fixture(t);
  const ids = await add(7);
  DB.prepare(
    "UPDATE invitations SET state='sent',attempted_at=unixepoch(),delivery_status=CASE id WHEN 1 THEN 'failed' WHEN 2 THEN 'delivered' WHEN 3 THEN 'deferred' END WHERE id<=4",
  ).run();
  DB.prepare("UPDATE invitations SET state='check' WHERE id=5").run();
  DB.prepare("UPDATE invitations SET state='queued' WHERE id=6").run();
  DB.prepare(
    "INSERT INTO rsvps(email,name,going,adults,kids) VALUES('user0@example.org','Reply','yes',1,1)",
  ).run();
  const before = (await run()).remaining;
  for (const id of ids) {
    assert.equal(
      (await api({ action: "correct", id, email: "new@example.org" })).status,
      400,
    );
    if (id !== 1)
      assert.equal((await api({ action: "archive", id })).status, 400);
  }
  assert.equal((await api({ action: "archive", id: 1 }, "")).status, 401);
  assert.deepEqual(await run({ action: "archive", id: 1 }), { archived: true });
  assert.equal((await list()).length, 6);
  assert.equal((await run()).remaining, before);
  assert.equal(DB.prepare("SELECT count(*) n FROM rsvps").first().n, 1);
  assert.equal(mail.length, 0);
});

test("Personal texts have private, revocable prefill links and independent sent status", async (t) => {
  const { run, helper, env, tick, mail } = await fixture(t);
  for (const phone of [
    "123",
    "+14155550123?body=x",
    "4155550123,2125550123",
    "abc",
  ])
    assert.ok((await run({ action: "add", phone })).error);
  assert.ok(
    (await run({ action: "add", email: "a@example.org", phone: "4155550123" }))
      .error,
  );
  assert.equal(
    (await run({ action: "add", phone: "(415) 555-0123", name: "Ana" })).added,
    1,
  );
  const csv =
    "name,phone,email\nDuplicate,+14155550123,\nLee,+44 7700 900123,\nSam,,sam@example.org";
  const plan = await run({ action: "import", csv });
  assert.equal(plan.skipped, 1);
  assert.equal(
    (await run({ action: "import", csv, apply: plan.guests })).added,
    2,
  );
  const { texts, invitations, remaining, textTemplate } = await run();
  assert.equal(invitations.length, 1);
  assert.equal(texts.length, 2);
  assert.notEqual(texts[0].url, texts[1].url);
  assert.ok(!texts[0].url.includes("4155550123"));
  assert.equal((await run(undefined, helper)).texts[0].url, undefined);
  const edit = {
    action: "text-template",
    body: "Join us!",
    previous: textTemplate,
  };
  assert.ok((await run(edit, helper)).error);
  assert.ok((await run(edit)).updated);
  assert.ok((await run(edit)).error);
  assert.equal((await run()).textTemplate, edit.body);
  const { id, url } = texts[0];
  const mark = { action: "mark-text", id, sent: true, previous: null };
  assert.ok((await run(mark, helper)).error);
  assert.ok((await run(mark)).updated);
  assert.ok((await run(mark)).error);
  assert.ok((await run({ action: "remove-text", id })).error);
  const current = await run();
  assert.equal(current.remaining, remaining);
  const previous = current.texts.find((g) => g.id === id).sent_at;
  assert.ok(previous);
  await tick();
  assert.equal(mail.length, 0);
  const post = (path, data) =>
    worker.fetch(
      new Request(origin + "/api/rsvp" + path, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
      { ...env, LIMIT: { limit: () => ({ success: true }) } },
    );
  const token = new URL(url).hash.slice("#invite=".length);
  const result = await post("/prefill", { token });
  assert.equal(result.headers.get("cache-control"), "no-store");
  const fields = await result.json();
  assert.deepEqual(fields, { name: "Ana", phone: "+14155550123" });
  assert.equal((await post("", { ...fields, going: "no" })).status, 400);
  assert.equal(
    (await post("", { ...fields, email: "ana@example.org", going: "no" }))
      .status,
    200,
  );
  assert.equal(mail.length, 1);
  assert.deepEqual(mail[0].to, ["ana@example.org"]);
  assert.ok((await run({ ...mark, sent: false, previous })).updated);
  assert.ok((await run({ action: "remove-text", id })).removed);
  assert.equal((await post("/prefill", { token })).status, 400);
});

test("Only parents can test and only the shared inbox receives email", async (t) => {
  const { api, helper, run, mail } = await fixture(t);
  const before = await run();
  const send = (data, cookie) => api(data, cookie, origin, "/test");
  const data = { channel: "email", email: "guest@example.org", lang: "es" };
  assert.equal((await send(data, "")).status, 401);
  assert.equal((await send(data, helper)).status, 403);
  assert.equal((await send({ ...data, lang: "fr" })).status, 400);
  assert.equal(
    (await send({ channel: "phone", lang: "es", phone: "invalid" })).status,
    400,
  );
  assert.deepEqual(
    await (
      await send({ channel: "phone", lang: "es", phone: "4155550111" })
    ).json(),
    { phone: "+14155550111" },
  );
  assert.equal(mail.length, 0);
  for (const lang of ["es", "en"]) {
    assert.equal((await send({ ...data, lang })).status, 200);
    const ticket = mail.at(-1);
    assert.deepEqual(ticket.to, ["parents@lesroy.net"]);
    assert.ok(ticket.subject.startsWith("[Test] "));
    assert.equal(ticket.text.split("\n").at(-1), origin + "/?lang=" + lang);
    assert.doesNotMatch(ticket.html, /#invite=/);
    assert.match(
      ticket.html,
      lang === "es" ? /¡Te invitamos!/ : /You’re invited!/,
    );
  }
  assert.deepEqual(await run(), before);
});

test("Spanish template edits are independent and queued mail retains its language", async (t) => {
  const { run, add, list, tick, mail } = await fixture(t);
  const before = await run();
  const edit = {
    action: "text-template",
    lang: "es",
    body: "¡Ven a la fiesta!",
    previous: before.textTemplateEs,
  };
  assert.ok((await run(edit)).updated);
  assert.ok((await run(edit)).error);
  assert.equal((await run()).textTemplate, before.textTemplate);
  assert.equal((await run()).textTemplateEs, edit.body);
  const ids = await add(1);
  assert.ok((await run({ action: "queue", ids, lang: "fr" })).error);
  assert.equal((await run({ action: "queue", ids, lang: "es" })).queued, 1);
  assert.equal((await list())[0].language, "es");
  await tick();
  assert.match(mail[0].text, /¡Te invitamos!/);
  assert.match(mail[0].text, /\?lang=es#invite=.+/);
});
