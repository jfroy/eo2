// Run "node scene/clouds.mjs" with ImageMagick to rebuild the sky artwork.
// Columns are cloud shapes, rows are daylight, golden hour and moonlight.
// Each puff is [x, y, depth, radius, optional vertical scale].
import { spawn } from "node:child_process";

const clouds = [
  [
    [79, 53, -22, 45, 0.44],
    [27, 54, 1, 17, 0.87],
    [36, 37, 0, 17],
    [67, 34, 4, 29],
    [101, 33, 1, 19],
    [119, 48, 3, 20],
    [140, 58, 0, 12, 0.87],
    [87, 49, 25, 20],
    [59, 57, 28, 17, 0.9],
    [110, 59, 21, 14],
    [35, 57, 17, 14],
  ],
  [
    [71, 57, -20, 42, 0.36],
    [11, 61, 0, 6.5, 0.8],
    [33, 54, 0, 14],
    [50, 50, 3, 16],
    [85, 46, 0, 24],
    [115, 47, 5, 17],
    [131, 55, 2, 14],
    [147, 61, 0, 8],
    [102, 52, 26, 18],
    [71, 58, 21, 14],
    [45, 60, 14, 10],
  ],
  [
    [80, 53, -22, 47, 0.39],
    [25, 53, 0, 17],
    [42, 41, 2, 22],
    [67, 43, 16, 20],
    [95, 36, 0, 32],
    [129, 44, 1, 17],
    [136, 55, 4, 16],
    [43, 60, 19, 12],
    [114, 53, 22, 19],
    [87, 55, 25, 17],
  ],
  [
    [64, 57, -22, 41, 0.35],
    [21, 55, 0, 15],
    [50, 41, 0, 29],
    [88, 44, 3, 19],
    [101, 53, 0, 14],
    [118, 60, 0, 10],
    [38, 58, 19, 14],
    [66, 54, 26, 19],
    [89, 60, 14, 12],
    [143, 62, 0, 7, 0.82],
  ],
];

const clamp = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b - a) * t;
function distance(puffs, x, y, z) {
  let d = Infinity;
  for (const [cx, cy, cz, r, sy = 1] of puffs) {
    const dx = x - cx,
      dy = (y - cy) / sy,
      dz = z - cz;
    const puff = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
    // Round the seams while keeping small scallops in the silhouette.
    const k = Math.min(5.2, r * 0.33);
    const overlap = Math.max(0, k - Math.abs(puff - d));
    d = Math.min(d, puff) - (overlap * overlap) / (4 * k);
  }
  return d;
}

const palettes = [
  [
    [139, 179, 212],
    [218, 235, 250],
    [255, 254, 244],
  ],
  [
    [145, 119, 167],
    [255, 176, 146],
    [255, 239, 193],
  ],
  [
    [19, 26, 49],
    [43, 58, 91],
    [99, 127, 166],
  ],
];
const width = 480,
  height = width / 2,
  stride = width * clouds.length;
const pixels = Buffer.alloc(stride * height * palettes.length * 4);

function render(puffs, column, i, j) {
  const x = ((i + 0.5) * 160) / width;
  const y = ((j + 0.5) * 80) / height;
  const sdf = (dx, dy, z) => distance(puffs, x + dx, y + dy, z);
  let z = 48;
  while (z >= -22) {
    const step = sdf(0, 0, z);
    if (step < 0.02) break;
    z -= step;
  }
  if (z < -22) return;

  const a = sdf(0.2, 0, z) - sdf(-0.2, 0, z);
  const b = sdf(0, 0.2, z) - sdf(0, -0.2, z);
  const c = sdf(0, 0, z + 0.2) - sdf(0, 0, z - 0.2);
  const length = Math.hypot(a, b, c);
  const nx = a / length,
    ny = b / length,
    nz = c / length;
  const occlusion = 1 - clamp(sdf(nx * 10, ny * 10, z + nz * 10) / 10);
  const rim = (1 - nz) ** 3;
  const daylight = clamp(
    0.5 - 0.43 * ny - 0.15 * nx + 0.12 * nz - 0.38 * occlusion + 0.3 * rim,
  );
  // Broad night-sky fill keeps each puff rounded without lighting its top
  // more than its underside. Leave only a soft shadow where puffs meet.
  const moonlight = 0.5 + 0.17 * nz - 0.1 * occlusion;
  for (const [row, [shade, mid, sun]] of palettes.entries()) {
    const light = row === 2 ? moonlight : daylight;
    const offset = 4 * ((j + row * height) * stride + column * width + i);
    for (let ch = 0; ch < 3; ch++) {
      const color = mix(
        mix(shade[ch], mid[ch], clamp(light * 2)),
        sun[ch],
        clamp(light * 2 - 1),
      );
      pixels[offset + ch] = Math.round(color);
    }
    pixels[offset + 3] = 255;
  }
}

for (const [column, cloud] of clouds.entries())
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) render(cloud, column, x, y);

const encoder = spawn(
  "magick",
  [
    "-size",
    stride + "x" + height * palettes.length,
    "-depth",
    "8",
    "rgba:-",
    "-resize",
    "75%",
    "-quality",
    "92",
    "public/clouds.webp",
  ],
  { stdio: ["pipe", "inherit", "inherit"] },
);
encoder.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
encoder.stdin.end(pixels);
