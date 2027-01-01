import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { confirmation } from "./worker.js";
import { date, time } from "./public/party.js";
import { randomBytes } from "node:crypto";

test("The EO Express tickets keep RSVP details readable without artwork", () => {
  const guest = { email: "guest@example.org", adults: 1, kids: 2 };
  assert.equal(time, "10:00 AM – 1:00 PM");
  const yes = confirmation({ ...guest, going: "yes" });
  const no = confirmation({ ...guest, going: "no" });
  for (const { from, subject, html, text } of [yes, no]) {
    assert.equal(from, "parents@lesroy.net");
    assert.match(subject, /^EO turns 2!/);
    assert.doesNotMatch(subject + html + text, /Theodore/);
    assert.match(html, /EO’s 2nd birthday/);
    assert.ok(html.includes('href="https://eo2.lesroy.net/#rsvp"'));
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
  const submit = (changes, language = "en") =>
    worker.fetch(
      new Request("https://example.org/api/rsvp", {
        method: "POST",
        headers: {
          Origin: "https://example.org",
          "Accept-Language": language,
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
    phone: "  +1\u00a0(415)\u202f555\u20110100  ",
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
  const spanish = "es-MX,es;q=0.9,en;q=0.8";
  const invalid = await submit({ phone: "invalid" }, spanish);
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).message, /teléfono/);
  const accepted = await submit({}, spanish);
  const saved = await accepted.json();
  assert.equal(saved.confirmationSent, true);
  assert.match(saved.message, /¡Todos a bordo!/);
  const ticket = mail.at(-1);
  assert.match(ticket.subject, /¡EO cumple 2 años!/);
  for (const body of [ticket.text, ticket.html]) {
    assert.match(body, /2 adultos y 1 niño/);
    assert.match(body, /Sábado, 20 de marzo de 2027/);
    assert.match(
      body.replaceAll("&nbsp;", " "),
      /10:00 a\. m\. – 1:00 p\. m\./,
    );
    assert.match(body, /\?lang=es#rsvp=/);
  }
  assert.equal((await prefill(tokenFrom(ticket))).status, 200);
  assert.equal(db.prepare("SELECT count(*) AS n FROM rsvps").get().n, 1);
  env.EMAIL.send.mock.mockImplementation(() => {
    throw Error();
  });
  const noEmail = await (await submit({ kids: 3 })).json();
  assert.equal(noEmail.confirmationSent, false);
  assert.match(noEmail.message, /couldn’t send/);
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

test("Calendar links share the park time and never include the private RSVP", async () => {
  for (const lang of ["en", "es"]) {
    const guest = {
      email: "private@example.org",
      going: "yes",
      adults: 1,
      kids: 1,
    };
    const { text, html } = confirmation(guest, "private-token", lang);
    const links = text
      .split("\n")
      .filter((line) => line.includes(": https://"))
      .map((line) => line.slice(line.indexOf("https://")));
    assert.equal(links.length, 2);
    for (const href of links) {
      assert.ok(html.includes('href="' + href.replaceAll("&", "&amp;") + '"'));
      assert.doesNotMatch(decodeURIComponent(href), /private|#rsvp/);
    }
    const google = new URL(links[0]);
    assert.equal(google.origin, "https://calendar.google.com");
    const params = google.searchParams;
    assert.equal(params.get("action"), "TEMPLATE");
    assert.equal(params.get("dates"), "20270320T170000Z/20270320T200000Z");
    assert.equal(params.get("location"), "Balboa Park, San Francisco, CA");
    assert.match(
      params.get("details"),
      lang === "es" ? /pícnic junto a los juegos/ : /near the playground/,
    );
    const response = await worker.fetch(new Request(links[1]));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Type"), /^text\/calendar/);
    const file = await response.text();
    for (const line of file.split("\r\n"))
      assert.ok(Buffer.byteLength(line) <= 75);
    const event = file.replaceAll("\r\n ", "");
    assert.ok(event.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n"));
    assert.match(event, /DTSTART:20270320T170000Z\r\nDTEND:20270320T200000Z/);
    assert.ok(event.includes("SUMMARY:" + params.get("text") + "\r\n"));
    assert.ok(
      event.includes(
        "DESCRIPTION:" + params.get("details").replaceAll("\n", "\\n") + "\r\n",
      ),
    );
    assert.ok(event.includes("LOCATION:Balboa Park\\, San Francisco\\, CA"));
    assert.doesNotMatch(event, /private|#rsvp/);
  }
});
