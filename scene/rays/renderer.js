import * as T from "three";
import { forest } from "./solids.js";
import {
  vertex,
  fragment,
  filter,
  normalVertex,
  normalFragment,
} from "./trace.js";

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

// The town's paint outlives a layout change, and Three then reuses its program
// along with these uniforms. Share them, so a new tracer only has to point them
// at its own buffers.
const composite = {
  rayNormals: { value: null },
  rayDepth: { value: null },
  rayGloss: { value: null },
  rayBounce: { value: null },
  rayEnabled: { value: true },
  viewportSize: { value: new T.Vector2() },
};

export function createTracer(renderer, scene, camera, sun, sky) {
  const surface = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1),
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  });
  const rays = new T.WebGLRenderTarget(1, 1, { count: 2, depthBuffer: false });
  const blur = [0, 1].map(
    () => new T.WebGLRenderTarget(1, 1, { count: 2, depthBuffer: false }),
  );
  const normals = new T.RawShaderMaterial({
    vertexShader: normalVertex,
    fragmentShader: normalFragment,
    glslVersion: T.GLSL3,
  });
  normals.defaultAttributeValues = { finish: [0, 0] };
  const tree = forest(scene);
  const lights = [];
  scene.traverse((m) => {
    if (m.isLamp) lights.push(m);
    // Three counts lights per layer and looks up every shader again when
    // the count changes. Keep it the same for the normal pass.
    if (m.isLight) m.layers.enable(1);
  });
  const uniforms = {
    lampCount: { value: 0 },
    lamps: { value: Array.from({ length: 16 }, () => new T.Vector4()) },
    lampColors: { value: Array.from({ length: 16 }, () => new T.Color()) },
    normalMap: { value: surface.texture },
    depthMap: { value: surface.depthTexture },
    hierarchy: { value: tree.texture },
    nodeCount: { value: tree.count },
    unproject: { value: new T.Matrix4() },
    toWorld: { value: new T.Matrix3() },
    lightDir: { value: new T.Vector3() },
    sunlight: { value: new T.Color() },
    environment: { value: new T.Color() },
    horizon: { value: new T.Color() },
  };
  const material = new T.RawShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    glslVersion: T.GLSL3,
    depthWrite: false,
    depthTest: false,
  });
  const filters = blur.map(
    (_, i) =>
      new T.RawShaderMaterial({
        uniforms: {
          normalMap: uniforms.normalMap,
          depthMap: uniforms.depthMap,
          shine: { value: i ? blur[0].textures[1] : rays.textures[0] },
          source: { value: i ? blur[0].texture : rays.textures[1] },
          axis: { value: new T.Vector2(1 - i, i) },
        },
        vertexShader: vertex,
        fragmentShader: filter,
        glslVersion: T.GLSL3,
        depthWrite: false,
        depthTest: false,
      }),
  );
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  quad.layers.enable(1);
  const materials = new Map();
  scene.traverse((mesh) => {
    if (
      !mesh.isMesh ||
      !mesh.material.isMeshPhongMaterial ||
      mesh.material.transparent ||
      !mesh.receiveShadow
    )
      return;
    materials.set(mesh.material, mesh.geometry);
  });
  function finish(paint) {
    // One lighting program for the entire town. The finish attribute adds
    // metal highlights and excludes grass, tracks and roads from reflections.
    const shade = paint.onBeforeCompile;
    paint.onBeforeCompile = (shader) => {
      shade(shader);
      Object.assign(shader.uniforms, composite);
      shader.fragmentShader =
        `
        uniform highp sampler2D rayNormals,rayDepth,rayGloss,rayBounce;
        uniform vec2 viewportSize;
        uniform bool rayEnabled;
      ` +
        shader.fragmentShader
          .replace("#include <lights_phong_fragment>", metalLighting)
          .replace(
            "#include <opaque_fragment>",
            resolve + "\n#include <opaque_fragment>",
          );
    };
    paint.needsUpdate = true;
  }

  let installed = false;
  let sample;
  // Compile with the real light counts and vertex attributes. Keep rendering
  // with the unmodified raster materials until the new programs are ready.
  function prepare() {
    const samples = new T.Group();
    const [paint, geometry] = materials.entries().next().value;
    sample = paint.clone();
    finish(sample);
    samples.add(new T.Mesh(geometry, sample));
    for (const pass of [normals, material, filters[0]])
      samples.add(new T.Mesh(quad.geometry, pass));
    return renderer.compileAsync(samples, camera, scene);
  }
  function install() {
    installed = true;
    composite.rayNormals.value = surface.texture;
    composite.rayDepth.value = surface.depthTexture;
    [composite.rayBounce.value, composite.rayGloss.value] = blur[1].textures;
    scene.traverse((mesh) => {
      if (materials.has(mesh.material)) mesh.layers.enable(1);
    });
    for (const paint of materials.keys()) finish(paint);
  }
  function releaseSamples() {
    sample?.dispose();
    sample = null;
  }
  function draw(enabled, width) {
    composite.rayEnabled.value = enabled;
    if (!enabled) return;
    const size = renderer.getDrawingBufferSize(composite.viewportSize.value);
    const w = Math.min(width, size.x),
      h = Math.max(1, Math.round((w * size.y) / size.x));
    surface.setSize(w, h);
    rays.setSize(w, h);
    const layers = camera.layers.mask;
    const shadows = renderer.shadowMap.enabled;
    try {
      renderer.shadowMap.enabled = false;
      camera.layers.set(1);
      scene.overrideMaterial = normals;
      renderer.setRenderTarget(surface);
      renderer.render(scene, camera);
      tree.refit();
      let count = 0;
      for (const light of lights) {
        if (!light.intensity || !light.parent.visible || count >= 16) continue;
        const m = light.matrixWorld.elements;
        uniforms.lamps.value[count].set(
          m[12],
          m[13],
          m[14],
          Math.min(light.intensity, 6),
        );
        uniforms.lampColors.value[count].copy(light.color);
        count++;
      }
      uniforms.lampCount.value = count;
      uniforms.toWorld.value.setFromMatrix4(camera.matrixWorld);
      uniforms.unproject.value.multiplyMatrices(
        camera.matrixWorld,
        camera.projectionMatrixInverse,
      );
      uniforms.lightDir.value.copy(sun.position).normalize();
      uniforms.sunlight.value
        .copy(sun.color)
        .multiplyScalar(sun.intensity / Math.PI);
      uniforms.environment.value
        .copy(sky.color)
        .multiplyScalar(sky.intensity * 0.43);
      uniforms.horizon.value
        .copy(sky.groundColor)
        .multiplyScalar(sky.intensity * 0.19);
      renderer.setRenderTarget(rays);
      quad.material = material;
      renderer.render(quad, camera);
      for (const [i, target] of blur.entries()) {
        target.setSize(w, h);
        renderer.setRenderTarget(target);
        quad.material = filters[i];
        renderer.render(quad, camera);
      }
    } finally {
      camera.layers.mask = layers;
      renderer.shadowMap.enabled = shadows;
      scene.overrideMaterial = null;
      renderer.setRenderTarget(null);
    }
  }
  function dispose() {
    releaseSamples();
    if (installed) {
      scene.traverse((mesh) => {
        if (mesh.isMesh) mesh.layers.disable(1);
      });
      for (const paint of materials.keys()) {
        delete paint.onBeforeCompile;
        paint.needsUpdate = true;
      }
    }
    tree.texture.dispose();
    material.dispose();
    quad.geometry.dispose();
    normals.dispose();
    rays.dispose();
    for (const pass of [...blur, ...filters]) pass.dispose();
    surface.dispose();
  }
  return {
    draw,
    prepare,
    install,
    releaseSamples,
    dispose,
    get resolution() {
      return `${rays.width} × ${rays.height}`;
    },
  };
}
