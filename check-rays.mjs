// Run with no server for local assets or SITE=https://... for the live preview.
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
    viewport: { width: 1160, height: 880 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(15000);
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
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });
  await page.clock.setFixedTime(new Date("2027-03-20T20:00:00Z"));
  const toggle = page.locator(".ray-mode");
  const animation = page.locator(".appearance .playback");
  const frame = async () =>
    page.screenshot({ clip: await page.locator("canvas").boundingBox() });
  await page.goto(origin + "/?render=ray");
  await animation.waitFor();
  for (const width of [1160, 393, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(
      () =>
        Math.abs(
          document.querySelector("canvas").width -
            document.querySelector("canvas").clientWidth,
        ) < 2,
    );
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
    const noon = await frame();
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    const basic = await frame();
    assert.ok(
      !noon.equals(basic),
      "Traced and standard frames should be different",
    );
    await toggle.click();
    assert.ok(noon.equals(await frame()), "A still frame must not shimmer");
    await page.check("[name=appearance][value=dark]");
    assert.ok(!noon.equals(await frame()));
    await page.check("[name=appearance][value=light]");
    assert.equal(await toggle.isEnabled(), true);
    console.log("Ray tracing, relighting and comparison at", width);
  }
  // The town is rebuilt on each side of the phone breakpoint. The traced view
  // must match a page that opened at this size.
  const resized = await frame();
  await page.reload();
  await animation.waitFor();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.ok(resized.equals(await frame()), "Keep tracing after a new layout");
  console.log("Ray tracing after a layout change passed");
  await animation.click();
  await page.waitForTimeout(1200);
  const moving = await frame();
  await page.waitForTimeout(650);
  assert.ok(!moving.equals(await frame()));
  await animation.click();
  assert.deepEqual(errors, []);
  console.log("Animation passed");
  // Force a failed ray shader to check recovery with the ordinary renderer.
  await page.addInitScript(() => {
    const api = WebGL2RenderingContext.prototype,
      source = api.shaderSource;
    api.shaderSource = function (shader, glsl) {
      source.call(
        this,
        shader,
        glsl.includes("fetchNode") ? "invalid shader" : glsl,
      );
    };
  });
  await page.reload();
  await animation.waitFor();
  assert.ok(await toggle.isDisabled());
  assert.ok((await frame()).length > 10000);
  console.log("Shader fallback passed");
} finally {
  await browser.close();
}
