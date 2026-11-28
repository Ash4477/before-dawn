// Poly Haven HDRIs -> LDR sky panoramas for the sky dome (public/textures/sky/*.webp + skies.json).
// usage: node scripts/build-skies.mjs <dir with *_2k.hdr> [--preview]
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import sharp from "sharp";

const [dir, flag] = process.argv.slice(2);
const OUT = "public/textures/sky";
// tall: the highest elevation (degrees) anything on the ground reaches in that photo.
const SKIES = {
  kloppenheim_07: ["night", 5],
  bryanston_park_sunrise: ["sunrise", 35],
  rogland_overcast: ["overcast", 15],
};
const W = 2048, H = 640; // azimuth 360 x elevation -12..90 deg
const LOW = -12;

function decode(file) {
  const l = new HDRLoader().setDataType(THREE.FloatType);
  const buf = fs.readFileSync(file);
  return l.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

fs.mkdirSync(OUT, { recursive: true });
const meta = {};
for (const [src, [key, tall]] of Object.entries(SKIES)) {
  const file = path.join(dir, `${src}_2k.hdr`);
  if (!fs.existsSync(file)) continue;
  const { data, width, height } = decode(file);
  const at = (x, y) => {
    x = ((x % width) + width) % width;
    y = Math.min(height - 1, Math.max(0, y));
    const i = (y * width + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  // Sun: the brightest pixel; sky level: median luminance above the horizon (sun excluded).
  let best = 0, sx = 0, sy = 0;
  const ls = [];
  for (let y = 0; y < height / 2; y++)
    for (let x = 0; x < width; x += 4) {
      const [r, g, b] = at(x, y);
      const L = lum(r, g, b);
      ls.push(L);
      if (L > best) { best = L; sx = x; sy = y; }
    }
  ls.sort((a, b) => a - b);
  const median = ls[ls.length >> 1];
  // Normalise so the median sky sits at 0.35 before the curve; HDR peaks roll off softly.
  const k = 0.35 / median;
  // The moon (or sun) glow high enough to sit over the scene: brightest pixel above 12 degrees.
  let hb = 0, hx = 0, hy = 0;
  for (let y = 0; y < height * (78 / 180); y++)
    for (let x = 0; x < width; x += 2) {
      const [r, g, b] = at(x, y);
      const L = lum(r, g, b);
      if (L > hb) { hb = L; hx = x; hy = y; }
    }
  // Resample to the panorama (top row = zenith), scaled so the median sky sits near 0.35.
  const f = new Float32Array(W * H * 3);
  for (let j = 0; j < H; j++) {
    const elev = 90 - (j / (H - 1)) * (90 - LOW);
    const v = (90 - elev) / 180;
    for (let i = 0; i < W; i++) {
      const [r, g, b] = at(Math.floor((i / W) * width), Math.floor(v * height));
      const o = (j * W + i) * 3;
      f[o] = r * k; f[o + 1] = g * k; f[o + 2] = b * k;
    }
  }
  // Paint out trees, rocks and ground: walking down each column, anything much darker than the sky
  // above it takes that sky's colour. The filled parts are then blurred sideways so they read as haze.
  const sky = new Float32Array(W * H); // 1 = photo sky, 0 = filled
  for (let i = 0; i < W; i++) {
    let rr = 0, rg = 0, rb = 0, rl = 0;
    for (let j = 0; j < H; j++) {
      const o = (j * W + i) * 3;
      const l = lum(f[o], f[o + 1], f[o + 2]);
      const elev = 90 - (j / (H - 1)) * (90 - LOW);
      let m = rl > 0 ? Math.min(1, Math.max(0, (l / rl - 0.62) / 0.25)) : 1;
      if (elev < 3) m = Math.min(m, Math.max(0, elev / 3)); // town lights and ground at the horizon
      if (elev > tall) m = 1; // nothing on the ground stands that tall
      sky[j * W + i] = m;
      if (m > 0.95 && elev > 3) {
        // Running sky colour, slow to follow so one dark cloud does not start a fill.
        const a = rl > 0 ? 0.25 : 1;
        rr += (f[o] - rr) * a; rg += (f[o + 1] - rg) * a; rb += (f[o + 2] - rb) * a; rl = lum(rr, rg, rb);
      } else {
        f[o] = f[o] * m + rr * (1 - m); f[o + 1] = f[o + 1] * m + rg * (1 - m); f[o + 2] = f[o + 2] * m + rb * (1 - m);
      }
    }
  }
  const R = 40;
  const tmp = new Float32Array(W * 3);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      let sr = 0, sg = 0, sb = 0;
      for (let d = -R; d <= R; d++) {
        const o = (j * W + ((i + d + W) % W)) * 3;
        sr += f[o]; sg += f[o + 1]; sb += f[o + 2];
      }
      const n = 2 * R + 1;
      tmp[i * 3] = sr / n; tmp[i * 3 + 1] = sg / n; tmp[i * 3 + 2] = sb / n;
    }
    for (let i = 0; i < W; i++) {
      const m = sky[j * W + i];
      const o = (j * W + i) * 3;
      for (let c = 0; c < 3; c++) f[o + c] = f[o + c] * m + tmp[i * 3 + c] * (1 - m);
    }
  }
  const px = Buffer.alloc(W * H * 3);
  const level = [0, 0, 0];
  let ln = 0;
  for (let j = 0; j < H; j++) {
    const elev = 90 - (j / (H - 1)) * (90 - LOW);
    for (let i = 0; i < W; i++) {
      const o = (j * W + i) * 3;
      for (let n = 0; n < 3; n++) {
        const x = f[o + n] / (1 + f[o + n] * 0.6); // soft shoulder
        px[o + n] = Math.round(255 * Math.pow(Math.min(1, x), 1 / 2.2));
      }
      // Average sky as the game will sample it (linear, after the curve).
      if (elev > 10 && elev < 45) { for (let n = 0; n < 3; n++) level[n] += Math.pow(px[o + n] / 255, 2.2); ln++; }
    }
  }
  const sunAz = (sx / width) * 360, sunEl = 90 - (sy / height) * 180;
  meta[key] = {
    source: src,
    sun: [+sunAz.toFixed(1), +sunEl.toFixed(1)],
    high: [+((hx / width) * 360).toFixed(1), +(90 - (hy / height) * 180).toFixed(1)],
    level: level.map((x) => +(x / ln).toFixed(4)),
  };
  const img = sharp(px, { raw: { width: W, height: H, channels: 3 } });
  if (flag === "--preview") await img.clone().resize(1024).png().toFile(`/tmp/sky_${key}.png`);
  await img.webp({ quality: 80 }).toFile(path.join(OUT, `${key}.webp`));
  console.log(key, meta[key], `${(fs.statSync(path.join(OUT, `${key}.webp`)).size / 1024).toFixed(0)}KB`);
}
fs.writeFileSync(path.join(OUT, "skies.json"), JSON.stringify({ low: LOW, skies: meta }, null, 1));
