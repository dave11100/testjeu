import * as THREE from 'three';
import './style.css';

const $ = (selector) => document.querySelector(selector);
const game = $('#game');
const missions = [
  { name: 'La voiture de collection', location: 'GARAGE ENSOLEILLÉ', build: buildCar },
  { name: 'Le vieux mur du jardin', location: 'JARDIN SECRET', build: buildWall },
  { name: 'Le camion de livraison', location: 'AIRE DE SERVICE', build: buildTruck },
  { name: 'Le bar-bus', location: 'BORD DE MER', build: buildBus },
  { name: 'La terrasse en pierre', location: 'PATIO FLEURI', build: buildPatio },
];
const nozzles = [
  { name: 'PRÉCISION', angle: 0, radius: 0.105, force: 1.3, color: 0x9eeaff },
  { name: 'MOYENNE', angle: 25, radius: 0.19, force: 1, color: 0x7ddcff },
  { name: 'LARGE', angle: 40, radius: 0.29, force: 0.75, color: 0x65caff },
  { name: 'TURBO', angle: 0, radius: 0.15, force: 1.8, color: 0xb7f5ff },
];
const scene = new THREE.Scene();
scene.background = new THREE.Color('#a9d8e0');
scene.fog = new THREE.Fog('#a9d8e0', 16, 44);
const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 100);
camera.position.set(0, 2.1, 7.7);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
game.append(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xdffaff, 0x52654d, 2.2));
const sun = new THREE.DirectionalLight(0xffedcf, 3.2);
sun.position.set(-5, 9, 6);
scene.add(sun);
const fill = new THREE.DirectionalLight(0x82c9ff, 1.25);
fill.position.set(6, 4, -5);
scene.add(fill);

const raycaster = new THREE.Raycaster();
const center = new THREE.Vector2(0, 0);
const clock = new THREE.Clock();
const keys = new Set();
const cleanables = [];
const particles = [];
const sprayLinePositions = new Float32Array(6);
const sprayLineGeometry = new THREE.BufferGeometry();
sprayLineGeometry.setAttribute('position', new THREE.BufferAttribute(sprayLinePositions, 3));
const sprayBeam = new THREE.Line(sprayLineGeometry, new THREE.LineBasicMaterial({ color: 0x9eeaff, transparent: true, opacity: 0.65 }));
sprayBeam.visible = false;
scene.add(sprayBeam);
const nozzleGroup = new THREE.Group();
camera.add(nozzleGroup);
scene.add(camera);
const nozzleBody = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 0.62, 12), new THREE.MeshStandardMaterial({ color: 0xffc33d, metalness: 0.45, roughness: 0.34 }));
nozzleBody.rotation.x = Math.PI / 2;
nozzleBody.position.set(0.48, -0.39, -0.83);
nozzleGroup.add(nozzleBody);
const nozzleTip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.07, 0.2, 12), new THREE.MeshStandardMaterial({ color: 0x243b4a, metalness: 0.72, roughness: 0.28 }));
nozzleTip.rotation.x = Math.PI / 2;
nozzleTip.position.set(0.48, -0.39, -0.48);
nozzleGroup.add(nozzleTip);

let activeMission = 0;
let activeNozzle = 0;
let worldGroup = new THREE.Group();
let spraying = false;
let pointerLocked = false;
let cleanSoundEnabled = true;
let audioContext;
let hissSource;
let hissGain;
let toastTimer;
let completionShown = false;
let lastSpray = 0;
let totalDirt = 0;
let dirtLeft = 0;
let lastProgressUpdate = 0;

function material(color, roughness = 0.76, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
function addMesh(parent, geometry, mat, position, rotation) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(...position);
  if (rotation) mesh.rotation.set(...rotation);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeDirtTexture(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let value = seed >>> 0;
  const random = () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
  ctx.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 170; i += 1) {
    const x = random() * 512;
    const y = random() * 512;
    const r = 8 + random() * 58;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    const rust = random() > 0.78;
    gradient.addColorStop(0, rust ? 'rgba(116,66,39,.86)' : 'rgba(82,73,53,.88)');
    gradient.addColorStop(0.48, rust ? 'rgba(157,93,47,.70)' : 'rgba(116,104,75,.68)');
    gradient.addColorStop(1, 'rgba(97,83,57,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  const data = ctx.getImageData(0, 0, 512, 512).data;
  let dirt = 0;
  for (let i = 3; i < data.length; i += 16) if (data[i] > 28) dirt += 1;
  return { canvas, ctx, texture, initialDirt: dirt };
}

function cleanMaterial(baseColor, dirtTexture, roughness = 0.7, metalness = 0) {
  const whitePixel = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  whitePixel.colorSpace = THREE.SRGBColorSpace;
  whitePixel.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ color: baseColor, roughness, metalness, map: whitePixel });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.dirtMap = { value: dirtTexture };
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nuniform sampler2D dirtMap;'
    ).replace(
      '#include <map_fragment>',
      '#include <map_fragment>\nvec4 grimeColor = texture2D(dirtMap, vMapUv);\ndiffuseColor.rgb = mix(diffuseColor.rgb, grimeColor.rgb, grimeColor.a);'
    );
  };
  mat.customProgramCacheKey = () => 'karcher-dirt-v1';
  return mat;
}

function cleanMesh(geometry, color, position, options = {}) {
  const mat = cleanMaterial(color, worldGroup.userData.dirt.texture, options.roughness ?? 0.7, options.metalness ?? 0);
  const mesh = addMesh(worldGroup, geometry, mat, position, options.rotation);
  mesh.userData.cleanable = true;
  cleanables.push(mesh);
  return mesh;
}
function box(parent, size, color, position, options = {}) {
  const geometry = new THREE.BoxGeometry(...size);
  return options.clean ? cleanMesh(geometry, color, position, options) : addMesh(parent, geometry, material(color, options.roughness, options.metalness), position, options.rotation);
}
function cylinder(parent, radiusTop, radiusBottom, height, color, position, options = {}) {
  const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 24);
  return options.clean ? cleanMesh(geometry, color, position, options) : addMesh(parent, geometry, material(color, options.roughness, options.metalness), position, options.rotation);
}
function torus(parent, radius, tube, color, position, rotation = [0, 0, 0]) {
  return addMesh(parent, new THREE.TorusGeometry(radius, tube, 10, 28), material(color, 0.42, 0.18), position, rotation);
}

function clearWorld() {
  scene.remove(worldGroup);
  for (const mesh of cleanables) {
    mesh.geometry.dispose();
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) mat.dispose();
  }
  cleanables.length = 0;
  particles.forEach((particle) => {
    scene.remove(particle.mesh);
    particle.mesh.geometry.dispose();
    particle.mesh.material.dispose();
  });
  particles.length = 0;
  worldGroup = new THREE.Group();
  worldGroup.userData.dirt = makeDirtTexture(982451653 + activeMission * 1009);
  scene.add(worldGroup);
  totalDirt = worldGroup.userData.dirt.initialDirt;
  dirtLeft = totalDirt;
  completionShown = false;
  $('#completion').classList.remove('visible');
  buildEnvironment();
  missions[activeMission].build();
  updateProgress(true);
}

function buildEnvironment() {
  const ground = addMesh(worldGroup, new THREE.PlaneGeometry(44, 44), material('#98b2a1', 0.96), [0, -0.04, 0], [-Math.PI / 2, 0, 0]);
  ground.receiveShadow = true;
  const backWall = addMesh(worldGroup, new THREE.PlaneGeometry(40, 13), material('#b4c6b5'), [0, 6.4, -10], [0, 0, 0]);
  backWall.receiveShadow = true;
  for (let i = -4; i <= 4; i += 1) {
    const tree = new THREE.Group();
    tree.position.set(i * 3.8, 0, -7.5 - (i % 2) * 1.7);
    worldGroup.add(tree);
    cylinder(tree, 0.22, 0.34, 1.7, '#75583b', [0, 0.85, 0]);
    const foliage = addMesh(tree, new THREE.IcosahedronGeometry(1.15, 1), material(i % 2 ? '#57936a' : '#6aa36f', 0.92), [0, 2.15, 0]);
    foliage.scale.set(1, 1.2, 0.9);
  }
  for (const x of [-10, 10]) {
    const shrub = addMesh(worldGroup, new THREE.IcosahedronGeometry(1.15, 1), material('#55866a'), [x, 0.72, -3]);
    shrub.scale.set(1.8, 0.78, 0.8);
  }
}

function buildCar() {
  const blue = '#267eaa';
  box(worldGroup, [3.65, 0.78, 1.75], blue, [0, 0.95, 0], { clean: true, metalness: 0.48, roughness: 0.25 });
  const cabin = box(worldGroup, [2.05, 0.86, 1.48], '#47a7cf', [0, 1.72, -0.12], { clean: true, metalness: 0.4, roughness: 0.26 });
  cabin.scale.x = 0.88;
  box(worldGroup, [1.4, 0.62, 0.035], '#b7e9ed', [0, 1.77, 0.64], { clean: true, roughness: 0.17, metalness: 0.25 });
  box(worldGroup, [0.09, 0.75, 0.06], '#d6f5f2', [0, 1.76, 0.68], { clean: true });
  for (const x of [-1.18, 1.18]) {
    cylinder(worldGroup, 0.48, 0.48, 0.25, '#24343c', [x, 0.54, 0.79], { rotation: [0, 0, Math.PI / 2] });
    cylinder(worldGroup, 0.25, 0.25, 0.27, '#bdcbd0', [x, 0.54, 0.8], { rotation: [0, 0, Math.PI / 2], metalness: 0.7 });
    torus(worldGroup, 0.31, 0.035, '#f2f5ee', [x, 0.54, 0.94], [0, Math.PI / 2, 0]);
  }
  box(worldGroup, [0.38, 0.22, 0.08], '#fff0bd', [-1.72, 1.03, 0.02], { clean: true, roughness: 0.2 });
  box(worldGroup, [0.38, 0.22, 0.08], '#ffefbc', [1.72, 1.03, 0.02], { clean: true, roughness: 0.2 });
  box(worldGroup, [0.5, 0.18, 0.08], '#e34b43', [-1.58, 0.98, 0.91]);
  box(worldGroup, [0.5, 0.18, 0.08], '#e34b43', [1.58, 0.98, 0.91]);
}

function buildWall() {
  box(worldGroup, [8, 3.4, 0.55], '#c9ae82', [0, 1.72, -1.2], { clean: true, roughness: 0.96 });
  for (let y = 0.55; y < 3.2; y += 0.63) {
    const offset = Math.round(y * 10) % 2 ? 0.65 : -0.65;
    for (let x = -3.2 + offset; x < 4; x += 1.32) {
      box(worldGroup, [1.22, 0.035, 0.59], '#9b795a', [x, y, -0.91]);
    }
  }
  for (let x = -4.4; x <= 4.4; x += 0.8) {
    const post = box(worldGroup, [0.12, 0.92, 0.12], '#ede1c7', [x, 0.48, 1.45], { clean: true });
    post.scale.set(1.1, 1.2, 1.2);
  }
  box(worldGroup, [9.3, 0.16, 0.2], '#f4e9d4', [0, 1.1, 1.45], { clean: true });
}

function buildTruck() {
  box(worldGroup, [3.1, 1.45, 1.75], '#e6e9e5', [0.35, 1.45, 0], { clean: true, roughness: 0.48 });
  box(worldGroup, [1.25, 1.35, 1.65], '#e3a334', [-1.85, 1.12, 0], { clean: true, metalness: 0.15 });
  box(worldGroup, [0.74, 0.55, 0.06], '#b6e2e8', [-2.04, 1.53, 0.84], { clean: true, roughness: 0.2 });
  box(worldGroup, [0.08, 1.15, 0.08], '#f4d28d', [-1.36, 1.14, 0.86]);
  for (const x of [-2, 1.35]) {
    cylinder(worldGroup, 0.48, 0.48, 0.28, '#25343a', [x, 0.5, 0.78], { rotation: [0, 0, Math.PI / 2] });
    cylinder(worldGroup, 0.23, 0.23, 0.3, '#c2c9c3', [x, 0.5, 0.81], { rotation: [0, 0, Math.PI / 2], metalness: 0.65 });
  }
  box(worldGroup, [0.6, 0.1, 0.08], '#d08b28', [0.4, 1.8, 0.91]);
}

function buildBus() {
  box(worldGroup, [5.8, 1.55, 1.9], '#e2a947', [0, 1.35, 0], { clean: true, roughness: 0.42 });
  box(worldGroup, [5.45, 0.75, 1.83], '#bfe8e8', [0, 2.42, 0], { clean: true, roughness: 0.2, metalness: 0.12 });
  box(worldGroup, [5.75, 0.23, 1.92], '#ee7954', [0, 0.77, 0]);
  box(worldGroup, [1.15, 1.08, 0.07], '#85c5cf', [-2.26, 2.42, 0.96], { clean: true, roughness: 0.18 });
  for (const x of [-1.28, -0.26, 0.76, 1.78]) {
    box(worldGroup, [0.88, 0.54, 0.06], '#6faeba', [x, 2.42, 0.96], { clean: true, roughness: 0.18 });
    box(worldGroup, [0.12, 0.72, 0.1], '#fff0c8', [x + 0.48, 2.4, 0.99]);
  }
  for (const x of [-1.9, 1.85]) {
    cylinder(worldGroup, 0.47, 0.47, 0.26, '#26363b', [x, 0.48, 0.85], { rotation: [0, 0, Math.PI / 2] });
    cylinder(worldGroup, 0.22, 0.22, 0.28, '#c7ceca', [x, 0.48, 0.87], { rotation: [0, 0, Math.PI / 2], metalness: 0.6 });
  }
  box(worldGroup, [0.65, 0.09, 0.06], '#f5e1b5', [0, 1.15, 0.98]);
}

function buildPatio() {
  const slab = addMesh(worldGroup, new THREE.BoxGeometry(8, 0.28, 5), material('#cfb892', 0.94), [0, 0.12, 0]);
  slab.receiveShadow = true;
  for (let z = -1.8; z <= 1.8; z += 0.9) {
    for (let x = -3.5; x <= 3.5; x += 1.15) {
      box(worldGroup, [1.09, 0.055, 0.82], '#d8c6a5', [x, 0.29, z], { clean: true, roughness: 0.94 });
    }
  }
  for (const x of [-3.35, 3.35]) {
    cylinder(worldGroup, 0.07, 0.08, 2.2, '#f4ebdb', [x, 1.1, -2.05], { clean: true });
  }
  box(worldGroup, [7, 0.1, 0.1], '#f7ecdb', [0, 2.17, -2.05], { clean: true });
  for (const x of [-2.5, 0, 2.5]) {
    const pot = cylinder(worldGroup, 0.34, 0.26, 0.57, '#b96e50', [x, 0.57, -1.65], { clean: true });
    pot.rotation.z = Math.PI;
    addMesh(worldGroup, new THREE.IcosahedronGeometry(0.43, 1), material('#529268'), [x, 1.08, -1.65]);
  }
}

function selectMission(index) {
  activeMission = (index + missions.length) % missions.length;
  $('#mission-title').textContent = missions[activeMission].name;
  $('#position-info').textContent = `CHANTIER 0${activeMission + 1} · ${missions[activeMission].location}`;
  [...$('#missions').children].forEach((button, i) => button.classList.toggle('selected', i === activeMission));
  camera.position.set(0, 2.1, 7.7);
  camera.rotation.set(0, 0, 0);
  clearWorld();
  showToast(`${missions[activeMission].name} — à toi de jouer`);
}

function paintDirt(hit, nozzle, distance) {
  if (!hit.uv) return;
  const dirt = worldGroup.userData.dirt;
  const distanceFactor = THREE.MathUtils.clamp(1.15 - distance / 12, 0.2, 1);
  const radius = nozzle.radius * THREE.MathUtils.clamp(distance / 4.5, 0.55, 1.8);
  const x = hit.uv.x * dirt.canvas.width;
  const y = (1 - hit.uv.y) * dirt.canvas.height;
  const brushRadius = Math.max(5, radius * dirt.canvas.width * 0.58);
  const gradient = dirt.ctx.createRadialGradient(x, y, brushRadius * 0.08, x, y, brushRadius);
  gradient.addColorStop(0, `rgba(0,0,0,${0.5 * nozzle.force * distanceFactor})`);
  gradient.addColorStop(0.62, `rgba(0,0,0,${0.26 * nozzle.force * distanceFactor})`);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  dirt.ctx.globalCompositeOperation = 'destination-out';
  dirt.ctx.fillStyle = gradient;
  dirt.ctx.beginPath();
  dirt.ctx.arc(x, y, brushRadius, 0, Math.PI * 2);
  dirt.ctx.fill();
  dirt.ctx.globalCompositeOperation = 'source-over';
  dirt.texture.needsUpdate = true;
}

function updateProgress(force = false) {
  const now = performance.now();
  if (!force && now - lastProgressUpdate < 180) return;
  lastProgressUpdate = now;
  const data = worldGroup.userData.dirt.ctx.getImageData(0, 0, 512, 512).data;
  let remaining = 0;
  for (let i = 3; i < data.length; i += 16) if (data[i] > 28) remaining += 1;
  dirtLeft = remaining;
  const clean = totalDirt ? Math.min(100, Math.round((1 - dirtLeft / totalDirt) * 100)) : 0;
  $('#clean-value').textContent = `${clean}%`;
  $('#clean-bar').style.width = `${clean}%`;
  if (clean >= 100 && !completionShown) {
    completionShown = true;
    spraying = false;
    stopHiss();
    $('#completion').classList.add('visible');
  }
}

function spawnSpray(hit, nozzle) {
  const now = performance.now();
  if (now - lastSpray < 48) return;
  lastSpray = now;
  const count = nozzle.name === 'TURBO' ? 5 : 3;
  for (let i = 0; i < count; i += 1) {
    const material = new THREE.MeshBasicMaterial({ color: nozzle.color, transparent: true, opacity: 0.75, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.018 + Math.random() * 0.025, 6, 5), material);
    mesh.position.copy(hit.point);
    mesh.position.addScaledVector(hit.face?.normal ?? new THREE.Vector3(0, 1, 0), 0.025);
    mesh.position.x += (Math.random() - 0.5) * 0.1;
    mesh.position.y += (Math.random() - 0.5) * 0.1;
    mesh.position.z += (Math.random() - 0.5) * 0.1;
    scene.add(mesh);
    particles.push({ mesh, velocity: new THREE.Vector3((Math.random() - 0.5) * 1.4, Math.random() * 1.2, (Math.random() - 0.5) * 1.4), life: 0.36 + Math.random() * 0.32 });
  }
}

function spray() {
  if (!spraying || !pointerLocked) {
    sprayBeam.visible = false;
    return;
  }
  const nozzle = nozzles[activeNozzle];
  raycaster.setFromCamera(center, camera);
  raycaster.far = 12;
  const intersections = raycaster.intersectObjects(cleanables, false);
  if (!intersections.length) {
    sprayBeam.visible = false;
    return;
  }
  const hit = intersections[0];
  const distance = hit.distance;
  const end = hit.point;
  const start = nozzleGroup.getWorldPosition(new THREE.Vector3());
  sprayLinePositions.set([start.x, start.y, start.z, end.x, end.y, end.z]);
  sprayBeamGeometry.attributes.position.needsUpdate = true;
  sprayBeam.visible = true;
  sprayBeam.material.color.setHex(nozzle.color);
  sprayBeam.material.opacity = THREE.MathUtils.clamp(1.05 - distance / 18, 0.18, 0.68);
  const distanceFactor = THREE.MathUtils.clamp(1.15 - distance / 12, 0.2, 1);
  paintDirt(hit, nozzle, distance);
  spawnSpray(hit, nozzle);
  $('#target-label').textContent = `${Math.round(distance * 10) / 10} M · ${nozzle.name}`;
  $('#spray-status').classList.add('active');
  $('#spray-label').textContent = 'Pulvérisation en cours';
  if (distanceFactor < 0.4) $('#spray-label').textContent = 'Rapproche-toi pour plus de puissance';
  updateProgress();
}

function movePlayer(delta) {
  if (!pointerLocked) return;
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
  const direction = new THREE.Vector3();
  if (keys.has('KeyZ') || keys.has('KeyW')) direction.add(forward);
  if (keys.has('KeyS')) direction.sub(forward);
  if (keys.has('KeyD')) direction.add(right);
  if (keys.has('KeyQ') || keys.has('KeyA')) direction.sub(right);
  if (direction.lengthSq()) {
    direction.normalize();
    camera.position.addScaledVector(direction, delta * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 7 : 4.2));
  }
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -8, 8);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, 2.2, 9);
  camera.position.y = 2.1;
}

function initHiss() {
  if (audioContext) return;
  audioContext = new AudioContext();
  const buffer = audioContext.createBuffer(1, audioContext.sampleRate * 2, audioContext.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = (Math.random() * 2 - 1) * 0.32;
  hissSource = audioContext.createBufferSource();
  hissSource.buffer = buffer;
  hissSource.loop = true;
  const filter = audioContext.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1400;
  filter.Q.value = 0.55;
  hissGain = audioContext.createGain();
  hissGain.gain.value = 0;
  hissSource.connect(filter).connect(hissGain).connect(audioContext.destination);
  hissSource.start();
}
function startHiss() {
  if (!cleanSoundEnabled) return;
  initHiss();
  audioContext.resume();
  hissGain.gain.cancelScheduledValues(audioContext.currentTime);
  hissGain.gain.setTargetAtTime(0.12, audioContext.currentTime, 0.04);
}
function stopHiss() {
  if (!audioContext || !hissGain) return;
  hissGain.gain.cancelScheduledValues(audioContext.currentTime);
  hissGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.05);
}
function showToast(text) {
  const toast = $('#toast');
  toast.textContent = text;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2300);
}
function chooseNozzle(index) {
  activeNozzle = index;
  [...$('#nozzles').children].forEach((button, i) => {
    button.classList.toggle('selected', i === activeNozzle);
    button.setAttribute('aria-pressed', String(i === activeNozzle));
  });
  nozzleTip.material.color.setHex(nozzles[index].color);
  $('#target-label').textContent = `${nozzles[index].angle}° · ${nozzles[index].name}`;
}

missions.forEach((mission, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = ['01 VOITURE', '02 MUR', '03 CAMION', '04 BAR-BUS', '05 TERRASSE'][index];
  button.className = index === 0 ? 'selected' : '';
  button.addEventListener('click', () => selectMission(index));
  $('#missions').append(button);
});
nozzles.forEach((nozzle, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = `${index + 1}`;
  button.title = `${nozzle.name} · ${nozzle.angle}°`;
  button.setAttribute('aria-label', `Buse ${nozzle.name}, ${nozzle.angle} degrés`);
  button.addEventListener('click', () => chooseNozzle(index));
  $('#nozzles').append(button);
});
chooseNozzle(0);
selectMission(0);

function resize() {
  const width = game.clientWidth;
  const height = game.clientHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
window.addEventListener('resize', resize);
resize();

game.addEventListener('click', () => {
  if (!pointerLocked) renderer.domElement.requestPointerLock();
});
$('#start-button').addEventListener('click', () => renderer.domElement.requestPointerLock());
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === renderer.domElement;
  $('#start-overlay').classList.toggle('hidden', pointerLocked);
  if (!pointerLocked) {
    spraying = false;
    stopHiss();
    sprayBeam.visible = false;
    $('#spray-status').classList.remove('active');
    $('#spray-label').textContent = 'Prêt à nettoyer';
  }
});
document.addEventListener('mousemove', (event) => {
  if (!pointerLocked) return;
  camera.rotation.order = 'YXZ';
  camera.rotation.y -= event.movementX * 0.0022;
  camera.rotation.x -= event.movementY * 0.0022;
  camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x, -1.25, 1.25);
});
document.addEventListener('keydown', (event) => {
  keys.add(event.code);
  if (event.code.startsWith('Digit') && Number(event.code.slice(5)) >= 1 && Number(event.code.slice(5)) <= 4) chooseNozzle(Number(event.code.slice(5)) - 1);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
});
document.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); spraying = false; stopHiss(); });
renderer.domElement.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  spraying = true;
  startHiss();
});
document.addEventListener('pointerup', (event) => {
  if (event.button !== 0) return;
  spraying = false;
  stopHiss();
  sprayBeam.visible = false;
  $('#spray-status').classList.remove('active');
  $('#spray-label').textContent = 'Prêt à nettoyer';
});
$('#sound-toggle').addEventListener('click', (event) => {
  cleanSoundEnabled = !cleanSoundEnabled;
  event.currentTarget.setAttribute('aria-pressed', String(cleanSoundEnabled));
  event.currentTarget.innerHTML = `${cleanSoundEnabled ? '🔊' : '🔇'} <span>SON</span>`;
  if (!cleanSoundEnabled) stopHiss();
  else if (spraying) startHiss();
});
$('#next-mission').addEventListener('click', () => selectMission(activeMission + 1));

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  movePlayer(delta);
  spray();
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const particle = particles[i];
    particle.life -= delta;
    particle.mesh.position.addScaledVector(particle.velocity, delta);
    particle.mesh.material.opacity = Math.max(0, particle.life * 1.8);
    particle.mesh.scale.multiplyScalar(0.985);
    if (particle.life <= 0) {
      scene.remove(particle.mesh);
      particle.mesh.geometry.dispose();
      particle.mesh.material.dispose();
      particles.splice(i, 1);
    }
  }
  renderer.render(scene, camera);
}
animate();
