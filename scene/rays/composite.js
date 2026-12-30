import { Vector2 } from "three";

// Tighten the direct highlights on metal and tint them with the finish.
const metalLighting = `
#include <lights_phong_fragment>
if (rayEnabled) {
  float metal = max(0., vFinish.x);
  material.specularColor += metal * mix(vec3(.14), diffuseColor.rgb, .26);
  material.specularShininess = mix(shininess, 105., metal);
}
`;

// Resolve the lower resolution ray buffers on the original high-resolution
// meshes. Reject neighbours across silhouettes, depth discontinuities and
// hard edges. Decals, glass, steam and lamp sprites retain their own shaders.
const resolve = `
if (rayEnabled) {
  // Retain a faint highlight only while the ray pass is active.
  if (vFinish.x < -.75) outgoingLight-=.9*reflectedLight.directSpecular;
  vec2 rayUV = gl_FragCoord.xy / viewportSize;
  vec2 size = vec2(textureSize(rayNormals,0));
  vec2 center=rayUV*size-.5;
  vec3 glossy=vec3(0.);
  vec4 bounce=vec4(0.);
  float weight=0.;
  for(int j=0;j<=1;j++)for(int i=0;i<=1;i++){
    ivec2 at=clamp(ivec2(floor(center))+ivec2(i,j),ivec2(0),ivec2(size)-1);
    vec3 N=texelFetch(rayNormals,at,0).xyz*2.-1.;
    float delta=abs(texelFetch(rayDepth,at,0).r-gl_FragCoord.z)*89.;
    vec2 diff=vec2(at)-center;
    float w=smoothstep(.53,.99,dot(N,normal))*(1.-smoothstep(.045,.32,delta))*(1.01-abs(diff.x))*(1.01-abs(diff.y));
    vec3 spec=texelFetch(rayGloss,at,0).rgb;
    vec4 gi=texelFetch(rayBounce,at,0);
    glossy+=spec*spec*(4.*w);
    bounce+=vec4(gi.rgb*gi.rgb,gi.a)*w;
    weight+=w;
  }
  if(weight>.01){
    bounce/=weight;
    outgoingLight*=1.-.68*bounce.a;
    outgoingLight+=diffuseColor.rgb*bounce.rgb*.59;
    // Asphalt and plain wood have no reflection to add.
    if (vFinish.x > -.75) {
      float metal=max(0.,vFinish.x);
      glossy/=weight;
      // Matte grass and foliage, polished paint, metal and lacquered wood.
      float green=step(max(diffuseColor.r,diffuseColor.b)*1.22,diffuseColor.g);
      float grazing=pow(1.-max(0.,dot(normal,vec3(0.,0.,1.))),4.);
      vec3 albedo=diffuseColor.rgb;
      float wood=1.-smoothstep(.03,.16,length(albedo-vec3(1.,.597,.223)));
      float glass=1.-smoothstep(.03,.18,length(albedo-vec3(.181,.716,.93)));
      float sheen=mix(.045+.22*grazing,.008,green);
      sheen+=.14*wood+.28*glass;
      vec3 tint=mix(vec3(.57)+.43*albedo,vec3(1.),glass);
      sheen=mix(sheen,.55+.35*grazing,metal);
      tint=mix(tint,mix(albedo,vec3(1.),grazing),metal);
      outgoingLight=mix(outgoingLight,glossy*tint,sheen);
    }
  }
}
`;

const declarations = `
uniform highp sampler2D rayNormals,rayDepth,rayGloss,rayBounce;
uniform vec2 viewportSize;
uniform bool rayEnabled;
`;

// The town's paint outlives a layout change. It shares these uniforms, so a new
// tracer only has to point them at its own buffers.
export const composite = {
  rayNormals: { value: null },
  rayDepth: { value: null },
  rayGloss: { value: null },
  rayBounce: { value: null },
  viewportSize: { value: new Vector2() },
};

// Devices that never trace rays leave the code for it out of their paint.
let hybrid = false;
export function enableRayPaint() {
  hybrid = true;
}
export function addRays(shader, traced) {
  if (!hybrid) return;
  Object.assign(shader.uniforms, composite, { rayEnabled: traced });
  shader.fragmentShader =
    declarations +
    shader.fragmentShader
      .replace("#include <lights_phong_fragment>", metalLighting)
      .replace(
        "#include <opaque_fragment>",
        resolve + "\n#include <opaque_fragment>",
      );
}
