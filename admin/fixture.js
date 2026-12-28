// Only used in local tests. No Worker binding or mail leaves this process.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { digest } from "./auth.js";
import worker from "../worker.js";

export async function setup() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort())
    db.exec(readFileSync("migrations/" + file, "utf8"));
  const DB = {
    prepare(sql) {
      const query = db.prepare(sql);
      const statement = (...args) => ({
        bind: statement,
        first: () => query.get(...args),
        all: () => ({ results: query.all(...args) }),
        run: () => ({ meta: query.run(...args) }),
      });
      return statement();
    },
    batch: (statements) => statements.map((s) => s.run()),
  };
  const mail = [];
  const handle = (request) =>
    worker.fetch(request, {
      DB,
      LIMIT: { limit: () => ({ success: true }) },
      EMAIL: { send: (message) => mail.push(message) },
    });
  const session = async (owner = true, ttl = 600) => {
    const secret = await digest(crypto.randomUUID());
    db.prepare(
      "INSERT INTO host_keys VALUES(?,?,?, ?,X'00',0,unixepoch())",
    ).run(secret, secret, "Sample key", Number(owner));
    db.prepare("INSERT INTO host_sessions VALUES(?,?,unixepoch()+?)").run(
      await digest(secret),
      secret,
      ttl,
    );
    return "__Host-eo=" + secret;
  };
  return { handle, session, mail, DB, close: () => db.close() };
}
