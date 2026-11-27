/**
 * Builds the game's character files from the Quaternius packs (CC0):
 *   Universal Base Characters (Standard) and Universal Animation Library (Standard).
 *
 * Usage:
 *   node scripts/build-models.mjs <path to "Universal Base Characters[Standard]"> <path to UAL1_Standard.glb>
 *
 * Writes public/models/characters.glb (two bodies + hairstyles, light skin
 * textures, 512 px WebP, meshopt-compressed) and public/models/animations.glb
 * (only the clips the game uses, no meshes).
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample, textureCompress, mergeDocuments, unpartition } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import path from "node:path";
import fs from "node:fs";

const [ubcDir, ualFile] = process.argv.slice(2);
if (!ubcDir || !ualFile) {
  console.error("usage: node scripts/build-models.mjs <UBC dir> <UAL1_Standard.glb>");
  process.exit(1);
}
const OUT = path.resolve("public/models");
fs.mkdirSync(OUT, { recursive: true });

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

const bodiesDir = path.join(ubcDir, "Base Characters", "Godot - UE");
const texDir = path.join(ubcDir, "Base Characters", "Textures");
const hairDir = path.join(ubcDir, "Hairstyles", "Rigged to Head Bone", "glTF (Godot -Unreal)");

/**
 * Some image URIs in the pack don't match the file names on disk (e.g.
 * "T_Hair_1_Normal_png.png" vs "T_Hair_1_Normal.png"). Copy the glTF and its
 * files into a temp folder, filling in any missing image from a close match.
 */
const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "bd-models-"));
function staged(file) {
  const dir = path.dirname(file);
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  const out = path.join(TMP, path.basename(dir).replace(/[^a-z0-9]+/gi, "_"));
  fs.mkdirSync(out, { recursive: true });
  for (const b of json.buffers ?? []) if (b.uri) fs.copyFileSync(path.join(dir, b.uri), path.join(out, b.uri));
  for (const img of json.images ?? []) {
    if (!img.uri) continue;
    const want = decodeURIComponent(img.uri);
    const candidates = [want, want.replace(/_png\.png$/, ".png"), want.replace(/\.png$/, "_png.png")];
    const found = candidates
      .map((c) => [path.join(dir, c), path.join(texDir, c)])
      .flat()
      .find((c) => fs.existsSync(c));
    if (!found) throw new Error(`missing image ${want} for ${file}`);
    fs.copyFileSync(found, path.join(out, want));
  }
  const target = path.join(out, path.basename(file));
  fs.copyFileSync(file, target);
  return target;
}

/** Reads a glTF, names its root node, and returns the document. */
async function part(file, rootName) {
  const doc = await io.read(staged(file));
  const scene = doc.getRoot().listScenes()[0];
  const roots = scene.listChildren();
  roots[0].setName(rootName);
  return doc;
}

// ---------- Characters ----------
const male = await part(path.join(bodiesDir, "Superhero_Male_FullBody.gltf"), "male");
const female = await part(path.join(bodiesDir, "Superhero_Female_FullBody.gltf"), "female");

// Use the light skin textures; the game tints skin per character.
const swap = async (doc, from, to) => {
  for (const t of doc.getRoot().listTextures()) {
    if (t.getURI().includes(from)) t.setImage(fs.readFileSync(path.join(texDir, to))).setURI(to);
  }
};
await swap(male, "T_Superhero_Male_Dark", "T_Superhero_Male_Ligh.png");
await swap(female, "T_Superhero_Female_Dark", "T_Superhero_Female_Light_BaseColor.png");

const doc = male;
mergeDocuments(doc, female);
for (const hair of ["Hair_Buzzed", "Hair_SimpleParted", "Hair_Long", "Hair_Buns", "Hair_Beard"]) {
  mergeDocuments(doc, await part(path.join(hairDir, `${hair}.gltf`), hair.toLowerCase()));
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
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 82 }),
  unpartition(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write(path.join(OUT, "characters.glb"), doc);

// ---------- Animations ----------
const KEEP = new Set([
  "Idle_Loop",
  "Walk_Loop",
  "Jog_Fwd_Loop",
  "Sprint_Loop",
  "Crouch_Idle_Loop",
  "Crouch_Fwd_Loop",
  "Death01",
  "Sitting_Idle_Loop",
  "Pistol_Aim_Neutral",
  "Pistol_Idle_Loop",
  "Fixing_Kneeling",
  "Idle_Torch_Loop",
  "Idle_Talking_Loop",
  "Interact",
  "Hit_Chest",
]);
const anims = await io.read(ualFile);
for (const a of anims.getRoot().listAnimations()) if (!KEEP.has(a.getName())) a.dispose();
// Drop the preview mannequin mesh: only the skeleton and clips are needed.
for (const n of anims.getRoot().listNodes()) {
  if (n.getMesh()) {
    n.getMesh().dispose();
    n.setMesh(null);
    n.setSkin(null);
  }
}
await anims.transform(resample(), prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(path.join(OUT, "animations.glb"), anims);

for (const f of ["characters.glb", "animations.glb"]) {
  console.log(f, (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0), "KB");
}
