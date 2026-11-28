/**
 * Builds public/models/people.glb and public/models/moves.glb from Mixamo
 * downloads converted to GLB by fbx-convert.html (dev page).
 *
 * Usage: node scripts/build-mixamo.mjs <folder with the converted GLBs>
 *
 * Expects soldier.glb, man.glb, woman.glb, woman2.glb (renamed downloads)
 * and mixamo_animations.glb. Each character becomes one named root in
 * people.glb, simplified to about a third of its triangles with 1024 px
 * WebP textures; moves.glb holds the clips on a bare skeleton.
 */
import { NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, weld, simplify, textureCompress, meshopt, resample, mergeDocuments, unpartition } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import path from "node:path";
import fs from "node:fs";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/build-mixamo.mjs <folder>");
  process.exit(1);
}
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

const PEOPLE = ["soldier", "man", "woman", "woman2"];
const RATIO = Number(process.env.RATIO ?? 0.35);

/** Column-major 4x4 multiply: out = a * b. */
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

/**
 * The FBX conversion gives each clothing piece its own copies of the bones,
 * parked under the real ones with the same names. Re-point every skin at the
 * real bone (folding the copy's offset into the inverse bind matrix), then
 * drop the copies, so one animation moves the whole body.
 */
function mergeDuplicateBones(doc) {
  let merged = 0;
  const nodes = doc.getRoot().listNodes();
  for (const skin of doc.getRoot().listSkins()) {
    const old = skin.listJoints();
    const ibm = skin.getInverseBindMatrices().getArray();
    // Resolve each joint to its real bone, folding the copies' offsets into the bind matrix.
    const resolved = old.map((joint, i) => {
      let j = joint;
      let m = Array.from(ibm.slice(i * 16, i * 16 + 16));
      while (j.getParentNode() && j.getParentNode().getName() === j.getName()) {
        m = mul(j.getMatrix(), m);
        j = j.getParentNode();
      }
      if (j !== joint) merged++;
      return { node: j, m };
    });
    // Unique joints in first-seen order, and where each old index now points.
    const unique = [];
    const remap = resolved.map(({ node, m }) => {
      let k = unique.findIndex((u) => u.node === node);
      if (k < 0) k = unique.push({ node, m }) - 1;
      return k;
    });
    for (const j of old) skin.removeJoint(j);
    for (const u of unique) skin.addJoint(u.node);
    const out = new Float32Array(unique.length * 16);
    unique.forEach((u, k) => out.set(u.m, k * 16));
    skin.setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(out).setBuffer(skin.getInverseBindMatrices().getBuffer()));
    // Point every vertex at the new joint indices.
    if (unique.length !== old.length || remap.some((k, i) => k !== i)) {
      for (const n of nodes.filter((n) => n.getSkin() === skin)) {
        for (const prim of n.getMesh()?.listPrimitives() ?? []) {
          for (const sem of prim.listSemantics().filter((x) => x.startsWith("JOINTS_"))) {
            const acc = prim.getAttribute(sem);
            const copy = acc.clone();
            const a = copy.getArray().slice();
            for (let v = 0; v < a.length; v++) a[v] = remap[a[v]] ?? 0;
            copy.setArray(a);
            prim.setAttribute(sem, copy);
          }
        }
      }
    }
  }
  // Remove the now-unused copies.
  for (const node of doc.getRoot().listNodes()) {
    const parent = node.getParentNode();
    if (parent && parent.getName() === node.getName() && !node.getMesh()) node.dispose();
  }
  return merged;
}

let doc = null;
for (const name of PEOPLE) {
  const file = path.join(dir, `${name}.glb`);
  if (!fs.existsSync(file)) {
    console.warn("missing", file);
    continue;
  }
  const part = await io.read(file);
  mergeDuplicateBones(part);
  const scene = part.getRoot().listScenes()[0];
  const root = part.createNode(name);
  for (const n of scene.listChildren()) root.addChild(n);
  scene.addChild(root);
  await part.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: 0.002 }), prune());
  const tris = part
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);
  console.log(`${name}: ${Math.round(tris)} triangles`);
  if (!doc) doc = part;
  else {
    mergeDocuments(doc, part);
    const scenes = doc.getRoot().listScenes();
    for (const s of scenes.slice(1)) {
      for (const n of s.listChildren()) scenes[0].addChild(n);
      s.dispose();
    }
  }
}
await doc.transform(
  dedup(),
  prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 80 }),
  unpartition(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write("public/models/people.glb", doc);
console.log(`people.glb: ${(fs.statSync("public/models/people.glb").size / 1048576).toFixed(1)} MB`);

const anims = await io.read(path.join(dir, "mixamo_animations.glb"));
await anims.transform(resample(), dedup(), prune({ propertyTypes: [PropertyType.MESH, PropertyType.MATERIAL, PropertyType.TEXTURE] }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write("public/models/moves.glb", anims);
console.log(`moves.glb: ${(fs.statSync("public/models/moves.glb").size / 1048576).toFixed(1)} MB, ${anims.getRoot().listAnimations().map((a) => a.getName()).join(", ")}`);
