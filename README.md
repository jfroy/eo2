# The EO Express

An animated birthday invitation with a toy railway, fire trucks and a school bus. A Cloudflare Worker handles RSVPs, email invitations and a passkey-protected guest list. The WebGL scene supports both raster and hybrid ray-traced rendering.

## Local development

Use Node 22.22+ and npm. From a fresh clone, run

```sh
npm ci
cp -n wrangler.example.jsonc wrangler.jsonc
npm run setup
npm run dev
```

Local D1 persists under .wrangler. Cloudflare Email Sending is simulated locally.
Keep deployment settings in the ignored `wrangler.jsonc` file and local secrets in `.dev.vars`. Keep guest exports and database backups out of Git.

- `npm test` uses SQLite and a simulated email transport.
- `npm run dev -- --port 8792` and then `node check.mjs` in a second terminal checks local Chromium at four widths, writes screenshots under /tmp and submits a sample yes and no.

## Guest languages

The invitation uses the first English or Spanish entry in the browser’s language preferences, including regional variants. It defaults to English. Open `/?lang=es` or `/?lang=en` to preview a language. Remove the parameter to return to automatic selection. Both languages share one saved draft.

The RSVP form, validation messages and confirmation ticket use the selected language. Spanish ticket links reopen the form in Spanish. The host dashboard is in English. Parents can choose English or Spanish for each email batch or personal text. The invitation link opens the site in that language.

Run `node check-language.mjs` to check language selection, screen sizes and the RSVP flow in Chromium with a local database and simulated email. Set `LANG_PREVIEWS` to a directory to save screenshots.

## Launch

1. Guest hours on March 20 are 10 AM to 1 PM in San Francisco. The first hour of the permit is for setup. Edit `public/party.js` to update the site and future emails.
2. For CLI deployments run `npx wrangler login`. For a new deployment, create your own D1 database and replace the placeholder database ID in `wrangler.jsonc`. Update the domain, sender, host address and queue configuration throughout the project for your environment before deploying.
3. Run `npx wrangler d1 migrations apply DB --remote`.
4. Cloudflare Email Sending is configured for parents@lesroy.net. Keep the sender binding in sync with email.js.
5. Production uses the Worker secret `RSVP_LINK_KEY` for email links. Preserve it on redeploy. For a new environment only, generate a new 32-byte key with `openssl rand -base64 32 | npx wrangler secret put RSVP_LINK_KEY`. For local email links use a separate base64-encoded 32-byte key in `.dev.vars`. Without a key the email uses the ordinary form link.
6. Run `npx wrangler deploy` for eo2.lesroy.net. Test a yes and a decline with your own address and check the inbox before sharing.

Always publish with Wrangler. A coding agent can also publish through the Cloudflare connector, but that route is limited and riskier, so keep it for emergencies when nobody can sign in to Wrangler:

- It can only publish changes to files under `public/`. It can't publish changes to the Worker, email, migrations, settings or `public/party.js`.
- It replaces Wrangler's single command with several manual API calls against production. A mistake there can drop a binding or the `RSVP_LINK_KEY` secret.
- It reuses whatever Worker code is live instead of building it from this repository.

[AGENTS.md](AGENTS.md) has the steps for both routes.

## Host dashboard

Open [the guest list](https://eo2.lesroy.net/admin) and choose **Set up or replace a passkey**. Enter `parents@lesroy.net` and open the private email link on the device where you want to save the passkey. Each parent requests a separate link. A link works once for 15 minutes. The same process lets you recover access. Once signed in, revoke any lost passkey under **Host access**. Creating another passkey leaves the others active.

Parents can create a one-use host invitation under **Host access** and share it privately. Whoever redeems it within 24 hours can manage and export all RSVPs. Only parents can create or revoke invitations and passkeys. Revoking a key ends its sessions. Signing out ends the current 12-hour session. Dashboard edits and imports don't email guests.

Apply `migrations/0003_host_passkeys.sql` before deploying. Passkeys are scoped to `eo2.lesroy.net`. The dashboard uses WebAuthn and D1 directly with no Cloudflare Access app. Keep control of the shared mailbox and its forwarding destinations. D1 stores public keys and digests of private links and session cookies. Private keys stay with the users’ passkey providers.

CSV imports accept up to 500 replies and 256 KB per file. Use the template or an export with columns `name,email,going,adults,kids` and optional `phone,updated_at`. Use yes or no for going. Email matches an existing reply, a blank phone clears it, omitting the phone column keeps it, and updated_at is ignored. Check the preview before applying. Rows absent from the CSV remain untouched. Exports include all replies and private contact information.

Run `node check-admin.mjs` to test mobile and desktop in Chromium with virtual authenticators, simulated email delivery, fictional guests and an in-memory database. Playwright intercepts the production origin locally for this test. Local Wrangler serves the dashboard shell, but the sign-in API accepts only the production origin.

## Birthday invitations

Under **Invitations**, choose **Add guest** and select email or personal text. Names are optional. CSV imports accept up to 100 recipients and 64 KB. Use `email,phone,name` with exactly one destination per row, or omit unused columns. A plain list of email addresses also works. Use a 10-digit US number or include + and the country code. The preview skips duplicate destinations and email addresses with existing replies. Text invitations are tracked separately from email addresses and RSVP totals.

### Personal texts

Use **Invitations → Test** with a parent passkey to check either language. Test emails go only to parents@lesroy.net. For a test text, enter your number and send the draft in Messages or WhatsApp. Test links open the party page without guest details. Tests leave the guest list and email queue unchanged.

Parents can use **Edit message** to set the shared wording separately for each language. **Open text** appends that guest’s private link automatically. Choose Messages or WhatsApp, review the draft in the app and send it yourself. Use **Copy text** if the device opens an empty message. Choosing WhatsApp passes the phone number and draft, including the private link, to WhatsApp. There is no SMS provider or server-side texting.

Return to the dashboard and choose **Mark as sent**. Both parents see the timestamp and can undo it. Opening an app leaves the status unchanged. The status records your action and cannot confirm delivery. Removing an unsent draft disables its link.

Anyone with the link can prefill the guest’s name and phone number. Keep it private. The guest supplies an email to submit or update an RSVP and receives confirmation by email. Their email and RSVP are never returned by the text link.

### Email invitations

Only a parent passkey can start delivery. Select drafts, choose **Review & send**, check the addresses and expand **Preview the email** to see the ticket. Confirm to queue one private message per address. The page can then be closed. A parent can return pending messages to drafts. An in-flight email cannot be recalled.

Apply migrations through `0008_invitation_languages.sql` and deploy the Worker with its once-per-minute cron trigger. The Worker checks for a matching RSVP again at dispatch, reserves at most one send every 60 seconds, and limits the sum of queued invitations and attempts in the last 24 hours to 40. Regular RSVP confirmations are separate. The private invitation link prefills name and email. It does not submit a reply.

Before the first deploy, create the `eo2-invitation-delivery` queue. Deploy its consumer from `wrangler.jsonc`. Configure a [Cloudflare Email Sending subscription](https://developers.cloudflare.com/email-service/reference/event-subscriptions/) for `lesroy.net` targeting this queue with `message.delivered`, `message.deferred`, `message.bounced`, `message.failed` and `message.rejected`. The Worker matches sender, recipient and provider message ID before updating an invitation. It ignores unrelated events and stores no SMTP details.

**Awaiting delivery** means Cloudflare accepted the submission. **Retrying** means delivery is delayed. **Delivered** means the receiving mail server accepted it. A later bounce can change that to **Failed to deliver**. Missing results show as **Unconfirmed** after 24 hours. Check Cloudflare Email Sending activity if events are unavailable.

For a failed invitation, **Correct address** replaces the entry on the list with a draft for the new address. A parent still has to review and send it. If the correct address is already listed, use **Remove** on the failed entry. Both actions archive the failed attempt so it still counts toward sending limits and duplicate checks. Neither action changes an RSVP.

**Check send** means an error or an interrupted attempt stopped the queue. Inspect provider activity before resuming. The remaining queued messages return to drafts. The attempted address stays on file and cannot be requeued. Retrying a queue notification never sends mail.

Run `node check-ticket.mjs` to preview light and dark ticket emails and check the invitation link with a local Worker. Use `TICKET_PREVIEWS` to choose a screenshot directory.

## Guest list

Run `npx wrangler d1 execute DB --remote --command "SELECT name,email,phone,going,adults,kids,updated_at FROM rsvps ORDER BY name"` privately. For totals use `SELECT SUM(adults), SUM(kids) FROM rsvps WHERE going='yes'`.

Each submission replaces the previous response for that lowercase email. The optional phone number is stored as text. Submitting a blank phone field clears a previous number. Anyone knowing an address can change its RSVP. The site exposes no lookup by email. IP limits reduce repeated submissions. Failed email delivery does not roll back the RSVP or trigger automatic retries.

The browser remembers one draft, including any phone number, under `eo-rsvp-2027` in local storage. “Clear saved details” resets this browser’s form without changing the registration. New confirmation emails include an AES-GCM encrypted snapshot in the update link fragment. Anyone with the link can restore that reply, even if it has since changed. Guests should use their latest email and keep it private. The page removes the fragment payload and posts it to `/api/rsvp/prefill`, which only decrypts the snapshot. After the party, remove the registrations and retire the link key to invalidate old links.

## RSVP tickets

Run `node check-ticket.mjs` to render sample replies in Chromium without sending email. Set `TICKET_PREVIEWS` to a directory to save the screenshots. These checks simulate dark mode, Outlook selectors, blocked images and stripped styles. Actual mail apps can override colors. Run `node scene/ticket.mjs` to regenerate the moonlit train banner from the toy models.

## Animated railway

Edit the Three.js source in `scene/`. Run `npm run build` to update the self-contained browser module `public/toys.js` before deploying. `build.mjs` leaves out the parts of Three.js that the scene doesn't use, such as WebXR, environment maps and unused shader code. If you start using one of them, or update Three.js, revise the lists at the top of that file. Starting `npm run dev` also builds the scene. The phone layout switches at 660 CSS pixels. The canvas loads a day or night still WebP by default and keeps it when WebGL 2 is unavailable. Reduced-motion starts with the toys paused. The pause control also stops the confetti, clouds, flags, stars, bridge beacons, fog, tower lights, ripples and sailboat.

Animate the page artwork around the canvas with `transform`, `translate` and `opacity` only, on HTML elements or whole `<svg>` elements. The browser then moves it without restyling or repainting the page. One animated `stroke-dasharray` costs more main thread time than the entire 3D scene, and Safari repaints any animated shape inside an SVG.

## Drawing the scene

The camera never moves, and `scene/model.js` takes advantage of that when it merges the town. It leaves out surfaces that face away, except in the shadow map, and draws the nearest parts first so hidden pixels are rejected early. Pass the camera to `bake` and list any part that moves on its own in the call to `freeze` in `scene/town.js`. Everything else keeps its first position.

The small lamps in `scene/lamps.js` are not Three.js lights. Each frame sorts the lit ones into a 32 by 16 grid over the picture, and each pixel only visits the lamps listed in its own cell. The grid needs an orthographic camera. There is room for 16 lit lamps and 12 per cell. The town uses all 16, so raise `maxLamps` before adding another. Up to 31 fit in the grid's five-bit numbers.

The scene draws at most 60 times per second on faster displays, or 75 and 72 on 75 Hz and 144 Hz displays.

The clouds use four rounded 3D shapes rendered in three lighting conditions. CSS blends the rows of `public/clouds.webp` as the sky changes. After editing the shapes or palettes, run `node scene/clouds.mjs` with ImageMagick 7 installed to regenerate the artwork. The moon and its glow share a single transparent image on a separate layer from the stars. Rebuild it with `node scene/moon.mjs`.

Auto follows the system color scheme for page colors. The sky, shadows and lamps follow the sun at Balboa Park, calculated in `public/solar.js` and updated every minute. Light and Dark lock the lighting to solar noon and midnight. Switching modes runs a short solar time lapse unless the scene is paused or reduced motion is enabled. The station clock always uses San Francisco time. The browser saves the selection under `eo-appearance`.

Keep the `color-scheme` meta declaration before the first script. Auto advertises `light dark` from first paint, while `data-theme` and the `dark` class identify the active palette. The `after-dark` class belongs to the scenery. Dark Reader gets its lock only when the page palette is dark. Some extensions, including Night Eye 6.1.1, still recolor the artwork and may require a site exception.

For [Safari Adaptive Dark Mode](https://webkit.org/blog/18541/introducing-adaptive-dark-mode/), compare the actual page visually with the feature enabled and disabled on Safari 27.3 or later. Check a fresh Auto load on a dark system and reload after selecting Light. The sky, pennants and RSVP button should retain their original colors. WebKit hides adaptive color changes from computed style queries.

`npm test` checks the train routes, school bus stops, San Francisco clock across daylight-saving changes and firehouse approach as well as the RSVP handler. `node check-scene.mjs` uses Chromium against the local preview on port 8792. It does not submit any RSVP.

## Automatic ray tracing

Automatic mode submits a raster frame first. A WebGL fence polled once per animation frame lets the page wait for that draw without blocking input. When the driver exposes `KHR_parallel_shader_compile`, the renderer builds the ray hierarchy while the raster programs link and queues the hybrid programs behind them. Other drivers start this work after the first raster frame completes. Each ray pass then draws once, one animation frame apart and out of sight, because drivers finish building a program when it first draws. After that the renderer adds the ray light and starts the adaptive performance trial. Forced ray mode still starts directly in hybrid.

The invitation tries hybrid rendering on WebGL 2 and skips known software GPUs. A generic or hidden GPU name still gets a trial. The site uses visible animation frames to decide whether to keep ray tracing. It reevaluates on each load and stores no device profile.

The ray buffer starts at 480 pixels wide and can grow to 720 or 896 after two fast samples above 45 FPS. Below 28 FPS it steps down, as low as 320 pixels. Two consecutive slow samples at minimum resolution switch the page to raster for the rest of the visit. Each sample covers at least half a second and six frames, ignoring the longest interval. Three consecutive frame intervals of 125 ms or more speed up the fallback. Pauses, resizes, and returning to the page restart timing. Paused hybrid frames use up to 1080 pixels. The hybrid renderer keeps the primary scene at full resolution. Two blur passes, along rows and then columns, smooth the ray light. The rim of a round sign is a one-pixel diagonal in the ray buffer, so where a row or column holds few matching samples the blur also searches a five-pixel square. Bounce light and shade fade out where that still finds too few.

Raster keeps measuring frame intervals after a fallback. On a high-DPI screen, two consecutive samples below 28 FPS reduce each canvas dimension to 80%, then 65%, then 55% of the initial target, with a floor of one device pixel per CSS pixel. The typography, sky and controls keep their original resolution. Pausing shows the full-resolution scene. Resuming or returning from another app retains the lighter animation settings until reload.

Use [ray tracing](https://eo2.lesroy.net/?render=ray) to keep hybrid rendering even at low frame rates, or [raster](https://eo2.lesroy.net/?render=raster) to skip tracing. Only `?render=ray` shows the comparison button. Pause and toggle it to compare the same frame.

This is a hybrid renderer. Three.js draws the primary surfaces and direct shadows. An extra normal and depth pass locates the first surface under each pixel. A WebGL fragment shader then traces one reflection ray and one diffuse ray into the 3D scene. It uses those hits for glossy reflections, ambient occlusion and a single bounce of colour. A bilateral filter reduces grain while preserving the edges of the toys. The signs, steam and transparent overlays use their existing rendering passes.

The ray pass uses the original boxes, ellipsoids and tapered cylinders saved before merging the meshes. It approximates rounded corners and skips tiny details, custom extrusions, flat scenery, transparent surfaces and balloons. A bounding volume hierarchy per moving assembly keeps the rays aligned with the vehicles. Only the assemblies that moved are measured again. A shader error falls back to the regular renderer.

Run `npm run build`, `npm test` and `node check-rays.mjs`. The last command uses local assets and Chromium with software WebGL. Set `CHROMIUM` to override its executable or `SITE` to check an existing deployment. Browser checks cover both renderers, motion, appearance changes, responsive layouts and a simulated shader failure.

## Renderer diagnostics

Open [automatic selection](https://eo2.lesroy.net/?debug=1), [ray tracing](https://eo2.lesroy.net/?render=ray&debug=1) or [raster](https://eo2.lesroy.net/?render=raster&debug=1) with diagnostics. Expand the panel and check **Selection** to see the mode or fallback reason. Remove `debug=1` to turn the overlay off. This flag only applies to the URL, and the page keeps the diagnostic data in memory.

The top-left readout counts scene animation frames over intervals of at least half a second. Expand it to see the mean frame interval, canvas and ray buffer dimensions in pixels, draw calls and triangles across all render passes, and the GPU description exposed by the browser. The interval includes scheduling time and is not an isolated GPU timing. Hybrid means ray tracing is active. Raster means the standard renderer is active. When paused or offscreen, the readout reports that state and resets its timing window.

Watch **Render scale** and **Frame interval** when testing a sustained slowdown. Compare [raster at normal speed](https://eo2.lesroy.net/?render=raster&debug=1) with [raster targeting 30 FPS](https://eo2.lesroy.net/?render=raster&debug=1&fps=30) in the same lighting. The latter lowers the 3D frame budget for that URL only. Motion still follows elapsed time.

Run `node check-debug.mjs` to check local assets in Chromium or set `SITE` to test a deployment.

## Startup benchmarks

Open the [startup test](https://eo2.lesroy.net/?bench=1) on the device to measure. Keep the tab visible, with the scene at the top. For a first visit, use a fresh private browsing session. A new private tab can still share caches with other tabs, and a browser or graphics driver can retain compiled programs. Keep orientation, network, power mode and appearance constant during a comparison.

1. Wait for the timings panel, then select **Test reload**. The first sample stays in tab storage across that reload.
2. Select **Copy results**. Include the device model, browser and OS version with the copied table. The page does not upload timings or include the URL, invitation token or form contents.
3. For a control, repeat with [raster only](https://eo2.lesroy.net/?bench=1&render=raster) or [direct hybrid](https://eo2.lesroy.net/?bench=1&render=ray). For comparable first visits, use separate fresh sessions.

The raster pass shares a single lighting program between solid paint, windows and individual lamps. Vertex colors default to white on parts that only use a uniform color. Hybrid rendering uses the same program with ray light switched on. Devices that never trace rays get it without the ray code. One vertex attribute holds the finish of every surface: metal highlights, matte paint without reflections, and the power of the light behind a window. The normal, tracing and filtering programs are also prepared before switching. Every raster program except the one for the balloons, including shadows, starts linking when the scene module runs, before the font arrives and the town is built.

Times are milliseconds from navigation. Δ rows measure durations. First 3D frame and First hybrid sample GPU command completion at the next animation callback. This can include scheduling delays and precedes or follows the actual screen update. The first draw can include shader compilation, linking, buffer uploads and rendering. Early shader start measures how long before the models were ready the first program was queued. Queued programs counts all programs prepared before drawing. Async link measures the remaining wait after queueing. First draw includes buffer uploads and any additional shader work needed to submit the first frame. In automatic mode, Hybrid prep includes the rest of the raster startup and Hybrid link. Hybrid warm-up covers the hidden first draws. Wait after raster measures the time from the first frame until the renderer switches. Add Wait after raster, Hybrid draw and Hybrid GPU wait to account for the gap between the first raster and hybrid frames, allowing for rounding. A dash means unavailable or skipped. Renderer describes the state at sampling time. Use `?debug=1` for sustained frame rate and later automatic fallback.

Run `MODES=trial RUNS=5 node bench.mjs` for five fresh desktop Chrome processes and one reload per process against production. The trial hides the GPU name so headless software graphics can exercise the automatic upgrade. The reported GPU is the actual one. Use `MODES=auto,raster,ray` to test normal selection and both explicit modes. Set `SITE='https://eo2.lesroy.net/?bench=1'` to wait for hybrid timing as well. Set `CHROMIUM` for a different executable. The harness prints individual samples and medians. It never submits an RSVP.

The HTML preloads the scene module, its page dependencies and the sign font. Only the poster for the current sky and viewport should load. On deployment verify that public scripts revalidate with ETags, images and fonts use the lifetimes in `public/_headers`, and admin responses remain private and uncached.

## License

The original project is available under the [MIT License](LICENSE). Bundled third-party components retain their own notices for [Three.js](public/three-license.txt), [Lilita One](public/lilita-license.txt) and [Nunito](public/nunito-license.txt).
