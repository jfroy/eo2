import assert from "node:assert/strict";
import test from "node:test";
import { sunlight, timeLapse } from "../public/solar.js";

const winterNoon = new Date("2027-12-21T20:00Z");
const summerNight = new Date("2027-06-21T07:00Z");
test("Auto follows daylight at Balboa Park across seasons", () => {
  const noon = sunlight(winterNoon, "auto");
  const midnight = sunlight(summerNight, "auto");
  assert.ok(noon.altitude > 28 && noon.altitude < 30);
  assert.equal(noon.lamps, 0);
  assert.equal(noon.night, 0);
  assert.equal(midnight.sun, 0);
  assert.equal(midnight.lamps, 1);
  assert.equal(midnight.night, 1);
  const morning = sunlight(new Date("2027-06-21T15:00Z"), "auto");
  const evening = sunlight(new Date("2027-06-22T01:00Z"), "auto");
  assert.ok(morning.east > 0 && morning.up > 0);
  assert.ok(evening.east < 0 && evening.up > 0);
});

test("Dusk gradually lights the town as the sun goes down", () => {
  const start = Date.parse("2027-03-20T01:30Z");
  let previous = sunlight(new Date(start), "auto");
  assert.equal(previous.lamps, 0);
  for (let minute = 1; minute <= 120; minute++) {
    const next = sunlight(new Date(start + 60000 * minute), "auto");
    for (const key of ["lamps", "night"]) {
      assert.ok(next[key] >= previous[key] && next[key] - previous[key] < 0.04);
    }
    previous = next;
  }
  assert.equal(previous.lamps, 1);
  assert.equal(previous.night, 1);
});

test("Manual modes lock the sun, sky and lights independently of date", () => {
  for (const mode of ["light", "dark"]) {
    const fixed = sunlight(winterNoon, mode);
    assert.deepEqual(fixed, sunlight(summerNight, mode));
    assert.equal(fixed.night, Number(mode === "dark"));
    assert.equal(fixed.lamps, fixed.night);
    assert.equal(fixed.sun, 1 - fixed.night);
  }
});

test("A time lapse takes the sun west at sunset and east at dawn", () => {
  const noon = sunlight(winterNoon, "light");
  const midnight = sunlight(winterNoon, "dark");
  for (const [from, to, dir] of [
    [noon, midnight, -1],
    [midnight, noon, 1],
  ]) {
    const sample = timeLapse(from, to);
    assert.deepEqual(sample(0), from);
    assert.deepEqual(sample(1), to);
    let twilight = 0;
    let previous = from;
    for (let i = 1; i <= 100; i++) {
      const state = sample(i / 100);
      assert.ok((state.altitude - previous.altitude) * dir >= 0);
      if (state.night > 0 && state.night < 1) {
        twilight++;
        assert.ok(state.east * dir > 0);
      }
      previous = state;
    }
    assert.ok(twilight >= 20, "Linger through the changing light");
  }
});

test("Switching back to Auto mid-transition picks up at the current sky", () => {
  const target = sunlight(new Date("2027-03-20T02:22Z"), "auto");
  const current = timeLapse(
    sunlight(winterNoon, "dark"),
    sunlight(winterNoon, "light"),
  )(0.46);
  const reverse = timeLapse(current, target);
  assert.deepEqual(reverse(0), current);
  assert.deepEqual(reverse(1), target);
  assert.ok(Math.abs(reverse(0.01).altitude - current.altitude) < 0.1);
});
