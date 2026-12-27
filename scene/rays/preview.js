import { createTracer } from "./renderer.js";

// Preview only. Keep the full-resolution camera pass at all quality levels.
// A slow device can reduce the number of secondary rays while moving.
export function setupPreview(renderer, scene, camera, sun, sky, redraw) {
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "ray-mode";
  toggle.setAttribute("aria-label", "Ray tracing");
  document.querySelector(".appearance").after(toggle);
  const widths = [320, 480, 720, 896];
  let tracer,
    enabled = true,
    level = 2,
    frames = 0,
    cost = 0,
    autoPaused = false,
    forced = false;
  function display() {
    toggle.textContent = "✦ Ray tracing " + (enabled ? "on" : "off");
    toggle.setAttribute("aria-pressed", String(enabled));
  }
  display();
  toggle.onclick = () => {
    enabled = !enabled;
    forced = enabled;
    autoPaused = false;
    toggle.title = "";
    frames = cost = 0;
    display();
    redraw();
  };
  function fallback(error) {
    console.warn("Ray tracing unavailable", error);
    tracer?.dispose();
    tracer = null;
    enabled = false;
    display();
    toggle.disabled = true;
    toggle.title = "This browser couldn’t render the ray-traced preview.";
  }
  function adapt(ms) {
    if (!enabled || ms <= 0) return;
    cost += ms;
    if (++frames < 16) return;
    const average = cost / frames;
    if (level === 0 && average > 240 && !forced) {
      autoPaused = true;
      enabled = false;
      display();
      toggle.title = "Ray tracing paused for performance. Click to retry.";
    } else if (average > 43 && level > 0) level--;
    else if (average < 21 && level < widths.length - 1) level++;
    frames = cost = 0;
  }
  function render(paused) {
    if (!tracer) return renderer.render(scene, camera);
    const previous = renderer.debug.onShaderError;
    let failed = false;
    renderer.debug.onShaderError = () => {
      failed = true;
    };
    try {
      tracer.draw(enabled, paused ? 1080 : widths[level]);
      renderer.render(scene, camera);
      if (failed) throw new Error("Shader compilation failed");
    } catch (error) {
      fallback(error);
      renderer.render(scene, camera);
    } finally {
      renderer.debug.onShaderError = previous;
    }
  }
  return {
    get active() {
      return enabled && !!tracer;
    },
    get status() {
      if (toggle.disabled) return "Renderer fallback";
      if (!enabled) return autoPaused ? "Off · performance" : "Off";
      return tracer?.resolution ?? "Starting";
    },
    layout() {
      tracer?.dispose();
      tracer = null;
      if (!toggle.disabled)
        try {
          tracer = createTracer(renderer, scene, camera, sun, sky);
        } catch (e) {
          fallback(e);
        }
    },
    adapt,
    render,
  };
}
