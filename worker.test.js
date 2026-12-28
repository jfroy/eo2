import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { confirmation } from "./worker.js";
import { date, time } from "./public/party.js";
import { randomBytes } from "node:crypto";

test("The EO Express tickets keep RSVP details readable without artwork", () => {
  const guest = { email: "guest@example.org", adults: 1, kids: 2 };
  const yes = confirmation({ ...guest, going: "yes" });
  const no = confirmation({ ...guest, going: "no" });
  for (const { from, subject, html, text } of [yes, no]) {
    assert.equal(from, "parents@lesroy.net");
    assert.match(subject, /^EO turns 2!/);
    assert.doesNotMatch(subject + html + text, /Theodore/);
    assert.match(html, /EO’s 2nd birthday/);
    assert.ok(html.includes('href="https://eo2.lesroy.net/#rsvp"'));
    assert.doesNotMatch(html + text, /theodore\.lesroy\.net/);
    for (const body of [html.replace(/<[^>]*>/g, ""), text]) {
      for (const detail of [
        "The EO Express",
        date,
        time,
        "Balboa Park",
        "San Francisco",
        "near the playground",
        "same email",
      ]) {
        assert.ok(body.includes(detail), detail);
      }
      assert.ok(!body.includes(guest.email));
    }
  }
  assert.match(yes.html, /RSVP confirmed/);
  assert.match(yes.html, /1 adult and 2 kids/);
  assert.match(yes.text, /1 adult and 2 kids/);
  assert.match(no.html, /Unable to attend/);
  assert.doesNotMatch(
    no.html + no.text,
    /RSVP confirmed|All aboard|1 adult and 2 kids/,
  );
});

test("Old invitation links redirect while old ticket artwork remains available", async () => {
  const old = "https://theodore.lesroy.net";
  const env = { ASSETS: { fetch: (req) => new Response(req.url) } };
  for (const path of ["/", "/index.html"]) {
    const response = await worker.fetch(
      new Request(old + path + "?render=ray"),
      env,
    );
    assert.equal(response.status, 308);
    assert.equal(
      response.headers.get("Location"),
      "https://eo2.lesroy.net/?render=ray",
    );
  }
  for (const url of [old + "/ticket-train.png", "https://eo2.lesroy.net/"]) {
    const response = await worker.fetch(new Request(url), env);
    assert.equal(await response.text(), url);
  }
});

test("RSVP persistence, confirmation, changes and failures", async (t) => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("./migrations/0001_rsvps.sql", "utf8"));
  db.exec(readFileSync("./migrations/0002_rsvp_phone.sql", "utf8"));
  const env = {
    RSVP_LINK_KEY: randomBytes(32).toString("base64"),
    LIMIT: { limit: () => ({ success: true }) },
    DB: {
      prepare: (sql) => ({
        bind: (...params) => ({ first: () => db.prepare(sql).get(...params) }),
      }),
    },
    EMAIL: { send: async () => {} },
  };
  const mail = [];
  const tokenFrom = ({ html, text }) => {
    const url = new URL(text.split("\n").at(-1));
    assert.equal(url.origin, "https://eo2.lesroy.net");
    assert.ok(html.includes(`href="${url}"`));
    assert.match(url.hash, /^#rsvp=[A-Za-z0-9_-]+$/);
    return url.hash.slice(6);
  };
  const prefill = (token, origin = "https://example.org") =>
    worker.fetch(
      new Request("https://example.org/api/rsvp/prefill", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      }),
      env,
    );
  t.mock.method(env.EMAIL, "send", async (message) => {
    mail.push(message);
    return { ok: true };
  });
  const submit = (changes) =>
    worker.fetch(
      new Request("https://example.org/api/rsvp", {
        method: "POST",
        headers: {
          Origin: "https://example.org",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Parent",
          email: "Guest@example.org",
          adults: "2",
          kids: "1",
          going: "yes",
          ...changes,
        }),
      }),
      env,
    );
  assert.equal((await submit({ kids: -1 })).status, 400);
  assert.equal((await submit({ email: "invalid" })).status, 400);
  assert.equal((await submit({ phone: "invalid" })).status, 400);
  assert.equal((await submit({ phone: 1234567890 })).status, 400);
  assert.equal((await submit({ phone: "1".repeat(41) })).status, 400);
  assert.equal((await submit({})).status, 200);
  const savedPhone = () => db.prepare("SELECT phone FROM rsvps").get().phone;
  assert.equal(savedPhone(), null);
  assert.match(mail[0].html, /2 adults and 1 kid/);
  assert.deepEqual(mail[0].to, ["guest@example.org"]);
  const token = tokenFrom(mail[0]);
  const restored = await prefill(token);
  assert.equal(restored.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await restored.json(), {
    name: "Parent",
    email: "guest@example.org",
    phone: null,
    going: "yes",
    adults: 2,
    kids: 1,
  });
  assert.equal((await prefill(token, "https://other.org")).status, 403);
  assert.equal((await prefill("guest@example.org")).status, 400);
  const tampered = (token[0] === "a" ? "b" : "a") + token.slice(1);
  assert.equal((await prefill(tampered)).status, 400);
  const phone = "+1 (415) 555-0100";
  await submit({
    email: "guest@example.org",
    going: "no",
    phone: "  " + phone + " ",
  });
  assert.equal(savedPhone(), phone);
  assert.ok(!JSON.stringify(mail[1]).includes(phone));
  assert.match(mail[1].text, /unable to attend/);
  const decline = await (await prefill(tokenFrom(mail[1]))).json();
  assert.equal(decline.phone, phone);
  assert.equal(decline.going, "no");
  assert.equal((await (await prefill(token)).json()).going, "yes");
  assert.equal(mail.length, 2);
  const rows = db.prepare("SELECT * FROM rsvps").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].adults + rows[0].kids, 0);
  await submit({ phone: "+44 20 7946 0123" });
  assert.equal(savedPhone(), "+44 20 7946 0123");
  await submit({ kids: "2" });
  assert.equal(savedPhone(), "+44 20 7946 0123");
  assert.equal(
    (await (await prefill(tokenFrom(mail[3]))).json()).phone,
    savedPhone(),
  );
  await submit({ phone: "  " });
  assert.equal(savedPhone(), null);
  env.EMAIL.send.mock.mockImplementation(() => {
    throw Error();
  });
  assert.match(
    (await (await submit({ kids: 3 })).json()).message,
    /couldn’t send/,
  );
  assert.equal(db.prepare("SELECT kids FROM rsvps").get().kids, 3);
  db.close();
});

test("Adding the optional phone preserves existing registrations", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("./migrations/0001_rsvps.sql", "utf8"));
  db.exec(
    "INSERT INTO rsvps (email, name, going, adults, kids) VALUES ('guest@example.org','Parent','yes',2,1)",
  );
  db.exec(readFileSync("./migrations/0002_rsvp_phone.sql", "utf8"));
  const row = db.prepare("SELECT * FROM rsvps").get();
  assert.equal(row.email, "guest@example.org");
  assert.equal(row.adults, 2);
  assert.equal(row.kids, 1);
  assert.equal(row.phone, null);
  db.close();
});
