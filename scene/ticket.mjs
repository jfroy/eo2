// Rebuild the nighttime companion to ticket-train.png from the live toy models.
import { chromium } from "playwright";
import { buildSync } from "esbuild";
import { join } from "node:path";

const train = buildSync({
  bundle: true,
  format: "iife",
  write: false,
  stdin: {
    resolveDir: join(process.cwd(), "scene"),
    contents: `
      import * as T from "three";
      import { trainCar } from "./vehicles.js";
      import { lightScene } from "./lighting.js";
      import { sunlight } from "../public/solar.js";

      const scene = new T.Scene();
      const camera = new T.OrthographicCamera(-10.8, 10.8, 4.6, -0.36, 0.1, 100);
      camera.position.set(0, 7, 48);
      camera.lookAt(0, 0, 0);
      const cars = ["caboose", "gifts", "engine"].map(type => trainCar(scene, type));
      let x = -(cars.reduce((sum, c) => sum + c.length, 0) + 0.84) / 2;
      for (const car of cars) {
        car.g.position.x = x + car.length / 2;
        x += car.length + 0.42;
      }
      const moon = new T.DirectionalLight();
      const sky = new T.HemisphereLight();
      const rim = new T.DirectionalLight();
      rim.position.set(0, 4, -6);
      scene.add(moon, sky, rim);
      lightScene(scene, sunlight(new Date(), "dark"), moon, sky, rim, []);
      // A little station light makes the train readable at email size.
      const fill = new T.DirectionalLight(0xffdfaf, 1.15);
      fill.position.set(4, 6, 5);
      scene.add(fill);
      const renderer = new T.WebGLRenderer({
        alpha: true, antialias: true, preserveDrawingBuffer: true,
        canvas: document.querySelector("canvas")
      });
      renderer.setSize(1080, 248);
      renderer.render(scene, camera);
    `,
  },
}).outputFiles[0].text;

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 260 },
  });
  await page.route("https://invitation.test/*", (route) =>
    route.fulfill({
      path: join("public", new URL(route.request().url()).pathname),
    }),
  );
  await page.setContent(`
    <base href="https://invitation.test/">
    <style>
      body {margin:0;background:url(stars.svg) repeat,linear-gradient(#060c20,#354976 75%)}
      canvas,img,svg,div {position:absolute}
      img {width:100%;bottom:24px}
      .bay {filter:brightness(.49) saturate(.86) hue-rotate(27deg)}
      .moon {left:135px;top:10px;width:62px;height:62px;border-radius:50%;
        background:radial-gradient(circle at 65% 28%,transparent 48%,#fff6c4 49%);
        filter:drop-shadow(0 0 10px #ffdf7f91)}
      .track {bottom:0;width:100%;height:14px;
        background:repeating-linear-gradient(90deg,#835443 0 17px,#573437 17px 21px,#a6734e 21px 68px);
        border-top:7px solid #684338;border-bottom:4px solid #532737;box-shadow:0 -5px #e3b581}
    </style>
    <div class="moon"></div>
    <img class="bay" src="bay.svg"><img src="bay-lights.svg">
    <svg width="1080" height="250" fill="#acbfdc">
      <g transform="translate(11 6)">
        <circle cx="535" cy="24" r="23"/><circle cx="570" cy="30" r="23"/>
        <circle cx="605" cy="32" r="20"/><circle cx="640" cy="38" r="18"/>
        <circle cx="673" cy="40" r="15"/><circle cx="703" cy="46" r="13"/>
        <circle cx="729" cy="52" r="10"/><circle cx="751" cy="59" r="7"/>
        <circle cx="770" cy="69" r="5"/>
      </g>
    </svg>
    <div class="track"></div><canvas></canvas>`);
  await page.addScriptTag({ content: train });
  await page.waitForSelector("canvas[width='1080']");
  await page.screenshot({ path: "public/ticket-train-night.png" });
} finally {
  await browser.close();
}
