import test from "node:test";
import assert from "node:assert/strict";
import { frameMeter } from "../public/debug.js";

test("meter counts intervals, reports slow frames and excludes pauses", () => {
  const meter = frameMeter();
  for (let n = 0; n < 30; n++)
    assert.equal(meter.sample((n * 1000) / 60), undefined);
  const reading = meter.sample(500);
  assert.ok(Math.abs(reading.fps - 60) < 0.001);
  assert.equal(reading.ms, 500 / 30);
  assert.equal(meter.sample(600), undefined);
  assert.deepEqual(meter.sample(1000), { fps: 4, ms: 250 });
  meter.reset();
  assert.equal(meter.sample(10000), undefined);
  assert.deepEqual(meter.sample(11000), { fps: 1, ms: 1000 });
});
