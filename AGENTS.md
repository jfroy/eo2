# Agent instructions

`README.md` covers development, checks and first-time setup. This file covers publishing to https://eo2.lesroy.net.

## Before publishing

Publish only when the user asks for it. The site is live and guests use it.

1. Run `npm run build`, `npm test`, `node check-scene.mjs` and `node check-rays.mjs`. `check-scene.mjs` needs `npm run dev -- --port 8792` in another terminal. Run `node check-admin.mjs` too if the dashboard changed.
2. Commit and push. `git status` must be clean after the build, since `public/toys.js` is committed, and HEAD must match `origin/main`.

## Publish with Wrangler

This is the normal route. It builds the Worker from the repository and publishes everything together.

1. Run `npx wrangler whoami`. If nobody is signed in, ask the user to run `npx wrangler login`, or `npx wrangler login --device` over SSH, and wait. Don't switch to the connector because of a missing sign-in, and don't ask for an API token.
2. Check that `wrangler.jsonc` exists and has the real database ID. Git ignores this file. Apart from that ID it should match `wrangler.example.jsonc`.
3. Run `npx wrangler deployments list` and note the live version ID for a rollback.
4. If there are new files in `migrations/`, run `npx wrangler d1 migrations apply DB --remote`.
5. Run `npx wrangler deploy --message "$(git log -1 --format='%h %s')"`. The secret `RSVP_LINK_KEY` stays in place.

To roll back, run `npx wrangler rollback <version ID>`.

## Last resort: the Cloudflare connector

Use this only when the user can't sign in to Wrangler and explicitly accepts this route. It is limited and riskier:

- It only publishes changes under `public/`. The connector's `execute` tool can't read local files and the Worker bundle is about 400 KB. `publish.mjs` stops if the Worker, its dependencies, the migrations or `wrangler.example.jsonc` changed since the live version. That includes `public/party.js`, which the emails import.
- It reuses the live Worker code instead of building it from the repository.
- Each step is a manual API call against production. A mistake can drop a binding or the `RSVP_LINK_KEY` secret.
- The upload step in `publish.mjs` has not been used for a real release yet.

Don't work around the `publish.mjs` checks by pasting a bundle into `execute`.

You need the connector's `execute` tool. Its tools might be deferred, so load the schema first. `publish.mjs` prints the code for steps 1 and 3. Pass it to `execute` exactly as printed.

1. **Open an upload session.** Run `node publish.mjs session` and execute the code it prints. This changes nothing on the site. The result has the live version ID, its commit, the files Cloudflare still needs and an upload token.

2. **Upload the files.** Save that result as JSON in a private temporary file outside the repository, then run

   ```sh
   node publish.mjs upload < result.json
   ```

   Nothing is public yet. Wrangler deploys record the commit only in the version's message, so the script asks for it. Find the commit the live version was built from and add `--from <commit>`. Compare the live files with that commit before trusting it. If you can't identify it, use Wrangler.

3. **Create the version.** Execute the code that step 2 printed. It reuses the live Worker code, inherits every binding and still sends no traffic to the new version. Check the result before going on:
   - `before` and `after` list the same bindings: `DB`, `EMAIL`, `LIMIT` and `RSVP_LINK_KEY`. Losing `RSVP_LINK_KEY` breaks the links in emails that guests already have.
   - `runtime.assets.raw_headers` matches `public/_headers`.

   Keep `previous`, which is the rollback version, and `next`.

4. **Deploy it.** Execute this with both IDs filled in.

   ```js
   async () => {
     const previous = "<previous>";
     const next = "<next>";
     const base = `/accounts/${accountId}/workers/scripts/theodore-birthday`;
     const read = async () =>
       (
         await cloudflare.request({
           method: "GET",
           path: base + "/deployments",
         })
       ).result.deployments[0].versions;
     const live = await read();
     if (live.length !== 1 || live[0].version_id !== previous)
       throw new Error("Live version changed: " + JSON.stringify(live));
     await cloudflare.request({
       method: "POST",
       path: base + "/deployments",
       body: {
         strategy: "percentage",
         versions: [{ version_id: next, percentage: 100 }],
       },
     });
     return read();
   };
   ```

5. **Delete the temporary file.** The tokens expire after an hour.

If a step says the live version changed, someone else published. Stop and tell the user. If a token expired, start again from step 1.

Cron, the queue consumer and the domain belong to the Worker, not to a version, so this route leaves them alone. Never use `PUT /workers/scripts/theodore-birthday`. It goes live at once and drops any binding you leave out.

## After publishing

1. Wait about ten seconds and run `node publish.mjs verify`. It compares every file with the live site and checks the headers and API routes. Retry once after a minute if it fails, because a deployment takes time to reach every location.
2. Run `SITE=https://eo2.lesroy.net node check-rays.mjs` and `SITE=https://eo2.lesroy.net node check-debug.mjs`.
3. Don't submit an RSVP, send an invitation or request a passkey link on the live site.
4. Tell the user the published commit, the new version ID, the rollback version ID and anything you didn't check.

If the site is broken, roll back with `npx wrangler rollback <version ID>`, or without Wrangler by running the connector code from step 4 with the two IDs swapped. Then tell the user. A rollback restores code and files, but not D1 data.
