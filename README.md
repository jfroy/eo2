# Theodore turns two

Use Node 22.22+ and npm. Run `npm ci`, `npm run setup`, then `npm run dev`.
Local D1 persists under .wrangler. Cloudflare Email Sending is simulated locally.

- `npm test` uses SQLite and a simulated email transport.
- `npm run dev -- --port 8792` and then `node check.mjs` in a second terminal checks local Chromium at four widths, writes screenshots under /tmp and submits a sample yes and no.

## Launch

1. The invitation uses the full March 20 reservation window. Adjust public/party.js if guest hours differ.
2. For CLI deployments run `npx wrangler login` with access to lesroy.net. The production database is already configured.
3. Run `npx wrangler d1 migrations apply DB --remote`.
4. Cloudflare Email Sending is configured for theodore@party.lesroy.net. Keep the sender binding in sync with worker.js.
5. Production uses the Worker secret `RSVP_LINK_KEY` for email links. Preserve it on redeploy. For a new environment only, generate a new 32-byte key with `openssl rand -base64 32 | npx wrangler secret put RSVP_LINK_KEY`. For local email links use a separate base64-encoded 32-byte key in `.dev.vars`. Without a key the email uses the ordinary form link.
6. Run `npx wrangler deploy` for theodore.lesroy.net. Test a yes and a decline with your own address and check the inbox before sharing.

## Guest list

Run `npx wrangler d1 execute DB --remote --command "SELECT name,email,phone,going,adults,kids,updated_at FROM rsvps ORDER BY name"` privately. For totals use `SELECT SUM(adults), SUM(kids) FROM rsvps WHERE going='yes'`.

Each submission replaces the previous response for that lowercase email. The optional phone number is stored as text. Submitting a blank phone field clears a previous number. Anyone knowing an address can change its RSVP. The site exposes no lookup by email. IP limits reduce repeated submissions. Failed email delivery does not roll back the RSVP or trigger automatic retries.

The browser remembers one draft, including any phone number, under `eo-rsvp-2027` in local storage. “Clear saved details” resets this browser’s form without changing the registration. New confirmation emails include an AES-GCM encrypted snapshot in the update link fragment. Anyone with the link can restore that reply, even if it has since changed. Guests should use their latest email and keep it private. The page removes the fragment payload and posts it to `/api/rsvp/prefill`, which only decrypts the snapshot. After the party, remove the registrations and retire the link key to invalidate old links.

## Animated railway

Edit the Three.js source in `scene/`. Run `npm run build` to update the self-contained browser module `public/toys.js` before deploying. Starting `npm run dev` also builds the scene. The phone layout switches at 660 CSS pixels. The canvas loads a day or night still WebP by default and keeps it when WebGL 2 is unavailable. Reduced-motion starts with the toys paused. The pause control also stops the confetti, clouds, flags, stars, bridge beacons, fog, tower lights, ripples and sailboat.

Auto follows the system color scheme for page colors. The sky, shadows and lamps follow the sun at Balboa Park, calculated in `public/solar.js` and updated every minute. Light and Dark lock the lighting to solar noon and midnight. Switching modes runs a short solar time lapse unless the scene is paused or reduced motion is enabled. The station clock always uses San Francisco time. The browser saves the selection under `eo-appearance`.

`npm test` checks the train routes, school bus stops, San Francisco clock across daylight-saving changes and firehouse approach as well as the RSVP handler. `node check-scene.mjs` uses Chromium against the local preview on port 8792. It does not submit any RSVP.
