import * as T from "three";
import { Lamp, Beam, connectLamps, lampUniforms } from "./lamps.js";
import { fuse, lampGlow, glassDimming } from "./model.js";

const haloCanvas = document.createElement("canvas");
haloCanvas.width = haloCanvas.height = 64;
const ctx = haloCanvas.getContext("2d");
const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
gradient.addColorStop(0, "#fffff7");
gradient.addColorStop(0.18, "#ffe5a1b0");
gradient.addColorStop(0.46, "#ffd38642");
gradient.addColorStop(1, "#ffc36400");
ctx.fillStyle = gradient;
ctx.fillRect(0, 0, 64, 64);
const bloom = new T.SpriteMaterial({
  map: new T.CanvasTexture(haloCanvas),
  depthWrite: false,
  blending: T.AdditiveBlending,
  transparent: true,
});
// The town never turns, so its halos can share one mesh facing the camera.
const townBloom = new T.MeshBasicMaterial({
  map: bloom.map,
  depthWrite: false,
  blending: T.AdditiveBlending,
  transparent: true,
});
export function bakeHalos(town, ground, camera) {
  const sprites = [];
  town.updateWorldMatrix(true, true);
  town.traverse((m) => {
    if (m.isSprite && m.material === bloom) sprites.push(m);
  });
  const center = new T.Vector3(),
    size = new T.Vector3();
  const quads = sprites.map((sprite) => {
    sprite.getWorldPosition(center);
    sprite.getWorldScale(size);
    return new T.PlaneGeometry(size.x, size.y)
      .applyQuaternion(camera.quaternion)
      .translate(...center.toArray());
  });
  for (const sprite of sprites) sprite.removeFromParent();
  return fuse(ground, quads, townBloom);
}

function halo(parent, x, y, z, size, material = bloom) {
  const sprite = new T.Sprite(material);
  sprite.position.set(x, y, z);
  sprite.scale.set(size, size, 1);
  parent.add(sprite);
  return sprite;
}

// Keep the lens separate from the baked body so its emission reaches both
// the regular paint shader and the ray tracer's moving geometry.
function vehicleLamp(lens, tint, size) {
  lens.userData.solid = false;
  lens.material = lens.material.clone();
  const material = bloom.clone();
  material.color.set(tint);
  material.visible = true;
  return halo(lens.parent, ...lens.position.toArray(), size, material);
}

export function taillight(lens) {
  const glow = vehicleLamp(lens, 0xff1108, 1.08);
  const side = Math.sign(lens.position.z);
  glow.position.x -= 0.085;
  glow.position.z += side * 0.1;
  glow.position.y += 0.045;
  return (lamps) => {
    lens.material.emissive.setRGB(
      0.4 + 1.7 * lamps,
      0.042 * lamps,
      0.018 * lamps,
    );
    // The camera looks down the -Z axis. Fade the halo when neither the
    // rear nor the side face of this corner is visible around the body.
    const yaw = lens.parent.rotation.y;
    const facing = Math.max(Math.sin(yaw), side * Math.cos(yaw));
    glow.material.opacity =
      (0.15 + 0.96 * lamps) * T.MathUtils.smoothstep(facing, 0, 0.65);
    glow.visible = facing > 0;
  };
}

export function lightbar(blue, red) {
  const cold = vehicleLamp(blue, 0x1055ff, 1.66);
  const warm = vehicleLamp(red, 0xff0b0b, 1.66);
  cold.position.y += 0.14;
  warm.position.y += 0.14;
  // One local light follows the active half of the bar.
  const cab = blue.parent;
  const spill = new Lamp(0xffffff, 3.6);
  cab.add(spill);
  return (time, lamps) => {
    const wave = Math.cos(time * 10);
    const b = Math.max(0, wave) ** 2;
    const r = Math.max(0, -wave) ** 2;
    blue.material.emissive.setRGB(0.1 * b, 0.09 + 0.46 * b, 0.44 + 3 * b);
    red.material.emissive.setRGB(0.42 + 3 * r, 0.12 * r, 0.075 * r);
    const power = 0.75 + 0.74 * lamps;
    cold.material.opacity = (0.12 + b) * power;
    warm.material.opacity = (0.12 + r) * power;
    const active = wave > 0 ? cold : warm;
    spill.position.copy(active.position);
    spill.position.y += 0.32;
    spill.color.copy(active.material.color);
    spill.distance = 3.6 * cab.scale.x;
    spill.intensity = (0.42 + 1.65 * lamps) * (b + r) * cab.scale.x ** 2;
  };
}

const signalBloom = bloom.clone();
// The signal has one active lens. Move its colored halo and light together
// so the grass and passing train pick up the same red or green as the lens.
export function signalLight(post, scale) {
  const glow = new T.Sprite(signalBloom);
  const spill = new Lamp(0xffffff, 3.7 * scale);
  glow.scale.set(2.12, 2.12, 1);
  post.add(glow, spill);
  illuminate.moving = [glow, spill];
  return illuminate;
  function illuminate(lens, lamps) {
    glow.position.copy(lens.position);
    glow.position.z += 0.09;
    glow.material.color.copy(lens.material.color);
    glow.material.visible = lamps > 0;
    glow.material.opacity = 1.45 * lamps;
    spill.position.copy(lens.position);
    spill.position.z += 0.43;
    spill.color.copy(lens.material.color);
    spill.intensity = 4.1 * lamps * scale ** 2;
  }
}

// Lamp glass emits light at dusk. The power is baked into the toy's vertices.
export function lit(mesh, power = 1, glow = 0) {
  mesh.userData.watts = power;
  if (glow) halo(mesh.parent, ...mesh.position.toArray(), glow);
  return mesh;
}
export function lantern(parent, x, y, z, power = 7, range = 5.8) {
  const light = new Lamp(0xffc26a, range);
  light.position.set(x, y, z);
  light.userData.power = power;
  parent.add(light);
}

// One soft beam per vehicle, with separate illuminated lenses for the pair.
// The target is also parented to the vehicle so the beam follows every turn.
export function headlights(parent, x, y, offset) {
  const train = offset === 0;
  for (const z of train ? [0] : [-offset, offset])
    halo(parent, x + 0.09, y, z, train ? 1.95 : 1.19);
  const light = new Beam(
    0xffe3aa,
    train ? 8 : 5.5,
    train ? 0.46 : 0.62,
    0.81,
    1.55,
  );
  light.position.set(x + 0.09, y, 0);
  light.target.position.set(x + (train ? 4.6 : 2.87), -0.25, 0);
  light.userData.power = train ? 36 : 17;
  parent.add(light, light.target);
}

export function lightScene(scene, state, sun, sky, rim, steam) {
  const { up, east, south, night, sun: day, warmth, lamps } = state;
  const tint = (a, b, t) => new T.Color(a).lerp(new T.Color(b), t);
  const daylight = new T.Vector3(east, up, south);
  const moon = new T.Vector3(-0.65, 0.84, -0.4).normalize();
  // Switch to the moon after sunset, when the direct solar contribution is gone.
  sun.position.copy(up > 0 ? daylight : moon).multiplyScalar(30);
  // Filter long shadows more broadly and fade their contrast into twilight.
  // After sunset only the diffuse shading under each toy remains.
  const highSun = T.MathUtils.smoothstep(up, 0, 0.65);
  sun.shadow.radius = 1.35 + (1 - highSun) * 0.85;
  sun.shadow.intensity = day * (0.48 + 0.36 * highSun);
  sun.shadow.autoUpdate = day > 0;
  sun.color.copy(
    up > 0 ? tint(0xfff4dd, 0xff8843, warmth) : new T.Color(0x99bcff),
  );
  sun.intensity =
    up > 0 ? day * (1.7 + up * 0.86) : night * 0.66 * Math.min(1, -up * 12);
  sky.color.copy(
    tint(0xfffaff, 0x7d9ff7, night).lerp(new T.Color(0xffbdac), warmth * 0.49),
  );
  sky.groundColor.copy(tint(0xffd6bb, 0x786692, night));
  sky.intensity = 1.64 - night * 0.8;
  // As moonlight comes from behind the town, give the faces of the toys
  // a little cool, diffuse fill in place of the daytime backlight.
  rim.position.z = -6 + 11 * night;
  rim.color.copy(tint(0xfff8db, 0xbacfff, night));
  rim.intensity = 0.59 - night * 0.25;
  bloom.opacity = lamps * 0.9;
  bloom.visible = lamps > 0.01;
  townBloom.opacity = bloom.opacity;
  townBloom.visible = bloom.visible;
  lampUniforms.dusk.value = lamps;
  for (const puff of steam)
    puff.material.color.copy(tint(0xfffdf1, 0x94acd6, night));
  // Three scales light positions with the toys, but distances and luminous
  // intensity are world-space. Preserve the same falloff on smaller models.
  const size = new T.Vector3();
  scene.traverse((m) => {
    if (m.userData.power) {
      const scale = m.getWorldScale(size).x;
      m.userData.range ??= m.distance;
      m.distance = m.userData.range * scale;
      m.intensity = m.userData.power * scale ** 2 * lamps;
    }
    // Match the glass in the paint shader for the ray tracer's solids.
    for (const { color, emissive, day, watts } of m.userData.glazing ?? []) {
      emissive.copy(lampGlow).multiplyScalar(lamps * watts);
      color.copy(day).multiplyScalar(1 - lamps * glassDimming);
    }
  });
  connectLamps(scene);
}
