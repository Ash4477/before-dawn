import * as THREE from "three";

/**
 * Photo-scanned surface textures (public/textures, built by
 * scripts/build-surfaces.mjs from Poly Haven sets, CC0). Loaded once before
 * the first chapter; surface() in textures.ts uses them when present.
 */

export interface PhotoSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** R occlusion, G roughness, B metalness. */
  orm: THREE.Texture;
  /** Metres covered by one tile of the texture. */
  size: number;
}

const sets = new Map<string, PhotoSet>();

export function photoSet(kind: string): PhotoSet | undefined {
  return sets.get(kind);
}

const BASE = `${import.meta.env.BASE_URL}textures/`;

/** Loads every photo set listed in surfaces.json. Missing files just mean procedural surfaces. */
export async function loadPhotoSurfaces(maxAnisotropy = 8): Promise<void> {
  let manifest: Record<string, { size: number }>;
  try {
    const res = await fetch(`${BASE}surfaces.json`);
    if (!res.ok) return;
    manifest = (await res.json()) as Record<string, { size: number }>;
  } catch {
    return;
  }
  const loader = new THREE.TextureLoader();
  const load = (file: string, color: boolean) =>
    loader.loadAsync(`${BASE}${file}`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = maxAnisotropy;
      return t;
    });
  await Promise.all(
    Object.entries(manifest).map(async ([kind, { size }]) => {
      try {
        const [map, normalMap, orm] = await Promise.all([
          load(`${kind}.color.webp`, true),
          load(`${kind}.normal.webp`, false),
          load(`${kind}.orm.webp`, false),
        ]);
        // The game's UVs run one unit per 2 m; scale so the texture keeps its real size.
        for (const t of [map, normalMap, orm]) t.repeat.setScalar(2 / size);
        sets.set(kind, { map, normalMap, orm, size });
      } catch (e) {
        console.warn(`[textures] ${kind}:`, e);
      }
    }),
  );
  console.info(`[textures] ${sets.size} photo surfaces`);
}
