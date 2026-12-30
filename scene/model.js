import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Picture } from "./picture.js";
import { rayGeometry, recordPart, bindParts } from "./rays/solids.js";
import { addRays } from "./rays/composite.js";
import { lampUniforms, lampDeclarations, lampLighting } from "./lamps.js";

export const navy = 0x152c47,
  tire = 0x202536,
  ivory = 0xfff4ce,
  red = 0xed3021,
  brick = 0xb61c17,
  gold = 0xffb916,
  blue = 0x138ade,
  glass = 0x76dcf7,
  green = 0x008764,
  maple = 0xffcb82,
  white = 0xfffdf1,
  steel = 0xadbfca;

// Windows and lamps darken their daytime colour as warm light comes on.
export const lampGlow = new T.Color(0xffb34a);
export const glassDimming = 0.82;

// Every surface that faces away from the sun is dark with or without a shadow
// map, so only filter it on the lit side. The frozen map also has no weight
// at night. Most of the remaining pixels are fully lit or fully shaded: when
// the corners and centre of the filter agree, skip its other twelve samples.
const directional =
  "( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap";
const lighting = T.ShaderChunk.lights_fragment_begin.replace(
  directional,
  "( receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? getShadow( directionalShadowMap",
);
const taps = T.ShaderChunk.shadowmap_pars_fragment;
const kernel =
  "shadow = (\n\t\t\t\ttexture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy0 )";
const shadows = taps
  .replace(
    "float shadow = 1.0;",
    "if (shadowIntensity == 0.0) return 1.0; float shadow = 1.0;",
  )
  .replace(
    kernel,
    `float corners =
      texture2DCompare(shadowMap, shadowCoord.xy + vec2(dx0, dy0), shadowCoord.z) +
      texture2DCompare(shadowMap, shadowCoord.xy + vec2(dx1, dy0), shadowCoord.z) +
      texture2DCompare(shadowMap, shadowCoord.xy, shadowCoord.z) +
      texture2DCompare(shadowMap, shadowCoord.xy + vec2(dx0, dy1), shadowCoord.z) +
      texture2DCompare(shadowMap, shadowCoord.xy + vec2(dx1, dy1), shadowCoord.z);
    if (corners == 0.0 || corners == 5.0) shadow = corners * 0.2;
    else ` + kernel,
  );
if (
  !lighting.includes("geometryNormal, directLight") ||
  !shadows.includes("corners")
)
  throw new Error("Three.js changed the shader source patched here");

// Merged toys carry vertex colors. Separate pieces (flashing lenses, etc.)
// multiply their uniform color by white instead, using the same GPU program.
// The finish attribute holds a surface's metalness and the power of the light
// behind it. Negative metalness marks paint without a glossy reflection.
// Opaque paint always has alpha 1. Only the shelter glass needs blending.
// The same program draws the toys with and without ray tracing. On an iPhone,
// which links one program after another, a second one takes as long as this one.
export const matte = -1,
  foliage = -0.5;
const maxWatts = 4;
const { r, g, b } = lampGlow;
class ToyPaint extends T.MeshPhongMaterial {
  // Whether to add the ray buffers. Only the tracer turns this on.
  traced = { value: false };
  onBeforeCompile(shader) {
    Object.assign(shader.uniforms, lampUniforms);
    shader.vertexShader =
      `attribute vec2 finish;
      varying vec2 vFinish;
      uniform float dusk;
      ` +
      shader.vertexShader.replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        vFinish = finish;
        if (finish.y > 0.0) vColor *= 1.0 - dusk * ${glassDimming};`,
      );
    shader.fragmentShader =
      "varying vec2 vFinish;\n" +
      lampDeclarations +
      shader.fragmentShader
        .replace("#include <lights_fragment_begin>", lighting + lampLighting)
        .replace("#include <shadowmap_pars_fragment>", shadows)
        .replace(
          "#include <emissivemap_fragment>",
          `totalEmissiveRadiance += vec3(${[r, g, b].map((c) => c.toFixed(6))}) * (dusk * vFinish.y * ${maxWatts}.0);`,
        );
    addRays(shader, this.traced);
  }
  constructor(options) {
    super({ vertexColors: true, blending: T.NoBlending, ...options });
    this.defaultAttributeValues = { color: [1, 1, 1], finish: [0, 0] };
  }
}
// Three only builds its own shadow program during the first draw, which then
// waits for it. This one does the same work and can link along with the others.
export const shadowPaint = new T.RawShaderMaterial({
  glslVersion: T.GLSL3,
  vertexShader: `
in vec3 position;
uniform mat4 modelViewMatrix, projectionMatrix;
out vec2 depth;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  depth = gl_Position.zw;
}`,
  fragmentShader: `
precision highp float;
in vec2 depth;
out vec4 encoded;
#include <packing>
void main() {
  encoded = packDepthToRGBA(0.5 * depth.x / depth.y + 0.5);
}`,
});
const paint = new ToyPaint({
  specular: 0x26221f,
  shininess: 25,
});
const materials = new Map();
export function group(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
export function part(p, geo, c, x, y, z) {
  if (!materials.has(c))
    materials.set(c, new ToyPaint({ color: c, specular: 0x222222 }));
  const m = new T.Mesh(geo, materials.get(c));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  m.customDepthMaterial = shadowPaint;
  m.userData.solid = true;
  p.add(m);
  return m;
}
export function box(p, c, x, y, z, w, h, d, r = 0) {
  return part(
    p,
    r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d),
    c,
    x,
    y,
    z,
  );
}
export function cyl(p, c, x, y, z, r, h, axis = "y", top = r, n = 24) {
  const m = part(p, new T.CylinderGeometry(top, r, h, n), c, x, y, z);
  if (axis === "z") m.rotation.x = Math.PI / 2;
  if (axis === "x") m.rotation.z = -Math.PI / 2;
  return m;
}
export function ball(p, c, x, y, z, w, h = w, d = w) {
  return part(p, new T.SphereGeometry(1, 16, 12).scale(w, h, d), c, x, y, z);
}
export function rod(p, c, a, b, r) {
  const start = new T.Vector3(...a),
    end = new T.Vector3(...b);
  const m = cyl(
    p,
    c,
    ...start.clone().lerp(end, 0.5).toArray(),
    r,
    start.distanceTo(end),
    "y",
    r,
    8,
  );
  m.quaternion.setFromUnitVectors(
    new T.Vector3(0, 1, 0),
    end.sub(start).normalize(),
  );
  return m;
}

const maxInt16 = 32767;
export function setFinish(geometry, shine) {
  const finish = new Int16Array(geometry.attributes.position.count * 2);
  for (let i = 0; i < finish.length; i += 2) finish[i] = maxInt16 * shine;
  geometry.setAttribute("finish", new T.BufferAttribute(finish, 2, true));
}

// Grass, trees and other mostly green paint reflect too little to trace.
function isGreen({ r, g, b }) {
  return g >= Math.max(r, b) * 1.22;
}

// Copy the pieces into one geometry, transformed and painted. Writing straight
// to the final buffers is several times faster than merging copies of each.
// With a view direction, the triangles facing the camera come first. Returns
// the number of indices to draw from there.
function merge(pieces, view) {
  let vertices = 0,
    indices = 0;
  for (const { geo } of pieces) {
    const { count } = geo.attributes.position;
    vertices += count;
    indices += geo.index?.count ?? count;
  }
  const position = new Float32Array(vertices * 3),
    normal = new Float32Array(vertices * 3),
    colors = new Float32Array(vertices * 3),
    finish = new Int16Array(vertices * 2),
    index = new (vertices > 65535 ? Uint32Array : Uint16Array)(indices);
  const normalMatrix = new T.Matrix3();
  let base = 0,
    front = 0,
    back = indices;
  for (const { geo, local, color, shine, watts } of pieces) {
    const { count } = geo.attributes.position;
    const from = geo.attributes.position.array,
      normals = geo.attributes.normal.array;
    const m = local.elements,
      n = normalMatrix.getNormalMatrix(local).elements;
    const { r, g, b } = color;
    const metal = maxInt16 * shine,
      power = (maxInt16 * watts) / maxWatts;
    for (let i = 0; i < count; i++) {
      const at = 3 * i,
        to = 3 * (base + i);
      const x = from[at],
        y = from[at + 1],
        z = from[at + 2];
      position[to] = m[0] * x + m[4] * y + m[8] * z + m[12];
      position[to + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      position[to + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const u = normals[at],
        v = normals[at + 1],
        w = normals[at + 2];
      const nx = n[0] * u + n[3] * v + n[6] * w,
        ny = n[1] * u + n[4] * v + n[7] * w,
        nz = n[2] * u + n[5] * v + n[8] * w;
      const scale = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      normal[to] = nx * scale;
      normal[to + 1] = ny * scale;
      normal[to + 2] = nz * scale;
      colors[to] = r;
      colors[to + 1] = g;
      colors[to + 2] = b;
      finish[2 * (base + i)] = metal;
      finish[2 * (base + i) + 1] = power;
    }
    // The custom triangle meshes have no index.
    const corners = geo.index?.array;
    const length = corners?.length ?? count;
    for (let i = 0; i < length; i += 3) {
      const a = base + (corners ? corners[i] : i),
        b = base + (corners ? corners[i + 1] : i + 1),
        c = base + (corners ? corners[i + 2] : i + 2);
      let to = front;
      // Keep edge-on triangles in front. The GPU makes the final decision.
      if (view && facing(position, 3 * a, 3 * b, 3 * c, view) < -1e-7)
        to = back -= 3;
      else front += 3;
      index[to] = a;
      index[to + 1] = b;
      index[to + 2] = c;
    }
    base += count;
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(new T.BufferAttribute(index, 1));
  geometry.setAttribute("position", new T.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new T.BufferAttribute(normal, 3));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setAttribute("finish", new T.BufferAttribute(finish, 2, true));
  return { geometry, front };
}
function facing(p, a, b, c, view) {
  const ux = p[b] - p[a],
    uy = p[b + 1] - p[a + 1],
    uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a],
    vy = p[c + 1] - p[a + 1],
    vz = p[c + 2] - p[a + 2];
  return (
    (uy * vz - uz * vy) * view.x +
    (uz * vx - ux * vz) * view.y +
    (ux * vy - uy * vx) * view.z
  );
}

// Bake fixed parts of each toy into one mesh. Hinges, wheels and shutters stay
// independent. Pass the camera for scenery that never turns. It is drawn
// nearest first and without its far side, so the GPU can reject hidden
// surfaces before shading them.
export function bake(g, metals, camera) {
  const parts = [],
    glazing = [],
    pieces = [];
  const view =
    camera && new T.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
  const center = new T.Vector3();
  g.updateWorldMatrix(true, true);
  const inverse = g.matrixWorld.clone().invert();
  g.traverse((m) => {
    if (!m.userData.solid) return;
    const { color } = m.material,
      { watts = 0 } = m.userData;
    const local = new T.Matrix4().multiplyMatrices(inverse, m.matrixWorld);
    if (rayGeometry) {
      let surface = m.material;
      if (watts) {
        // The tracer needs the glass colour outside the shader.
        surface = {
          color: color.clone(),
          emissive: new T.Color(),
          day: color,
          watts,
        };
        glazing.push(surface);
      }
      recordPart(parts, m, local, surface);
    }
    // Preserve each part's finish without splitting the toy into more draw calls.
    const shine = m.userData.matte
      ? matte
      : (metals?.get(color.getHex()) ?? (isGreen(color) ? foliage : 0));
    const depth = view ? center.setFromMatrixPosition(local).dot(view) : 0;
    pieces.push({ m, geo: m.geometry, local, color, shine, watts, depth });
  });
  if (!pieces.length) return;
  if (view) pieces.sort((a, b) => b.depth - a.depth);
  const { geometry, front } = merge(pieces, view);
  const model = new T.Mesh(geometry, paint);
  for (const { m } of pieces) prune(m, g);
  if (view) {
    // Shadows still need the sides that only the sun can see.
    geometry.setDrawRange(0, front);
    model.onBeforeShadow = () => geometry.setDrawRange(0, Infinity);
    model.onAfterShadow = () => geometry.setDrawRange(0, front);
  }
  if (rayGeometry) bindParts(model, parts);
  model.userData.glazing = glazing;
  model.castShadow = model.receiveShadow = true;
  model.customDepthMaterial = shadowPaint;
  g.add(model);
  return model;
}
// Drop the groups left empty by baking. Three would visit them every frame.
function prune(object, top) {
  while (object !== top && !object.children.length) {
    const { parent } = object;
    object.removeFromParent();
    object = parent;
  }
}

// Combine flat decals in one draw call, sorted by the centre of the batch.
export function fuse(g, geometries, material) {
  if (!geometries.length) return;
  const merged = mergeGeometries(geometries);
  merged.computeBoundingSphere();
  const mesh = new T.Mesh(merged, material);
  mesh.position.copy(merged.boundingSphere.center);
  merged.translate(...mesh.position.clone().negate().toArray());
  g.add(mesh);
  return mesh;
}

// Keep Three from rebuilding matrices that never change again.
export function freeze(root, moving = []) {
  root.updateMatrixWorld();
  root.traverse((m) => {
    m.matrixAutoUpdate = false;
  });
  for (const m of moving) m.matrixAutoUpdate = true;
}
export function sign(g, text, color, x, y, z, w, h) {
  return placard(g, x, y, z, w, h, (ctx, width) => {
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "108px Lilita, sans-serif";
    ctx.fillText(text, width / 2, 66, width);
  });
}
export function placard(g, x, y, z, w, h, draw) {
  const canvas = document.createElement("canvas");
  canvas.height = 128;
  canvas.width = Math.round((128 * w) / h);
  draw(canvas.getContext("2d"), canvas.width, canvas.height);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const m = new T.Mesh(new T.PlaneGeometry(w, h), new Picture({ map }));
  g.add(m);
  m.position.set(x, y, z);
  return m;
}

// Ambient contact shading has no direction. Neutral black keeps the colour
// of the surface and its illumination, including cool blue moonlight.
const shadowCanvas = document.createElement("canvas");
shadowCanvas.width = shadowCanvas.height = 64;
const ctx = shadowCanvas.getContext("2d"),
  grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
grad.addColorStop(0, "#00000078");
grad.addColorStop(0.5, "#00000037");
grad.addColorStop(1, "#00000000");
ctx.fillStyle = grad;
ctx.fillRect(0, 0, 64, 64);
const shade = new Picture({
  map: new T.CanvasTexture(shadowCanvas),
});
export function shadow(p, x, y, z, w, d) {
  // Stretch only the centre of a long footprint. This keeps the shading
  // under both axles while the ends still fall off like a round shadow.
  const long = w > d * 1.6;
  const plane = new T.PlaneGeometry(w, d, long ? 3 : 1);
  if (long) {
    const { uv } = plane.attributes;
    for (let i = 0; i < uv.count; i++) {
      if (uv.getX(i) > 0 && uv.getX(i) < 1) uv.setX(i, 0.5);
    }
  }
  const m = new T.Mesh(plane, shade);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  // Shade the ground before anything transparent above it.
  m.renderOrder = -1;
  p.add(m);
}
export function bakeShadows(g) {
  const planes = [];
  g.updateWorldMatrix(true, true);
  const inverse = g.matrixWorld.clone().invert();
  g.traverse((m) => {
    if (m.material === shade) planes.push(m);
  });
  const merged = fuse(
    g,
    planes.map((m) => {
      const local = new T.Matrix4().multiplyMatrices(inverse, m.matrixWorld);
      return m.geometry.applyMatrix4(local);
    }),
    shade,
  );
  for (const m of planes) prune(m, g);
  if (merged) merged.renderOrder = -1;
}
