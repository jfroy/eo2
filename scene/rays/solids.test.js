import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { forest, bindParts, recordPart } from "./solids.js";

const makeMesh = (g) => {
  const mesh = new T.Mesh(g, new T.MeshPhongMaterial());
  mesh.castShadow = true;
  return mesh;
};
test("moving and hidden toys refit their own ray bounds without moving the town", () => {
  const scene = new T.Scene();
  const car = makeMesh(new T.BoxGeometry(4, 2, 1));
  const town = makeMesh(new T.SphereGeometry(1).scale(2, 3, 4));
  town.position.x = 10;
  scene.add(car, town);
  const tree = forest(scene);
  const data = tree.texture.image.data;
  tree.refit();
  assert.equal(tree.count, 2);
  assert.deepEqual([...data.slice(0, 8)], [-2, -1, -0.5, 1, 2, 1, 0.5, 4]);
  assert.deepEqual([...data.slice(8, 16)], [8, -3, -4, 2, 12, 3, 4, 8]);
  car.position.x = 5;
  car.rotation.y = Math.PI / 2;
  scene.updateMatrixWorld();
  tree.refit();
  assert.deepEqual([...data.slice(0, 8)], [4.5, -1, -2, 1, 5.5, 1, 2, 4]);
  car.visible = false;
  tree.refit();
  assert.equal(data[3], -1);
  assert.equal(data[8], 8);
  car.visible = true;
  car.material.emissive.setRGB(1, 0, 0);
  tree.refit();
  assert.equal(data[3], 1);
  assert.equal(data[4 * data[7] + 12], 2);
  tree.texture.dispose();
});
test("merged parts keep local transforms, skip links, and distinct materials", () => {
  const group = new T.Group(),
    mesh = makeMesh(new T.BufferGeometry());
  const parts = [];
  for (const x of [-1, 1]) {
    const p = makeMesh(new T.BoxGeometry());
    p.material.color.setRGB(x < 0 ? 1 : 0, 0, 0);
    recordPart(parts, p, new T.Matrix4().makeTranslation(x, 0, 0));
  }
  bindParts(mesh, parts);
  mesh.position.y = 1;
  group.add(mesh);
  const tree = forest(group);
  tree.refit();
  const data = tree.texture.image.data;
  assert.deepEqual(
    [...data.slice(0, 8)],
    [-1.5, 0.5, -0.5, 3, 1.5, 1.5, 0.5, -1],
  );
  assert.equal(data[11], 2);
  assert.equal(data[19], 3);
  assert.equal(data[4 * data[15] + 12], 1);
  assert.equal(data[4 * data[23] + 12], 0);
  tree.texture.dispose();
});
