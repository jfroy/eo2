import * as T from "three";
import { Beam } from "./lamps.js";
import { blue, red, gold, navy, group, rod } from "./model.js";

// The same full-resolution surface runs in both renderers. Thin latex should
// neither block the town's sunlight nor become an opaque ray-tracing solid.
const vertexShader = `
varying vec3 point, outward, axis;
void main() {
  point = (modelMatrix * vec4(position, 1.)).xyz;
  // All scales above the lathed profile are uniform.
  outward = mat3(modelMatrix) * normal;
  axis = normalize(modelMatrix[1].xyz);
  gl_Position = projectionMatrix * viewMatrix * vec4(point, 1.);
}`;

const fragmentShader = `
varying vec3 point, outward, axis;
uniform vec3 pigment, skyLight, groundLight, sunlight, toSun;
uniform vec3 bulb, beamAxis, lamp;
uniform float beamEdge, beamCore, range, size;
uniform vec3 neighbours[2];

// A tight dielectric glint over a softer lobe from the stretched rubber.
// Both follow the light's reflection vector, never a painted position.
vec3 direct(vec3 N, vec3 V, vec3 L, vec3 light) {
  float nl = dot(N,L);
  float nv = max(.01, dot(N,V));
  vec3 H = normalize(L+V);
  float nh = clamp(dot(N,H),0.,1.);
  float vh = clamp(dot(V,H),0.,1.);
  float F = .035 + .965*pow(1.-vh,5.);
  // The rubber stretches from knot to crown. Broaden the glint along that
  // tangent as the balloon tilts, converging to a round glint at the poles.
  vec3 stretch = axis - dot(N,axis)*N;
  float along = dot(H,stretch);
  float d = 1.-nh*nh*(1.-.014) - .52*along*along;
  float gloss = F*.014/(d*d*max(.35,4.*nv));
  gloss += .105*pow(nh,32.);
  gloss *= smoothstep(0.,.18,nl);

  // The far wall also passes some light through, tinted by both layers.
  float wrap = max(0., (nl+.28)/1.28);
  vec3 transmit = pigment*max(0.,-nl)*.38;
  float visibility = 1.;
  for(int i=0;i<2;i++) {
    vec3 delta = (neighbours[i]-point)/size;
    float t = max(0.,dot(delta,L));
    visibility *= 1.-.58*smoothstep(.0,.55,t)*
      (1.-smoothstep(.28,.68,length(delta-t*L)));
  }
  return light * visibility * (pigment*(wrap+transmit) + gloss);
}

void main() {
  vec3 N = normalize(outward);
  // Orthographic camera: every pixel has the same world-space eye direction.
  vec3 V = vec3(0.,0.,1.) * mat3(viewMatrix);
  vec3 R = reflect(-V,N);
  vec3 fill = mix(groundLight,skyLight,.5+.5*N.y);
  vec3 reflection = mix(groundLight,skyLight,smoothstep(-.28,.36,R.y));
  float edge = pow(1.-clamp(dot(N,V),0.,1.),2.55);
  float ao = 1.;
  for(int i=0;i<2;i++) {
    vec3 delta = (neighbours[i]-point)/size;
    ao -= .32*max(0.,dot(N,normalize(delta)))*(1.-smoothstep(.4,1.2,length(delta)));
  }
  vec3 color = pigment * fill * ao;
  color += direct(N,V,toSun,sunlight);
  vec3 offset = bulb-point;
  float dist = length(offset);
  vec3 L = offset/dist;
  float cone = smoothstep(beamEdge,beamCore,dot(L,beamAxis));
  float falloff = max(0.,1.-pow(dist/range,4.));
  color += direct(N,V,L,lamp) * (cone*falloff*falloff/(dist*dist));
  // At grazing angles the skin picks up more of the sky and the
  // transmitted light travels through a shorter chord of the balloon.
  color = mix(color,reflection + pigment*fill*.64,edge*.61);
  gl_FragColor = vec4(color,1.);
  #include <colorspace_fragment>
}`;

// A rolled lip below the tie, a drawn-out neck and a rounder crown.
function envelope() {
  const profile = [
    [0, -0.105],
    [0.082, -0.105],
    [0.096, -0.091],
    [0.092, -0.074],
    [0.048, -0.018],
    [0.058, 0],
    [0.045, 0.027],
    [0.08, 0.059],
  ].map(([x, y]) => new T.Vector2(x, y));
  for (let i = 4; i <= 48; i++) {
    const a = (Math.PI * i) / 48;
    const y = -Math.cos(a);
    profile.push(
      new T.Vector2(0.52 * Math.sin(a) * (1 + 0.2 * y), 0.72 + 0.685 * y),
    );
  }
  return new T.LatheGeometry(profile, 40);
}

export function balloonBunch(town) {
  const bunch = group(town, -5.47, 0, -3.6);
  // The lamp is fixed to the town. Let the balloons drift through its cone.
  const spot = new Beam(0xffedd2, 8, 0.63, 0.63, 2);
  spot.position.copy(bunch.position).add(new T.Vector3(-2.35, 8.55, 2.55));
  spot.target.position.copy(bunch.position).y = 5.35;
  spot.userData.power = 86;
  town.add(spot, spot.target);

  const common = {
    skyLight: { value: new T.Color() },
    groundLight: { value: new T.Color() },
    sunlight: { value: new T.Color() },
    toSun: { value: new T.Vector3() },
    bulb: { value: new T.Vector3() },
    beamAxis: { value: new T.Vector3() },
    lamp: { value: new T.Color() },
    beamEdge: { value: Math.cos(spot.angle) },
    beamCore: { value: Math.cos(spot.angle * (1 - spot.penumbra)) },
    range: { value: spot.distance },
    size: { value: town.scale.x },
  };
  const ties = [
    [-0.81, 4.1, 0.16, blue],
    [0.86, 4.31, 0.23, red],
    [0, 5.3, -0.23, gold],
  ];
  const centers = ties.map(() => new T.Vector3());
  const moving = [bunch];
  const motion = ties.map(([x, y, z, color], i) => {
    const tether = group(bunch);
    const string = rod(tether, navy, [0, 0, 0], [x, y, z], 0.014);
    // Keep the string out of the static town mesh so it follows the knot.
    delete string.userData.solid;
    string.castShadow = string.receiveShadow = false;
    const body = new T.Mesh(
      envelope(),
      new T.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          ...common,
          pigment: { value: new T.Color(color) },
          neighbours: { value: centers.filter((_, j) => i !== j) },
        },
      }),
    );
    body.userData.solid = false;
    body.position.set(x, y, z);
    tether.add(body);
    moving.push(tether, body);
    return (t) => {
      // Each tether has constant length. The envelope rocks about the knot
      // with a little lag, so its surface normals change independently.
      const phase = i * 2.12;
      tether.rotation.x = 0.03 * Math.sin(1.48 * t + i * 0.45);
      tether.rotation.z = 0.012 * Math.sin(2.26 * t + i * 0.6);
      body.rotation.z =
        -x * 0.18 +
        0.14 * Math.sin(1.8 * t - 0.72 + i * 0.19) +
        0.036 * Math.sin(2.46 * t + phase);
      body.rotation.x = 0.2 * Math.sin(1.48 * t + i * 0.45 - 0.55);
      body.localToWorld(centers[i].set(0, 0.72, 0));
    };
  });

  drift.moving = moving;
  return drift;
  function drift(t, sun, sky) {
    bunch.rotation.z = 0.093 * Math.sin(1.8 * t);
    for (const swing of motion) swing(t);
    common.toSun.value.copy(sun.position).normalize();
    common.sunlight.value
      .copy(sun.color)
      .multiplyScalar(sun.intensity / Math.PI);
    common.skyLight.value
      .copy(sky.color)
      .multiplyScalar(sky.intensity / Math.PI);
    common.groundLight.value
      .copy(sky.groundColor)
      .multiplyScalar((sky.intensity * 0.68) / Math.PI);
    const bulb = spot.getWorldPosition(common.bulb.value);
    spot.target
      .getWorldPosition(common.beamAxis.value)
      .sub(bulb)
      .negate()
      .normalize();
    common.lamp.value.copy(spot.color).multiplyScalar(spot.intensity / Math.PI);
    common.range.value = spot.distance;
  }
}
