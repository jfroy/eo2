import { lit, lantern, signalLight } from "./lighting.js";
import { road } from "./motion.js";
import { rayGeometry } from "./rays/solids.js";
import * as T from "three";
import {
  box,
  cyl,
  ball,
  rod,
  group,
  part,
  bake,
  sign,
  placard,
  shadow,
  navy,
  ivory,
  red,
  brick,
  gold,
  blue,
  glass,
  green,
  maple,
  white,
  steel,
} from "./model.js";

function tree(g, x, z, height, pine = false) {
  const p = group(g, x, 0, z);
  p.scale.setScalar(height / 3);
  cyl(p, 0x97522e, 0, 0.57, 0, 0.16, 1.14);
  if (pine) {
    cyl(p, 0x007454, 0, 1.3, 0, 1, 1.55, "y", 0.22, 14);
    cyl(p, green, 0, 1.91, 0, 0.83, 1.39, "y", 0.13, 14);
    cyl(p, 0x29ab62, 0, 2.45, 0, 0.66, 1.26, "y", 0.045, 14);
  } else {
    ball(p, 0x54b738, 0, 1.91, 0, 0.92, 1.28, 0.92);
    for (const [a, b] of [
      [0.1, 1.8],
      [0.45, 2.4],
      [-0.48, 2.05],
    ])
      ball(p, red, a, b, 0.79, 0.13);
  }
  shadow(p, 0, 0.019, 0, 2.8, 2.8);
}

function station(town) {
  const p = group(town, -8.62, 0, -1);
  shadow(p, 0, 0.015, 0, 10, 6);
  box(p, 0xbe7241, 0, 0.22, 0, 7.67, 0.42, 3.87, 0.11);
  box(p, maple, 0, 0.47, 0, 7.94, 0.16, 4.02, 0.07);
  box(p, 0xffbb26, 0, 1.84, -0.36, 6.26, 2.6, 2.34, 0.07);
  for (const x of [-2.31, -1.42, 1.42, 2.31]) {
    box(p, ivory, x, 1.85, 0.84, 0.77, 1.46, 0.13, 0.05);
    box(p, navy, x, 1.85, 0.91, 0.62, 1.24, 0.04);
    lit(box(p, glass, x + 0.04, 1.79, 0.94, 0.54, 1.11, 0.03), 1.55, 1.4);
    box(p, white, x, 2.07, 0.97, 0.65, 0.078, 0.08);
  }
  box(p, green, 0, 1.5, 0.87, 1.48, 1.95, 0.16, 0.06);
  for (const s of [-1, 1]) {
    lit(box(p, glass, s * 0.352, 1.86, 0.96, 0.53, 0.94, 0.06), 1.1);
    ball(p, gold, s * 0.137, 1.27, 1, 0.07);
    for (const x of [0.95, 3.25]) {
      box(p, ivory, x * s, 1.81, 1.56, 0.18, 2.56, 0.19, 0.04);
      box(p, green, x * s, 0.82, 1.56, 0.26, 0.57, 0.26, 0.04);
    }
    const roof = box(
      p,
      0xd33c1b,
      0,
      3.39,
      -0.19 + 1.06 * s,
      7.6,
      0.29,
      2.43,
      0.08,
    );
    roof.rotation.x = s * 0.37;
    for (let i = -8; i <= 8; i++)
      box(
        p,
        red,
        i * 0.439,
        3.52,
        -0.19 + s * 1.06,
        0.09,
        0.115,
        2.4,
        0.035,
      ).rotation.x = s * 0.37;
  }
  box(p, ivory, 0, 2.86, 1.85, 7.54, 0.26, 0.22, 0.05);
  box(p, navy, 0, 3.03, 2, 4.95, 0.9, 0.2, 0.12);
  sign(p, "THEODORE", "#fff4cb", 0, 3.02, 2.11, 4.48, 0.83);
  box(p, gold, 0, 4.27, 0.64, 2.14, 2.25, 1.72, 0.1);
  cyl(p, red, 0, 5.76, 0.46, 1.78, 0.84, "y", 0.22, 4).rotation.y = Math.PI / 4;
  cyl(p, ivory, 0, 6.39, 0.64, 0.047, 0.86);
  box(p, red, 0.43, 6.57, 0.64, 0.85, 0.46, 0.08, 0.04);
  // Mount the dial facing slightly upward so the time reads clearly from the track.
  const dial = group(p, 0, 4.36, 1.82);
  dial.rotation.x = -0.34;
  cyl(dial, navy, 0, 0, 0, 0.816, 0.21, "z", 0.816, 48);
  lit(cyl(dial, ivory, 0, 0, 0.12, 0.709, 0.055, "z", 0.709, 48), 1.3);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    box(
      dial,
      navy,
      0.605 * Math.sin(a),
      0.605 * Math.cos(a),
      0.15,
      i % 3 === 0 ? 0.068 : 0.049,
      i % 3 === 0 ? 0.142 : 0.081,
      0.015,
    ).rotation.z = -a;
  }
  const hands = [
    [0.36, 0.111, navy],
    [0.53, 0.076, navy],
    [0.611, 0.044, red],
  ].map(([length, w, c], i) => {
    const pivot = group(dial, 0, 0, 0.175 + i * 0.027);
    const tail = i === 2 ? 0.16 : 0.035;
    box(pivot, c, 0, (length - tail) / 2, 0, w, length + tail, 0.023, 0.01);
    bake(pivot);
    pivot.children[0].castShadow = false;
    return pivot;
  });
  cyl(dial, red, 0, 0, 0.25, 0.081, 0.031, "z");
  for (const [x, c] of [
    [-2.63, blue],
    [-1.98, red],
    [2.51, green],
  ]) {
    box(p, navy, x, 1.15, 1.39, 0.28, 0.18, 0.15, 0.06);
    box(p, c, x, 0.85, 1.39, 0.58, 0.63, 0.4, 0.065);
    box(p, gold, x, 0.85, 1.39, 0.12, 0.645, 0.42);
  }
  for (let j = 0; j < 2; j++) {
    const x = -11.5 + j * 6.2;
    cyl(town, navy, x, 1.22, 1.61, 0.059, 2.44);
    cyl(town, navy, x, 0.25, 1.61, 0.14, 0.5);
    lit(ball(town, ivory, x, 2.53, 1.61, 0.25, 0.34, 0.25), 2.8, 2.6);
    lantern(town, x, 2.45, 1.77, 5.4);
    shadow(town, x, 0.014, 1.61, 0.76, 0.6);
    cyl(town, navy, x, 2.86, 1.61, 0.32, 0.26, "y", 0.05);
  }
  return hands;
}

function firehouse(town) {
  const p = group(town, 8.05, 0, -1.85);
  shadow(p, 0, 0.02, -1, 9, 6);
  box(p, brick, 0, 2, -3.04, 6.9, 4, 0.18);
  box(p, 0x40232a, 0, 1.4, -2.98, 6.7, 2.8, 0.1);
  box(p, 0x474350, 0, 0.028, -1.46, 6.74, 0.1, 3.08);
  for (const x of [-3.26, 0, 3.26]) {
    box(p, red, x, 1.42, -1.47, 0.5, 2.84, 3.18, 0.05);
    box(p, ivory, x, 1.42, 0.16, 0.5, 2.84, 0.14);
    box(p, navy, x, 0.2, 0.2, 0.55, 0.4, 0.19);
    box(p, navy, x, 2.17, 0.245, 0.24, 0.49, 0.14, 0.06);
    lit(box(p, gold, x, 2.17, 0.32, 0.18, 0.34, 0.08), 2.7, 1.52);
    lantern(p, x, 2.16, 0.68, 3.7, 4.6);
  }
  box(p, red, 0, 3.6, -1.45, 7.04, 1.96, 3.22, 0.11);
  box(p, ivory, 0, 2.66, 0.18, 7.15, 0.2, 0.29, 0.04);
  box(p, navy, 0, 4.62, -1.42, 7.44, 0.3, 3.64, 0.09);
  box(p, ivory, 0, 4.41, -1.42, 7.29, 0.17, 3.53, 0.06);
  for (const x of [-2.86, -2.13, -1.4, 1.4, 2.13, 2.86]) {
    box(p, ivory, x, 4.01, 0.18, 0.58, 0.54, 0.1);
    lit(box(p, navy, x, 4, 0.24, 0.42, 0.39, 0.05), 1.46, 1.25);
  }
  sign(p, "APOLLO", "#fff7cf", 0, 3.21, 0.18, 3.9, 0.92);
  for (const side of [-1, 1]) {
    box(p, ivory, side * 2.22, 3.29, 0.18, 0.89, 0.085, 0.04);
    box(p, ivory, side * 2.12, 3.1, 0.18, 0.69, 0.085, 0.04);
  }
  box(p, red, 0, 4.6, -0.18, 1.92, 1.81, 1.15, 0.18);
  cyl(p, navy, 0, 4.73, 0.42, 0.97, 0.17, "z");
  cyl(p, gold, 0, 4.73, 0.53, 0.83, 0.13, "z");
  cyl(p, brick, 0, 4.73, 0.6, 0.671, 0.09, "z");
  sign(p, "2", "#fff4cb", 0, 4.73, 0.66, 0.92, 1.28);
  for (const x of [-3, 3]) {
    for (let i = 0; i < 3; i++)
      box(
        p,
        brick,
        x + (i % 2 ? 0.04 : -0.06),
        2.98 + i * 0.25,
        0.17,
        0.32,
        0.12,
        0.03,
      );
  }
  for (const x of [-4, 4]) {
    shadow(p, x, 0.014, 0.42, 0.95, 0.78);
    cyl(p, red, x, 0.45, 0.42, 0.16, 0.9);
    cyl(p, brick, x, 0.56, 0.42, 0.2, 0.15);
    ball(p, red, x, 0.87, 0.42, 0.21);
    cyl(p, red, x, 0.61, 0.42, 0.12, 0.66, "x");
    cyl(p, ivory, x, 0.65, 0.42, 0.08, 0.4, "z");
  }
  // Each shutter retracts into the lintel.
  return [-1.65, 1.65].map((x) => {
    const shutter = group(p, x, 2.57, 0.02);
    for (let i = 0; i < 8; i++)
      box(shutter, 0x476079, 0, -0.16 - i * 0.316, 0, 2.84, 0.301, 0.145, 0.03);
    for (const x of [-0.9, 0, 0.9])
      lit(box(shutter, glass, x, -0.81, 0.072, 0.66, 0.19, 0.03, 0.04), 0.75);
    box(shutter, ivory, 0, -2.47, 0.085, 2.82, 0.13, 0.06);
    bake(shutter);
    return shutter;
  });
}

function band(g, path, from, to, depth, y, c) {
  const n = Math.ceil(path.length * 5);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const [x, z, a] = path.at((i / n) * path.length);
    for (const d of [from, to]) {
      pts.push([x + Math.sin(a) * d, z + Math.cos(a) * d]);
    }
  }
  const positions = [];
  function quad(a, b, c, d) {
    for (const v of [a, b, c, c, b, d]) positions.push(...v);
  }
  for (let i = 0; i < 2 * n; i += 2) {
    const row = (h) => pts.slice(i, i + 4).map(([x, z]) => [x, h, z]);
    const [a, b, e, f] = row(y),
      [l, m, r, s] = row(y - depth);
    quad(a, b, e, f);
    quad(b, m, f, s);
    quad(l, a, r, e);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  part(g, geometry, c, 0, 0, 0);
}
function track(ground, path) {
  band(ground, path, -0.94, 0.94, 0.22, 0.189, 0xd7883b);
  band(ground, path, -0.94, 0.94, 0.07, 0.247, maple);
  for (const s of [-1, 1]) {
    band(
      ground,
      path,
      0.63 * s - 0.104,
      0.63 * s + 0.104,
      0.01,
      0.256,
      0x985226,
    );
    band(
      ground,
      path,
      0.63 * s - 0.045,
      0.63 * s + 0.045,
      0.01,
      0.26,
      0xb97131,
    );
  }
  const count = Math.round(path.length / 3);
  for (let i = 0; i < count; i++) {
    const [x, z, a] = path.at((i * path.length) / count);
    const seam = group(ground, x, 0.25, z);
    seam.rotation.y = a;
    box(seam, 0xbe7536, 0, 0, 0, 0.029, 0.012, 1.86);
    box(seam, 0xc07a33, 0.11, 0, 0, 0.22, 0.014, 0.14);
    cyl(seam, 0xc07a33, 0.28, 0.004, 0, 0.155, 0.01);
    box(seam, maple, 0.105, 0.01, 0, 0.23, 0.01, 0.089);
    cyl(seam, maple, 0.28, 0.013, 0, 0.127, 0.01);
  }
}
function street(p, pavement) {
  band(p, road, -1.29, 1.29, 0.08, 0.061, ivory);
  band(pavement, road, -1.2, 1.2, 0.04, 0.075, 0x78899b);
  for (let i = 2.5; i < road.length - 2; i += 1.28) {
    const [x, z, a] = road.at(i);
    box(pavement, ivory, x, 0.079, z, 0.6, 0.01, 0.087).rotation.y = a;
  }
  tree(p, -1.6, 1.45, 1.67, true);
  for (const [x, z] of [
    [1.4, 1.42],
    [2.38, 1.4],
    [3.5, 1.45],
  ]) {
    ball(p, 0x57b737, x, 0.24, z, 0.52, 0.46, 0.45);
    shadow(p, x, 0.014, z, 1.47, 1.28);
    ball(p, gold, x, 0.6, z + 0.17, 0.12);
  }
}

function schoolRoad(ground, pavement, route, unit) {
  // A strip of grass joins the road to the distant hillside.
  band(ground, route, -1.5 * unit, 5.65 * unit, 0.05, -0.008, 0x91c95a);
  band(ground, route, -1.21 * unit, 1.21 * unit, 0.05, 0.034, ivory);
  band(pavement, route, -1.12 * unit, 1.12 * unit, 0.035, 0.052, 0x84969e);
  for (let i = 0; i < route.length; i += 1.33 * unit) {
    const [x, z, a] = route.at(i);
    box(
      pavement,
      ivory,
      x,
      0.061,
      z,
      0.62 * unit,
      0.012,
      0.074 * unit,
    ).rotation.y = a;
  }
  muniShelter(ground, route, unit);
}

// A toy transit diagram, printed on a single backlit panel.
function drawTransitMap(ctx, width, height) {
  ctx.fillStyle = "#fff9e7";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#aedfba";
  ctx.fillRect(4, 79, 25, 18);
  ctx.fillRect(51, 36, 26, 27);
  ctx.fillStyle = "#b7e3fa";
  ctx.fillRect(63, 76, 19, 52);
  ctx.fillStyle = "#e94229";
  ctx.fillRect(0, 0, width, 26);
  ctx.lineWidth = 6;
  ctx.lineJoin = "round";
  for (const [color, points] of [
    [
      "#1682d3",
      [
        [9, 42],
        [25, 42],
        [44, 61],
        [44, 82],
        [22, 104],
        [22, 119],
      ],
    ],
    [
      "#16976c",
      [
        [67, 33],
        [67, 61],
        [30, 61],
        [12, 79],
      ],
    ],
    [
      "#ec412a",
      [
        [10, 33],
        [10, 55],
        [37, 82],
        [66, 82],
        [66, 116],
      ],
    ],
  ]) {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...point);
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#173653";
  ctx.lineWidth = 3;
  for (const [x, y] of [
    [25, 42],
    [44, 61],
    [44, 82],
    [22, 104],
    [66, 82],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
}

// The curb follows the rising road. The red canopy undulates along its length.
function muniShelter(ground, route, unit) {
  const [x, z, a] = route.at(route.stop + 2.38 * unit);
  const p = group(
    ground,
    x + 2.04 * unit * Math.sin(a),
    0.04,
    z + 2.04 * unit * Math.cos(a),
  );
  p.rotation.y = a;
  p.scale.setScalar(unit * 0.87);
  box(p, 0xc4c9c6, 0, 0.055, 0, 3.42, 0.12, 1.48, 0.06);
  shadow(p, 0, 0.12, 0, 3.7, 1.75);

  // Posts, clear windscreen and the slatted seat.
  for (const x of [-1.42, 0.39, 1.42]) {
    cyl(p, steel, x, 1, -0.38, 0.054, 1.88);
    cyl(p, navy, x, 0.22, -0.38, 0.082, 0.24);
    rod(p, steel, [x, 1.85, -0.53], [x, 1.85, 0.49], 0.048);
  }
  const glassPanel = box(p, glass, -0.5, 0.98, -0.41, 1.79, 1.57, 0.05);
  glassPanel.userData.solid = false;
  glassPanel.material = glassPanel.material.clone();
  glassPanel.material.transparent = true;
  glassPanel.material.opacity = 0.45;
  glassPanel.castShadow = false;
  box(p, steel, -0.5, 1, -0.37, 1.8, 0.043, 0.04);
  for (const x of [-1.04, 0.03]) {
    box(p, navy, x, 0.31, 0.11, 0.086, 0.43, 0.31);
    box(p, steel, x, 0.56, -0.06, 0.069, 0.7, 0.065);
  }
  for (const y of [0.71, 0.88])
    box(p, 0xdb7330, -0.5, y, -0.02, 1.56, 0.12, 0.09, 0.028);
  box(p, maple, -0.5, 0.51, 0.16, 1.65, 0.14, 0.46, 0.05);
  // Backlit schematic with intersecting lines and transfer stops.
  box(p, navy, 0.91, 0.95, -0.1, 1, 1.52, 0.13, 0.05);
  placard(p, 0.91, 0.95, -0.025, 0.89, 1.4, drawTransitMap);

  const wave = new T.Shape();
  wave.moveTo(-1.69, 1.98);
  wave.bezierCurveTo(-0.46, 2.59, 0.44, 1.54, 1.69, 2.12);
  wave.lineTo(1.69, 1.96);
  wave.bezierCurveTo(0.44, 1.38, -0.46, 2.43, -1.69, 1.82);
  wave.closePath();
  part(
    p,
    new T.ExtrudeGeometry(wave, {
      depth: 1.35,
      bevelEnabled: false,
      curveSegments: 24,
    }),
    red,
    0,
    0,
    -0.68,
  );
  lit(box(p, ivory, -0.44, 1.72, 0.42, 1.82, 0.064, 0.09), 2);
  lantern(p, -0.28, 1.52, 0.56, 1.65, 2.9);
  box(p, brick, -0.79, 1.89, 0.7, 1.55, 0.55, 0.082, 0.07);
  sign(p, "ROY", "#fffdf3", -0.79, 1.89, 0.75, 1.41, 0.58);
}

// A play structure and swing set on the knoll behind the school road.
function playground(ground, route, unit) {
  const [, roadZ] = route.at(route.length / 2);
  const hill = group(ground, 0, 0, roadZ - 2.36 * unit);
  hill.scale.setScalar(unit);
  ball(hill, 0x67bd47, 0, -0.06, 0, 5.05, 0.51, 1.81);
  for (const side of [-1, 1]) {
    ball(hill, green, side * 3.78, 0.44, -0.29, 0.39, 0.48, 0.39);
    ball(hill, 0x55b935, side * 3.53, 0.4, 0, 0.27, 0.31, 0.25);
  }
  const sand = cyl(hill, 0xf1c278, 0, 0.31, 0, 1, 0.285, "y", 0.966, 40);
  sand.scale.set(3.74, 1, 1.5);
  const deck = group(hill, 0, 0.455, 0);
  const parkLamp = group(deck, 0.23, 0, 0.82);
  cyl(parkLamp, navy, 0, 0.88, 0, 0.035, 1.76);
  cyl(parkLamp, navy, 0, 0.14, 0, 0.079, 0.28);
  lit(ball(parkLamp, ivory, 0, 1.8, 0, 0.145, 0.2, 0.145), 2.6, 1.32);
  cyl(parkLamp, navy, 0, 2, 0, 0.21, 0.15, "y", 0.036);
  lantern(parkLamp, 0, 1.84, 0.18, 5.6, 4.9);
  shadow(parkLamp, 0, 0.006, 0, 0.45, 0.39);
  // Stagger the posts in the camera's orthographic view. The roof, rails,
  // slide and ladder share the tower's axes and meet at the same deck.
  const play = group(deck, -1.25, 0, 0.035);
  play.rotation.y = -0.39;
  shadow(play, 0, 0.006, 0, 1.72, 1.52);
  for (const z of [-0.4, 0.4]) {
    for (const x of [-0.45, 0.45]) {
      cyl(play, blue, x, 0.86, z, 0.073, 1.72);
      cyl(play, navy, x, 0.071, z, 0.095, 0.15);
      shadow(play, x, 0.009, z, 0.42, 0.38);
    }
    box(play, ivory, 0, 1.45, z, 0.95, 0.084, 0.09, 0.024);
    for (const x of [-0.225, 0, 0.225])
      box(play, ivory, x, 1.25, z, 0.066, 0.41, 0.062);
  }
  box(play, red, 0.11, 0.97, 0, 1.28, 0.14, 1, 0.04);

  // A pitched roof with a round attic window in the front gable.
  const gable = new T.Shape();
  gable.moveTo(-0.54, 0);
  gable.lineTo(0, 0.37);
  gable.lineTo(0.54, 0);
  gable.closePath();
  part(
    play,
    new T.ExtrudeGeometry(gable, { depth: 0.96, bevelEnabled: false }),
    gold,
    0,
    1.66,
    -0.48,
  );
  for (const side of [-1, 1]) {
    box(play, red, side * 0.3, 1.84, 0, 0.78, 0.12, 1.18, 0.035).rotation.z =
      -side * Math.atan2(0.37, 0.54);
  }
  cyl(play, red, 0, 2.045, 0, 0.069, 1.16, "z");
  cyl(play, ivory, 0, 1.8, 0.49, 0.117, 0.04, "z");
  cyl(play, navy, 0, 1.8, 0.515, 0.075, 0.02, "z");

  // Bend around the left posts, then run out onto the open sand.
  const chute = new T.CatmullRomCurve3([
    new T.Vector3(-0.48, 0.99, 0),
    new T.Vector3(-0.86, 0.91, 0),
    new T.Vector3(-1.21, 0.6, 0.26),
    new T.Vector3(-1.26, 0.25, 0.67),
    new T.Vector3(-1.13, 0.1, 0.94),
    new T.Vector3(-0.86, 0.09, 1.09),
  ]);
  // Sweep the bed and rails together, keeping each cross-section level.
  const segments = 32;
  const bed = new T.BoxGeometry(0.53, 0.1, 1, 1, 1, segments);
  const positions = bed.attributes.position;
  const sections = chute.getPoints(segments).map((center, i) => {
    const tangent = chute.getTangent(i / segments);
    const across = new T.Vector3(tangent.z, 0, -tangent.x).normalize();
    return (x, y) =>
      center
        .clone()
        .addScaledVector(across, x)
        .setY(center.y + y);
  });
  for (let i = 0; i < positions.count; i++) {
    const section = sections[Math.round((positions.getZ(i) + 0.5) * segments)];
    const point = section(positions.getX(i), positions.getY(i));
    positions.setXYZ(i, point.x, point.y, point.z);
  }
  bed.computeVertexNormals();
  part(play, bed, 0xffdb48, 0, 0, 0);
  for (const side of [-1, 1]) {
    const rail = new T.CatmullRomCurve3(
      sections.map((section) => section(side * 0.265, 0.07)),
    );
    part(
      play,
      new T.TubeGeometry(rail, segments, 0.068, 8, false),
      gold,
      0,
      0,
      0,
    );
    const end = rail.getPoint(1);
    ball(play, gold, end.x, end.y, end.z, 0.068);
  }
  box(play, gold, -0.98, 0.04, 1.02, 0.25, 0.085, 0.48, 0.03).rotation.y = -0.5;
  shadow(play, -1.1, 0.006, 0.86, 0.94, 0.97);
  // Set the steps out from the post on a short landing.
  const landing = 0.73,
    foot = 1.27;
  for (const z of [-0.32, 0.32]) {
    rod(play, blue, [landing, 1, z], [foot, 0, z], 0.057);
    rod(play, blue, [0.45, 1.39, z], [landing, 1.39, z], 0.043);
    rod(play, blue, [landing, 1.39, z], [(foot + landing) / 2, 0.5, z], 0.043);
    cyl(play, navy, foot, 0.041, z, 0.081, 0.088);
    shadow(play, foot, 0.008, z, 0.4, 0.36);
  }
  for (let i = 1; i <= 4; i++) {
    const y = i / 5;
    box(play, red, foot + (landing - foot) * y, y, 0, 0.17, 0.075, 0.65, 0.023);
  }

  // The paired trestles share a crossbar. Brace each at the same fraction
  // of its height so both ends land on the raked legs.
  const frame = group(deck, 1.82, 0, 0.125);
  frame.rotation.y = 0.3;
  const height = 1.62,
    spread = 0.61;
  for (const x of [-1.1, 1.1]) {
    for (const z of [-spread, spread]) {
      rod(frame, 0x008b8a, [x, 0, z], [x, height, 0], 0.068);
      cyl(frame, navy, x, 0.047, z, 0.088, 0.095);
      shadow(frame, x, 0.009, z, 0.46, 0.35);
    }
    rod(
      frame,
      blue,
      [x, height / 3, (-spread * 2) / 3],
      [x, height / 3, (spread * 2) / 3],
      0.045,
    );
    cyl(frame, gold, x, height, 0, 0.119, 0.16, "x");
  }
  cyl(frame, red, 0, height, 0, 0.089, 2.56, "x");
  for (const x of [-0.535, 0.535]) {
    for (const side of [-1, 1]) {
      const hook = x + side * 0.31;
      cyl(frame, navy, hook, height, 0, 0.101, 0.065, "x");
      rod(frame, navy, [hook, height, 0], [x + side * 0.265, 0.39, 0], 0.024);
    }
    box(frame, x > 0 ? blue : gold, x, 0.38, 0, 0.64, 0.12, 0.34, 0.056);
    shadow(frame, x, 0.006, 0, 0.88, 0.55);
  }
}

export function landscape(scene, trackPath, width, scale, route) {
  const ground = group(scene);
  const town = group(ground);
  town.scale.setScalar(scale);
  const base = box(
    scene,
    0x91c95a,
    0,
    -0.2,
    4,
    width + 3,
    0.4,
    scale === 1 ? 27 : 23,
  );
  base.castShadow = false;
  // Batch asphalt and wood together. Only the fire station road scales with town.
  const matte = rayGeometry ? group(ground) : ground;
  const townRoad = rayGeometry ? group(matte) : town;
  if (rayGeometry) townRoad.scale.copy(town.scale);
  track(matte, trackPath);
  street(town, townRoad);
  const hands = station(town);
  schoolRoad(ground, matte, route, width / 35.6);
  if (rayGeometry) {
    const surface = bake(matte);
    surface.material = surface.material.clone();
    surface.material.defines = { MATTE_SURFACE: 1 };
    surface.userData.solid = false;
  }
  playground(ground, route, width / 35.6);
  const doors = firehouse(town);
  for (const [x, z, h, p] of [
    [-13.6, -0.6, 3.6, 1],
    [-12.1, -2, 2.72],
    [-4.32, -2.88, 3.72, 1],
    [-3, -3.7, 2.2],
    [2.4, -3.9, 2.81, 1],
    [1, -3.48, 1.93, 1],
    [12.88, -1.99, 3.88, 1],
    [13.68, 0.21, 2.7],
    [12.16, 1.22, 2.6, 1],
  ])
    tree(town, x, z, h, p);
  for (const s of [-1, 1]) {
    for (let j = s > 0 ? 3 : 0; j < 5; j++) {
      const x = s * (width * 0.5 - 0.36 - j * 1.07);
      tree(
        ground,
        x,
        scale === 1 ? -6.72 : -5.42,
        1.96 + Math.sin(j * 4 + s) * 0.76,
        j % 3,
      );
    }
    tree(ground, s * (width / 2 - 0.58), 2.8, 3.1, true);
    tree(ground, s * (width / 2 - 1.98), 5.4, 2.21);
    for (let j = 0; j < 9; j++) {
      const x = s * (5.45 + j * 0.58);
      box(town, ivory, x, 0.43, 4.99, 0.36, 0.87, 0.12, 0.055);
    }
    box(town, ivory, s * 7.77, 0.42, 4.94, 5.19, 0.13, 0.15);
  }
  // Clusters of wooden flowers and pebbles around the railway.
  for (let j = 0; j < 56; j++) {
    const x = (Math.sin(j * 127.1) * width) / 2,
      z = 7.63 + Math.cos(17.48 * j) * 0.88 + (scale - 1) * 3.1;
    if (Math.abs(x) < 11 * scale && z < 7.76 + (scale - 1) * 3.1) continue;
    if (j % 3 === 0) {
      cyl(ground, green, x, 0.14, z, 0.035, 0.28, "y", 0.035, 6);
      ball(
        ground,
        [ivory, red, gold][(j % 5) % 3],
        x,
        0.3,
        z,
        0.145,
        0.13,
        0.13,
      );
    } else {
      for (const s of [-1, 1])
        box(
          ground,
          0x54a63c,
          x + 0.074 * s,
          0.11,
          z,
          0.075,
          0.26,
          0.09,
        ).rotation.z = -s * 0.44;
    }
  }
  const post = group(town, -4.88, 0, 4.49);
  shadow(post, 0, 0.014, 0, 1.08, 0.91);
  cyl(post, navy, 0, 1, 0, 0.08, 2);
  cyl(post, red, 0, 0.17, 0, 0.26, 0.34);
  box(post, navy, 0, 2, 0, 0.68, 1.31, 0.39, 0.14);
  const illuminate = signalLight(post, scale);
  const lights = [red, 0x00c156].map((c, i) => {
    const lamp = cyl(post, c, 0, 2.26 - i * 0.51, 0.203, 0.204, 0.082, "z");
    lamp.userData.solid = false;
    lamp.material = lamp.material.clone();
    return lamp;
  });
  // Tethered birthday balloons bob above the trees behind the platform.
  const balloons = group(town, -5.47, 0, -3.6);
  for (const [x, h, c] of [
    [-0.79, 4.84, blue],
    [0.8, 5.13, red],
    [0, 5.87, gold],
  ]) {
    rod(balloons, navy, [0, 0, 0], [x, h, 0], 0.016);
    ball(balloons, c, x, h, 0, 0.53, 0.69, 0.53);
    cyl(balloons, c, x, h - 0.69, 0, 0.109, 0.16, "y", 0.04);
  }
  // Thin latex transmits light. Keep the bunch out of the opaque shadow
  // pass and let its highlights follow the sun and the evening spotlight.
  const latex = bake(balloons);
  latex.castShadow = latex.receiveShadow = false;
  latex.material = latex.material.clone();
  latex.userData.solid = false;
  latex.material.specular.setHex(0x606060);
  latex.material.shininess = 65;
  // Aim down at the bunch, clear of the station roof as the balloons sway.
  const spot = new T.SpotLight(0xffedd2, 0, 7, 0.66, 0.63, 2);
  spot.position.copy(balloons.position).add(new T.Vector3(-1.3, 7.15, 3.75));
  spot.target.position.copy(balloons.position).y = 5.35;
  spot.userData.power = 64;
  town.add(spot, spot.target);
  bake(ground);
  return { doors, lights, illuminate, balloons, hands };
}
