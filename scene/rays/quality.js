// A GPU name can rule out known software renderers, but isn't a speed test.
// Browsers that withhold it get the same trial as other WebGL 2 devices.
export function rendererChoice(gl, requested) {
  if (requested === "ray" || requested === "raster") return requested;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const name = gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  return /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|\bwarp\b/i.test(
    name,
  )
    ? "software"
    : "auto";
}

const widths = [320, 480, 720, 896];

// Measure visible animation intervals, including GPU backpressure. Never wait
// synchronously on the GPU or benchmark with a different scene.
export function rayQuality(automatic) {
  let level = automatic ? 1 : 2;
  let ceiling = widths.length - 1;
  let warmup, frames, total, worst, slow, fast, stalls;
  function reset() {
    // Ignore compilation, resizing and the first frames after a pause.
    warmup = 3;
    frames = total = worst = slow = fast = stalls = 0;
  }
  reset();
  return {
    reset,
    get width() {
      return widths[level];
    },
    // Return the measured FPS only when the automatic trial should end.
    sample(ms) {
      if (ms <= 0) return;
      if (warmup > 0) {
        warmup--;
        return;
      }
      // Don't spend several seconds testing every level on a software GPU
      // whose name was hidden. Jump straight to the smallest buffer.
      stalls = ms >= 125 ? stalls + 1 : 0;
      if (automatic && stalls >= 3) {
        if (level === 0) return Math.round(1000 / ms);
        ceiling = level = 0;
        reset();
        return;
      }
      frames++;
      total += ms;
      worst = Math.max(worst, ms);
      if (frames < 6 || total < 500) return;
      const fps = (1000 * (frames - 1)) / (total - worst);
      frames = total = worst = 0;
      // Leave room for 30 Hz displays and low-power modes. A single long
      // frame (for instance a font load) cannot force a downgrade.
      slow = fps < 28 ? slow + 1 : 0;
      fast = fps > 45 ? fast + 1 : 0;
      if (slow && level > 0) {
        // Don't bounce between a fast level and a slow one on every sample.
        level--;
        ceiling = level;
        reset();
      } else if (automatic && slow >= 2) {
        return Math.round(fps);
      } else if (fast >= 2 && level < ceiling) {
        level++;
        reset();
      }
    },
  };
}
