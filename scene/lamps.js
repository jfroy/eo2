import * as T from "three";

// The town has sixteen small lights and at most a few reach any pixel. Three
// evaluates every light in the scene for every pixel, even those with no power
// at noon, and builds new shaders when a fire truck and its lights leave the
// scene. Keep these lamps out of Three's list. Each frame lists the lit ones by
// the part of the picture they can reach, and the paint shader only visits the
// lamps listed for its own cell. This relies on the orthographic camera.
export class Lamp extends T.Object3D {
  isLamp = true;
  intensity = 0;
  constructor(color, distance) {
    super();
    this.color = new T.Color(color);
    this.distance = distance;
    this.decay = 2;
  }
}
// The beam points at a target, which can be parented to the same vehicle.
export class Beam extends Lamp {
  target = new T.Object3D();
  constructor(color, distance, angle, penumbra, decay) {
    super(color, distance);
    Object.assign(this, { angle, penumbra, decay });
  }
}

const maxLamps = 16;
const columns = 32,
  rows = 16;
// Two integers per cell hold up to twelve lamp numbers of five bits each,
// counted from one. Zero ends the list.
const perCell = 12;
const cells = new Uint32Array(2 * columns * rows);
const listed = new Uint8Array(columns * rows);
const grid = new T.DataTexture(
  cells,
  columns,
  rows,
  T.RGIntegerFormat,
  T.UnsignedIntType,
);
grid.needsUpdate = true;
const vectors = () => ({ value: new Float32Array(4 * maxLamps) });
export const lampUniforms = {
  // Evening progress from 0 to 1. Drives the glass baked into the toys.
  dusk: { value: 0 },
  lampGrid: { value: grid },
  // Scale and offset from view position to grid cell.
  lampCell: { value: new T.Vector4() },
  // View position and squared range.
  lampAt: vectors(),
  // Colour and half the decay exponent.
  lampColor: vectors(),
  // Direction back to the lamp, then the cosines at both edges of its cone.
  lampAim: vectors(),
  lampCone: vectors(),
};

const position = new T.Vector3(),
  aim = new T.Vector3(),
  end = new T.Vector3();
function shown(object) {
  for (; object; object = object.parent) if (!object.visible) return false;
  return true;
}

// Add the lamp to every cell its range touches, one row of cells at a time.
function list(number, { x, y }, range) {
  const {
    x: scaleX,
    y: scaleY,
    z: left,
    w: bottom,
  } = lampUniforms.lampCell.value;
  const cx = x * scaleX + left,
    cy = y * scaleY + bottom;
  // Leave a little room for positions interpolated just outside a triangle.
  const width = range * scaleX + 0.1,
    height = range * scaleY + 0.1;
  const top = Math.min(rows - 1, Math.floor(cy + height));
  for (let row = Math.max(0, Math.floor(cy - height)); row <= top; row++) {
    const away = Math.max(0, row - cy, cy - row - 1) / height;
    const half = width * Math.sqrt(Math.max(0, 1 - away * away));
    const last = Math.min(columns - 1, Math.floor(cx + half));
    for (let i = Math.max(0, Math.floor(cx - half)); i <= last; i++) {
      const cell = row * columns + i;
      const slot = listed[cell];
      if (slot === perCell) continue;
      listed[cell]++;
      cells[2 * cell + (slot < 6 ? 0 : 1)] |= number << (5 * (slot % 6));
    }
  }
}

let lit = 0;
function gather(lamps, camera) {
  const view = camera.matrixWorldInverse;
  const m = camera.projectionMatrix.elements;
  const { lampCell, lampAt, lampColor, lampAim, lampCone } = lampUniforms;
  lampCell.value.set(
    (m[0] * columns) / 2,
    (m[5] * rows) / 2,
    ((m[12] + 1) * columns) / 2,
    ((m[13] + 1) * rows) / 2,
  );
  if (lit) {
    cells.fill(0);
    listed.fill(0);
    grid.needsUpdate = true;
  }
  lit = 0;
  for (const lamp of lamps) {
    if (!(lamp.intensity > 0) || lit === maxLamps || !shown(lamp)) continue;
    const { color, intensity, distance, target } = lamp;
    const i = 4 * lit++;
    position.setFromMatrixPosition(lamp.matrixWorld);
    if (target) {
      aim
        .copy(position)
        .sub(end.setFromMatrixPosition(target.matrixWorld))
        .transformDirection(view);
      lampCone.value[i] = Math.cos(lamp.angle);
      lampCone.value[i + 1] = Math.cos(lamp.angle * (1 - lamp.penumbra));
    } else {
      // Every direction is inside this cone.
      aim.set(0, 0, 0);
      lampCone.value[i] = -3;
      lampCone.value[i + 1] = -2;
    }
    aim.toArray(lampAim.value, i);
    position.applyMatrix4(view).toArray(lampAt.value, i);
    lampAt.value[i + 3] = distance ** 2;
    lampColor.value[i] = color.r * intensity;
    lampColor.value[i + 1] = color.g * intensity;
    lampColor.value[i + 2] = color.b * intensity;
    lampColor.value[i + 3] = lamp.decay / 2;
    list(lit, position, distance);
    grid.needsUpdate = true;
  }
}

// Refresh the view positions once the toys have moved, before every render.
export function connectLamps(scene) {
  const lamps = [];
  scene.traverse((m) => {
    if (m.isLamp) lamps.push(m);
  });
  scene.onBeforeRender = (renderer, _, camera) => {
    if (!scene.overrideMaterial) gather(lamps, camera);
  };
}

export const lampDeclarations = `
uniform float dusk;
uniform highp usampler2D lampGrid;
uniform vec4 lampCell;
uniform vec4 lampAt[${maxLamps}], lampColor[${maxLamps}];
uniform vec4 lampAim[${maxLamps}], lampCone[${maxLamps}];
`;
// Runs after Three's lights and reuses their declarations. Every contribution
// skipped here is exactly zero, so the early exits don't change the picture.
export const lampLighting = `
uvec2 lampList = texelFetch(lampGrid, clamp(
  ivec2(geometryPosition.xy * lampCell.xy + lampCell.zw),
  ivec2(0), ivec2(${columns - 1}, ${rows - 1})), 0).rg;
for (int n = 0; n < ${perCell} && lampList.x != 0u; n++) {
  int i = int(lampList.x & 31u) - 1;
  lampList = uvec2((lampList.x >> 5) | ((lampList.y & 31u) << 25), lampList.y >> 5);
  vec4 at = lampAt[i];
  vec3 ray = at.xyz - geometryPosition;
  float d2 = dot(ray, ray);
  float reach = d2 / at.w;
  if (reach >= 1.0 || dot(ray, geometryNormal) <= 0.0) continue;
  directLight.direction = ray * inversesqrt(d2);
  float cone = dot(directLight.direction, lampAim[i].xyz);
  vec2 edge = lampCone[i].xy;
  if (cone <= edge.x) continue;
  vec4 paint = lampColor[i];
  directLight.color = paint.rgb * smoothstep(edge.x, edge.y, cone) *
    pow2(1.0 - pow2(reach)) / max(pow(d2, paint.w), 0.01);
  RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
}
`;
