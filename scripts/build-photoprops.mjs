/**
 * Builds public/models/photoprops.glb: photo-scanned props from Poly Haven
 * (CC0), simplified for instancing. Each becomes one named root; a name that
 * also exists in environment.glb replaces that model at load (props.ts).
 *
 * Usage: node scripts/build-photoprops.mjs <folder of unzipped Poly Haven glTF downloads>
 * (each download in its own folder: <name>/<name>_2k.gltf + textures/).
 */
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, textureCompress, mergeDocuments, unpartition, weld, simplify } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import path from "node:path";
import fs from "node:fs";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: node scripts/build-photoprops.mjs <Poly Haven dir>");
  process.exit(1);
}
const OUT = path.resolve("public/models/photoprops.glb");

/**
 * [output name, download, size, triangle budget, keep node (for sets)].
 * Size: { h } height, { len } longest horizontal side, { s } scale (1 = as scanned).
 */
const PROPS = [
  ["barrel", "wine_barrel_01", { h: 1.0 }, 1100],
  ["stump", "tree_stump_01", { h: 0.6 }, 700],
  ["log_moss", "dead_tree_trunk_02", { len: 3 }, 1100],
  ["rock_1", "rock_moss_set_01", { h: 1.3 }, 1200, "rock_moss_set_01_rock01"],
  ["rock_2", "rock_moss_set_01", { h: 1.0 }, 1000, "rock_moss_set_01_rock02"],
  ["rock_3", "rock_moss_set_01", { h: 0.9 }, 1000, "rock_moss_set_01_rock03"],
  ["rock_4", "rock_moss_set_01", { h: 1.6 }, 1400, "rock_moss_set_01_rock06"],
  ["rock_moss_1", "rock_moss_set_01", { h: 1.2 }, 1200, "rock_moss_set_01_rock04"],
  ["rock_moss_2", "rock_moss_set_01", { h: 0.9 }, 1000, "rock_moss_set_01_rock05"],
  ["table_small", "small_wooden_table_01", { s: 1 }, 1500],
  ["rocking_chair", "Rockingchair_01", { s: 1 }, 2000],
  ["crate_small", "wooden_crate_01", { s: 1 }, 1000],
  ["bucket_prop", "wooden_bucket_02", { s: 1 }, 1000],
  ["lantern_prop", "Lantern_01", { s: 1 }, 1200],
];

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

const tris = (doc) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0);

let doc = null;
for (const [name, src, size, budget, keep] of PROPS) {
  const file = path.join(dir, src, `${src}_2k.gltf`);
  if (!fs.existsSync(file)) {
    console.warn("missing", src);
    continue;
  }
  const part = await io.read(file);
  const scene = part.getRoot().listScenes()[0];
  // A set keeps one of its pieces, moved to the origin.
  if (keep) {
    for (const n of scene.listChildren()) if (n.getName() !== keep) n.dispose();
    for (const n of scene.listChildren()) n.setTranslation([0, 0, 0]);
  }
  // Each material gets the model's name, so the game can tune photo props apart from the kit.
  for (const m of part.getRoot().listMaterials()) m.setName(`PH_${name}_${m.getName()}`);
  await part.transform(prune());
  const before = tris(part);
  // Loosen the allowed error until the model fits its budget (UV seams hold some scans back).
  await part.transform(weld());
  for (let error = 0.02; tris(part) > budget * 1.3 && error < 0.5; error *= 2) {
    await part.transform(simplify({ simplifier: MeshoptSimplifier, ratio: budget / tris(part), error, lockBorder: false }), prune());
  }
  // One root, scaled, standing on y = 0 and centred on x/z.
  const root = part.createNode(name);
  for (const n of scene.listChildren()) root.addChild(n);
  scene.addChild(root);
  const b = getBounds(scene);
  const dx = b.max[0] - b.min[0];
  const dy = b.max[1] - b.min[1];
  const dz = b.max[2] - b.min[2];
  const s = size.s ?? (size.h ? size.h / dy : size.len / Math.max(dx, dz));
  root.setScale([s, s, s]);
  root.setTranslation([-((b.min[0] + b.max[0]) / 2) * s, -b.min[1] * s, -((b.min[2] + b.max[2]) / 2) * s]);
  console.log(`${name.padEnd(14)} ${src.padEnd(22)} ${Math.round(before)} -> ${Math.round(tris(part))} tris`);
  if (!doc) doc = part;
  else mergeDocuments(doc, part);
}

const scenes = doc.getRoot().listScenes();
const main = scenes[0];
for (const sc of scenes.slice(1)) {
  for (const n of sc.listChildren()) main.addChild(n);
  sc.dispose();
}
doc.getRoot().setDefaultScene(main);
await doc.transform(
  dedup(),
  prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", slots: /^baseColor/, resize: [512, 512], quality: 80 }),
  textureCompress({ encoder: sharp, targetFormat: "webp", slots: /^(?!baseColor)/, resize: [512, 512], quality: 78 }),
  unpartition(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write(OUT, doc);
console.log(`photoprops.glb: ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${main.listChildren().length} models`);
