// Run with Node and ImageMagick. Bake the glow once instead of asking
// Safari to filter a moving layer as the stars and clouds animate.
import { spawn } from "node:child_process";

const diameter = 192;
const size = 3 * diameter;
const mask = Buffer.alloc(size * size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const u = x + 0.5 - size / 2;
    const v = y + 0.5 - size / 2;
    const outside = Math.hypot(u, v) - diameter / 2;
    const cutout =
      0.47 * diameter - Math.hypot(u - 0.15 * diameter, v + 0.22 * diameter);
    mask[y * size + x] =
      255 * Math.max(0, Math.min(1, 0.5 - Math.max(outside, cutout)));
  }
}

const magick = spawn(
  "magick",
  [
    "-size",
    size + "x" + size,
    "-depth",
    "8",
    "gray:-",
    "-alpha",
    "copy",
    "-fill",
    "#fff6c4",
    "-colorize",
    "100",
    "(",
    "+clone",
    "-channel",
    "A",
    "-blur",
    "0x38",
    "-evaluate",
    "multiply",
    "0.57",
    "+channel",
    "-fill",
    "#ffdf7f",
    "-colorize",
    "100",
    ")",
    "+swap",
    "-compose",
    "over",
    "-composite",
    "-define",
    "webp:lossless=true",
    "public/moon.webp",
  ],
  { stdio: ["pipe", "inherit", "inherit"] },
);
magick.stdin.end(mask);
magick.on("close", (code) => {
  process.exitCode = code ?? 1;
});
