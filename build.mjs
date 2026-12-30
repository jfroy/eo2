// Bundle the scene from Three's source modules instead of its prebuilt file, so
// the parts that this scene never uses can be left out of the download.
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const three = fileURLToPath(
  new URL("node_modules/three/src/", import.meta.url),
);

// The materials in the scene, plus the one that Three draws shadows with.
const shaders = ["meshphong", "depth"];
// Every line of these chunks depends on a feature that the scene doesn't use:
// skeletons, morphing, environment maps, fog, clipping and so on.
const unused =
  /^(alphahash|alphamap|alphatest|aomap|batching|bumpmap|clearcoat|clipping|cube_uv|displacementmap|emissivemap|envmap|fog|gradientmap|iridescence|lightmap|logdepthbuf|morph|normalmap|normal_fragment_maps|skin|specularmap_pars|tonemapping|transmission)/;

// Classes that Three constructs or refers to but only needs for these features.
const stubs = {
  "extras/PMREMGenerator.js": "export class PMREMGenerator {}",
  "renderers/webxr/WebXRManager.js": `
    import { EventDispatcher } from "../../core/EventDispatcher.js";
    export class WebXRManager extends EventDispatcher {
      enabled = false;
      isPresenting = false;
      setAnimationLoop() {}
      getEnvironmentBlendMode() {}
      dispose() {}
    }`,
};

const chunks = "renderers/shaders/ShaderChunk/";
const strip = (code) =>
  code
    .replace(/[ \t]*\/\/.*\n/g, "")
    .replace(/[ \t]*\/\*[\s\S]*?\*\//g, "")
    .replace(/\n{2,}/g, "\n");
const source = (file) => readFile(three + file, "utf8");

async function includes(name, found = new Set()) {
  const code = await source(name);
  for (const [, chunk] of code.matchAll(/^[ \t]*#include +<([\w.]+)>/gm)) {
    if (found.has(chunk)) continue;
    found.add(chunk);
    await includes(chunks + chunk + ".glsl.js", found);
  }
  return found;
}

export const lean = {
  name: "lean-three",
  async setup(build) {
    const needed = new Set(["colorspace_pars_fragment"]);
    for (const shader of shaders)
      await includes(`renderers/shaders/ShaderLib/${shader}.glsl.js`, needed);
    build.onResolve({ filter: /^three$/ }, () => ({
      path: three + "Three.js",
      sideEffects: false,
    }));
    build.onLoad({ filter: /three\/src\/.*\.js$/ }, async ({ path }) => {
      const file = path.slice(three.length);
      if (file in stubs) return { contents: stubs[file] };
      if (!file.endsWith(".glsl.js")) return;
      const name = file.match(/(\w+)\.glsl\.js$/)[1];
      if (file.startsWith(chunks)) {
        if (!needed.has(name) || unused.test(name))
          return { contents: 'export default "";' };
      } else if (!shaders.includes(name))
        return { contents: 'export const vertex = "", fragment = "";' };
      return { contents: strip(await source(file)) };
    });
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  await build({
    entryPoints: ["scene/main.js"],
    bundle: true,
    minify: true,
    format: "esm",
    outfile: process.argv[2] ?? "public/toys.js",
    plugins: [lean],
    logLevel: "info",
  });
