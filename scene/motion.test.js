import test from "node:test";
import assert from "node:assert/strict";
import { rail, road, timetable, stationClock, schoolRoute } from "./motion.js";

test("Both fire trucks drive clear of the garage and return inside the opposite bay", () => {
  for (const [d, x, heading] of [
    [0, 9.7, 1],
    [road.length, 6.4, -1],
  ]) {
    const [cx, cz, a] = road.at(d);
    assert.ok(Math.abs(cx - x) < 1e-8);
    assert.ok(cz + 1.48 < -1.85);
    assert.equal(-Math.sin(a), heading);
  }
  for (let d = 0.01; d < road.length; d += 0.01) {
    const [x, z] = road.at(d),
      [px, pz] = road.at(d - 0.01);
    assert.ok(Math.abs(Math.hypot(x - px, z - pz) - 0.01) < 1e-6);
  }
});
for (const [half, radius, speed, stop, start] of [
  [9.1, 6.55, 4.65, 1.38, 13.1],
  [6.29, 5.18, 3.6, 0.7316, 9.93],
]) {
  test(
    "Train stays on the loop, slows to a stop and completes a lap with radius " +
      radius,
    () => {
      const track = rail(half, radius);
      const clock = timetable(track.length, speed, stop, start);
      let stopped = 0;
      for (let t = 0; t < clock.period; t += 0.01) {
        const d = clock.distance(t),
          next = clock.distance(t + 0.01);
        assert.ok(next >= d && next - d <= speed * 0.01 + 1e-9);
        const [x, z] = track.at(d);
        assert.ok(
          Math.abs(Math.hypot(Math.max(0, Math.abs(x) - half), z) - radius) <
            1e-8,
        );
        if (next === d) {
          assert.ok(Math.abs((d % track.length) - stop) < 1e-8);
          if (clock.signalRed(t)) stopped += 0.01;
        }
      }
      assert.ok(stopped > 1);
      assert.ok(
        Math.abs(clock.distance(clock.period) - start - track.length) < 1e-8,
      );
    },
  );
}

test("Station hands show Pacific wall time, including fractional seconds and DST", () => {
  const read = stationClock();
  for (const [iso, h, m, s] of [
    ["2027-01-01T08:00:00.000Z", 0, 0, 0],
    ["2027-01-01T08:00:00.500Z", 0, 0, 0.5],
    ["2027-03-14T09:59:59.750Z", 1, 59, 59.75],
    ["2027-03-14T10:00:00.000Z", 3, 0, 0],
    ["2027-07-04T22:30:15.250Z", 3, 30, 15.25],
    ["2027-11-07T09:00:00.000Z", 1, 0, 0],
  ]) {
    const minutes = m + s / 60;
    const expected = [(h + minutes / 60) / 12, minutes / 60, s / 60];
    read(Date.parse(iso)).forEach((angle, i) =>
      assert.ok(Math.abs(angle + 2 * Math.PI * expected[i]) < 1e-8, iso),
    );
  }
});

for (const [width, phone, rear] of [
  [35.6, false, 6.55],
  [25.4, true, 5.18],
]) {
  test(
    "Bus passes behind the railway, stops at the houses and returns on the same road at width " +
      width,
    () => {
      const route = schoolRoute(width, phone);
      const [stopX, stopZ] = route.at(route.stop);
      let waiting = 0;
      for (let t = 0; t < route.trip; t += 0.02) {
        const outbound = route.position(t);
        const inbound = route.position(2 * route.trip - t - 44 / 3.05);
        if (t > route.trip - 22 / 3.05) break;
        assert.ok(outbound.z < -rear - 1.8);
        assert.ok(
          Math.hypot(outbound.x - inbound.x, outbound.z - inbound.z) < 1e-6,
        );
        assert.ok(Math.abs(inbound.angle - outbound.angle - Math.PI) < 1e-6);
        if (outbound.x === stopX && outbound.z === stopZ) {
          waiting += 0.02;
          for (const bus of [outbound, inbound]) {
            if (bus.doorOpen > 0) assert.equal(bus.extension, 1);
          }
          assert.ok(Math.abs(outbound.extension - inbound.extension) < 1e-8);
          if (waiting > 0.5 && waiting < 2.7)
            assert.equal(outbound.extension, 1);
          assert.ok(Math.abs(outbound.flash + inbound.flash) < 1e-8);
        } else {
          for (const bus of [outbound, inbound]) {
            assert.equal(bus.extension, 0);
            assert.equal(bus.doorOpen, 0);
            assert.equal(bus.flash, 0);
          }
        }
      }
      assert.ok(waiting > 3.15 && waiting < 3.25);
      const fromCenter = (route.stop - route.length / 2) / (width / 35.6);
      for (const arrival of [
        fromCenter / 3.05 + 0.5,
        2 * route.trip - (44 + fromCenter) / 3.05 - 3.2 - 0.5,
      ]) {
        const at = (offset) => route.position(arrival + offset);
        for (const offset of [0.23, 3.2 - 0.23]) {
          assert.ok(Math.abs(at(offset).extension - 0.5) < 1e-8);
          assert.equal(at(offset).doorOpen, 0);
        }
        for (const offset of [0.82, 3.2 - 0.82]) {
          assert.equal(at(offset).extension, 1);
          assert.ok(Math.abs(at(offset).doorOpen - 0.5) < 1e-8);
        }
        assert.equal(at(1.6).doorOpen, 1);
        assert.equal(at(1.6).extension, 1);
        assert.ok(route.position(arrival + 0.2).flash > 0.99);
        assert.ok(route.position(arrival + 0.6).flash < -0.99);
      }
    },
  );
}
