// Preview example replies locally without submitting an RSVP or sending mail.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { confirmation, invitationEmail, sealReply } from "./email.js";
import worker from "./worker.js";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    route.fulfill({
      path: join("public", new URL(route.request().url()).pathname),
    }),
  );
  for (const [theme, width, going, lang = "en"] of [
    ["light", 640, "invite"],
    ["dark", 393, "invite", "es"],
    ["no-styles", 320, "invite", "es"],
    ["dark", 393, "invite"],
    ["no-styles", 320, "invite"],
    ["light", 640, "yes"],
    ["dark", 640, "yes"],
    ["light", 393, "no"],
    ["dark", 393, "yes"],
    ["dark", 320, "no"],
    ["outlook", 390, "yes"],
    ["no-images", 320, "yes"],
    ["no-styles", 320, "yes"],
    ["light", 640, "yes", "es"],
    ["dark", 393, "no", "es"],
    ["no-styles", 320, "yes", "es"],
  ]) {
    const inviting = going === "invite";
    const { html, text } = (inviting ? invitationEmail : confirmation)(
      {
        email: "preview@example.org",
        going,
        adults: 2,
        kids: 1,
      },
      "preview",
      lang,
    );
    let message = html;
    const dark = ["dark", "no-images", "outlook"].includes(theme);
    if (theme === "no-styles")
      message = message.replace(/<style>[\s\S]*?<\/style>/g, "");
    if (theme === "no-images") message = message.replace(/<img [^>]+>/g, "");
    if (theme === "outlook")
      message = message.replace("<body ", '<body data-ogsc="" ');
    await page.setViewportSize({ width, height: 480 });
    await page.emulateMedia({
      colorScheme: dark && theme !== "outlook" ? "dark" : "light",
    });
    await page.setContent(message);
    const gifts =
      lang === "es"
        ? "No se necesitan ni se esperan regalos."
        : "No gifts needed or expected.";
    assert.ok(text.includes(gifts));
    assert.ok(await page.getByText(gifts, { exact: true }).isVisible());
    assert.equal(
      await page.locator(".nameplate").innerText(),
      "The EO Express",
    );
    const calendarLinks = page.locator(
      'a[href*="calendar.google.com"],a[href*="eo-express.ics"]',
    );
    assert.equal(await calendarLinks.count(), going === "yes" ? 2 : 0);
    for (const link of await calendarLinks.all()) {
      assert.ok(await link.isVisible());
      assert.ok(text.includes(await link.getAttribute("href")));
    }
    const button = page.getByRole("link", {
      name:
        lang === "es"
          ? inviting
            ? "Ver invitación →"
            : "Cambiar respuesta →"
          : inviting
            ? "View party & RSVP →"
            : "Update RSVP →",
    });
    assert.equal(await button.getAttribute("href"), text.split("\n").at(-1));
    const { height } = await button.boundingBox();
    assert.ok(height >= 48);
    if (lang === "es") assert.ok(height <= 56, "Keep the button on one line");
    assert.equal(
      await button.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(236, 65, 42)",
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    const paper = page.locator("td.ticket-paper").first();
    assert.equal(
      await paper.evaluate((el) => getComputedStyle(el).backgroundColor),
      dark ? "rgb(28, 48, 75)" : "rgb(255, 249, 232)",
    );
    if (theme !== "no-images") {
      const visible = page.locator("img:visible");
      assert.equal(await visible.count(), 1);
      assert.equal(await visible.evaluate((img) => img.naturalWidth), 1080);
      assert.ok(
        (await visible.getAttribute("src")).endsWith(
          dark ? "train-night.png" : "train.png",
        ),
      );
    }
    if (process.env.TICKET_PREVIEWS)
      await page.screenshot({
        fullPage: true,
        path: join(
          process.env.TICKET_PREVIEWS,
          `ticket-${lang}-${going}-${theme}-${width}.png`,
        ),
      });
    console.log(lang, theme, width, going, "passed");
  }
  const guest = { name: "Jo Taylor", email: "jo@example.org" };
  const env = {
    RSVP_LINK_KEY: btoa("x".repeat(32)),
    LIMIT: { limit: async () => ({ success: true }) },
  };
  const invite = invitationEmail(
    guest,
    await sealReply(env.RSVP_LINK_KEY, guest),
  );
  const url = invite.text.split("\n").at(-1);
  const site = await browser.newPage();
  const posts = [];
  await site.route("**/*", async (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (origin !== "https://eo2.lesroy.net") return route.abort();
    if (req.method() === "POST") {
      posts.push(pathname);
      const res = await worker.fetch(
        new Request(req.url(), {
          method: req.method(),
          headers: await req.allHeaders(),
          body: req.postData(),
        }),
        env,
      );
      return route.fulfill({ status: res.status, json: await res.json() });
    }
    return route.fulfill({
      path: join("public", pathname === "/" ? "index.html" : pathname),
    });
  });
  await site.goto(url);
  await site
    .getByText(/Filled in from your invitation/)
    .waitFor({ timeout: 5000 });
  assert.equal(await site.inputValue("[name=email]"), guest.email);
  assert.equal(await site.inputValue("[name=name]"), guest.name);
  assert.equal(await site.inputValue("[name=kids]"), "1");
  assert.equal(await site.evaluate(() => window.scrollY), 0);
  assert.equal(new URL(site.url()).hash, "");
  const rsvp = site.getByRole("link", { name: "RSVP now", exact: true });
  await rsvp.click();
  await site.waitForFunction(() => {
    const form = document.querySelector("form");
    return form.getBoundingClientRect().top < innerHeight / 2;
  });
  assert.equal(new URL(site.url()).hash, "#rsvp");
  await site.fill("[name=phone]", "415-555-0123");
  await site.goto(url);
  await site
    .getByText(/Filled in from your invitation/)
    .waitFor({ timeout: 5000 });
  assert.equal(await site.inputValue("[name=phone]"), "415-555-0123");
  assert.deepEqual(posts, ["/api/rsvp/prefill", "/api/rsvp/prefill"]);
  console.log("Invitation link prefill and local draft preservation passed");
} finally {
  await browser.close();
}
