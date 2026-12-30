import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { Lamp, Beam, connectLamps, lampUniforms } from "./lamps.js";

const refresh = (scene, camera) => {
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  scene.onBeforeRender(null, scene, camera);
};
const near = (actual, expected) =>
  expected.forEach((x, i) => assert.ok(Math.abs(actual[i] - x) < 1e-5));

// Read back the lamps that the shader would visit at a view position.
function listed(x, y) {
  const { x: sx, y: sy, z: left, w: bottom } = lampUniforms.lampCell.value;
  const { data, width } = lampUniforms.lampGrid.value.image;
  const cell = Math.floor(y * sy + bottom) * width + Math.floor(x * sx + left);
  const lamps = [];
  for (const word of [data[2 * cell], data[2 * cell + 1]])
    for (let bits = word; bits; bits >>>= 5) lamps.push((bits & 31) - 1);
  return lamps;
}
const view = () => {
  const camera = new T.OrthographicCamera(-16, 16, 8, -8);
  camera.position.set(0, 0, 10);
  return camera;
};

test("only lit lamps on visible toys reach the shader, in view space", () => {
  const scene = new T.Scene(),
    camera = view(),
    truck = new T.Group();
  const dark = new Lamp(0xffffff, 3),
    street = new Lamp(0xff0000, 5),
    siren = new Lamp(0x0000ff, 2);
  street.position.set(1, 2, 3);
  street.intensity = 4;
  siren.intensity = 1;
  truck.add(siren);
  scene.add(dark, street, truck);
  connectLamps(scene);
  refresh(scene, camera);
  near(lampUniforms.lampAt.value, [1, 2, -7, 25]);
  near(lampUniforms.lampColor.value, [4, 0, 0, 1]);
  assert.deepEqual(listed(0.5, 0.5), [0, 1]);
  assert.deepEqual(listed(4.5, 2.5), [0]);
  assert.deepEqual(listed(-10, 2), []);
  truck.visible = false;
  refresh(scene, camera);
  assert.deepEqual(listed(0.5, 0.5), [0]);
  street.intensity = 0;
  refresh(scene, camera);
  assert.deepEqual(listed(0.5, 0.5), []);
});

test("every cell within range of a lamp lists it", () => {
  const scene = new T.Scene(),
    camera = view();
  const lamps = [
    [-15.8, 7.7, 2.1],
    [3.3, -1.2, 5.8],
    [9.1, 0.4, 0.3],
    [20, 0, 6],
  ].map(([x, y, range]) => {
    const lamp = new Lamp(0xffffff, range);
    lamp.position.set(x, y, 0);
    lamp.intensity = 1;
    scene.add(lamp);
    return lamp;
  });
  connectLamps(scene);
  refresh(scene, camera);
  for (let x = -15.95; x < 16; x += 0.1)
    for (let y = -7.95; y < 8; y += 0.1) {
      const found = listed(x, y);
      lamps.forEach(({ position, distance }, i) => {
        if (Math.hypot(x - position.x, y - position.y) < distance)
          assert.ok(found.includes(i));
      });
    }
  // Lists stay short enough to be worth having.
  assert.deepEqual(listed(-5, 5), []);
});

test("a beam follows its target and keeps the soft edge of its cone", () => {
  const scene = new T.Scene(),
    camera = view(),
    beam = new Beam(0xffffff, 8, 0.6, 0.5, 1.5);
  beam.intensity = 3;
  beam.position.set(0, 4, 0);
  scene.add(beam, beam.target);
  connectLamps(scene);
  refresh(scene, camera);
  near(lampUniforms.lampAim.value, [0, 1, 0]);
  near(lampUniforms.lampCone.value, [Math.cos(0.6), Math.cos(0.3)]);
  near(lampUniforms.lampColor.value, [3, 3, 3, 0.75]);
  beam.target.position.set(4, 4, 0);
  refresh(scene, camera);
  near(lampUniforms.lampAim.value, [-1, 0, 0]);
});

test("too many lamps are dropped instead of overrunning the lists", () => {
  const scene = new T.Scene(),
    camera = view();
  for (let i = 0; i < 40; i++) {
    const lamp = new Lamp(0xffffff, 1);
    lamp.intensity = 1;
    scene.add(lamp);
  }
  connectLamps(scene);
  refresh(scene, camera);
  assert.deepEqual(listed(0.1, 0.1), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});
