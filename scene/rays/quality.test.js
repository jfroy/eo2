import test from "node:test";
import assert from "node:assert/strict";
import { rasterQuality, rayQuality, rendererChoice } from "./quality.js";

test("hardware and private GPU names get a trial, software and overrides skip it", () => {
  const gl = (name) => ({ getExtension: () => null, getParameter: () => name });
  for (const name of [
    "Apple GPU",
    "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro)",
    "WebKit WebGL",
    null,
  ])
    assert.equal(rendererChoice(gl(name)), "auto");
  for (const name of [
    "ANGLE (SwiftShader Device)",
    "llvmpipe (LLVM)",
    "Microsoft Basic Render Driver",
  ])
    assert.equal(rendererChoice(gl(name)), "software");
  assert.equal(rendererChoice(gl("Apple GPU"), "raster"), "raster");
  assert.equal(rendererChoice(gl("SwiftShader"), "ray"), "ray");
});

function play(q, frames, ms) {
  for (let i = 0; i < frames; i++) {
    const fps = q.sample(ms);
    if (fps !== undefined) return fps;
  }
}

test("sustained headroom increases quality without oscillating", () => {
  const q = rayQuality(true);
  assert.equal(q.width, 480);
  play(q, 140, 16.7);
  assert.equal(q.width, 896);
  play(q, 23, 40);
  assert.equal(q.width, 720);
  play(q, 200, 16.7);
  assert.equal(q.width, 720);
});
test("30 FPS, startup, pauses and a single long frame keep the hybrid renderer", () => {
  const q = rayQuality(true);
  for (let i = 0; i < 3; i++) {
    q.reset();
    play(q, 3, 300);
    play(q, 7, 33.34);
    q.sample(1200);
    assert.equal(play(q, 60, 33.34), undefined);
    assert.equal(q.width, 480);
  }
});
test("fall back only after sustained low FPS at minimum resolution", () => {
  const q = rayQuality(true);
  assert.equal(play(q, 13, 50), undefined);
  assert.equal(q.width, 320);
  assert.equal(play(q, 13, 50), undefined);
  assert.equal(play(q, 30, 33.34), undefined);
  assert.equal(play(q, 21, 50), 20);
  const verySlow = rayQuality(true);
  assert.equal(play(verySlow, 12, 250), 4);
  const forced = rayQuality(false);
  assert.equal(play(forced, 100, 250), undefined);
  assert.equal(forced.width, 320);
});

test("a 19 FPS raster scene sheds pixels and keeps the limit on resume", () => {
  const q = rasterQuality();
  function run(frames, ms) {
    let changes = 0;
    for (let i = 0; i < frames; i++) if (q.sample(ms)) changes++;
    return changes;
  }
  // Startup, stable 30 FPS, one lost frame, and a short dip.
  assert.equal(run(3, 400) + run(90, 1000 / 30) + run(1, 800), 0);
  assert.equal(run(11, 53), 0);
  q.reset();
  assert.equal(run(23, 1000 / 19), 1);
  assert.equal(q.ratio(2), 1.6);
  q.reset();
  assert.equal(run(400, 1000 / 60), 0);
  assert.equal(q.ratio(2), 1.6);
  assert.equal(run(100, 1000 / 19), 2);
  assert.equal(q.ratio(2), 1.1);
  assert.equal(q.ratio(1.5), 1);
  assert.equal(q.ratio(0.9), 0.9);
});
