/**
 * Builds public/models/gear.glb: things characters hold.
 *
 * Usage: node scripts/build-gear.mjs <Sketchfab folder> <Poly Haven folder>
 *
 * Sketchfab (CC-BY, credited in README and in-game credits):
 *   lee_enfield_rifle_game-ready  "Lee Enfield Rifle (Game-Ready)" by Talamander
 *   radio                         "radio" by photon (that one larry)
 * Poly Haven (CC0): Lantern_01, wooden_bucket_02
 *
 * Each model becomes one named root, scaled to metres and centred, with
 * 1024 px WebP textures and simplified meshes.
 */
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, weld, simplify, textureCompress, meshopt, mergeDocuments, unpartition, flatten } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import path from "node:path";
import fs from "node:fs";

const [sf, ph, qs] = process.argv.slice(2);
if (!sf || !ph) {
  console.error("usage: node scripts/build-gear.mjs <Sketchfab folder> <Poly Haven folder> [<quaternius-showcase public/glb>]");
  process.exit(1);
}
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

/**
 * [name, file, size in metres ({ len } longest side or { h } height), simplify ratio, texture px, options]
 * options.turn: radians about Y, applied first (every long gun ends up with its muzzle toward -Z).
 * options.paint: material name -> [r, g, b, metalness, roughness, emissive?] (linear colour).
 */
const GEAR = [
  ["rifle", path.join(sf, "lee_enfield_rifle_game-ready/scene.gltf"), { len: 1.13 }, 0.6, 1024],
  ["radio", path.join(sf, "radio/scene.gltf"), { h: 0.28 }, 1, 512],
  ["lantern", path.join(ph, "Lantern_01/Lantern_01_2k.gltf"), { h: 0.3 }, 0.12, 512],
  ["bucket", path.join(ph, "wooden_bucket_02/wooden_bucket_02_2k.gltf"), { len: 0.34 }, 0.3, 512],
  // The Concord service carbine: Quaternius sci-fi AR_3 (CC0), repainted matte. Its accent strips
  // becomes the red Vigil link light: the rifle is networked to the visor.
  ...(qs
    ? [
        [
          "carbine",
          path.join(qs, "modular_sci_fi_guns_pack/AR_3.glb"),
          { len: 0.78 },
          1,
          256,
          {
            turn: Math.PI / 2,
            paint: {
              Black: [0.018, 0.019, 0.02, 0.1, 0.62],
              Grey: [0.05, 0.052, 0.055, 0.75, 0.38],
              White: [0.045, 0.048, 0.04, 0.15, 0.7],
              Main: [0.09, 0.02, 0.016, 0.2, 0.5, [0.16, 0.008, 0.005]],
            },
          },
        ],
      ]
    : []),
];

let doc = null;
for (const [name, file, size, ratio, px, opts = {}] of GEAR) {
  if (!fs.existsSync(file)) {
    console.warn("missing", file);
    continue;
  }
  const part = await io.read(file);
  await part.transform(flatten());
  const scene = part.getRoot().listScenes()[0];
  const root = part.createNode(name);
  if (opts.turn) {
    const turn = part.createNode(`${name}_turn`).setRotation([0, Math.sin(opts.turn / 2), 0, Math.cos(opts.turn / 2)]);
    for (const n of scene.listChildren()) turn.addChild(n);
    root.addChild(turn);
  } else for (const n of scene.listChildren()) root.addChild(n);
  scene.addChild(root);
  for (const m of part.getRoot().listMaterials()) {
    const c = opts.paint?.[m.getName()];
    if (!c) continue;
    m.setBaseColorFactor([c[0], c[1], c[2], 1]).setMetallicFactor(c[3]).setRoughnessFactor(c[4]);
    if (c[5]) m.setEmissiveFactor(c[5]);
  }
  const b = getBounds(scene);
  const dims = b.max.map((v, i) => v - b.min[i]);
  const s = size.h ? size.h / dims[1] : size.len / Math.max(...dims);
  // Centre on x/z, stand on y = 0 (handles at the top for held things).
  const holder = part.createNode(`${name}_fit`).setScale([s, s, s]);
  holder.setTranslation([-((b.min[0] + b.max[0]) / 2) * s, -b.min[1] * s, -((b.min[2] + b.max[2]) / 2) * s]);
  for (const n of root.listChildren()) holder.addChild(n);
  root.addChild(holder);
  if (ratio < 1) await part.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }), prune());
  await part.transform(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [px, px], quality: 80 }));
  const tris = part.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);
  console.log(`${name}: ${Math.round(tris)} triangles, ${dims.map((d) => (d * s).toFixed(2)).join(" x ")} m`);
  if (!doc) doc = part;
  else {
    mergeDocuments(doc, part);
    const scenes = doc.getRoot().listScenes();
    for (const sc of scenes.slice(1)) {
      for (const n of sc.listChildren()) scenes[0].addChild(n);
      sc.dispose();
    }
  }
}
await doc.transform(dedup(), prune(), unpartition(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write("public/models/gear.glb", doc);
console.log(`gear.glb: ${(fs.statSync("public/models/gear.glb").size / 1048576).toFixed(2)} MB`);
