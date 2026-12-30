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
        .some((r) => /\/(debug|bench)\.js$/.test(r.name)),
    ),
    false,
  );
  await page.goto(origin + "/?render=ray&debug=1");
  await play.waitFor();
  await panel.locator("summary").click();
  assert.equal(await field("fps"), "Paused");
  assert.match(await field("mode"), /Hybrid/);
  assert.equal(await field("selection"), "Manual · ray");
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
  await page.goto(origin + "/?debug=1&render=raster");
  await play.waitFor();
  await panel.waitFor();
  assert.match(await field("mode"), /Raster/);
  assert.equal(await field("selection"), "Manual · raster");
  assert.equal(await field("rays"), "Off");
  await page.evaluate(() =>
    document.querySelector("form").scrollIntoView({ behavior: "instant" }),
  );
  await page.waitForFunction(
    () =>
      document.querySelector('[data-key="fps"]').textContent === "Offscreen",
  );
  // Exercise auto selection with the same WebGL renderer, varying only the
  // advertised name and the animation clock. No production test switches.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const get = gl.getParameter;
    gl.getParameter = function (key) {
      if (key === 0x9246 || key === this.RENDERER)
        return location.hash === "#software" ? "SwiftShader" : "WebKit WebGL";
      return get.call(this, key);
    };
    const raf = window.requestAnimationFrame.bind(window);
    let time = 0,
      previous;
    window.requestAnimationFrame = (callback) =>
      raf((now) => {
        if (previous !== now) time += window.interval ?? 250;
        previous = now;
        callback(time);
      });
    if (location.hash === "#retina") {
      Object.defineProperty(window, "devicePixelRatio", { value: 2 });
      localStorage.setItem("eo-appearance", "dark");
    }
  });
  await page.goto(origin + "/?debug=1#software");
  await play.waitFor();
  assert.equal(await field("selection"), "Auto · software GPU");
  assert.match(await field("mode"), /Raster/);
  await page.goto(origin + "/?debug=1");
  await page.reload();
  await play.waitFor();
  assert.equal(await toggle.count(), 0);
  await page.waitForFunction(() =>
    document.querySelector('[data-key="mode"]')?.textContent.includes("Hybrid"),
  );
  assert.equal(await field("selection"), "Auto · adaptive");
  assert.match(await field("mode"), /Hybrid/);
  await play.click();
  await page.waitForFunction(() =>
    document
      .querySelector('[data-key="selection"]')
      .textContent.includes("FPS at minimum"),
  );
  assert.match(await field("mode"), /Raster/);
  assert.equal(await field("rays"), "Off");
  assert.ok(Number(await field("calls")) > 0);
  console.log("Auto hybrid, software exclusion and live fallback passed");
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(origin + "/?debug=1#retina");
  await page.reload();
  await page.waitForFunction(() =>
    document.querySelector('[data-key="mode"]')?.textContent.includes("Hybrid"),
  );
  assert.equal(await field("scale"), "100%");
  await play.click();
  await page.waitForFunction(() =>
    document
      .querySelector('[data-key="selection"]')
      .textContent.includes("FPS at minimum"),
  );
  await page.evaluate(() => {
    window.interval = 1000 / 19;
  });
  await page.waitForFunction(
    () => document.querySelector("canvas").dataset.scale === "80%",
  );
  await page.evaluate(() => {
    window.interval = 1000 / 60;
  });
  await page.waitForFunction(
    () =>
      parseFloat(document.querySelector('[data-key="fps"]').textContent) > 55,
  );
  assert.equal(await field("scale"), "80%");
  assert.equal(await field("rays"), "Off");
  assert.match(await field("size"), /^628 × /);
  await play.click();
  assert.equal(await field("scale"), "100%");
  await play.click();
  assert.equal(await field("scale"), "80%");
  await play.click();
  console.log(
    "Retina raster scaling after hybrid fallback and pause/resume passed",
  );
  // Software WebGL usually lacks the parallel extension. Make every program
  // report pending once to exercise the asynchronous startup on this path.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const extension = gl.getExtension,
      parameter = gl.getProgramParameter;
    const pending = new WeakSet();
    const link = gl.linkProgram;
    gl.linkProgram = function (program) {
      performance.mark("test-link");
      return link.call(this, program);
    };
    gl.getExtension = function (name) {
      return name === "KHR_parallel_shader_compile"
        ? { COMPLETION_STATUS_KHR: 0x91b1 }
        : extension.call(this, name);
    };
    gl.getProgramParameter = function (program, key) {
      if (key !== 0x91b1) return parameter.call(this, program, key);
      if (pending.has(program)) return true;
      pending.add(program);
      return false;
    };
  });
  await page.goto(origin + "/?bench=1");
  const bench = page.locator("#launch-test");
  const metric = (name) =>
    bench.locator("tr").filter({ hasText: name }).locator("td");
  await bench.waitFor();
  assert.equal(await metric("Start").nth(1).innerText(), "Raster");
  assert.equal(await metric("Renderer").nth(1).innerText(), "Hybrid");
  assert.equal(await metric("Parallel shaders").nth(1).innerText(), "Yes");
  assert.ok(Number(await metric("Early shader start").nth(1).innerText()) >= 0);
  // The four programs are paint, pictures (signs, steam, glows), shadows and balloons.
  assert.equal(await metric("Queued programs").nth(1).innerText(), "4");
  const { order, programs, late } = await page.evaluate(() => {
    // Equal timestamps are common with reduced timer precision.
    const marks = performance.getEntriesByType("mark").map((m) => m.name);
    const t = (key) => marks.indexOf("eo-" + key);
    const links = marks.flatMap((name, i) => (name === "test-link" ? [i] : []));
    return {
      order:
        t("upgrade") <= t("compiled") &&
        t("hybrid-queued") <= t("compiled") &&
        t("frame") <= t("warm") &&
        t("prepared") <= t("warm") &&
        t("warm") <= t("activate"),
      programs: links.filter(
        (n) => n >= t("upgrade") && n <= t("hybrid-queued"),
      ).length,
      late: links.filter(
        (n) =>
          (n > t("compiled") && n <= t("frame")) ||
          (n > t("hybrid-queued") && n <= t("hybrid-submit")),
      ).length,
    };
  });
  assert.ok(
    order,
    "Queue the hybrid programs behind the raster ones and warm them up after the first frame",
  );
  assert.equal(programs, 3, "Normals, trace and filter programs");
  assert.equal(late, 0, "No shaders should first link during a draw");
  const elapsed = await metric("First 3D frame").nth(1).innerText();
  assert.ok(
    Number(elapsed) > 0 &&
      Number(elapsed) <=
        Number(await metric("First hybrid").nth(1).innerText()),
  );
  await Promise.all([
    page.waitForEvent("load"),
    bench.locator(".reload").click(),
  ]);
  await bench.waitFor();
  assert.equal(await metric("First 3D frame").nth(1).innerText(), elapsed);
  assert.ok(Number(await metric("First 3D frame").nth(2).innerText()) > 0);
  assert.ok(await bench.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await bench.locator(".copy").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /First 3D frame/);
  assert.doesNotMatch(copied, /https?:|@|#invite|#rsvp/);
  if (process.env.BENCH_PREVIEW)
    await page.screenshot({ path: process.env.BENCH_PREVIEW });
  console.log(
    "First frame, hybrid upgrade, reload comparison and clipboard passed",
  );
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto(origin + "/?debug=1");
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
