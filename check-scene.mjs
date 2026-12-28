import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
const site = process.env.SITE || "http://localhost:8792";
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date("2027-06-21T20:00Z"));
  await page.emulateMedia({ colorScheme: "dark" });
  // Check what a theme detector can see before the main page module runs.
  await page.addInitScript(() => {
    document.addEventListener("readystatechange", () => {
      if (document.readyState === "interactive")
        window.startupScheme = document.querySelector(
          'meta[name="color-scheme"]',
        )?.content;
    });
  });
  await page.goto(site);
  assert.equal(await page.evaluate(() => window.startupScheme), "light dark");
  const button = page.locator(".appearance .playback");
  const rsvp = page.locator('a[href="#rsvp"]');
  const cueRunning = () =>
    rsvp.evaluate((link) =>
      link
        .getAnimations({ subtree: true })
        .some((a) => a.playState === "running"),
    );
  await button.waitFor();
  assert.equal(
    await cueRunning(),
    false,
    "Respect reduced motion on the RSVP link",
  );
  assert.equal(await button.getAttribute("aria-label"), "Play animation");
  assert.ok(await button.locator(".play-icon").isVisible());
  assert.ok(await button.locator(".pause-icon").isHidden());
  // Exercise height-only changes too, like showing the Dock or browser toolbar.
  for (const [width, height = 900] of [
    [1440],
    [1440, 800],
    [1512, 870],
    [1728, 985],
    [1920, 1080],
    [1280, 720],
    [1280, 600],
    [1024, 600],
    [900, 500],
    [768],
    [861],
    [740],
    [660],
    [430],
    [393],
    [375],
    [320],
    [1280],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const c = document.querySelector("canvas");
      return Math.abs(c.width - c.clientWidth) < 2;
    });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    await page.waitForFunction(() => {
      const cords = document.querySelectorAll(
        ".bunting > g > path:first-child",
      );
      return (
        cords.length === 2 &&
        [...cords].every((cord, i) => {
          const tip = cord
            .getPointAtLength(cord.getTotalLength())
            .matrixTransform(cord.getScreenCTM());
          const eye = document
            .querySelectorAll(".tag i")
            [i].getBoundingClientRect();
          return (
            Math.hypot(
              tip.x - eye.left - eye.width / 2,
              tip.y - eye.top - eye.height / 2,
            ) < 1
          );
        })
      );
    });
    const switcher = await page.locator(".appearance").boundingBox();
    const pause = await button.boundingBox();
    const dark = await page.locator('[value="dark"] + span').boundingBox();
    assert.ok(
      switcher.x >= 0 &&
        switcher.x + switcher.width <= width &&
        pause.x >= dark.x + dark.width &&
        pause.x + pause.width <= switcher.x + switcher.width &&
        Math.abs(pause.y + pause.height / 2 - dark.y - dark.height / 2) < 1,
      "Playback should fit in the same row after Dark",
    );
    if (width > 740) {
      const scene = await page.locator("canvas").boundingBox();
      assert.ok(
        scene.y + scene.height <= height && pause.y + pause.height <= height,
        "The whole railway and pause button should fit without scrolling",
      );
      assert.ok(
        Math.abs(scene.height - (scene.width * 14.1) / 35.6) < 1,
        "Keep the railway in proportion",
      );
      assert.ok(
        switcher.y >= 0 &&
          switcher.y + switcher.height <= Math.min(600, height),
        "Appearance controls should fit above the fold on short screens",
      );
    }
    console.log(width + "x" + height, "OK");
  }
  const canvas = page.locator("canvas");
  const frame = () => canvas.screenshot();
  const select = (mode) =>
    page.check('.appearance input[value="' + mode + '"]');
  const verify = async (mode, darkPage, night) => {
    const scheme = darkPage ? "dark" : "light";
    const supported = { auto: "light dark", dark: "dark", light: "light only" };
    const paper = darkPage ? "rgb(16, 30, 52)" : "rgb(255, 249, 232)";
    // Chromium delivers matchMedia change events on the next rendering step.
    await page.waitForFunction(
      (expected) => document.documentElement.dataset.theme === expected,
      scheme,
    );
    const actual = await page.evaluate(() => [
      document.querySelector(".appearance input:checked").value,
      document.querySelector('meta[name="color-scheme"]')?.content,
      document.documentElement.classList.contains("dark"),
      getComputedStyle(document.documentElement).colorScheme,
      document.querySelectorAll('meta[name="darkreader-lock"]').length,
      getComputedStyle(document.documentElement).backgroundColor,
      getComputedStyle(document.body).backgroundColor,
      Number(document.documentElement.style.getPropertyValue("--night")),
    ]);
    assert.deepEqual(actual, [
      mode,
      supported[mode],
      darkPage,
      darkPage ? "dark" : supported[mode],
      darkPage ? 1 : 0,
      paper,
      paper,
      night,
    ]);
  };
  await verify("auto", true, 0);
  await page.emulateMedia({ colorScheme: "light" });
  await verify("auto", false, 0);
  await page.emulateMedia({ colorScheme: "dark" });
  await verify("auto", true, 0);
  await select("light");
  await verify("light", false, 0);
  await page.emulateMedia({ colorScheme: "light" });
  const noon = await frame();
  await select("dark");
  await verify("dark", true, 1);
  assert.ok(!(await frame()).equals(noon), "A paused scene must relight");
  await page.reload();
  assert.equal(await page.evaluate(() => window.startupScheme), "dark");
  await page.waitForSelector(".playground.ready");
  await verify("dark", true, 1);
  await page.clock.setFixedTime(new Date("2027-06-22T07:00Z"));
  await select("light");
  await verify("light", false, 0);
  const fogOpacity = () =>
    page.locator(".fog").evaluate((el) => Number(getComputedStyle(el).opacity));
  assert.equal(await fogOpacity(), 0);
  await select("auto");
  await verify("auto", false, 1);
  assert.ok((await fogOpacity()) > 0);
  console.log("Appearance, daylight, persistence and paused relighting passed");
  const breeze = () =>
    page.evaluate(() => {
      const flags = Array.from(
        document.querySelectorAll(".pennant"),
        (flag) => {
          const matrix = flag.getScreenCTM();
          return [
            [-1, 0],
            [1, 0],
            [0, 1],
          ].map(([x, y]) => {
            const p = new DOMPoint(x, y).matrixTransform(matrix);
            return [p.x, p.y];
          });
        },
      );
      return {
        fog: Array.from(
          document.querySelectorAll(".fog-bank"),
          (el) => getComputedStyle(el).transform,
        ),
        crown: getComputedStyle(document.querySelector(".crown-lights"))
          .transform,
        skyLights: Array.from(
          document.querySelectorAll(".stars i, .beacons"),
          (el) => getComputedStyle(el).opacity,
        ),
        ripples: Array.from(
          document.querySelectorAll(".ripple"),
          (el) => getComputedStyle(el).transform,
        ),
        boat: getComputedStyle(document.querySelector(".sailboat")).transform,
        clouds: Array.from(
          document.querySelectorAll(".cloud"),
          (c) => c.getBoundingClientRect().left,
        ),
        flags,
      };
    });
  const resting = await breeze();
  const still = await frame();
  assert.deepEqual(await frame(), still, "Motion should start paused");
  assert.deepEqual(
    await breeze(),
    resting,
    "Reduced motion should hold the sky and bay still",
  );
  await button.click();
  assert.equal(await button.getAttribute("aria-label"), "Pause animation");
  assert.ok(await button.locator(".pause-icon").isVisible());
  assert.ok(await button.locator(".play-icon").isHidden());
  await verify("auto", false, 1);
  await page.waitForTimeout(500);
  await button.click();
  // CSS animations commit a pending pause on the next rendering tick.
  await page.waitForFunction(() =>
    document
      .querySelector("header")
      .getAnimations({ subtree: true })
      .every((a) => !a.pending && a.playState === "paused"),
  );
  const after = await breeze();
  assert.ok(
    after.clouds.length &&
      after.clouds.every((x, i) => x !== resting.clouds[i]),
    "Clouds should drift",
  );
  assert.ok(
    after.ripples.length &&
      after.ripples.every((transform, i) => transform !== resting.ripples[i]),
    "The bay should ripple",
  );
  assert.notEqual(after.boat, resting.boat, "The sailboat should rock");
  assert.ok(
    after.fog.length && after.fog.every((t, i) => t !== resting.fog[i]),
    "Fog should drift",
  );
  assert.notEqual(after.crown, resting.crown, "Tower lights should move");
  assert.ok(after.skyLights.length > 1);
  assert.notDeepEqual(
    after.skyLights.slice(0, -1),
    resting.skyLights.slice(0, -1),
    "Stars should twinkle",
  );
  assert.notEqual(
    after.skyLights.at(-1),
    resting.skyLights.at(-1),
    "Bridge lights should pulse",
  );
  assert.ok(after.flags.length);
  for (const [i, [a, b, tip]] of after.flags.entries()) {
    const [oldA, oldB, oldTip] = resting.flags[i];
    assert.deepEqual(
      [a, b],
      [oldA, oldB],
      "Both top corners must stay attached",
    );
    assert.notDeepEqual(tip, oldTip, "Flag tips should flutter");
  }
  const paused = await frame();
  assert.equal(paused.equals(still), false, "Train should move");
  assert.equal(
    paused.equals(await frame()),
    true,
    "Pause should hold the rendered image",
  );
  assert.deepEqual(
    await breeze(),
    after,
    "Pause should freeze the sky and bay",
  );
  await page.setViewportSize({ width: 393, height: 852 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForSelector('button[aria-label="Pause animation"]');
  assert.ok(await cueRunning(), "Animate the RSVP cue at night");
  await button.click();
  assert.equal(await cueRunning(), false, "Pause the RSVP cue with the train");
  await button.click();
  const phoneBay = await breeze();
  await select("light");
  await page.waitForFunction(() => {
    const n = Number(
      document.documentElement.style.getPropertyValue("--night"),
    );
    return n > 0 && n < 1;
  });
  await page.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--night") === "0",
  );
  const movedBay = await breeze();
  assert.notDeepEqual(phoneBay.fog, movedBay.fog);
  assert.notEqual(phoneBay.crown, movedBay.crown);
  assert.notDeepEqual(phoneBay.ripples, movedBay.ripples);
  assert.notEqual(phoneBay.boat, movedBay.boat);
  console.log(
    "Fog, tower lights, bay ripples and sailboat motion passed on desktop and phone",
  );
  await verify("light", false, 0);
  assert.ok(await cueRunning(), "Animate the RSVP cue by day");
  await select("dark");
  await page.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--night") === "1",
  );
  await verify("dark", true, 1);
  console.log("Sunrise, sunset, twinkling stars and bridge beacons passed");
  await rsvp.click();
  assert.ok(await page.locator("form").isVisible());
  assert.deepEqual(errors, []);
  const fallback = await browser.newPage({
    viewport: { width: 393, height: 852 },
  });
  await fallback.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await fallback.clock.setFixedTime(new Date("2027-06-21T20:00Z"));
  await fallback.goto(site);
  assert.match(
    await fallback
      .locator("canvas")
      .evaluate((c) => getComputedStyle(c).backgroundImage),
    /railway-small.webp/,
  );
  await fallback.check('.appearance input[value="dark"]');
  assert.match(
    await fallback
      .locator("canvas")
      .evaluate((c) => getComputedStyle(c).backgroundImage),
    /railway-night-small\.webp/,
  );
  assert.equal(
    await fallback.locator(".appearance .playback").isVisible(),
    false,
  );
  console.log("Animation, pause, RSVP link and still fallback passed");
} finally {
  await browser.close();
}
