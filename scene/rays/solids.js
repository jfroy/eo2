import * as T from "three";

// Keep a lightweight description of the original solids when Three merges
// them into a draw call. The visible surfaces still use the detailed mesh.
const baked = new WeakMap();
// Set once before constructing the toys. Raster-only loads skip the extra
// geometry descriptions.
export let rayGeometry = false;
export function enableRayGeometry() {
  rayGeometry = true;
}

function describe(mesh, local, material = mesh.material) {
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
      // The trees use non-uniformly scaled spheres.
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
  return { local: local.clone().scale(size), kind, material };
}

export function recordPart(parts, mesh, local, material) {
  const shape = describe(mesh, local, material);
  if (shape) parts.push(shape);
}
export function bindParts(mesh, parts) {
  baked.set(mesh, parts);
}

// Project the three half-axes of a solid onto each world axis.
const world = new T.Matrix4();
function measure({ mesh, shape }, bounds) {
  const a = world.multiplyMatrices(mesh.matrixWorld, shape.local).elements;
  for (let k = 0; k < 3; k++) {
    const r = Math.abs(a[k]) + Math.abs(a[k + 4]) + Math.abs(a[k + 8]);
    bounds.min.setComponent(k, a[12 + k] - r);
    bounds.max.setComponent(k, a[12 + k] + r);
  }
}

// Split where the two halves have the least surface for a ray to hit,
// weighted by the number of solids inside.
const box = new T.Box3(),
  edge = new T.Vector3();
function split(items) {
  const count = items.length;
  const area = new Float64Array(count);
  let best = Infinity,
    left,
    right;
  const grow = (item) => {
    box.union(item.bounds).getSize(edge);
    return edge.x * edge.y + edge.y * edge.z + edge.z * edge.x;
  };
  for (const axis of ["x", "y", "z"]) {
    const sorted = [...items].sort((a, b) => a.center[axis] - b.center[axis]);
    box.makeEmpty();
    for (let i = 0; i < count - 1; i++) area[i] = grow(sorted[i]) * (i + 1);
    box.makeEmpty();
    let at = 0;
    for (let i = count - 1; i > 0; i--) {
      const cost = area[i - 1] + grow(sorted[i]) * (count - i);
      if (cost < best) {
        best = cost;
        at = i;
      }
    }
    if (at) {
      left = sorted.slice(0, at);
      right = sorted.slice(at);
    }
  }
  return [left, right];
}

// A threaded, depth-first BVH. A missed node jumps past all its children.
// Rigid assemblies keep their own trees so a moving train doesn't inflate
// the bounds of stationary objects on the opposite side of the scene.
export function buildTree(items, nodes) {
  if (!items.length) return;
  const node = { bounds: new T.Box3(), changed: true };
  nodes.push(node);
  if (items.length === 1) {
    node.item = items[0];
  } else {
    const [left, right] = split(items);
    node.left = buildTree(left, nodes);
    node.right = buildTree(right, nodes);
  }
  node.end = nodes.length;
  return node;
}

function writeLeaf(item, bounds, data, i) {
  if (item.pose.changed) {
    measure(item, bounds);
    const m = world.invert().elements;
    for (let j = 0; j < 3; j++) {
      data[i++] = m[j];
      data[i++] = m[j + 4];
      data[i++] = m[j + 8];
      data[i++] = m[j + 12];
    }
  } else i += 12;
  const { color, emissive } = item.shape.material;
  data[i++] = color.r + emissive.r;
  data[i++] = color.g + emissive.g;
  data[i++] = color.b + emissive.b;
  data[i] = item.shape.kind;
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
        const bounds = new T.Box3();
        measure({ mesh, shape }, bounds);
        const center = bounds.getCenter(new T.Vector3());
        items.push({ shape, mesh, bounds, center, index: leaves++, pose });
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
    // Children follow their parent, so changes carry upward in one pass.
    // The town and any toy standing still keep their bounds.
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const { item, bounds, left, right, end } = node;
      const address = item ? nodes.length * 2 + item.index * 4 : -1;
      if (item) writeLeaf(item, bounds, data, address * 4);
      node.changed = item ? item.pose.changed : left.changed || right.changed;
      if (!node.changed) continue;
      if (!item) bounds.copy(left.bounds).union(right.bounds);
      const offset = i * 8;
      bounds.min.toArray(data, offset);
      bounds.max.toArray(data, offset + 4);
      data[offset + 3] = end;
      data[offset + 7] = address;
    }
    for (const { root, start, node } of roots)
      data[start * 8 + 3] = root.visible ? node.end : -node.end;
    texture.needsUpdate = true;
  }
  return { texture, count: nodes.length, refit };
}
