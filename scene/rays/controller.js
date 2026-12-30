import { createTracer } from "./renderer.js";
import { rayQuality, rendererChoice } from "./quality.js";
import { enableRayGeometry } from "./solids.js";
import { enableRayPaint } from "./composite.js";

// The comparison button is opt-in. Automatic selection never adds UI to the invitation.
export function setupRays(
  renderer,
  scene,
  camera,
  sun,
  sky,
  redraw,
  nextFrame,
) {
  const es = document.documentElement.lang === "es";
  const requested = new URLSearchParams(location.search).get("render");
  const choice = rendererChoice(renderer.getContext(), requested);
  const automatic = choice === "auto";
  const quality = rayQuality(automatic);
  let reason = { software: "Auto · software GPU", raster: "Manual · raster" }[
    choice
  ];
  let tracer,
    toggle,
    generation = 0,
    ready = !automatic;
  let enabled = !reason;
  if (enabled) {
    enableRayGeometry();
    enableRayPaint();
  }

  function display() {
    if (!toggle) return;
    toggle.textContent = es
      ? "✦ Trazado de rayos " + (enabled ? "activo" : "inactivo")
      : "✦ Ray tracing " + (enabled ? "on" : "off");
    toggle.setAttribute("aria-pressed", String(enabled));
  }
  if (choice === "ray") {
    toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "ray-mode";
    toggle.setAttribute("aria-label", es ? "Trazado de rayos" : "Ray tracing");
    document.querySelector(".appearance").after(toggle);
    toggle.onclick = () => {
      enabled = !enabled;
      quality.reset();
      display();
      redraw();
    };
    display();
  }

  // Three only reports a broken shader when it first draws.
  async function checked(task) {
    const previous = renderer.debug.onShaderError;
    let failed = false;
    renderer.debug.onShaderError = () => {
      failed = true;
    };
    try {
      await task();
    } finally {
      renderer.debug.onShaderError = previous;
    }
    if (failed) throw new Error("Shader compilation failed");
  }

  function fallback(why, error) {
    performance.mark("eo-fallback");
    if (error) console.warn("Ray tracing unavailable", error);
    reason = why;
    tracer?.dispose();
    tracer = null;
    enabled = false;
    if (toggle) {
      display();
      toggle.disabled = true;
      toggle.title = es
        ? "Este navegador no pudo mostrar la escena con trazado de rayos."
        : "This browser couldn’t render the ray-traced scene.";
    }
  }

  return {
    get active() {
      return enabled && !!tracer;
    },
    get raster() {
      // Exclude transient raster frames while the hybrid shaders link,
      // and the manual A/B switch which compares at equal resolution.
      return !!reason;
    },
    get selection() {
      return reason ?? (automatic ? "Auto · adaptive" : "Manual · ray");
    },
    get status() {
      return this.active ? tracer.resolution : "Off";
    },
    async upgrade(rasterReady, parallel) {
      if (!automatic || reason || ready) return;
      // The CPU has nothing else to do while the raster programs link, so build
      // the ray hierarchy then. Other drivers may link on this thread.
      if (!parallel && !(await rasterReady)) return;
      const version = generation;
      let candidate;
      try {
        performance.mark("eo-upgrade");
        candidate = createTracer(renderer, scene, camera, sun, sky);
        // Queue the ray programs right behind the raster ones. On an iPhone they
        // finish soon after the first frame and don't delay it.
        const linking = candidate.prepare();
        performance.mark("eo-hybrid-queued");
        await linking;
        if (!(await rasterReady)) return candidate.dispose();
        performance.mark("eo-prepared");
        if (version === generation)
          await checked(() =>
            candidate.warm(
              quality.width,
              async () => (await nextFrame()) && version === generation,
            ),
          );
        performance.mark("eo-warm");
        // A layout change or context loss can invalidate this scene while
        // the GPU is still linking. Never attach a stale tracer to it.
        if (version !== generation) {
          candidate.dispose();
          return this.upgrade(rasterReady, parallel);
        }
        performance.mark("eo-activate");
        ready = true;
        tracer = candidate;
        quality.reset();
        redraw();
      } catch (error) {
        if (candidate !== tracer) candidate?.dispose();
        if (version === generation) fallback("Setup failed", error);
      }
    },
    layout() {
      generation++;
      if (reason || !ready) return;
      tracer?.dispose();
      tracer = null;
      try {
        tracer = createTracer(renderer, scene, camera, sun, sky);
      } catch (error) {
        fallback("Setup failed", error);
      }
    },
    resetTiming: quality.reset,
    adapt(ms) {
      if (!this.active) return;
      const fps = quality.sample(ms);
      if (fps !== undefined) fallback("Auto · " + fps + " FPS at minimum");
    },
    restored() {
      generation++;
      if (automatic) fallback("Auto · context lost");
    },
    render(paused) {
      if (!tracer) return renderer.render(scene, camera);
      const previous = renderer.debug.onShaderError;
      let failed = false;
      renderer.debug.onShaderError = () => {
        failed = true;
      };
      try {
        tracer.draw(enabled, paused ? 1080 : quality.width);
        renderer.render(scene, camera);
        if (failed) throw new Error("Shader compilation failed");
      } catch (error) {
        fallback("Render failed", error);
        renderer.render(scene, camera);
      } finally {
        renderer.debug.onShaderError = previous;
      }
    },
  };
}
