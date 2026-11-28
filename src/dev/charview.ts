import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** Dev page: /charview.html?files=a.glb,b.glb (from public/_dev) side by side, front and back. */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a3f47);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(2, 4, 5);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 100);
const files = (new URLSearchParams(location.search).get("files") ?? "").split(",").filter(Boolean);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gap = 1.1;
const models: THREE.Object3D[] = [];
for (const f of files) {
  const g = await loader.loadAsync(`/_dev/${f}`);
  // A file holding several characters (people.glb) shows each one.
  if (g.scene.children.length > 1) models.push(...[...g.scene.children]);
  else models.push(g.scene);
}
models.forEach((m, i) => {
  m.removeFromParent();
  m.position.set(0, 0, 0);
  m.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m);
  const s = 1.8 / (box.max.y - box.min.y);
  for (const back of [0, 1]) {
    const c = back ? m.clone() : m;
    const holder = new THREE.Group();
    holder.add(c);
    holder.scale.setScalar(s);
    holder.position.set((i - (models.length - 1) / 2) * gap * 2 + (back ? gap * 0.5 : -gap * 0.5), -box.min.y * s, 0);
    holder.rotation.y = back ? Math.PI : 0;
    scene.add(holder);
  }
});
camera.position.set(0, 1.1, models.length * 2.3 + 1.5);
camera.lookAt(0, 0.95, 0);
renderer.render(scene, camera);
Object.assign(window, { ready: true });
