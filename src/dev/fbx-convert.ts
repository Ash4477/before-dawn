import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

/**
 * Dev page (npm run dev, then /fbx-convert.html): turns Mixamo FBX files into
 * GLB, in the browser, with three.js's own loader and exporter. Characters
 * keep their skin and textures (capped at 2048 px); animations are gathered
 * onto one skeleton. scripts/build-mixamo.mjs then compresses the results.
 */
const log = (s: string) => {
  document.getElementById("log")!.textContent += `${s}\n`;
  console.info(s);
};

/** Mixamo prefixes bones per download ("mixamorig", "mixamorig4", ...); strip it so every file matches. */
const bare = (name: string) => name.replace(/^mixamorig\d*:?/, "");

async function readFbx(file: File): Promise<THREE.Group> {
  const buf = await file.arrayBuffer();
  const fbx = new FBXLoader().parse(buf, "");
  fbx.traverse((o) => {
    if ((o as THREE.Bone).isBone) o.name = bare(o.name);
  });
  for (const clip of fbx.animations) for (const t of clip.tracks) t.name = bare(t.name);
  return fbx;
}

function download(data: ArrayBuffer, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "model/gltf-binary" }));
  a.download = name;
  a.click();
}

async function exportGlb(scene: THREE.Object3D, animations: THREE.AnimationClip[]): Promise<ArrayBuffer> {
  return (await new GLTFExporter().parseAsync(scene, { binary: true, animations, maxTextureSize: 2048, onlyVisible: false })) as ArrayBuffer;
}

/** Waits (up to 60 s) until every texture in the model has a decoded image; drops any that never load. */
async function imagesReady(root: THREE.Object3D): Promise<void> {
  const textures = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats])
      for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) textures.add(v as THREE.Texture);
  });
  const ok = (t: THREE.Texture) => {
    const img = t.image as { width?: number } | undefined;
    return !!img && (img.width ?? 0) > 0;
  };
  for (let i = 0; i < 600 && [...textures].some((t) => !ok(t)); i++) await new Promise((r) => setTimeout(r, 100));
  root.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats])
      for (const [k, v] of Object.entries(m))
        if ((v as THREE.Texture)?.isTexture && !ok(v as THREE.Texture)) (m as unknown as Record<string, unknown>)[k] = null;
  });
}

/** Mixamo FBX materials are Phong; the exporter (and the game) want standard PBR. */
function toStandard(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const conv = (m: THREE.Material) => {
      const p = m as THREE.MeshPhongMaterial;
      const s = new THREE.MeshStandardMaterial({
        name: p.name,
        color: p.color ?? new THREE.Color(1, 1, 1),
        map: p.map ?? null,
        normalMap: p.normalMap ?? null,
        transparent: p.transparent,
        alphaTest: p.alphaTest,
        roughness: 0.85,
        metalness: 0,
        side: p.side,
      });
      return s;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(conv) : conv(mesh.material);
  });
}

async function convertCharacters(files: FileList): Promise<void> {
  for (const file of Array.from(files)) {
    const fbx = await readFbx(file);
    await imagesReady(fbx);
    toStandard(fbx);
    let tris = 0;
    let bones = 0;
    fbx.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position!.count) / 3;
      if ((o as THREE.Bone).isBone) bones++;
    });
    const box = new THREE.Box3().setFromObject(fbx);
    log(`${file.name}: ${Math.round(tris)} triangles, ${bones} bones, height ${(box.max.y - box.min.y).toFixed(1)}`);
    const name = file.name.replace(/\.fbx$/i, "").replace(/[^\w]+/g, "_");
    download(await exportGlb(fbx, []), `${name}.glb`);
  }
}

async function convertAnimations(files: FileList): Promise<void> {
  let rig: THREE.Group | null = null;
  const clips: THREE.AnimationClip[] = [];
  for (const file of Array.from(files)) {
    const fbx = await readFbx(file);
    rig ??= fbx;
    const clip = fbx.animations[0];
    if (!clip) {
      log(`${file.name}: no animation`);
      continue;
    }
    clip.name = file.name.replace(/\.fbx$/i, "");
    clips.push(clip);
    log(`${file.name}: ${clip.duration.toFixed(2)} s, ${clip.tracks.length} tracks`);
  }
  if (!rig) return;
  // Keep only the skeleton: drop any meshes so the file is just bones and clips.
  const meshes: THREE.Object3D[] = [];
  rig.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o);
  });
  for (const m of meshes) m.removeFromParent();
  download(await exportGlb(rig, clips), "mixamo_animations.glb");
}

document.getElementById("chars")!.addEventListener("change", (e) => {
  const files = (e.target as HTMLInputElement).files;
  if (files) convertCharacters(files).then(() => log("characters done"), (err) => log(`error: ${err}`));
});
document.getElementById("anims")!.addEventListener("change", (e) => {
  const files = (e.target as HTMLInputElement).files;
  if (files) convertAnimations(files).then(() => log("animations done"), (err) => log(`error: ${err}`));
});
