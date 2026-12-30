// Helper for publishing through the Cloudflare connector. See AGENTS.md.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "esbuild";

const root = fileURLToPath(new URL(".", import.meta.url));
const assets = join(root, "public");
const site = process.env.SITE || "https://eo2.lesroy.net";
const script = "theodore-birthday";
const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const files = readdirSync(assets, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((file) => relative(assets, file) !== "_headers")
  .sort()
  .map((file) => {
    const type = types[extname(file)];
    if (!type) fail(`Add a content type for ${file} to publish.mjs.`);
    const bytes = readFileSync(file);
    const hash = createHash("sha256")
      .update(bytes.toString("base64") + extname(file).slice(1))
      .digest("hex")
      .slice(0, 32);
    return { path: "/" + relative(assets, file), type, bytes, hash };
  });

function requireRelease() {
  if (git("status", "--porcelain")) fail("Commit or remove local changes.");
  git("fetch", "--quiet", "origin", "main");
  if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main"))
    fail("HEAD must match origin/main. Push or pull first.");
}

// Everything that would need a new Worker bundle or new settings.
async function requireSameWorker(from) {
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: ["worker.js"],
    bundle: true,
    format: "esm",
    metafile: true,
    write: false,
    external: ["node:*", "cloudflare:*"],
    logLevel: "error",
  });
  const inputs = Object.keys(metafile.inputs).filter(
    (file) => !file.includes("node_modules/"),
  );
  const changed = git(
    "diff",
    "--name-only",
    from,
    "HEAD",
    "--",
    ...inputs,
    "package-lock.json",
    "wrangler.example.jsonc",
    "migrations",
  );
  if (changed)
    fail(`Use npx wrangler deploy. The Worker needs these too:\n${changed}`);
}

function session() {
  const manifest = Object.fromEntries(
    files.map(({ path, hash, bytes }) => [path, { hash, size: bytes.length }]),
  );
  console.log(`async () => {
  const base = \`/accounts/\${accountId}/workers/scripts/${script}\`;
  const get = async (path) => (await cloudflare.request({ method: "GET", path: base + path })).result;
  const live = (await get("/deployments")).deployments[0].versions;
  const latest = (await get("/versions")).items[0].id;
  if (live.length !== 1 || live[0].version_id !== latest) throw new Error("Unfinished rollout: " + JSON.stringify({ live, latest }));
  const { annotations } = await get("/versions/" + latest);
  const manifest = ${JSON.stringify(manifest)};
  const { result } = await cloudflare.request({ method: "POST", path: base + "/assets-upload-session", body: { manifest } });
  return { accountId, live: latest, commit: annotations?.["workers/commit_sha"], buckets: result.buckets, jwt: result.jwt };
}`);
}

async function upload(from) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const commit = from || input.commit;
  if (!commit)
    fail(
      "The live version names no commit. Pass the deployed one with --from.",
    );
  await requireSameWorker(commit);
  const byHash = new Map(files.map((file) => [file.hash, file]));
  // With nothing to upload, the session token already completes the manifest.
  let jwt = input.buckets.length ? undefined : input.jwt;
  for (const bucket of input.buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const file = byHash.get(hash);
      if (!file) fail("The files changed since the session. Start again.");
      const body = new Blob([file.bytes.toString("base64")], {
        type: file.type,
      });
      form.append(hash, body, hash);
    }
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${input.accountId}/workers/assets/upload?base64=true`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${input.jwt}` },
        body: form,
      },
    );
    const { errors, result } = await response.json();
    if (!response.ok) fail(`${response.status} ${JSON.stringify(errors)}`);
    jwt = result?.jwt || jwt;
  }
  if (!jwt) fail("Cloudflare returned no completion token. Start again.");
  const metadata = {
    main_module: "worker.js",
    assets: {
      jwt,
      config: {
        html_handling: "auto-trailing-slash",
        not_found_handling: "none",
        _headers: readFileSync(join(assets, "_headers"), "utf8"),
      },
    },
    annotations: {
      "workers/message": git("log", "-1", "--format=%s"),
      "workers/commit_sha": git("rev-parse", "HEAD"),
    },
  };
  console.log(`async () => {
  const base = \`/accounts/\${accountId}/workers/scripts/${script}\`;
  const get = async (path) => (await cloudflare.request({ method: "GET", path: base + path })).result;
  const live = (await get("/deployments")).deployments[0].versions;
  if (live.length !== 1 || live[0].version_id !== ${JSON.stringify(input.live)}) throw new Error("Live version changed: " + JSON.stringify(live));
  const { resources } = await get("/versions/" + live[0].version_id);
  const raw = await cloudflare.request({ method: "GET", path: base + "/content/v2" });
  const boundary = raw.slice(0, raw.indexOf("\\r\\n"));
  const parts = raw.split(boundary).slice(1, -1);
  if (parts.length !== 1 || !parts[0].includes('name="worker.js"')) throw new Error("Expected only worker.js, found " + parts.length + " parts");
  const code = parts[0].slice(parts[0].indexOf("\\r\\n\\r\\n") + 4, -2);
  const metadata = ${JSON.stringify(metadata)};
  metadata.compatibility_date = resources.script_runtime.compatibility_date;
  metadata.compatibility_flags = resources.script_runtime.compatibility_flags ?? [];
  metadata.bindings = resources.bindings.map(({ name }) => ({ type: "inherit", name }));
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([code], { type: "application/javascript+module" }), "worker.js");
  const { result } = await cloudflare.request({ method: "POST", path: base + "/versions", query: { bindings_inherit: "strict" }, body: form });
  return { previous: live[0].version_id, next: result.id, codeLength: code.length, before: resources.bindings, after: result.resources.bindings, runtime: result.resources.script_runtime };
}`);
}

async function verify() {
  let bad = 0;
  for (const { path, bytes } of files) {
    const response = await fetch(site + path.replace(/index\.html$/, ""));
    const body = Buffer.from(await response.arrayBuffer());
    const headers = response.headers;
    const problems = [
      !response.ok && `status ${response.status}`,
      !body.equals(bytes) && "different bytes",
      headers.get("x-robots-tag") !== "noindex" && "no noindex",
      path.startsWith("/admin/") &&
        headers.get("cache-control") !== "private, no-store" &&
        "cacheable",
    ].filter(Boolean);
    if (problems.length) {
      bad++;
      console.log(path, problems.join(", "));
    }
  }
  for (const [path, status] of [
    ["/api/rsvp", 405],
    ["/admin/api/guests", 401],
    ["/_headers", 404],
  ]) {
    const response = await fetch(site + path);
    if (response.status !== status) {
      bad++;
      console.log(path, `status ${response.status}, expected ${status}`);
    }
  }
  if (bad) fail(`${bad} problems on ${site}`);
  console.log(`${files.length} files and 3 routes match on ${site}`);
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { from: { type: "string" } },
});
if (positionals[0] === "session") {
  requireRelease();
  session();
} else if (positionals[0] === "upload") {
  requireRelease();
  await upload(values.from);
} else if (positionals[0] === "verify") await verify();
else fail("Usage: node publish.mjs session | upload [--from commit] | verify");
