import * as T from "three";
import { lightScene } from "./lighting.js";
import { landscape } from "./town.js";
import { rail, road, timetable, stationClock, schoolRoute } from "./motion.js";
import { trainCar, truck, schoolBus } from "./vehicles.js";
import { group, shadowPaint, white } from "./model.js";
import { Picture } from "./picture.js";
import { setupRays } from "./rays/controller.js";
import { rasterQuality } from "./rays/quality.js";

performance.mark("eo-module");
const options = new URLSearchParams(location.search);
const benchmark = options.get("bench") === "1";
const comparisonInterval = options.get("fps") === "30" ? 1000 / 30 : 0;
const raster = rasterQuality();
const holder = document.querySelector(".playground");
const canvas = holder.querySelector("canvas");
const button = document.querySelector(".playback");
const compact = matchMedia("(max-width: 660px)");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const renderer = new T.WebGLRenderer({
  canvas,
  alpha: true,
  antialias: true,
  powerPreference: "low-power",
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const parallel = renderer.extensions.has("KHR_parallel_shader_compile");
const scene = new T.Scene();
const camera = new T.OrthographicCamera();
const sun = new T.DirectionalLight(0xfff4dd, 2.45);
sun.position.set(-13, 22, 9);
sun.castShadow = true;
sun.shadow.needsUpdate = true;
Object.assign(sun.shadow.camera, {
  // Enclose the diagonal of the town even when the sun turns obliquely.
  left: -22.5,
  right: 22.5,
  bottom: -22.5,
  top: 22.5,
  near: 1,
  far: 58,
});
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.normalBias = 0.025;
sun.shadow.bias = -0.00024;
const sky = new T.HemisphereLight(0xfffaff, 0xfadfc6, 1.53);
scene.add(sun, sky);
const rim = new T.DirectionalLight();
const rays = setupRays(
  renderer,
  scene,
  camera,
  sun,
  sky,
  draw,
  () => new Promise(afterFrame),
);
rim.position.set(0, 4, -6);
scene.add(rim);

let trackPath, town, features, scale, unit, schedule, route;
const clock = stationClock();
const bus = schoolBus(scene);
const train = ["engine", "gifts", "caboose"].map((type) =>
  trainCar(scene, type),
);
const engines = [truck(scene, true), truck(scene, false)];
// Plain white, so the steam can share the program that draws the signs.
const blank = new T.DataTexture(new Uint8Array(4).fill(255), 1, 1);
blank.needsUpdate = true;
const steam = Array.from({ length: 9 }, () => {
  const cloud = new T.Mesh(
    new T.SphereGeometry(1, 14, 10),
    new Picture({ color: white, map: blank }),
  );
  scene.add(cloud);
  return cloud;
});
let lighting, debug;
export function attachDebug(panel) {
  debug = panel;
  debug.connect(renderer, rays);
  if (town) {
    if (!lost) draw();
    debug.state(playback());
  }
}
export function setLighting(state) {
  lighting = state;
  if (!town) return;
  lightScene(scene, lighting, sun, sky, rim, steam);
  // While playing, tick draws the new lighting along with the moving toys.
  if (!first && !lost && (paused || !inView)) draw();
}
// The lights and vehicles already need every program except the one for the
// balloons. The driver can link them while the font arrives and the CPU builds
// the town.
performance.mark("eo-paint-start");
renderer.compile(scene, camera);
renderer.compile(new T.Mesh(steam[0].geometry, shadowPaint), camera, scene);
renderer.getContext().flush();
function layout() {
  if (town) {
    town.traverse((m) => {
      if (!m.isMesh) return;
      m.geometry.dispose();
      if (m.userData.solid === false) m.material.dispose();
      if (m.material.map && m.material.map.image.height === 128) {
        m.material.map.dispose();
        m.material.dispose();
      }
    });
    town.removeFromParent();
  }
  const phone = compact.matches;
  scale = phone ? 0.72 : 1;
  unit = phone ? 0.91 : 1;
  const width = phone ? 25.4 : 35.6;
  const half = phone ? 6.29 : 9.1;
  const radius = phone ? 5.18 : 6.55;
  const tilt = phone ? 0.61 : 0.55;
  const bottom = phone ? 4.55 : 4.84;
  const height = phone ? 14.4 : 14.1;
  camera.position.set(0, 45 * Math.sin(tilt), 45 * Math.cos(tilt));
  camera.lookAt(0, 0, 0);
  Object.assign(camera, {
    left: -width / 2,
    right: width / 2,
    top: height - bottom,
    bottom: -bottom,
    near: 1,
    far: 90,
  });
  camera.updateProjectionMatrix();
  trackPath = rail(half, radius);
  schedule = timetable(
    trackPath.length,
    phone ? 3.6 : 4.65,
    half - 7.72 * scale,
    half + 4 * unit,
  );
  town = group(scene);
  route = schoolRoute(width, phone);
  bus.g.scale.setScalar(phone ? 0.55 : 0.69);
  features = landscape(town, camera, trackPath, width, scale, route);
  for (const { g } of engines) g.scale.setScalar(scale);
  for (const { g } of train) g.scale.setScalar(unit);
  if (lighting) lightScene(scene, lighting, sun, sky, rim, steam);
  rays.layout();
  if (!first) resize(true);
}
let lastWidth, lastHeight, fullRatio;
function bufferRatio() {
  return paused || !rays.raster ? fullRatio : raster.ratio(fullRatio);
}
function updateBuffer() {
  const ratio = bufferRatio();
  renderer.setDrawingBufferSize(lastWidth, lastHeight, ratio);
  canvas.dataset.scale = Math.round((100 * ratio) / fullRatio) + "%";
}
function resize(force = false) {
  const { clientWidth: w, clientHeight: h } = canvas;
  const ratio = Math.min(2, devicePixelRatio, 2220 / w);
  if (!force && w === lastWidth && h === lastHeight && ratio === fullRatio)
    return;
  lastWidth = w;
  lastHeight = h;
  fullRatio = ratio;
  rays.resetTiming();
  raster.reset();
  updateBuffer();
  draw();
}

const wrap = (x) => x - Math.floor(x);
// Poll a fence once per animation frame. Never block the main thread waiting
// for GPU work. Completion is an upper bound, not a display presentation time.
function afterFrame(done) {
  const gl = renderer.getContext();
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const start = performance.now();
  function poll() {
    const result =
      fence && !gl.isContextLost()
        ? gl.clientWaitSync(fence, 0, 0)
        : gl.WAIT_FAILED;
    if (result === gl.TIMEOUT_EXPIRED && performance.now() - start < 5000)
      return requestAnimationFrame(poll);
    if (fence) gl.deleteSync(fence);
    done(result === gl.ALREADY_SIGNALED || result === gl.CONDITION_SATISFIED);
  }
  requestAnimationFrame(poll);
}

// Compile in parallel when supported, but don't switch materials until the
// raster frame has had a chance to finish, even when shader caches are warm.
let releaseRaster;
const rasterReady = new Promise((resolve) => {
  releaseRaster = resolve;
});
let first = true,
  starting = true,
  hybrid = false;
function draw(timestamp) {
  // Advance by arc length so wheel speed stays constant on the curves.
  const distance = schedule.distance(elapsed);
  const { lights, doors, balloons } = features;
  const angles = clock(Date.now());
  features.hands.forEach((hand, i) => (hand.rotation.z = angles[i]));
  const { x, z, angle, travel, extension, doorOpen, flash } =
    route.position(elapsed);
  bus.g.position.set(x, 0.065, z);
  bus.g.rotation.y = angle;
  bus.roll(travel / bus.g.scale.x);
  const lamps = lighting?.lamps ?? 0;
  bus.signal(extension, doorOpen, flash, lamps);
  const stop = schedule.signalRed(elapsed);
  lights.forEach(({ material }, i) => {
    const lit = i === (stop ? 0 : 1);
    material.color.set(lit ? (stop ? 0xff3300 : 0x13ef67) : 0x263448);
    material.emissive
      .copy(material.color)
      .multiplyScalar(lit ? 0.74 + lamps * 1.8 : 0);
  });
  features.illuminate(lights[stop ? 0 : 1], lamps);
  balloons(elapsed, sun, sky);
  let position = distance;
  for (const [i, { g, length, roll }] of train.entries()) {
    if (i) position -= unit * ((train[i - 1].length + length) * 0.5 + 0.41);
    const [x, z, a] = trackPath.at(position);
    g.position.set(x, 0.26, z);
    g.rotation.y = a;
    roll(distance / unit);
  }
  steam.forEach((m, i) => {
    const age = wrap(elapsed * 0.59 + i / steam.length);
    const [x, z, a] = trackPath.at(schedule.distance(elapsed - age * 0.92));
    m.position.set(
      x + unit * 1.4 * Math.cos(a) - age * 1.24,
      0.26 + unit * (3.09 + age * 2.71),
      z - unit * 1.4 * Math.sin(a) + 0.13 * Math.sin(i * 7),
    );
    m.scale.setScalar(unit * (0.135 + age * (0.45 + 0.16 * Math.sin(i * 3))));
    m.material.opacity = 0.91 * (1 - age * age);
  });
  const openness = [0, 0];
  engines.forEach(({ g, signal, roll }, i) => {
    const phase = wrap(elapsed / 15 + 0.13 + i * 0.5) * 15;
    const drive = 11.1;
    const t = phase > 14 ? 0 : Math.min(1, phase / drive);
    const d = t * road.length;
    const [x, z, a] = road.at(d);
    g.position.set(x * scale, 0.087 * scale, z * scale);
    g.rotation.y = a;
    g.visible = phase <= 11.9 || phase > 14;
    roll(d);
    const smooth = T.MathUtils.smoothstep;
    openness[1] = Math.max(
      openness[1],
      1 - smooth(phase, 1.35, 2.18) + smooth(phase, 14.14, 15),
    );
    openness[0] = Math.max(
      openness[0],
      smooth(phase, 8.8, 9.68) * (1 - smooth(phase, 11.07, 11.8)),
    );
    signal(elapsed + i * 0.19, lamps);
  });
  doors.forEach((door, i) => (door.scale.y = 1 - 0.967 * openness[i]));
  // Count all passes of one scene frame, including the ray buffers.
  if (debug) renderer.info.reset();
  rays.render(paused);
  if (first) {
    first = false;
    if (rays.active) performance.mark("eo-first-ray");
    performance.mark("eo-submit");
    afterFrame((complete) => {
      starting = false;
      performance.mark(complete ? "eo-frame" : "eo-frame-missed");
      releaseRaster(!lost);
    });
  }
  if (benchmark && rays.active && !hybrid) {
    hybrid = true;
    performance.mark("eo-hybrid-submit");
    afterFrame((complete) =>
      performance.mark(complete ? "eo-hybrid" : "eo-hybrid-missed"),
    );
  }
  debug?.frame(timestamp);
}

// Hold 120, 180 and 240 Hz displays to 60 FPS. The gap is just short of one
// frame at 75 Hz and two at 144 Hz, which would otherwise drop below 50 FPS.
const shortestFrame = 12.8;
let lost = false,
  paused = reduced.matches,
  inView = true,
  elapsed = 0,
  last = 0,
  next = 0,
  frame = 0;
function tick(now) {
  if (!starting && (!last || (now - last > shortestFrame && now >= next - 1))) {
    // Keep the optional 30 FPS test on a clock, so a late callback doesn't
    // shift every subsequent deadline. Drop missed frames after a stall.
    if (comparisonInterval) {
      if (!last || now - next >= comparisonInterval) next = now;
      next += comparisonInterval;
    }
    if (last) {
      const ms = now - last;
      if (rays.active) rays.adapt(ms);
      else if (rays.raster && renderer.getPixelRatio() > 1 && raster.sample(ms))
        updateBuffer();
      elapsed += Math.min(0.085, ms / 1000);
    }
    last = now;
    draw(now);
  }
  frame = requestAnimationFrame(tick);
}
function playback() {
  if (lost) return "Context lost";
  if (document.hidden) return "Hidden";
  if (!inView) return "Offscreen";
  return paused ? "Paused" : "Running";
}
function sync(initial = false) {
  cancelAnimationFrame(frame);
  const state = playback();
  rays.resetTiming();
  raster.reset();
  if (!initial && (state === "Paused" || state === "Running")) {
    const changed = renderer.getPixelRatio() !== bufferRatio();
    if (changed) updateBuffer();
    if (changed || (rays.active && paused)) draw();
  }
  debug?.state(state);
  last = 0;
  if (state === "Running") frame = requestAnimationFrame(tick);
  button.title =
    document.documentElement.lang === "es"
      ? paused
        ? "Reproducir animación"
        : "Pausar animación"
      : paused
        ? "Play animation"
        : "Pause animation";
  button.setAttribute("aria-label", button.title);
  button.hidden = lost;
  document.querySelector("header").classList.toggle("paused", paused);
}
export async function init() {
  await document.fonts.load("20px Lilita").catch(() => {});
  performance.mark("eo-font");
  const phone = compact.matches;
  layout();
  performance.mark("eo-models");
  // Link the first batch together and keep the invitation interactive where
  // the driver supports nonblocking completion checks.
  if (parallel) performance.mark("eo-parallel");
  const linking = parallel
    ? renderer.compileAsync(scene, camera)
    : renderer.compile(scene, camera);
  performance.mark("eo-compile-queued");
  if (benchmark)
    performance.mark("eo-programs", { detail: renderer.info.programs.length });
  rays.upgrade(rasterReady, parallel);
  if (parallel) await linking;
  performance.mark("eo-compiled");
  if (phone !== compact.matches) layout();
  resize(true);
  holder.classList.add("ready");
  new ResizeObserver(() => resize()).observe(canvas);
  compact.addEventListener("change", layout);
  button.addEventListener("click", () => {
    paused = !paused;
    sync();
  });
  reduced.addEventListener("change", () => {
    paused = reduced.matches;
    sync();
  });
  canvas.addEventListener("webglcontextlost", () => {
    lost = true;
    holder.classList.remove("ready");
    sync();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    rays.restored();
    debug?.connect(renderer, rays);
    draw();
    holder.classList.add("ready");
    sync();
  });
  document.addEventListener("visibilitychange", () => sync());
  new IntersectionObserver(([entry]) => {
    if (inView === entry.isIntersecting) return;
    inView = entry.isIntersecting;
    sync();
  }).observe(holder);
  sync(true);
}
