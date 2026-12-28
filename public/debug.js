// Loaded only with ?debug=1. Sample animation frames, not individual WebGL
// render passes, resize events or one-off redraws of a paused scene.
export function frameMeter() {
  let start,
    intervals = 0;
  return {
    reset() {
      start = undefined;
      intervals = 0;
    },
    sample(now) {
      if (start === undefined) {
        start = now;
        return;
      }
      const elapsed = now - start;
      intervals++;
      if (elapsed < 500) return;
      const ms = elapsed / intervals;
      start = now;
      intervals = 0;
      return { ms, fps: 1000 / ms };
    },
  };
}

function gpuName(gl) {
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return (
    gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ||
    "Unavailable"
  );
}

export function createPanel() {
  const panel = document.createElement("details");
  panel.id = "render-debug";
  panel.innerHTML = `
    <summary><span data-key="fps">…</span><span data-key="mode">Starting</span></summary>
    <dl>
      <dt>Frame interval</dt><dd data-key="time"></dd>
      <dt>Canvas</dt><dd data-key="size"></dd>
      <dt>Render scale</dt><dd data-key="scale"></dd>
      <dt>Selection</dt><dd data-key="selection"></dd>
      <dt>Ray buffer</dt><dd data-key="rays"></dd>
      <dt>Draw calls</dt><dd data-key="calls"></dd>
      <dt>Triangles</dt><dd data-key="triangles"></dd>
      <dt>GPU</dt><dd data-key="gpu"></dd>
    </dl>`;
  document.body.append(panel);
  const cells = Object.fromEntries(
    Array.from(panel.querySelectorAll("[data-key]"), (el) => [
      el.dataset.key,
      el,
    ]),
  );
  const meter = frameMeter();
  let renderer, rays, state, active;
  // The open panel occupies the desktop comparison switch's usual spot.
  const desktop = matchMedia("(min-width:741px)");
  function positionSwitch() {
    const button = document.querySelector(".ray-mode");
    if (!button) return;
    if (desktop.matches && panel.open) panel.append(button);
    else if (panel.contains(button))
      document.querySelector(".appearance").after(button);
  }
  desktop.addEventListener("change", positionSwitch);
  panel.addEventListener("toggle", positionSwitch);
  function stats() {
    if (!renderer || state === "Context lost") return;
    const { width, height } = renderer.domElement;
    const { calls, triangles } = renderer.info.render;
    active = !!rays?.active;
    cells.mode.textContent = active ? "WebGL 2 · Hybrid" : "WebGL 2 · Raster";
    cells.size.textContent = width + " × " + height;
    cells.scale.textContent = renderer.domElement.dataset.scale;
    cells.selection.textContent = rays.selection;
    cells.rays.textContent = rays.status;
    cells.calls.textContent = calls.toLocaleString();
    cells.triangles.textContent = triangles.toLocaleString();
  }
  function still(reason) {
    panel.dataset.running = "false";
    cells.fps.textContent = "Still";
    cells.mode.textContent = reason;
    for (const key of [
      "size",
      "scale",
      "selection",
      "rays",
      "time",
      "calls",
      "triangles",
      "gpu",
    ])
      cells[key].textContent = "—";
  }
  return {
    still,
    connect(engine, controller) {
      renderer = engine;
      rays = controller;
      renderer.info.autoReset = false;
      cells.gpu.textContent = gpuName(renderer.getContext());
      positionSwitch();
    },
    state(next) {
      state = next;
      meter.reset();
      if (next === "Context lost") return still(next);
      panel.dataset.running = String(next === "Running");
      cells.fps.textContent = next === "Running" ? "… FPS" : next;
      cells.time.textContent = "—";
      stats();
    },
    frame(now) {
      if (state === "Running" && active !== !!rays?.active) {
        meter.reset();
        cells.fps.textContent = "… FPS";
        cells.time.textContent = "—";
        stats();
      }
      if (now === undefined || state !== "Running") {
        stats();
        return;
      }
      const reading = meter.sample(now);
      if (!reading) return;
      cells.fps.textContent = reading.fps.toFixed(1) + " FPS";
      cells.time.textContent = reading.ms.toFixed(1) + " ms";
      stats();
    },
  };
}
