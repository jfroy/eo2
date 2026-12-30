import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setup } from "./admin/fixture.js";
const origin = "https://eo2.lesroy.net";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
const { handle, close, mail, DB } = await setup();
let finish;
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 960 },
  });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (
      url.pathname.startsWith("/admin/api/") ||
      url.pathname.startsWith("/api/")
    ) {
      if (url.pathname.endsWith("/finish")) finish = req.postData();
      const response = await handle(
        new Request(req.url(), {
          method: req.method(),
          headers: await req.allHeaders(),
          body: req.postData(),
        }),
      );
      return route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    }
    return route.fulfill({
      path: join(
        "public",
        url.pathname === "/"
          ? "/index.html"
          : url.pathname === "/admin"
            ? "/admin/index.html"
            : url.pathname,
      ),
    });
  });
  const snap = async (name) => {
    if (process.env.ADMIN_PREVIEWS)
      await page.screenshot({
        path: join(process.env.ADMIN_PREVIEWS, name + ".png"),
      });
  };
  const click = (s) => page.locator(s).click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const authenticator = async () =>
    cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
  const first = await authenticator();
  await page.goto(origin + "/admin");
  await page.locator("#signin:enabled").waitFor();
  await snap("login");
  await click("#sign summary");
  await page.fill("#setup input", "parents@lesroy.net");
  await click("#setup button");
  await page.getByText(/check the parents/).waitFor();
  const link = mail[0].text.split("\n")[2];
  const enroll = async (url, label) => {
    await page.goto(url);
    await page.fill("#enroll input", label);
    await click("#enroll button");
    await page.getByText("No replies yet").waitFor();
  };
  await enroll(link, "Parent test");
  const cookie = (await page.context().cookies()).find(
    (c) => c.name === "__Host-eo",
  );
  assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === "Strict");
  const replay = async () =>
    handle(
      new Request(origin + "/admin/api/auth/finish", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: finish,
      }),
    );
  assert.equal((await replay()).status, 400);
  assert.equal(DB.prepare("SELECT COUNT(*) n FROM host_links").first().n, 0);
  await click("#logout");
  await page.locator("#signin:enabled").waitFor();
  await click("#signin");
  await page.getByText("No replies yet").waitFor();
  assert.equal((await replay()).status, 400);
  await click("#access");
  await click("#invite");
  await page.locator("#url").waitFor();
  const invitation = await page.inputValue("#url");
  assert.match(invitation, /#setup=./);
  await click("#sharing [data-close]");
  await click("#logout");
  await page.locator("#signin:enabled").waitFor();
  const saved = await cdp.send("WebAuthn.getCredentials", first);
  await cdp.send("WebAuthn.removeVirtualAuthenticator", first);
  const second = await authenticator();
  await enroll(invitation, "Helper");
  await click("#access");
  assert.ok(await page.isHidden("#parent"));
  await click("#signout");
  await page.locator("#signin:enabled").waitFor();
  await cdp.send("WebAuthn.removeVirtualAuthenticator", second);
  const restored = await authenticator();
  await cdp.send("WebAuthn.addCredential", {
    ...restored,
    credential: saved.credentials[0],
  });
  await click("#signin");
  await page.getByText("No replies yet").waitFor();
  await click("#access");
  page.once("dialog", (d) => d.accept());
  await click("#keys button");
  await page.locator("#keys button").waitFor({ state: "detached" });
  await click("#sharing [data-close]");
  assert.equal(DB.prepare("SELECT COUNT(*) n FROM host_keys").first().n, 1);
  console.log(
    "Passkey registration, replay prevention, sign-in, logout, invitations and revocation passed",
  );
  await page.getByText("No replies yet").waitFor();
  await snap("empty");
  await click("#add");
  await page.fill("#reply [name=name]", "Maya Chen");
  await page.fill("#reply [name=email]", "maya@example.org");
  await page.fill("#reply [name=phone]", "(415) 555-0104");
  await click("#reply .primary");
  await page.getByText("RSVP added.").waitFor();
  assert.equal(await page.textContent("#total"), "2");
  await click("#import");
  const select = (text) =>
    page.setInputFiles("#file", {
      name: "sample.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(text),
    });
  await select("bad,columns");
  await page.locator("#csv .error:not(:empty)").waitFor();
  assert.ok(await page.isDisabled("#apply"));
  await select(
    "name,email,going,adults,kids\nMaya Chen,maya@example.org,yes,2,2\nAri Rivera,ari@example.org,no,0,0\nSam Lee,sam@example.org,yes,1,1\nOlivia Baker,olivia@example.org,yes,2,1",
  );
  await page.getByText(/3 new · 1 updated/).waitFor();
  await snap("preview");
  await click("#apply");
  await page.getByText("Imported 4 replies.").waitFor();
  assert.equal(await page.textContent("#total"), "9");
  assert.equal(await page.textContent("#declined"), "1");
  await click("#refresh");
  await page.locator("#refresh:enabled").waitFor();
  for (const width of [1280, 870, 768, 393, 320]) {
    await page.setViewportSize({ width, height: width < 600 ? 852 : 960 });
    await page.emulateMedia({
      colorScheme: [768, 393].includes(width) ? "dark" : "light",
    });
    await snap(String(width));
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    assert.ok(
      await page.evaluate(() =>
        [...document.querySelectorAll(".bar,.filters,tr")].every(
          (e) => e.scrollWidth <= e.clientWidth + 1,
        ),
      ),
    );
  }
  await click("[data-status=no]");
  assert.equal(await page.locator("tbody tr").count(), 1);
  await click(".edit");
  await page.selectOption("#reply select", "yes");
  await snap("edit");
  await click("#reply .primary");
  await page.getByText("RSVP updated.").waitFor();
  assert.equal(await page.textContent("#total"), "11");
  await click("[data-status=all]");
  await page.fill("#query", "maya");
  assert.equal(await page.locator("tbody tr").count(), 1);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click("#responses .actions a"),
  ]);
  assert.equal(download.suggestedFilename(), "eo-rsvps.csv");
  const csv = await readFile(await download.path(), "utf8");
  assert.match(csv, /maya@example.org/);
  assert.match(csv, /ari@example.org/);
  await click(".edit");
  await click("#remove");
  await click("#confirm");
  await page.getByText("RSVP deleted.").waitFor();
  assert.equal(await page.textContent("#total"), "7");
  await click("#access");
  await page.locator("#identity").waitFor();
  await click("#sharing [data-close]");
  await click("#show-invites");
  const beforeTests = mail.length;
  await click("#invite-test");
  await page.selectOption("#test-language", "es");
  await click("#test-form .primary");
  await page.getByText(/Test email submitted/).waitFor();
  assert.deepEqual(mail.at(-1).to, ["parents@lesroy.net"]);
  assert.match(mail.at(-1).text, /¡Te invitamos!/);
  await click("#invite-test");
  await page.selectOption("#test-form [name=channel]", "phone");
  await page.fill("#test-form [name=phone]", "4155550124");
  await click("#test-form .primary");
  await page.getByText("Test text", { exact: true }).waitFor();
  assert.ok(await page.isHidden("#mark-text"));
  assert.match(
    await page.textContent("#text-body"),
    /¡Todos a bordo![^]*lang=es$/,
  );
  assert.match(
    await page.getAttribute("#messages-link", "href"),
    /^sms:\+14155550124/,
  );
  assert.equal(mail.length, beforeTests + 1);
  await click("#text-editor [data-close]");
  await click("#invite-add");
  await page.selectOption("#channel", "phone");
  await page.fill("#add-invite [name=phone]", "(415) 555-0123");
  await page.fill("#add-invite [name=name]", "Ana");
  await click("#add-invite .primary");
  await page.getByText("Text draft saved.").waitFor();
  await click("#edit-template");
  const body = "All aboard! EO turns 2 & you're invited 🚂";
  await page.fill("#template-form textarea", body);
  await click("#template-form .primary");
  await page.getByText("Shared text message saved.").waitFor();
  await page.setViewportSize({ width: 320, height: 760 });
  await click("#text-list .correct-address");
  const message = await page.textContent("#text-body");
  const textLink = message.split("\n").at(-1);
  assert.equal(message, body + "\n" + textLink);
  assert.match(
    textLink,
    /^https:\/\/eo2\.lesroy\.net\/\?lang=en#invite=t_[a-f0-9]{32}$/,
  );
  const whatsapp = new URL(await page.getAttribute("#whatsapp-link", "href"));
  assert.equal(
    whatsapp.origin + whatsapp.pathname,
    "https://wa.me/14155550123",
  );
  assert.equal(whatsapp.searchParams.get("text"), message);
  assert.equal(
    await page.getAttribute("#messages-link", "href"),
    "sms:+14155550123?body=" + encodeURIComponent(message),
  );
  assert.ok(
    await page
      .locator("#text-editor")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.selectOption("#text-language", "es");
  const spanish = await page.textContent("#text-body");
  assert.ok(spanish.endsWith(textLink.replace("lang=en", "lang=es")));
  assert.equal(
    new URL(await page.getAttribute("#whatsapp-link", "href")).searchParams.get(
      "text",
    ),
    spanish,
  );
  await snap("personal-text");
  await click("#text-editor [data-close]");
  await page.getByText("Unsent", { exact: true }).waitFor();
  await page.evaluate(() =>
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone)",
    }),
  );
  await click("#text-list .correct-address");
  assert.equal(
    await page.getAttribute("#messages-link", "href"),
    "sms:+14155550123&body=" + encodeURIComponent(message),
  );
  await page.context().grantPermissions(["clipboard-write", "clipboard-read"]);
  await click("#copy-text");
  await page.getByText("Message copied.").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    message,
  );
  await click("#mark-text");
  await page.getByText("Text marked as sent.").waitFor();
  await click("#invite-refresh");
  await page.getByText("Undo sent").waitFor();
  await click("#text-list .correct-address");
  await page.getByText("Text marked as unsent.").waitFor();
  await page.goto(textLink);
  await page.getByText(/Check your details and use your email/).waitFor();
  assert.equal(await page.inputValue("form [name=phone]"), "+14155550123");
  assert.equal(await page.inputValue("form [name=name]"), "Ana");
  assert.equal(await page.inputValue("form [name=email]"), "");
  assert.equal(
    await page
      .locator("form [name=email]")
      .evaluate((el) => el.validity.valueMissing),
    true,
  );
  assert.equal(new URL(page.url()).hash, "");
  await page.goto(origin + "/admin");
  await click("#show-invites");
  page.once("dialog", (d) => d.accept());
  await click("#text-list .remove-invite");
  await page.getByText("Text invitation removed.").waitFor();
  console.log(
    "Personal text template, links, prefill, tracking and undo passed",
  );

  await click("#invite-add");
  await page.fill("#add-invite [name=email]", "alex@example.org");
  await click("#add-invite .primary");
  await page.getByText("Draft saved. No email sent.").waitFor();
  await click("#invite-import");
  const uploadGuests = (text) =>
    page.setInputFiles("#invite-file", {
      name: "guests.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(text),
    });
  await uploadGuests("email\nbad");
  await page.locator("#invite-csv .error:not(:empty)").waitFor();
  assert.equal(await page.isDisabled("#invite-apply"), true);
  await uploadGuests(
    "name,email\nMaya Chen,maya@example.org\nAri,ari@example.org\nAlex,ALEX@example.org\nJo Taylor,jo@example.org",
  );
  await page.getByText("2 new · 2 skipped").waitFor();
  await click("#invite-apply");
  await page.getByText("2 added to drafts. No emails sent.").waitFor();
  assert.equal(await page.textContent("#total"), "7");
  await click("#select-all");
  for (const width of [320, 393, 1280]) {
    await page.setViewportSize({ width, height: width === 1280 ? 960 : 852 });
    await page.emulateMedia({ colorScheme: width === 393 ? "dark" : "light" });
    await page.evaluate(() => window.scrollTo(0, 0));
    await snap("invitations-" + width);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await click("#review-send");
  await click("#send-review summary");
  const ticket = page.frameLocator("#send-review iframe");
  await ticket.getByText("You’re invited!").waitFor();
  await ticket.locator(".day-train").evaluate((el) => el.decode());
  await page.selectOption("#send-language", "es");
  await ticket.getByText("¡Te invitamos!").waitFor();
  await snap("send-review");
  await click("#send-confirm");
  await page.getByText(/3 invitations queued/).waitFor();
  assert.equal(await page.locator('[data-state="queued"]').count(), 3);
  assert.equal(
    await page
      .locator("#invite-list")
      .getByText("Español", { exact: true })
      .count(),
    3,
  );
  assert.equal(await page.isDisabled("#review-send"), true);
  page.once("dialog", (d) => d.accept());
  await click("#stop-queue");
  await page.getByText("3 returned to drafts.").waitFor();
  await DB.prepare(
    `UPDATE invitations SET state='sent',sent_at=unixepoch(),
    delivery_status=CASE email WHEN 'alex@example.org' THEN 'failed'
    WHEN 'jo@example.org' THEN 'delivered' END`,
  ).run();
  await click("#invite-refresh");
  await page.getByText("Failed to deliver", { exact: true }).waitFor();
  await page.getByText("Delivered", { exact: true }).waitFor();
  await page.getByText("Awaiting delivery", { exact: true }).waitFor();
  assert.match(await page.textContent("#failed-mail"), /1 invitation failed/);
  for (const width of [1280, 393, 320]) {
    await page.setViewportSize({ width, height: 940 });
    await page.emulateMedia({ colorScheme: width === 393 ? "dark" : "light" });
    await page.evaluate(() => window.scrollTo(0, 0));
    await snap("delivery-" + width);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await click(".correct-address");
  assert.equal(
    await page.inputValue("#add-invite [name=email]"),
    "alex@example.org",
  );
  await page.fill("#add-invite [name=email]", "jo@example.org");
  await click("#add-invite .primary");
  await page.locator("#add-invite .error:not(:empty)").waitFor();
  await page.fill("#add-invite [name=email]", "corrected@example.org");
  await click("#add-invite .primary");
  await page.getByText("Draft saved. No email sent.").waitFor();
  assert.equal(
    await page.locator('#invite-list [data-state="failed"]').count(),
    0,
  );
  assert.equal(await page.textContent("#invite-count"), "3");
  assert.equal(await page.isHidden("#failed-mail"), true);
  await page.getByText("corrected@example.org", { exact: true }).waitFor();
  assert.equal(
    await page.locator('#invite-list [data-state="draft"]').count(),
    1,
  );
  await DB.prepare(
    "UPDATE invitations SET delivery_status='failed' WHERE state='sent' AND delivery_status IS NULL",
  ).run();
  await click("#invite-refresh");
  await page.locator(".failure-actions .remove-invite").waitFor();
  page.once("dialog", (d) => d.dismiss());
  await click(".failure-actions .remove-invite");
  assert.equal(await page.textContent("#invite-count"), "3");
  page.once("dialog", (d) => d.accept());
  await click(".failure-actions .remove-invite");
  await page.getByText("Failed invitation removed.").waitFor();
  assert.equal(await page.textContent("#invite-count"), "2");
  assert.equal(await page.isHidden("#failed-mail"), true);
  assert.equal(
    await page.locator('#invite-list [data-state="delivered"]').count(),
    1,
  );
  console.log(
    "Duplicate correction, failed invitation replacement, cancellation and removal passed",
  );
  await page.setViewportSize({ width: 1280, height: 960 });
  await click("#show-rsvps");
  await page.locator("#refresh:enabled").waitFor();
  console.log(
    "Invitation drafts, CSV review, dashboard, email preview, queue and cancel passed",
  );
  DB.prepare("UPDATE host_sessions SET expires=0").run();
  await click("#refresh");
  await page.locator("#signin:enabled").waitFor();
  assert.equal(await page.locator("tbody tr").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Admin CRUD, totals, filters, CSV review and export, sharing and responsive layouts passed",
  );
} finally {
  await browser.close();
  close();
}
