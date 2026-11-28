/**
 * Builds public/textures/: photo-scanned surface textures from Poly Haven
 * (CC0), downloaded as "2K glTF" zips and unzipped into one folder each.
 *
 * Usage: node scripts/build-surfaces.mjs <folder holding the unzipped sets>
 *
 * For each surface kind the game uses, writes:
 *   <kind>.color.webp   1024 px, sRGB albedo
 *   <kind>.normal.webp  1024 px, OpenGL normal map
 *   <kind>.orm.webp     512 px, R = occlusion, G = roughness, B = metalness
 * and surfaces.json with the real-world size of one tile in metres (read
 * from the sample plane Poly Haven ships with each texture).
 */
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/build-surfaces.mjs <folder with unzipped Poly Haven sets>");
  process.exit(1);
}
const OUT = path.resolve("public/textures");
fs.mkdirSync(OUT, { recursive: true });

/** Game surface kind -> Poly Haven set. */
const SETS = {
  dirt: "brown_mud_03",
  gravel: "gravel",
  grass: "grass_ground",
  cobbles: "square_cobblestone",
  plaster: "plaster_stone_wall_01",
  stone: "rock_wall_04",
  brick: "brick_wall_006",
  wood: "wooden_planks",
  concrete: "concrete_floor_02",
  metal: "metal_plate_02",
  roof: "clay_roof_tiles",
};

const manifest = {};
let total = 0;
for (const [kind, set] of Object.entries(SETS)) {
  const dir = path.join(src, set);
  const tex = (suffix) => path.join(dir, "textures", `${set}_${suffix}_2k.jpg`);
  if (!fs.existsSync(tex("diff"))) {
    console.warn(`missing ${set}, skipping ${kind}`);
    continue;
  }
  // Tile size from the sample plane's bounds.
  const gltf = JSON.parse(fs.readFileSync(path.join(dir, `${set}_2k.gltf`), "utf8"));
  const pos = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  const size = Math.max(pos.max[0] - pos.min[0], pos.max[2] - pos.min[2]);

  const write = async (input, name, px, quality) => {
    const file = path.join(OUT, `${kind}.${name}.webp`);
    await sharp(input).resize(px, px).webp({ quality }).toFile(file);
    total += fs.statSync(file).size;
  };
  await write(tex("diff"), "color", 1024, 80);
  await write(tex("nor_gl"), "normal", 1024, 85);

  // Occlusion/roughness/metalness: use the packed ARM map when there is one,
  // otherwise build it from a roughness (or specular) map.
  if (fs.existsSync(tex("arm"))) await write(tex("arm"), "orm", 512, 82);
  else {
    const rough = fs.existsSync(tex("rough")) ? tex("rough") : null;
    const spec = fs.existsSync(tex("spec")) ? tex("spec") : null;
    const g = await sharp(rough ?? spec)
      .resize(512, 512)
      .greyscale()
      .raw()
      .toBuffer();
    const rgb = Buffer.alloc(512 * 512 * 3);
    for (let i = 0; i < 512 * 512; i++) {
      rgb[i * 3] = 255; // no occlusion data
      // A specular map is bright where shiny: roughness is roughly its inverse.
      rgb[i * 3 + 1] = rough ? g[i] : 255 - Math.round(g[i] * 0.8);
      rgb[i * 3 + 2] = 0;
    }
    const png = await sharp(rgb, { raw: { width: 512, height: 512, channels: 3 } }).png().toBuffer();
    await write(png, "orm", 512, 82);
  }
  manifest[kind] = { set, size: Math.round(size * 100) / 100 };
  console.log(`${kind.padEnd(9)} <- ${set} (${manifest[kind].size} m)`);
}
fs.writeFileSync(path.join(OUT, "surfaces.json"), JSON.stringify(manifest, null, 2));
console.log(`public/textures: ${(total / 1024 / 1024).toFixed(1)} MB`);
