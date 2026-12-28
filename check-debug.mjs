import assert from "node:assert/strict";
import { chromium } from "playwright";
import { join } from "node:path";

const origin = process.env.SITE || "https://invitation.test";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 820 },
    reducedMotion: "reduce",
  });
  if (!process.env.SITE)
    await page.route(origin + "/**", (r) =>
      r.fulfill({
        path: join(
          "public",
          new URL(r.request().url()).pathname.slice(1) || "index.html",
        ),
      }),
    );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const panel = page.locator("#render-debug");
  const field = (key) =>
    panel.locator('[data-key="' + key + '"]').textContent();
  const toggle = page.locator(".ray-mode");
  const play = page.locator(".appearance .playback");
  await page.goto(origin);
  await play.waitFor();
  assert.equal(await panel.count(), 0);
  assert.equal(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some((r) => r.name.endsWith("/debug.js")),
    ),
    false,
  );
  await page.goto(origin + "/?render=ray&debug=1");
  await play.waitFor();
  await panel.locator("summary").click();
  assert.equal(await field("fps"), "Paused");
  assert.match(await field("mode"), /Hybrid/);
  assert.match(await field("rays"), /^1080 × /);
  const hybrid = Number(await field("calls"));
  await toggle.click();
  assert.match(await field("mode"), /Raster/);
  assert.equal(await field("rays"), "Off");
  assert.ok(
    Number(await field("calls")) > 0 && Number(await field("calls")) < hybrid,
  );
  await toggle.click();
  await page.setViewportSize({ width: 393, height: 852 });
  await page.waitForFunction(() =>
    document.querySelector('[data-key="size"]').textContent.startsWith("393 ×"),
  );
  assert.equal(await field("size"), await field("rays"));
  assert.equal(await panel.locator(".ray-mode").count(), 0);
  await panel.locator("summary").click();
  await play.click();
  await page.waitForFunction(
    () =>
      parseFloat(document.querySelector('[data-key="fps"]').textContent) > 0,
  );
  assert.ok(parseFloat(await field("time")) > 0);
  await play.click();
  assert.equal(await field("fps"), "Paused");
  assert.equal(await field("time"), "—");
  await page.goto(origin + "/?debug=1");
  await play.waitFor();
  await panel.waitFor();
  assert.match(await field("mode"), /Raster/);
  assert.equal(await field("rays"), "Off");
  await page.evaluate(() =>
    document.querySelector("form").scrollIntoView({ behavior: "instant" }),
  );
  await page.waitForFunction(
    () =>
      document.querySelector('[data-key="fps"]').textContent === "Offscreen",
  );
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector('[data-key="fps"]')?.textContent === "Still",
  );
  assert.match(await field("mode"), /unavailable/);
  assert.deepEqual(errors, []);
  console.log(
    "Debug flag, frame timing, ray toggle, pass counts, resize, pause, offscreen and still image passed",
  );
} finally {
  await browser.close();
}
