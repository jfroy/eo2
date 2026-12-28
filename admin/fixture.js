// Local test harness only. Use an ephemeral signer and an in-memory copy of
// the D1 schema. Nothing in the deployed Worker imports this module.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import assert from "node:assert/strict";
import worker from "../worker.js";

const issuer = "https://example.cloudflareaccess.com";
const audience =
  "0000000000000000000000000000000000000000000000000000000000000000";
export async function setup() {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const key = await exportJWK(publicKey);
  const sign = (aud = audience, exp = "15m") =>
    new SignJWT({ type: "app", email: "host@example.org" })
      .setProtectedHeader({ alg: "RS256", kid: "local" })
      .setIssuer(issuer)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey);
  const token = await sign();
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), issuer + "/cdn-cgi/access/certs");
    return Response.json({ keys: [{ ...key, kid: "local", alg: "RS256" }] });
  };
  const db = new DatabaseSync(":memory:");
  for (const file of ["0001_rsvps", "0002_rsvp_phone"])
    db.exec(readFileSync("migrations/" + file + ".sql", "utf8"));
  const DB = {
    prepare(sql) {
      const query = db.prepare(sql);
      return {
        all: () => ({ results: query.all() }),
        bind: (...args) => ({ run: () => ({ meta: query.run(...args) }) }),
      };
    },
  };
  const handle = (request, auth = token) => {
    if (auth) request.headers.set("Cf-Access-Jwt-Assertion", auth);
    return worker.fetch(request, { DB });
  };
  return {
    handle,
    sign,
    DB,
    close() {
      db.close();
      globalThis.fetch = fetchOriginal;
    },
  };
}
