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
test("every ray reaches the same solids through the hierarchy after the toys move", () => {
  // A repeatable scatter with some solids sharing a centre.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const scene = new T.Scene();
  const boxes = [];
  const toys = [0, 1, 2].map(() => {
    const toy = new T.Group();
    for (let i = 0; i < 40; i++) {
      const box = makeMesh(
        new T.BoxGeometry(0.2 + random(), 0.2 + random(), 0.2 + random()),
      );
      if (i > 4) box.position.set(9 * random(), 3 * random(), 9 * random());
      toy.add(box);
      boxes.push(box);
    }
    scene.add(toy);
    return toy;
  });
  const tree = forest(scene);
  const data = tree.texture.image.data;
  const crosses = (ray, min, max) =>
    ray.intersectsBox(
      new T.Box3(new T.Vector3(...min), new T.Vector3(...max)).expandByScalar(
        1e-4,
      ),
    );
  // Walk the skip links the way the shader does.
  const reached = (ray) => {
    const leaves = [];
    for (let i = 0; i >= 0 && i < tree.count;) {
      const lo = data.subarray(8 * i, 8 * i + 4),
        hi = data.subarray(8 * i + 4, 8 * i + 8);
      if (lo[3] < 0) i = -lo[3];
      else if (!crosses(ray, lo.subarray(0, 3), hi.subarray(0, 3))) i = lo[3];
      else {
        if (hi[3] >= 0) leaves.push(hi[3]);
        i++;
      }
    }
    return leaves;
  };
  for (let step = 0; step < 4; step++) {
    toys[1].position.x = 4 * step;
    toys[1].rotation.y = step;
    toys[2].visible = step !== 2;
    scene.updateMatrixWorld();
    tree.refit();
    const shown = boxes.filter((box) => box.parent.visible);
    for (let i = 0; i < 60; i++) {
      const at = new T.Vector3(16 * random(), 3 * random(), 9 * random());
      const ray = new T.Ray(at, new T.Vector3(random() - 0.5, 0.1, random()));
      ray.direction.normalize();
      const expected = shown.filter((box) =>
        ray.intersectsBox(new T.Box3().setFromObject(box)),
      );
      const leaves = reached(ray);
      assert.equal(new Set(leaves).size, leaves.length);
      assert.ok(leaves.length >= expected.length);
      if (step < 1) assert.equal(leaves.length, expected.length);
    }
  }
  tree.texture.dispose();
});
