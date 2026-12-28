// Preview example replies locally without submitting an RSVP or sending mail.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { confirmation } from "./worker.js";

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
  for (const [theme, width, going] of [
    ["light", 640, "yes"],
    ["dark", 640, "yes"],
    ["light", 393, "no"],
    ["dark", 393, "yes"],
    ["dark", 320, "no"],
    ["outlook", 390, "yes"],
    ["no-images", 320, "yes"],
    ["no-styles", 320, "yes"],
  ]) {
    const { html, text } = confirmation(
      {
        email: "preview@example.org",
        going,
        adults: 2,
        kids: 1,
      },
      "preview",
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
    assert.equal(
      await page.locator(".nameplate").innerText(),
      "The EO Express",
    );
    const button = page.getByRole("link", { name: "Update RSVP →" });
    assert.equal(await button.getAttribute("href"), text.split("\n").at(-1));
    assert.ok((await button.boundingBox()).height >= 48);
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
        path: join(process.env.TICKET_PREVIEWS, `ticket-${theme}-${width}.png`),
      });
    console.log(theme, width, going, "passed");
  }
} finally {
  await browser.close();
}
