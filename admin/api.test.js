import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./fixture.js";
import { applyImport, planImport } from "./csv.js";

test("Host authentication, edits and bulk imports", async (t) => {
  const { handle, session, mail, close, DB } = await setup();
  t.after(close);
  const origin = "https://eo2.lesroy.net";
  const cookie = await session();
  const call = (
    path = "guests",
    method = "GET",
    body,
    token = cookie,
    site = origin,
  ) =>
    handle(
      new Request(origin + "/admin/api/" + path, {
        method,
        headers: {
          Cookie: token || "",
          Origin: site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  const guests = async () => (await (await call()).json()).guests;
  const a = {
    name: "Ada, A.",
    email: "ada@example.org",
    going: "yes",
    adults: 2,
    kids: 1,
    phone: "+1 415 555 0142",
  };
  const b = { ...a, name: "=2+3", email: "b@example.org", going: "no" };
  for (const token of [null, "invalid", await session(true, -10)]) {
    assert.equal(
      (await call("export.csv", "GET", undefined, token)).status,
      401,
    );
    assert.equal(
      (await call("guests", "POST", { guest: a }, token)).status,
      401,
    );
  }
  assert.equal(
    (
      await call(
        "guests",
        "POST",
        { guest: a },
        undefined,
        "https://other.example",
      )
    ).status,
    403,
  );
  const auth = (action, body = {}, authCookie = null) =>
    call("auth/" + action, "POST", body, authCookie);
  assert.equal((await auth("invite")).status, 401);
  assert.equal((await auth("invite", {}, await session(false))).status, 400);
  assert.equal(
    (await auth("setup", { email: "other@example.org" })).status,
    200,
  );
  assert.equal(mail.length, 0);
  for (let i = 0; i < 2; i++)
    await auth("setup", { email: "parents@lesroy.net" });
  assert.equal(mail.length, 1);
  assert.deepEqual(mail[0].to, ["parents@lesroy.net"]);
  const token = mail[0].text.split("#setup=")[1].split("\n")[0];
  assert.equal((await auth("begin", { token })).status, 200);
  DB.prepare("UPDATE host_links SET expires=0").run();
  assert.equal((await auth("begin", { token })).status, 400);
  const { challenge } = await (await auth("begin")).json();
  assert.equal(
    (await auth("finish", { challenge, credential: { id: "unknown" } })).status,
    400,
  );
  assert.equal(
    DB.prepare("SELECT count(*) AS n FROM host_challenges").first().n,
    0,
  );
  const old = await session();
  await auth("logout", {}, old);
  assert.equal((await call("guests", "GET", undefined, old)).status, 401);
  assert.deepEqual(await guests(), []);
  assert.equal((await call("guests", "POST", { guest: a })).status, 201);
  assert.equal((await call("guests", "POST", { guest: b })).status, 201);
  assert.equal((await call("guests", "POST", { guest: a })).status, 409);
  const rows = await guests();
  const before = rows.find((x) => x.email === a.email);
  assert.equal(rows.find((x) => x.email === b.email).adults, 0);
  const out = await call("export.csv");
  assert.match(out.headers.get("Cache-Control"), /no-store/);
  const text = await out.text();
  assert.match(text, /"'=2\+3"/);
  assert.match(text, /"'\+1 415/);
  assert.deepEqual(planImport(text, rows), { changes: [], unchanged: 2 });
  const change = { ...a, email: "moved@example.org", name: "Alicia" };
  const put = (guest) => call("guests", "PUT", { guest, before });
  assert.equal((await put(b)).status, 409);
  assert.equal((await put(change)).status, 200);
  assert.equal((await put(change)).status, 409);
  assert.equal((await call("guests", "DELETE", { before })).status, 409);
  const latest = (await guests()).find((x) => x.email === change.email);
  assert.equal(
    (await call("guests", "DELETE", { before: latest })).status,
    200,
  );
  const header = "name,email,going,adults,kids\r\n";
  const spaced =
    header +
    Array.from(
      { length: 500 },
      (_, i) => "Guest,g" + i + "@example.org,yes,1,1\r\n\r\n",
    ).join("");
  assert.equal(planImport(spaced, []).changes.length, 500);
  assert.ok(planImport(spaced + "Extra,x@example.org,no,0,0", []).error);
  assert.ok(planImport(spaced + " ".repeat(256 * 1024), []).error);
  const csv =
    header + 'Ada,ada@example.org,yes,1,2\r\n"Bee, B.",B@example.org,yes,2,0';
  const upload = (csv, apply) => call("import", "POST", { csv, apply });
  for (const invalid of [
    "a,b,c",
    "",
    csv + "\nAda,ADA@example.org,yes,1,2",
    header + "A,a@a.org,yes,1,99",
    header + "A,a@a.org,maybe,2,3",
    header + "a,b,c",
  ]) {
    assert.equal((await upload(invalid)).status, 400);
  }
  const { changes } = await (await upload(csv)).json();
  assert.equal(changes.length, 2);
  assert.equal((await guests()).length, 1);
  assert.equal((await upload(csv, changes)).status, 200);
  assert.equal((await guests()).length, 2);
  const bee = (await guests()).find((g) => g.email === b.email);
  assert.equal(bee.name, "Bee, B.");
  assert.equal(bee.phone, b.phone);
  assert.equal((await upload(csv, changes)).status, 409);
  const pending = planImport(
    header + "Cat,c@example.org,no,0,0\r\nDana,b@example.org,yes,2,1",
    await guests(),
  );
  assert.equal((await call("guests", "DELETE", { before: bee })).status, 200);
  assert.equal(await applyImport(DB, pending.changes), false);
  assert.equal((await guests()).length, 1);
});
