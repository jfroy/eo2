import * as T from "three";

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

function halo(parent, x, y, z, size) {
  const sprite = new T.Sprite(bloom);
  sprite.position.set(x, y, z);
  sprite.scale.set(size, size, 1);
  parent.add(sprite);
}

const signalBloom = bloom.clone();
// The signal has one active lens. Move its colored halo and light together
// so the grass and passing train pick up the same red or green as the lens.
export function signalLight(post, scale) {
  const glow = new T.Sprite(signalBloom);
  const spill = new T.PointLight(0xffffff, 0, 3.7 * scale, 2);
  glow.scale.set(2.12, 2.12, 1);
  post.add(glow, spill);
  return (lens, lamps) => {
    glow.position.copy(lens.position);
    glow.position.z += 0.09;
    glow.material.color.copy(lens.material.color);
    glow.material.visible = lamps > 0;
    glow.material.opacity = 1.45 * lamps;
    spill.position.copy(lens.position);
    spill.position.z += 0.43;
    spill.color.copy(lens.material.color);
    spill.intensity = 4.1 * lamps * scale ** 2;
  };
}

// Exclude lamp glass from the baked paint so it can emit light at dusk.
export function lit(mesh, power = 1, glow = 0) {
  mesh.userData.solid = false;
  mesh.material = mesh.material.clone();
  mesh.userData.watts = power;
  if (glow) halo(mesh.parent, ...mesh.position.toArray(), glow);
  return mesh;
}
export function lantern(parent, x, y, z, power = 7, range = 5.8) {
  const light = new T.PointLight(0xffc26a, 0, range, 2);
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
  const light = new T.SpotLight(
    0xffe3aa,
    0,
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
    if (m.userData.watts) {
      const power = m.userData.watts;
      m.material.emissive.set(0xffb34a).multiplyScalar(lamps * power);
      // Cool window reflections give way to warm interiors.
      if (!m.userData.dayColor) m.userData.dayColor = m.material.color.clone();
      m.material.color
        .copy(m.userData.dayColor)
        .multiplyScalar(1 - lamps * 0.82);
    }
  });
}
