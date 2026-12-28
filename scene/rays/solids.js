import * as T from "three";

// Keep a lightweight description of the original solids when Three merges
// them into a draw call. The visible surfaces still use the detailed mesh.
const baked = new WeakMap();
// Set once before constructing the toys. Raster-only loads skip the extra
// geometry descriptions and finish attributes.
export let rayGeometry = false;
export function enableRayGeometry() {
  rayGeometry = true;
}

function describe(mesh, local) {
  const g = mesh.geometry,
    p = g.parameters;
  let size,
    kind = 1;
  switch (g.type) {
    case "BoxGeometry":
    case "RoundedBoxGeometry":
      size = new T.Vector3(p.width, p.height, p.depth).multiplyScalar(0.5);
      break;
    case "SphereGeometry":
      // The trees and balloons use non-uniformly scaled spheres.
      g.computeBoundingBox();
      size = g.boundingBox.getSize(new T.Vector3()).multiplyScalar(0.5);
      kind = 2;
      break;
    case "CylinderGeometry": {
      const radius = Math.max(p.radiusTop, p.radiusBottom);
      size = new T.Vector3(radius, p.height / 2, radius);
      kind = 3 + (p.radiusTop - p.radiusBottom) / (2 * radius);
      break;
    }
    default:
      return;
  }
  if (size.lengthSq() < 0.012 || Math.min(size.x, size.y, size.z) < 0.016)
    return;
  return { local: local.clone().scale(size), kind, material: mesh.material };
}

export function recordPart(parts, mesh, local) {
  const shape = describe(mesh, local);
  if (shape) parts.push(shape);
}
export function bindParts(mesh, parts) {
  baked.set(mesh, parts);
}

// A threaded, depth-first BVH. A missed node jumps past all its children.
// Rigid assemblies keep their own trees so a moving train doesn't inflate
// the bounds of stationary objects on the opposite side of the scene.
export function buildTree(items, nodes) {
  if (!items.length) return;
  const node = { bounds: new T.Box3() };
  nodes.push(node);
  if (items.length === 1) {
    node.item = items[0];
  } else {
    const centers = new T.Box3();
    for (const item of items) centers.expandByPoint(item.center);
    const size = centers.getSize(new T.Vector3());
    const axis =
      size.x >= size.y && size.x >= size.z ? "x" : size.y > size.z ? "y" : "z";
    items.sort((a, b) => a.center[axis] - b.center[axis]);
    const mid = items.length >> 1;
    node.left = buildTree(items.slice(0, mid), nodes);
    node.right = buildTree(items.slice(mid), nodes);
  }
  node.end = nodes.length;
  return node;
}

const world = new T.Matrix4();
function writeLeaf(item, bounds, data, i) {
  const { mesh, shape } = item;
  if (item.pose.changed) {
    world.multiplyMatrices(mesh.matrixWorld, shape.local);
    // Project the three half-axes onto each world axis.
    const a = world.elements;
    for (let k = 0; k < 3; k++) {
      const r = Math.abs(a[k]) + Math.abs(a[k + 4]) + Math.abs(a[k + 8]);
      bounds.min.setComponent(k, a[12 + k] - r);
      bounds.max.setComponent(k, a[12 + k] + r);
    }
    const m = world.invert().elements;
    for (let j = 0; j < 3; j++) {
      data[i++] = m[j];
      data[i++] = m[j + 4];
      data[i++] = m[j + 8];
      data[i++] = m[j + 12];
    }
  } else i += 12;
  const { color, emissive } = shape.material;
  data[i++] = color.r + emissive.r;
  data[i++] = color.g + emissive.g;
  data[i++] = color.b + emissive.b;
  data[i] = shape.kind;
}

// Two RGBA texels per bounding box followed by four per primitive.
// Inverse transforms take rays into the unit box/ellipsoid/cylinder.
export function forest(scene) {
  scene.updateMatrixWorld();
  const nodes = [],
    roots = [],
    poses = [];
  let leaves = 0;
  for (const root of scene.children) {
    const items = [];
    root.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.castShadow || mesh.material.transparent) return;
      const parts = baked.get(mesh) ?? [describe(mesh, new T.Matrix4())];
      const pose = { mesh, last: new T.Matrix4(), changed: true };
      poses.push(pose);
      for (const shape of parts) {
        if (!shape) continue;
        const center = new T.Vector3()
          .setFromMatrixPosition(shape.local)
          .applyMatrix4(mesh.matrixWorld);
        items.push({ shape, mesh, center, index: leaves++, pose });
      }
    });
    if (items.length)
      roots.push({ root, start: nodes.length, node: buildTree(items, nodes) });
  }
  const width = 512,
    height = Math.ceil((nodes.length * 2 + leaves * 4) / width);
  const data = new Float32Array(width * height * 4);
  const texture = new T.DataTexture(
    data,
    width,
    height,
    T.RGBAFormat,
    T.FloatType,
  );
  let first = true;
  function refit() {
    // Many hundreds of static parts share a single world transform.
    for (const pose of poses) {
      pose.changed = first || !pose.last.equals(pose.mesh.matrixWorld);
      if (pose.changed) pose.last.copy(pose.mesh.matrixWorld);
    }
    first = false;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const { item, bounds, left, right, end } = nodes[i];
      const address = item ? nodes.length * 2 + item.index * 4 : -1;
      if (item) writeLeaf(item, bounds, data, address * 4);
      else bounds.copy(left.bounds).union(right.bounds);
      const offset = i * 8;
      bounds.min.toArray(data, offset);
      bounds.max.toArray(data, offset + 4);
      data[offset + 3] = end;
      data[offset + 7] = address;
    }
    for (const { root, start, node } of roots)
      if (!root.visible) data[start * 8 + 3] = -node.end;
    texture.needsUpdate = true;
  }
  return { texture, count: nodes.length, refit };
}
