import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rayGeometry, recordPart, bindParts } from "./rays/solids.js";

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

// Our point lights all use inverse-square falloff. Use the squared distance
// directly instead of evaluating a variable exponent for every lamp.
const lights = T.ShaderChunk.lights_pars_begin.replace(
  "light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );",
  `float d2 = dot(lVector,lVector);
  light.color *= pow2(saturate(1.0 - pow2(d2 / pow2(pointLight.distance)))) / max(d2, 0.01);`,
);
// At night the shadow map is frozen and has zero weight. Avoid sampling
// all 17 texels of the daytime PCF filter for each fragment.
const shadows = T.ShaderChunk.shadowmap_pars_fragment.replace(
  "float shadow = 1.0;",
  "if (shadowIntensity == 0.0) return 1.0; float shadow = 1.0;",
);

// Merged toys carry vertex colors. Separate pieces (windows, lamps, etc.)
// multiply their uniform color by white instead, using the same GPU program.
// Opaque paint always has alpha 1. Only the shelter glass needs blending.
class ToyPaint extends T.MeshPhongMaterial {
  onBeforeCompile(shader) {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_pars_begin>", lights)
      .replace("#include <shadowmap_pars_fragment>", shadows);
  }
  constructor(options) {
    super({ vertexColors: true, blending: T.NoBlending, ...options });
    this.defaultAttributeValues = { color: [1, 1, 1], metalness: [0] };
  }
}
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

// Bake fixed parts of each toy into one mesh. Hinges, wheels and shutters stay independent.
export function bake(g, metals) {
  const parts = [];
  const geometries = [],
    remove = [];
  g.updateWorldMatrix(true, true);
  const inverse = g.matrixWorld.clone().invert();
  g.traverse((m) => {
    if (!m.userData.solid) return;
    const geo = m.geometry;
    // Keep shared vertices through merging and upload. mergeGeometries
    // needs consistent indexing, including the custom triangle meshes.
    if (!geo.index) {
      const indices = new Uint32Array(geo.attributes.position.count);
      for (let i = 0; i < indices.length; i++) indices[i] = i;
      geo.setIndex(new T.BufferAttribute(indices, 1));
    }
    geo.deleteAttribute("uv");
    const local = new T.Matrix4().multiplyMatrices(inverse, m.matrixWorld);
    if (rayGeometry) recordPart(parts, m, local);
    geo.applyMatrix4(local);
    const count = geo.attributes.position.count,
      colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) m.material.color.toArray(colors, i * 3);
    geo.setAttribute("color", new T.BufferAttribute(colors, 3));
    // Preserve each part's finish without splitting the toy into more draw calls.
    if (rayGeometry && metals) {
      const amount = metals.get(m.material.color.getHex()) ?? 0;
      geo.setAttribute(
        "metalness",
        new T.BufferAttribute(new Float32Array(count).fill(amount), 1),
      );
    }
    geometries.push(geo);
    remove.push(m);
  });
  if (!geometries.length) return;
  for (const m of remove) m.removeFromParent();
  const model = new T.Mesh(mergeGeometries(geometries), paint);
  if (rayGeometry) bindParts(model, parts);
  model.castShadow = model.receiveShadow = true;
  g.add(model);
  return model;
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
  const m = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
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
const shade = new T.MeshBasicMaterial({
  map: new T.CanvasTexture(shadowCanvas),
  transparent: true,
  depthWrite: false,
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
  p.add(m);
}
