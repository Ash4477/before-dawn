import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { loadPropLibrary, PropBatch, placement } from "../world/props";

/**
 * Dev page (npm run dev, then /propsheet.html): every environment model in a
 * labelled grid. ?only=tree,rock filters by name; ?cam=x,y,z,tx,ty,tz sets the view.
 */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2f36);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
scene.add(new THREE.HemisphereLight(0xb8c4d4, 0x40382c, 1.2));
const sun = new THREE.DirectionalLight(0xfff0dc, 2.2);
sun.position.set(-20, 40, 25);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 800);
const controls = new OrbitControls(camera, renderer.domElement);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: 0x3a3d38 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const params = new URLSearchParams(location.search);
const only = params.get("only")?.split(",");
const lib = await loadPropLibrary();
const tags: { el: HTMLElement; at: THREE.Vector3 }[] = [];
if (lib) {
  const batch = new PropBatch(lib);
  const names = lib.names().filter((n) => !only || only.some((o) => n.toLowerCase().includes(o.toLowerCase())));
  const cols = Math.ceil(Math.sqrt(names.length * 1.6));
  let x = 0;
  let z = 0;
  let rowDepth = 0;
  names.forEach((name, i) => {
    const b = lib.get(name)!.bounds;
    const w = b.max.x - b.min.x;
    const d = b.max.z - b.min.z;
    if (i % cols === 0 && i > 0) {
      z += rowDepth + 2;
      x = 0;
      rowDepth = 0;
    }
    const px = x - b.min.x;
    const pz = z - b.min.z;
    batch.add(name, placement(px, 0, pz));
    const el = document.createElement("div");
    el.className = "tag";
    el.textContent = name;
    document.body.appendChild(el);
    tags.push({ el, at: new THREE.Vector3(px + (b.min.x + b.max.x) / 2, b.max.y + 0.3, z + d + 0.3) });
    x += w + 1.5;
    rowDepth = Math.max(rowDepth, d);
  });
  batch.flush(scene, { shadows: false });
  const c = params.get("cam")?.split(",").map(Number);
  if (c && c.length === 6) {
    camera.position.set(c[0]!, c[1]!, c[2]!);
    controls.target.set(c[3]!, c[4]!, c[5]!);
  } else {
    camera.position.set(x / 2, 30, z + 40);
    controls.target.set(x / 2, 0, z / 2);
  }
}
Object.assign(window, { ready: true, lib });
const v = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
  for (const t of tags) {
    v.copy(t.at).project(camera);
    const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    t.el.style.display = vis ? "" : "none";
    t.el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    t.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
  }
});
