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
function framePace() {
  let warmup, frames, total, worst, slow, fast, stalls;
  function reset() {
    // Ignore compilation, resizing and the first frames after a pause.
    warmup = 3;
    frames = total = worst = slow = fast = stalls = 0;
  }
  reset();
  return {
    reset,
    get stalled() {
      return stalls >= 3;
    },
    get slow() {
      return slow;
    },
    get fast() {
      return fast;
    },
    sample(ms) {
      if (ms <= 0) return;
      if (warmup > 0) {
        warmup--;
        return;
      }
      stalls = ms >= 125 ? stalls + 1 : 0;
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
      return fps;
    },
  };
}

export function rayQuality(automatic) {
  let level = automatic ? 1 : 2;
  let ceiling = widths.length - 1;
  const pace = framePace();
  const { reset } = pace;
  return {
    reset,
    get width() {
      return widths[level];
    },
    // Return the measured FPS only when the automatic trial should end.
    sample(ms) {
      const fps = pace.sample(ms);
      // Don't spend several seconds testing every level on a software GPU
      // whose name was hidden. Jump straight to the smallest buffer.
      if (automatic && pace.stalled) {
        if (level === 0) return Math.round(1000 / ms);
        ceiling = level = 0;
        reset();
        return;
      }
      if (fps === undefined) return;
      const { slow, fast } = pace;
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

// The final shaded canvas dominates the work on a high-DPI tablet even
// with the tracer gone. Keep the learned limit across visibility changes:
// a brief burst of fast frames after resuming isn't sustained headroom.
const scales = [1, 0.8, 0.65, 0.55];
export function rasterQuality() {
  let level = 0;
  const pace = framePace();
  const { reset } = pace;
  return {
    reset,
    ratio(full) {
      return Math.min(full, Math.max(1, full * scales[level]));
    },
    sample(ms) {
      if (level === scales.length - 1) return false;
      if (pace.sample(ms) === undefined || pace.slow < 2) return false;
      level++;
      reset();
      return true;
    },
  };
}
