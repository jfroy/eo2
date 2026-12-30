import * as T from "three";
import { forest } from "./solids.js";
import { composite } from "./composite.js";
import {
  vertex,
  fragment,
  filter,
  normalVertex,
  normalFragment,
} from "./trace.js";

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
  const materials = new Set();
  scene.traverse((mesh) => {
    if (mesh.isMesh && mesh.material.traced && mesh.receiveShadow)
      if (!mesh.material.transparent) materials.add(mesh.material);
  });
  scene.traverse((mesh) => {
    if (materials.has(mesh.material)) mesh.layers.enable(1);
  });

  function prepare() {
    const samples = new T.Group();
    for (const pass of [normals, material, filters[0]])
      samples.add(new T.Mesh(quad.geometry, pass));
    return renderer.compileAsync(samples, camera, scene);
  }
  // Drivers finish building a program when it first draws. Spread that over a
  // few raster frames instead of stopping the toys when the renderer switches.
  async function warm(width, nextFrame) {
    for (let i = 0; i < passes.length; i++) {
      draw(true, width, i);
      if (!(await nextFrame())) return;
    }
  }
  // Show the ray buffers in the town's paint, or leave them out of it.
  function connect(enabled) {
    for (const paint of materials) paint.traced.value = enabled;
    composite.rayNormals.value = enabled ? surface.texture : null;
    composite.rayDepth.value = enabled ? surface.depthTexture : null;
    composite.rayBounce.value = enabled ? blur[1].textures[0] : null;
    composite.rayGloss.value = enabled ? blur[1].textures[1] : null;
  }
  // Draw every pass, or only one of them.
  function draw(enabled, width, only) {
    if (only === undefined) connect(enabled);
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
      if (only === undefined) for (const pass of passes) pass(w, h);
      else passes[only](w, h);
    } finally {
      camera.layers.mask = layers;
      renderer.shadowMap.enabled = shadows;
      scene.overrideMaterial = null;
      renderer.setRenderTarget(null);
    }
  }
  const passes = [
    () => {
      scene.overrideMaterial = normals;
      renderer.setRenderTarget(surface);
      renderer.render(scene, camera);
    },
    () => {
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
    },
    (w, h) => {
      for (const [i, target] of blur.entries()) {
        target.setSize(w, h);
        renderer.setRenderTarget(target);
        quad.material = filters[i];
        renderer.render(quad, camera);
      }
    },
  ];
  function dispose() {
    connect(false);
    scene.traverse((mesh) => {
      if (mesh.isMesh) mesh.layers.disable(1);
    });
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
    warm,
    dispose,
    get resolution() {
      return `${rays.width} × ${rays.height}`;
    },
  };
}
