// Fresh Chrome process per sample, followed by an ordinary reload. Never posts a reply.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
const site = new URL(process.env.SITE || "https://eo2.lesroy.net/");
const chrome = "/opt/google/chrome/chrome";
const executablePath =
  process.env.CHROMIUM || (existsSync(chrome) ? chrome : "/usr/bin/chromium");
const runs = Number(process.env.RUNS || 3);
const modes = (process.env.MODES || "auto,ray").split(",");
const samples = [];
if (!Number.isInteger(runs) || runs < 1)
  throw new Error("RUNS must be a positive integer");

function observe(trial) {
  // Exercise automatic startup even on a headless software renderer. This
  // hides only its identifying string, never its actual performance.
  if (trial) {
    const proto = WebGL2RenderingContext.prototype;
    const original = proto.getParameter;
    proto.getParameter = function (key) {
      const result = original.call(this, key);
      if (key === 0x9246 || key === this.RENDERER) {
        window.backend = result;
        return "WebGL";
      }
      return result;
    };
  }
  const t = (window.startup = {});
  const observer = new MutationObserver(() => {
    if (!document.querySelector(".playground.ready")) return;
    observer.disconnect();
    t.ready = performance.now();
    const gl = document
      .querySelector(".playground canvas")
      .getContext("webgl2");
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    function poll() {
      const result = gl.clientWaitSync(sync, 0, 0);
      if (result === gl.WAIT_FAILED) throw Error("GPU timing unavailable");
      if (result === gl.TIMEOUT_EXPIRED) return requestAnimationFrame(poll);
      gl.deleteSync(sync);
      t.frame = performance.now();
    }
    requestAnimationFrame(poll);
  });
  observer.observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
}
function collect() {
  const [nav] = performance.getEntriesByType("navigation");
  const assets = performance
    .getEntriesByType("resource")
    .filter((r) => r.startTime < window.startup.ready);
  const scene = assets.find((r) => new URL(r.name).pathname === "/toys.js");
  const gl = document.querySelector(".playground canvas").getContext("webgl2");
  const gpu = gl.getParameter(
    gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ??
      gl.RENDERER,
  );
  return {
    gpu: window.backend || gpu,
    resources: assets.map((r) => [
      new URL(r.name).pathname,
      Math.round(r.startTime),
      Math.round(r.responseEnd),
      r.encodedBodySize,
    ]),
    values: Object.fromEntries(
      Object.entries({
        ttfb: nav.responseStart,
        paint: performance.getEntriesByName("first-contentful-paint")[0]
          ?.startTime,
        downloadStart: scene.startTime,
        downloadEnd: scene.responseEnd,
        ...window.startup,
        ...(performance.getEntriesByName("eo-hybrid").length
          ? { hybrid: performance.getEntriesByName("eo-hybrid")[0].startTime }
          : {}),
        kb: assets.reduce((n, r) => n + r.transferSize, 0) / 1024,
      }).map(([k, v]) => [k, Math.round(v)]),
    ),
  };
}
for (let i = 0; i < runs; i++)
  for (const mode of modes) {
    const browser = await chromium.launch({
      executablePath,
      args: ["--enable-unsafe-swiftshader"],
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 900 },
      });
      await page.addInitScript(observe, mode === "trial");
      page.on("pageerror", (e) => console.error(e.message));
      const url = new URL(site);
      if (mode !== "auto" && mode !== "trial")
        url.searchParams.set("render", mode);
      for (const load of ["fresh", "reload"]) {
        if (load === "reload") await page.reload();
        else await page.goto(url.href);
        await page.waitForFunction(() => window.startup.frame);
        if (url.searchParams.get("bench") === "1")
          await page.locator("#launch-test").waitFor();
        const { gpu, resources, values } = await page.evaluate(collect);
        if (!samples.length) console.log(browser.version(), gpu, resources);
        samples.push({ mode, load, ...values });
        console.log(i + 1, mode, load, JSON.stringify(values));
      }
    } finally {
      await browser.close();
    }
  }
function median(values) {
  if (!values.every(Number.isFinite)) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}
for (const mode of modes)
  for (const load of ["fresh", "reload"]) {
    const group = samples.filter((s) => s.mode === mode && s.load === load);
    console.log(
      "median",
      mode,
      load,
      JSON.stringify(
        Object.fromEntries(
          Object.keys(group[0])
            .slice(2)
            .map((k) => [k, median(group.map((s) => s[k]))]),
        ),
      ),
    );
  }
