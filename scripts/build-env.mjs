/**
 * Builds public/models/environment.glb: houses, nature and props for every
 * location, from Quaternius packs (all CC0):
 *   - Medieval Village MegaKit (glTF, textured): walls, roofs, windows, doors, props
 *   - Ultimate Nature, Survival, Medieval Village, Ultimate House Interior, Tank packs (GLB)
 *
 * Usage:
 *   node scripts/build-env.mjs <MegaKit glTF folder> <folder holding the pack folders>
 *
 * The second folder holds one sub-folder per pack (nature_pack, survival_pack,
 * medieval_village_pack, house_interior_pack, tank_pack), each full of .glb files,
 * as laid out in github.com/trebeljahr/quaternius-showcase (public/glb).
 *
 * Each model becomes one named root node in the output, scaled to game metres
 * (MegaKit pieces are already in metres). Textures are 1024 px (colour) and
 * 512 px (normal/roughness) WebP; meshes are meshopt-compressed.
 */
import { NodeIO, getBounds, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, textureCompress, mergeDocuments, unpartition, weld, simplify, join } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import path from "node:path";
import fs from "node:fs";

const [kitDir, packDir] = process.argv.slice(2);
if (!kitDir || !packDir) {
  console.error("usage: node scripts/build-env.mjs <MegaKit glTF dir> <packs dir>");
  process.exit(1);
}
const OUT = path.resolve("public/models/environment.glb");

// ---------- What goes in ----------

/** MegaKit pieces, kept at their authored size (metres). */
const KIT = [
  "Wall_Plaster_Straight",
  "Wall_Plaster_Straight_Base",
  "Wall_Plaster_Door_Flat",
  "Wall_Plaster_Door_Round",
  "Wall_Plaster_Window_Wide_Flat",
  "Wall_Plaster_Window_Wide_Round",
  "Wall_Plaster_Window_Thin_Round",
  "Wall_Plaster_WoodGrid",
  "Wall_UnevenBrick_Straight",
  "Wall_UnevenBrick_Door_Flat",
  "Wall_UnevenBrick_Door_Round",
  "Wall_UnevenBrick_Window_Wide_Flat",
  "Wall_UnevenBrick_Window_Wide_Round",
  "Wall_UnevenBrick_Window_Thin_Round",
  "Corner_Exterior_Wood",
  "Corner_Exterior_Brick",
  "HoleCover_Straight",
  "Window_Wide_Flat1",
  "Window_Wide_Round1",
  "Window_Thin_Round1",
  "WindowShutters_Wide_Flat_Closed",
  "WindowShutters_Wide_Flat_Open",
  "WindowShutters_Wide_Round_Closed",
  "WindowShutters_Thin_Round_Closed",
  "WindowShutters_Thin_Round_Open",
  "Door_1_Flat",
  "Door_1_Round",
  "Door_4_Flat",
  "Door_8_Round",
  "Roof_Front_Brick4",
  "Roof_Front_Brick6",
  "Roof_Front_Brick8",
  "Roof_FrontSupports",
  "Roof_Dormer_RoundTile",
  "Roof_RoundTiles_4x4",
  "Roof_RoundTiles_4x6",
  "Roof_RoundTiles_4x8",
  "Roof_RoundTiles_6x4",
  "Roof_RoundTiles_6x6",
  "Roof_RoundTiles_6x8",
  "Roof_RoundTiles_6x10",
  "Roof_RoundTiles_6x12",
  "Roof_RoundTiles_8x8",
  "Roof_RoundTiles_8x10",
  "Roof_RoundTiles_8x12",
  "Roof_RoundTiles_8x14",
  "Prop_Chimney",
  "Prop_Chimney2",
  "Prop_Crate",
  "Prop_Wagon",
  "Prop_WoodenFence_Single",
  "Prop_WoodenFence_Extension1",
  "Prop_MetalFence_Simple",
  "Prop_Vine1",
  "Prop_Vine2",
  "Prop_Vine5",
  "Prop_ExteriorBorder_Straight1",
  "Stairs_Exterior_Straight",
  "Floor_UnevenBrick",
  "Floor_Brick",
  "Floor_RedBrick",
];

/**
 * Pack models: [output name, "pack/File", size]. Size is a target in metres:
 * { h } height, { len } longest horizontal side, or { s } a plain scale.
 */
const PACK = [
  // Trees and plants.
  ["tree_1", "nature_pack/CommonTree_1", { h: 7.5 }],
  ["tree_2", "nature_pack/CommonTree_2", { h: 8 }],
  ["tree_3", "nature_pack/CommonTree_3", { h: 9 }],
  ["tree_4", "nature_pack/CommonTree_4", { h: 8.5 }],
  ["tree_5", "nature_pack/CommonTree_5", { h: 8 }],
  ["pine_1", "nature_pack/PineTree_1", { h: 9 }],
  ["pine_2", "nature_pack/PineTree_2", { h: 10 }],
  ["pine_3", "nature_pack/PineTree_3", { h: 11 }],
  ["pine_4", "nature_pack/PineTree_4", { h: 10 }],
  ["dead_1", "nature_pack/CommonTree_Dead_1", { h: 6.5 }],
  ["dead_2", "nature_pack/CommonTree_Dead_2", { h: 7 }],
  ["dead_3", "nature_pack/CommonTree_Dead_3", { h: 7.5 }],
  ["birch_1", "nature_pack/BirchTree_1", { h: 9 }],
  ["birch_2", "nature_pack/BirchTree_2", { h: 9.5 }],
  // Low-detail trees for the woods past the map's edge (seen through fog).
  ["far_pine_1", "nature_pack/PineTree_2", { h: 10 }, { simplify: 0.12 }],
  ["far_pine_2", "nature_pack/PineTree_3", { h: 11 }, { simplify: 0.12 }],
  ["far_tree_1", "nature_pack/CommonTree_2", { h: 8 }, { simplify: 0.12 }],
  ["far_tree_2", "nature_pack/CommonTree_4", { h: 8.5 }, { simplify: 0.12 }],
  ["far_dead", "nature_pack/CommonTree_Dead_2", { h: 7 }, { simplify: 0.15 }],
  ["bush_1", "nature_pack/Bush_1", { h: 1.2 }],
  ["bush_2", "nature_pack/Bush_2", { h: 1.4 }],
  ["bush_berries", "nature_pack/BushBerries_1", { h: 1.2 }],
  ["rock_1", "nature_pack/Rock_1", { h: 1.3 }],
  ["rock_2", "nature_pack/Rock_2", { h: 1.0 }],
  ["rock_3", "nature_pack/Rock_3", { h: 0.9 }],
  ["rock_4", "nature_pack/Rock_4", { h: 1.6 }],
  ["rock_moss_1", "nature_pack/Rock_Moss_1", { h: 1.2 }],
  ["rock_moss_2", "nature_pack/Rock_Moss_2", { h: 0.9 }],
  ["grass", "nature_pack/Grass", { h: 0.6 }],
  ["grass_short", "nature_pack/Grass_Short", { h: 0.35 }],
  ["plant", "nature_pack/Plant_1", { h: 0.45 }],
  ["flowers", "nature_pack/Flowers", { h: 0.45 }],
  ["wheat", "nature_pack/Wheat", { h: 1.1 }],
  ["stump", "nature_pack/TreeStump", { h: 0.6 }],
  ["log_moss", "nature_pack/WoodLog_Moss", { len: 3 }],
  // Camp and field gear.
  ["tent", "survival_pack/Tent", { h: 2.2 }],
  ["gas_can", "survival_pack/GasCan", { h: 0.45 }],
  ["propane", "survival_pack/PropaneTank", { h: 1.2 }],
  ["drum", "survival_pack/Trashcan", { h: 1.0 }],
  ["campfire", "survival_pack/Bonfire_Fire", { h: 0.9 }],
  ["logs", "survival_pack/WoodLog", { len: 1.6 }],
  ["radio", "survival_pack/Radio", { h: 0.38 }],
  ["first_aid", "survival_pack/FirstAidKit", { h: 0.3 }],
  ["shovel", "survival_pack/Shovel", { h: 1.2 }],
  // Village props (flat colour).
  ["barrel", "medieval_village_pack/Barrel", { h: 1.0 }],
  ["cart", "medieval_village_pack/Cart", { len: 3.4 }],
  ["hay", "medieval_village_pack/Hay", { h: 1.0 }],
  ["well", "medieval_village_pack/Well", { h: 3.2 }],
  ["bench", "medieval_village_pack/Bench_1", { len: 2.0 }],
  ["sacks", "medieval_village_pack/Bags", { len: 1.4 }],
  // Interiors.
  ["bed", "house_interior_pack/Bed_Single", { len: 2.05 }],
  ["bunk", "house_interior_pack/Bed_Bunk", { len: 2.05 }],
  ["chair", "house_interior_pack/Chair_1", { h: 0.95 }],
  ["stool", "house_interior_pack/Stool", { h: 0.65 }],
  ["shelf", "house_interior_pack/Shelf_Large", { h: 1.9 }],
  ["bookshelf", "house_interior_pack/Bookshelf", { h: 2.0 }],
  ["drawer", "house_interior_pack/Drawer_1", { h: 0.85 }],
  ["ceiling_lamp", "house_interior_pack/Light_Ceiling1", { h: 0.5 }],
  ["desk_lamp", "house_interior_pack/Light_Desk", { h: 0.5 }],
];

// ---------- Build ----------

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

/** Wraps a document's scene in one root node named `name`, scaled to `size`. */
function wrap(doc, name, size) {
  const scene = doc.getRoot().listScenes()[0];
  const root = doc.createNode(name);
  for (const n of scene.listChildren()) root.addChild(n);
  scene.addChild(root);
  if (size) {
    const b = getBounds(scene);
    const dx = b.max[0] - b.min[0];
    const dy = b.max[1] - b.min[1];
    const dz = b.max[2] - b.min[2];
    const s = size.s ?? (size.h ? size.h / dy : size.len / Math.max(dx, dz));
    root.setScale([s, s, s]);
  }
  return doc;
}

/** sRGB <-> linear for one channel. */
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/**
 * The pack colours are bright and toy-like: mute them (less saturation, a
 * little darker, very light colours much darker) as the game's palette wants.
 */
function mute([r, g, b]) {
  const [R, G, B] = [r, g, b].map(toSrgb);
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  let l = (max + min) / 2;
  let h = 0;
  let sat = 0;
  if (max !== min) {
    const d = max - min;
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
    h /= 6;
  }
  sat *= 0.6;
  l *= l > 0.75 ? 0.62 : 0.82;
  const hue = (p, q, t) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (sat === 0) return [l, l, l].map(toLinear);
  const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map(toLinear);
}

/**
 * Replaces every untextured, non-glowing material with one shared "Flat"
 * material and writes the old colour into COLOR_0, so the parts can be joined.
 */
function bakeFlatColours(doc) {
  const root = doc.getRoot();
  let flat = null;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      if (!mat || mat.getBaseColorTexture()) continue;
      const e = mat.getEmissiveFactor();
      if (e[0] + e[1] + e[2] > 0.01 || mat.getAlphaMode() === "BLEND") continue;
      const [r, g, b] = mute(mat.getBaseColorFactor());
      const pos = prim.getAttribute("POSITION");
      const n = pos.getCount();
      const colours = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) colours.set([r, g, b], i * 3);
      const old = prim.getAttribute("COLOR_0");
      if (old) prim.setAttribute("COLOR_0", null);
      prim.setAttribute("COLOR_0", doc.createAccessor().setType("VEC3").setArray(colours).setBuffer(pos.getBuffer()));
      flat ??= doc.createMaterial("Flat").setRoughnessFactor(0.9).setMetallicFactor(0);
      prim.setMaterial(flat);
    }
  }
}

let doc = null;
const add = async (file, name, size, opts = {}) => {
  const part = wrap(await io.read(file), name, size);
  if (opts.bake) {
    bakeFlatColours(part);
    await part.transform(join({ keepNamed: false }), prune());
  }
  if (opts.simplify) {
    // Split (flat) normals stop vertices from merging; drop them so the mesh can
    // really simplify. The loader then shades it flat, which suits a far tree.
    for (const prim of part
      .getRoot()
      .listMeshes()
      .flatMap((m) => m.listPrimitives())) {
      prim.setAttribute("NORMAL", null);
      prim.setAttribute("TEXCOORD_0", null);
    }
    await part.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: opts.simplify, error: 0.08 }), prune());
  }
  if (!doc) {
    doc = part;
    return;
  }
  mergeDocuments(doc, part);
  // Every MegaKit piece carries the same 2K textures: fold them together as we go.
  await doc.transform(dedup({ propertyTypes: [PropertyType.TEXTURE, PropertyType.MATERIAL] }));
};

for (const name of KIT) {
  const file = path.join(kitDir, `${name}.gltf`);
  if (!fs.existsSync(file)) {
    console.warn("missing kit piece", name);
    continue;
  }
  await add(file, name, null);
}
for (const [name, src, size, opts = {}] of PACK) {
  const file = path.join(packDir, `${src}.glb`);
  if (!fs.existsSync(file)) {
    console.warn("missing pack model", src);
    continue;
  }
  // Pack models are flat-coloured: bake colours into the vertices so each draws in one call.
  await add(file, name, size, { bake: true, ...opts });
}

// One scene holding every root.
const scenes = doc.getRoot().listScenes();
const main = scenes[0];
for (const s of scenes.slice(1)) {
  for (const n of s.listChildren()) main.addChild(n);
  s.dispose();
}
doc.getRoot().setDefaultScene(main);

await doc.transform(
  dedup(),
  prune(),
  weld(),
  textureCompress({ encoder: sharp, targetFormat: "webp", slots: /^baseColor/, resize: [1024, 1024], quality: 80 }),
  textureCompress({ encoder: sharp, targetFormat: "webp", slots: /^(?!baseColor)/, resize: [512, 512], quality: 80 }),
  unpartition(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write(OUT, doc);
const roots = main.listChildren().map((n) => n.getName());
console.log(
  `environment.glb: ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${roots.length} models, ${doc.getRoot().listTextures().length} textures, ${doc.getRoot().listMaterials().length} materials`,
);
