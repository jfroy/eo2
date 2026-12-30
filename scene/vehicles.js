import { lit, headlights, lightbar, taillight } from "./lighting.js";
import { Lamp } from "./lamps.js";
import { CanvasTexture, Sprite, SpriteMaterial } from "three";
import {
  group,
  box,
  cyl,
  ball,
  rod,
  bake,
  sign,
  shadow,
  navy,
  tire,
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

// Polished brass and steel, with softer highlights on painted metal.
const engineMetals = new Map([
  [gold, 0.94],
  [steel, 0.9],
  [blue, 0.68],
  [navy, 0.42],
  [red, 0.35],
  [brick, 0.35],
]);

function wheels(g, xs, r, offset, rail, metals) {
  const result = [];
  for (const x of xs) {
    const axle = group(g, x, r, 0);
    for (const side of [-1, 1]) {
      const z = side * offset;
      cyl(axle, tire, 0, 0, z, r, 0.2, "z");
      cyl(
        axle,
        rail ? red : steel,
        0,
        0,
        z + 0.105 * side,
        r * 0.76,
        0.04,
        "z",
      );
      cyl(axle, rail ? gold : navy, 0, 0, z + 0.14 * side, r * 0.34, 0.05, "z");
      if (rail)
        for (let i = 0; i < 3; i++)
          box(
            axle,
            gold,
            0,
            0,
            z + 0.125 * side,
            r * 1.22,
            0.045,
            0.023,
          ).rotation.z = (i * Math.PI) / 3;
      else
        for (let i = 0; i < 4; i++)
          cyl(
            axle,
            navy,
            Math.cos(i * 1.571) * r * 0.51,
            Math.sin(i * 1.571) * r * 0.51,
            z + 0.13 * side,
            0.025,
            0.02,
            "z",
            0.025,
            6,
          );
    }
    bake(axle, metals);
    result.push(axle);
  }
  return (distance) => {
    for (const a of result) a.rotation.z = -distance / r;
  };
}
export function trainCar(parent, type) {
  const g = group(parent);
  const loco = type === "engine",
    van = type === "caboose";
  const length = loco ? 4.35 : van ? 3.65 : 3.1;
  const metals = loco ? engineMetals : null;
  shadow(g, 0, 0.018, 0, length * 1.28, 2);
  const roll = wheels(
    g,
    loco ? [-1.39, -0.24, 1.14] : [-length * 0.31, length * 0.31],
    0.44,
    0.62,
    true,
    metals,
  );
  box(g, navy, 0, 0.55, 0, length + 0.38, 0.19, 0.32, 0.08);
  box(g, maple, 0, 0.83, 0, length, 0.36, 1.43, 0.1);
  box(
    g,
    loco ? red : van ? brick : green,
    0,
    1,
    0,
    length - 0.08,
    0.17,
    1.48,
    0.05,
  );
  if (loco) {
    headlights(g, 2.25, 1.61, 0);
    box(g, red, -1.25, 1.85, 0, 1.56, 1.64, 1.37, 0.12);
    box(g, navy, -1.25, 2.69, 0, 1.95, 0.26, 1.73, 0.12);
    box(g, blue, -1.25, 2.82, 0, 1.86, 0.14, 1.65, 0.07);
    for (const s of [-1, 1]) {
      box(g, ivory, -1.25, 2.06, 0.68 * s, 0.98, 0.92, 0.06, 0.09);
      box(g, navy, -1.25, 2.06, 0.72 * s, 0.81, 0.76, 0.05, 0.08);
      lit(box(g, glass, -1.19, 2.01, 0.75 * s, 0.68, 0.65, 0.03), 1.2);
      box(g, gold, -1.25, 1.35, 0.7 * s, 1.22, 0.09, 0.05);
      box(g, glass, -2.04, 2.03, 0.3 * s, 0.04, 0.62, 0.44);
    }
    cyl(g, blue, 0.66, 1.61, 0, 0.69, 2.36, "x");
    for (const x of [-0.18, 1.35]) cyl(g, gold, x, 1.61, 0, 0.704, 0.13, "x");
    cyl(g, navy, 1.86, 1.61, 0, 0.73, 0.3, "x");
    cyl(g, tire, 2.03, 1.61, 0, 0.54, 0.12, "x");
    cyl(g, gold, 2.13, 1.61, 0, 0.3, 0.15, "x");
    lit(cyl(g, ivory, 2.22, 1.61, 0, 0.21, 0.06, "x"), 3.3);
    cyl(g, gold, 0.36, 2.35, 0, 0.235, 0.47);
    ball(g, gold, 0.36, 2.59, 0, 0.235, 0.17, 0.235);
    cyl(g, navy, 1.4, 2.53, 0, 0.24, 0.84, "y", 0.36);
    cyl(g, red, 1.4, 2.9, 0, 0.42, 0.19);
    cyl(g, tire, 1.4, 3, 0, 0.32, 0.03);
    box(g, red, 2.16, 0.68, 0, 0.38, 0.38, 1.69, 0.07);
    box(g, brick, 2.34, 0.45, 0, 0.25, 0.2, 1.65, 0.06);
  } else if (van) {
    box(g, red, 0, 1.67, 0, 2.7, 1.45, 1.34, 0.08);
    box(g, navy, 0, 2.41, 0, 3.43, 0.2, 1.65, 0.09);
    box(g, red, 0, 2.74, 0, 1.13, 0.56, 1.18, 0.06);
    box(g, navy, 0, 3.06, 0, 1.42, 0.17, 1.5, 0.08);
    for (const s of [-1, 1]) {
      box(g, gold, 0, 1.23, s * 0.68, 2.67, 0.1, 0.04);
      for (const x of [-0.85, 0.85]) {
        box(g, ivory, x, 1.83, s * 0.67, 0.69, 0.75, 0.09, 0.06);
        box(g, navy, x, 1.83, s * 0.72, 0.51, 0.56, 0.04);
        lit(box(g, glass, x + 0.036, 1.79, s * 0.745, 0.434, 0.475, 0.02), 1.3);
      }
      lit(box(g, glass, 0, 2.75, s * 0.596, 0.84, 0.31, 0.03), 1.1);
      box(g, ivory, 0, 2.75, s * 0.615, 0.06, 0.35, 0.02);
      for (const x of [-1.62, 1.62])
        cyl(g, ivory, x, 1.67, s * 0.59, 0.05, 1.29);
      box(g, gold, s * 1.63, 1.55, 0, 0.09, 0.09, 1.25);
      cyl(g, gold, 0, 1.84, 0.69 * s, 0.34, 0.07, "z");
      sign(g, "2", "#a72116", 0, 1.84, 0.74 * s, 0.46, 0.63).rotation.y =
        s > 0 ? 0 : Math.PI;
    }
  } else {
    for (const [x, h, c, ribbon] of [
      [-1, 0.84, blue, ivory],
      [0, 1.26, gold, red],
      [1, 0.91, red, ivory],
    ]) {
      box(g, c, x, 1 + h / 2, 0, 0.88, h, 1.09, 0.06);
      box(g, ribbon, x, 1 + h / 2, 0, 0.18, h + 0.04, 1.115);
      box(g, ribbon, x, 1 + h, 0, 0.9, 0.05, 0.17);
      for (const s of [-1, 1])
        ball(g, ribbon, x + s * 0.15, 1.1 + h, 0, 0.21, 0.11, 0.12).rotation.z =
          s * 0.55;
    }
    for (const s of [-1, 1])
      box(g, green, 0, 1.17, 0.69 * s, 3, 0.34, 0.13, 0.05);
  }
  bake(g, metals);
  if (!loco) return { g, length, roll };
  const links = group(g);
  for (const s of [-1, 1]) {
    box(links, steel, -0.125, 0.44, 0.812 * s, 2.68, 0.092, 0.075, 0.042);
    for (const x of [-1.39, -0.24, 1.14])
      cyl(links, ivory, x, 0.44, 0.86 * s, 0.082, 0.055, "z");
  }
  bake(links, metals);
  return {
    g,
    length,
    roll(distance) {
      roll(distance);
      links.position.set(
        0.185 * Math.cos(distance / 0.44),
        -0.185 * Math.sin(distance / 0.44),
        0,
      );
    },
  };
}

// A rounded corner lens shows a sliver of red even when the toy is side-on.
function rearLights(g, rear, height, halfWidth) {
  const pair = [-1, 1].map((side) => {
    const z = (halfWidth - 0.065) * side;
    box(g, navy, rear + 0.05, height, z, 0.23, 0.36, 0.245, 0.055);
    const lens = box(
      g,
      0xc41619,
      rear + 0.015,
      height,
      z + side * 0.04,
      0.22,
      0.26,
      0.225,
      0.055,
    );
    return taillight(lens);
  });
  return (lamps) => {
    for (const light of pair) light(lamps);
  };
}

export function truck(parent, ladder) {
  const g = group(parent);
  headlights(g, 1.43, 0.78, 0.52);
  const roll = wheels(g, [-0.83, 0.85], 0.318, 0.57, false);
  shadow(g, 0, 0.012, 0, 3.6, 1.95);
  box(g, navy, 0, 0.38, 0, 2.76, 0.24, 1.19, 0.09);
  box(g, red, -0.51, 0.86, 0, 1.75, 0.91, 1.33, 0.08);
  box(g, red, 0.84, 1.04, 0, 1.06, 1.35, 1.37, 0.11);
  box(g, white, 0.84, 1.72, 0, 1.11, 0.12, 1.39, 0.06);
  box(g, navy, 0.84, 1.34, 0, 1.083, 0.56, 1.39, 0.07);
  box(g, glass, 1.395, 1.33, 0, 0.04, 0.451, 1.25);
  box(g, red, 1.42, 1.33, 0, 0.05, 0.52, 0.056);
  box(g, navy, 1.39, 0.76, 0, 0.035, 0.39, 0.71);
  for (let j = 0; j < 3; j++)
    box(g, steel, 1.42, 0.67 + j * 0.1, 0, 0.04, 0.035, 0.67);
  for (const s of [-1, 1]) {
    box(g, glass, 0.89, 1.32, 0.7 * s, 0.77, 0.43, 0.024);
    box(g, gold, 0, 0.83, 0.68 * s, 2.68, 0.115, 0.045);
    box(g, steel, 1.37 * s, 0.44, 0, 0.17, 0.21, 1.47, 0.06);
    lit(box(g, white, 1.39, 0.78, 0.52 * s, 0.055, 0.26, 0.24, 0.04), 2.7);
    box(g, steel, -0.92, 0.95, 0.678 * s, 0.71, 0.64, 0.04);
    for (let i = 0; i < 4; i++)
      box(g, navy, -0.92, 0.76 + i * 0.13, 0.701 * s, 0.6, 0.03, 0.012);
    cyl(g, navy, -0.12, 0.97, 0.68 * s, 0.36, 0.065, "z");
    cyl(g, steel, -0.12, 0.97, 0.73 * s, 0.26, 0.05, "z");
    cyl(g, red, -0.12, 0.97, 0.76 * s, 0.15, 0.04, "z");
    if (ladder) {
      for (const y of [1.45, 1.68])
        box(g, ivory, -0.65, y, 0.51 * s, 1.93, 0.08, 0.083);
      for (let i = 0; i < 7; i++)
        box(g, steel, -1.51 + i * 0.28, 1.56, 0.51 * s, 0.064, 0.25, 0.071);
    }
  }
  if (!ladder) {
    cyl(g, red, -0.5, 1.3, 0, 0.43, 1.53, "x");
    for (const x of [-1, -0.03]) cyl(g, white, x, 1.3, 0, 0.445, 0.1, "x");
    cyl(g, navy, -0.53, 1.73, 0, 0.2, 0.13);
  }
  box(g, navy, 0.87, 1.8, 0, 0.29, 0.065, 1.1);
  const tails = rearLights(g, -1.385, 0.76, 0.665);
  const flash = lightbar(
    box(g, blue, 0.87, 1.94, -0.29, 0.32, 0.22, 0.52, 0.065),
    box(g, red, 0.87, 1.94, 0.29, 0.32, 0.22, 0.52, 0.065),
  );
  bake(g);
  return {
    g,
    roll,
    signal(time, lamps) {
      flash(time, lamps);
      tails(lamps);
    },
  };
}

export function schoolBus(parent) {
  const g = group(parent);
  headlights(g, 2.46, 1, 0.57);
  const yellow = 0xffb509;
  const roll = wheels(g, [-1.5, 1.55], 0.405, 0.718, false);
  shadow(g, 0, 0.016, 0, 5.8, 2.3);
  // Leave the passenger-side step well clear of the chassis.
  box(g, tire, 0, 0.54, -0.34, 4.79, 0.24, 0.94, 0.09);
  box(g, tire, -1.07, 0.54, 0.47, 2.65, 0.24, 0.68, 0.06);
  box(g, tire, 1.85, 0.54, 0.47, 1.09, 0.24, 0.68, 0.06);
  // Recess the passenger entrance into the body, leaving room for the steps.
  box(g, yellow, -0.4, 1.43, -0.34, 4.02, 1.76, 0.98, 0.12);
  box(g, yellow, -1.07, 1.43, 0.42, 2.68, 1.76, 0.82, 0.09);
  box(g, yellow, 1.47, 1.43, 0.42, 0.28, 1.76, 0.82, 0.055);
  // The cabin stays lit behind the folding door. A step light spills onto
  // the pavement as the opening widens.
  lit(box(g, navy, 0.8, 1.4, 0.15, 1.09, 1.66, 0.08), 0.54);
  const stepLight = new Lamp(0xffce82, 2.1);
  stepLight.position.set(0.76, 1.02, 1.32);
  g.add(stepLight);
  for (const x of [0.27, 1.33]) box(g, navy, x, 1.4, 0.5, 0.07, 1.66, 0.72);
  for (let i = 0; i < 3; i++) {
    const y = 0.565 - i * 0.14,
      z = 0.32 + i * 0.263;
    box(g, tire, 0.8, y, z, 1.04, 0.14, 0.27);
    lit(box(g, gold, 0.8, y + 0.048, z + 0.14, 1.04, 0.044, 0.032), 1.5);
  }
  box(g, 0xffcb27, -0.4, 2.27, 0, 4.12, 0.28, 1.75, 0.138);
  box(g, yellow, 1.91, 0.99, 0, 0.98, 0.84, 1.52, 0.14);
  box(g, navy, 1.606, 1.81, 0, 0.075, 0.74, 1.48, 0.035);
  box(g, glass, 1.651, 1.82, 0, 0.024, 0.56, 1.33);
  box(g, navy, 1.67, 1.82, 0, 0.036, 0.63, 0.06);
  box(g, tire, 2.416, 1.012, 0, 0.05, 0.53, 0.77);
  for (let i = 0; i < 3; i++)
    box(g, steel, 2.45, 0.86 + i * 0.145, 0, 0.035, 0.046, 0.68);
  const tails = rearLights(g, -2.41, 1.07, 0.83);
  for (const s of [-1, 1]) {
    box(g, tire, 2.4 * s, 0.58, 0, 0.19, 0.22, 1.78, 0.06);
    lit(box(g, white, 2.4, 1, 0.57 * s, 0.08, 0.25, 0.24, 0.035), 2.7);
    const windows = s === 1 ? 4 : 6;
    const center = s === 1 ? -1.07 : -0.39;
    const width = s === 1 ? 2.57 : 3.91;
    box(g, navy, center, 1.8, 0.835 * s, width, 0.749, 0.042, 0.02);
    for (let j = 0; j < windows; j++) {
      const x = center + (j - (windows - 1) / 2) * 0.64;
      lit(box(g, glass, x, 1.79, 0.867 * s, 0.51, 0.54, 0.031), 0.52);
      box(g, 0xc8efff, x, 1.97, 0.89 * s, 0.51, 0.08, 0.018);
    }
    for (const y of [0.9, 1.28])
      box(g, tire, center, y, 0.85 * s, width, 0.093, 0.035);
    sign(
      g,
      "SCHOOL BUS",
      "#19273a",
      -1.07,
      1.09,
      0.875 * s,
      1.65,
      0.31,
    ).rotation.y = s === 1 ? 0 : Math.PI;
  }

  // The front jamb carries the first leaf. Its free edge carries the
  // second leaf, whose far end slides along the threshold.
  const panelWidth = 0.45;
  const jamb = group(g, 1.215, 1.4, 0.914);
  const knuckle = group(jamb, -panelWidth, 0, 0);
  box(g, navy, 1.26, 1.4, 0.871, 0.094, 1.5, 0.074);
  for (const panel of [knuckle, jamb]) {
    // Offset the glazing from the pin so the panels stack face to face.
    const x = -panelWidth / 2;
    box(panel, navy, x, 0, -0.04, panelWidth - 0.012, 1.46, 0.054, 0.012);
    for (const face of [-1, 1]) {
      const z = -0.04 + 0.03 * face;
      lit(box(panel, glass, x, 0.235, z, 0.35, 0.81, 0.01), 0.68);
      lit(box(panel, glass, x, -0.434, z, 0.35, 0.385, 0.01), 0.45);
    }
    cyl(panel, steel, 0, 0, 0, 0.023, 1.46);
    if (panel === knuckle) {
      for (const y of [-0.56, 0, 0.56]) cyl(panel, ivory, 0, y, 0, 0.036, 0.14);
    }
    bake(panel);
  }
  box(g, navy, 0.8, 2.145, 0.904, 1.04, 0.066, 0.062);
  const glow = document.createElement("canvas");
  glow.width = glow.height = 64;
  const ctx = glow.getContext("2d");
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "#fff6bd");
  gradient.addColorStop(0.3, "#ff3b16dd");
  gradient.addColorStop(1, "#ff180000");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(glow);
  const lights = [-2.12, 1.34].map((x) => {
    const pair = [];
    for (const side of [-1, 1]) {
      cyl(g, navy, x, 2.39, side * 0.69, 0.194, 0.09);
      const lens = ball(g, red, x, 2.481, side * 0.69, 0.154, 0.149, 0.154);
      lens.userData.solid = false;
      lens.material = lens.material.clone();
      const halo = new Sprite(
        new SpriteMaterial({ map: texture, depthWrite: false }),
      );
      halo.position.copy(lens.position);
      halo.scale.setScalar(1.05);
      g.add(halo);
      pair.push({ lens, halo });
    }
    return pair;
  });
  bake(g);

  // Driver's side is -Z. The plate stays vertical and rigid, turning
  // from flush against the bus to perpendicular to it on a vertical pin.
  const hinge = group(g, 1.37, 1.28, -0.99);
  cyl(hinge, steel, 0, 0, 0, 0.074, 0.64);
  box(hinge, navy, -0.24, 0, 0, 0.47, 0.26, 0.093, 0.03);
  const paddle = group(hinge, -0.86, 0, 0);
  cyl(paddle, white, 0, 0, 0, 0.59, 0.072, "z", 0.59, 8).rotation.y =
    Math.PI / 8;
  for (const face of [-1, 1]) {
    cyl(paddle, red, 0, 0, 0.043 * face, 0.53, 0.032, "z", 0.53, 8).rotation.y =
      Math.PI / 8;
    sign(paddle, "STOP", "#fff", 0, 0, 0.064 * face, 0.847, 0.369).rotation.y =
      face === 1 ? 0 : Math.PI;
    for (const y of [-0.35, 0.35])
      cyl(paddle, white, 0, y, 0.06 * face, 0.06, 0.025, "z");
  }
  bake(hinge);
  function signal(extension, doorOpen, flash, lamps) {
    tails(lamps);
    stepLight.distance = 2.1 * g.scale.x;
    stepLight.intensity = 4.2 * lamps * doorOpen * g.scale.x ** 2;
    hinge.rotation.y = (-Math.PI / 2) * extension;
    // Equal and opposite world angles keep the sliding edge on its rail.
    jamb.rotation.y = (-doorOpen * Math.PI) / 2;
    knuckle.rotation.y = -2 * jamb.rotation.y;
    lights.forEach((pair, i) => {
      const intensity = Math.max(0, i === 0 ? flash : -flash);
      for (const { lens, halo } of pair) {
        halo.visible = intensity > 0;
        halo.material.opacity = intensity;
        lens.material.emissive.setRGB(
          intensity * 2.5,
          intensity * 0.62,
          intensity * 0.19,
        );
        lens.scale.setScalar(1 + 0.25 * intensity);
      }
    });
  }
  return { g, roll, signal };
}
