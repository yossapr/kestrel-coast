// Kestrel over Salt Coast: the loop, the camera, the run, and the four staged frames the entry
// shows. Everything is generated here at load: no images, no models, no network.
import * as THREE from '../vendor/three.module.min.js';
import { buildWorld, terrainHeight } from './world.js';
import { Kestrel } from './aircraft.js';
import { Hud } from './hud.js';
import { Sound } from './audio.js';
import { SHOTS } from './shots.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd9b48a, 0.00016);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 42000);
const world = buildWorld(scene, renderer);
const plane = new Kestrel(scene);
const hud = new Hud(document.getElementById('hud'));
const sound = new Sound();

const title = document.getElementById('title');
const toastEl = document.getElementById('toast');
const help = document.getElementById('help');
document.getElementById('loading').style.display = 'none';

const START = { x: 1520, y: 190, z: 2860, heading: 331 };
const params = new URLSearchParams(location.search);
const shotIndex = params.has('shot') ? Math.max(1, Math.min(SHOTS.length, Number(params.get('shot')) || 1)) : 0;

const state = {
  mode: 'title',
  view: 'chase',
  paused: false,
  time: 0,
  startedAt: 0,
  best: Number(localStorage.getItem('kestrel.best') || 0) || 0,
  ringIndex: 0,
  finished: 0,
  crashed: false,
  banner: null,
  cameraShake: 0,
  toastUntil: 0,
  shot: shotIndex,
};

const keys = new Set();
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (state.shot) return;
  if (state.mode === 'title') { begin(); return; }
  if (e.code === 'KeyC') state.view = state.view === 'chase' ? 'cockpit' : 'chase';
  if (e.code === 'KeyP') { state.paused = !state.paused; toast(state.paused ? 'PAUSED' : 'RESUME'); }
  if (e.code === 'KeyR') restart();
  if (e.code === 'KeyM') { sound.setMuted(!sound.muted); toast(sound.muted ? 'SOUND OFF' : 'SOUND ON'); }
  if (e.code === 'Escape') state.mode = 'title', title.classList.remove('hidden');
});
addEventListener('keyup', (e) => keys.delete(e.code));
// A click or a tap on the title starts the run too, so the game does not open onto a dead screen
// for someone who reaches for the mouse first.
addEventListener('pointerdown', () => { if (!state.shot && state.mode === 'title') begin(); });
addEventListener('blur', () => keys.clear());

function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toastEl.classList.remove('show'), 1600);
}

function begin() {
  sound.start();
  title.classList.add('hidden');
  state.mode = 'flying';
  restart();
}

function restart() {
  plane.reset(new THREE.Vector3(START.x, START.y, START.z), START.heading * Math.PI / 180, 92);
  state.ringIndex = 0;
  state.time = 0;
  state.finished = 0;
  state.crashed = false;
  state.banner = null;
  state.mode = 'flying';
  plane.throttle = 0.75;
  title.classList.add('hidden');
  toast('RING 1 — HEAD FOR THE COAST');
}

function fmt(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const tenth = Math.floor((t * 10) % 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenth}`;
}

// --- camera rigs ---------------------------------------------------------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
let camInit = false;

function chaseCamera(dt) {
  plane.group.visible = true;
  // Far enough back that the aircraft sits in the lower third of the frame instead of filling it,
  // which is what a player sees first on the runway.
  const back = 22, up = 6.2, side = 0.6;
  tmpV.set(side, up, back).applyQuaternion(plane.quaternion).add(plane.position);
  const speedK = Math.min(1, plane.speed / 150);
  const stiff = 1 - Math.exp(-(4.2 + speedK * 2.5) * dt);
  if (!camInit) { camPos.copy(tmpV); camInit = true; }
  camPos.lerp(tmpV, stiff);
  const ground = terrainHeight(camPos.x, camPos.z) + 3;
  if (camPos.y < ground) camPos.y = ground;
  const fwd = plane.forward();
  camLook.copy(plane.position).addScaledVector(fwd, 26);
  camLook.y += 1.6;
  camera.position.copy(camPos);
  camera.up.set(0, 1, 0);
  camera.lookAt(camLook);
  const att = plane.attitude();
  camera.rotateZ(THREE.MathUtils.degToRad(att.roll) * 0.18);
  camera.fov = THREE.MathUtils.damp(camera.fov, 60 + speedK * 6, 4, dt);
  camera.updateProjectionMatrix();
}

function cockpitCamera(dt) {
  const eye = tmpV.set(0, 1.26, 1.05).applyQuaternion(plane.quaternion).add(plane.position);
  camera.position.copy(eye);
  camera.quaternion.copy(plane.quaternion);
  camera.rotateX(THREE.MathUtils.degToRad(-3));
  camera.fov = 72;
  plane.group.visible = false;
  camera.updateProjectionMatrix();
  camera.up.set(0, 1, 0);
}

// --- rings ---------------------------------------------------------------
const ringScreen = { x: 0, y: 0, dist: 0, onScreen: false };
const prevSide = { v: 0 };

function ringCue() {
  const i = Math.min(state.ringIndex, world.rings.length - 1);
  const ring = world.rings[i];
  const p = ring.position.clone().project(camera);
  ringScreen.x = (p.x * 0.5 + 0.5) * innerWidth;
  ringScreen.y = (-p.y * 0.5 + 0.5) * innerHeight;
  ringScreen.dist = plane.position.distanceTo(ring.position);
  const inFront = p.z > -1 && p.z < 1;
  ringScreen.onScreen = inFront && Math.abs(p.x) < 0.92 && Math.abs(p.y) < 0.92;
  return ringScreen;
}

function checkRing() {
  const i = state.ringIndex;
  if (i >= world.rings.length) return;
  const ring = world.rings[i];
  const rel = tmpV.copy(plane.position).sub(ring.position);
  const side = rel.dot(ring.normal);
  const radial = Math.sqrt(Math.max(0, rel.lengthSq() - side * side));
  if (prevSide.v !== 0 && Math.sign(side) !== Math.sign(prevSide.v) && radial < ring.radius * 1.25 && Math.abs(side) < 90) {
    state.ringIndex += 1;
    sound.chime(state.ringIndex);
    ring.group.visible = false;
    if (state.ringIndex >= world.rings.length) finishRun();
    else toast(`RING ${state.ringIndex + 1} — ${ringName(state.ringIndex)}`);
  }
  prevSide.v = side;
}

function ringName(i) {
  return ['the headland', 'the lighthouse', 'the open water', 'the long swell', 'the fjord mouth', 'the fjord', 'the airstrip', 'home'][i] || 'on';
}

function finishRun() {
  state.finished = state.time;
  if (!state.best || state.time < state.best) {
    state.best = state.time;
    localStorage.setItem('kestrel.best', String(state.best));
  }
  state.mode = 'finished';
  sound.finish();
  state.banner = { title: 'COURSE COMPLETE', sub: `${fmt(state.time)}  ·  BEST ${fmt(state.best)}` };
}

// --- main loop -----------------------------------------------------------
let last = performance.now();
function frame(now) {
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, state.shot ? 0 : raw);

  if (state.shot) {
    updateShotFrame(dt);
    return;
  }

  if (state.mode === 'title') {
    idleCamera(now);
    renderer.render(scene, camera);
    hud.draw(hudState(0));
    requestAnimationFrame(frame);
    return;
  }

  if (!state.paused) {
    if (state.mode === 'flying') {
      state.time += dt;
      const input = {
        pitch: (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0),
        roll: (keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0),
        yaw: (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0),
        throttleDelta: (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0) - (keys.has('ControlLeft') ? 1 : 0),
        brake: keys.has('Space'),
      };
      plane.update(dt, input, world);
      checkRing();
      if (plane.crashed && !state.crashed) {
        state.crashed = true;
        state.banner = { title: 'DOWN', sub: 'PRESS R TO FLY AGAIN' };
        sound.thud();
      }
    } else if (state.mode === 'finished') {
      plane.update(dt, { pitch: 0.2, roll: 0 }, world);
    }
    world.update(dt);
  }

  if (state.view === 'cockpit' && state.mode !== 'title') cockpitCamera(dt);
  else chaseCamera(dt);

  sound.update({
    throttle: plane.throttle,
    speed: plane.speed,
    stall: plane.stalled,
    crashed: plane.crashed,
    engineOn: state.mode !== 'title' && !state.crashed,
  });

  renderer.render(scene, camera);
  hud.draw(hudState(dt));
  requestAnimationFrame(frame);
}

function idleCamera(now) {
  const t = now * 0.00004;
  camera.position.set(START.x + Math.sin(t) * 260, 210, START.z + Math.cos(t) * 260);
  camera.lookAt(START.x - 340, 120, START.z - 420);
  camera.fov = 58;
  camera.updateProjectionMatrix();
}

function hudState(dt) {
  const att = plane.attitude();
  const fwd = plane.forward();
  const ground = terrainHeight(plane.position.x, plane.position.z);
  const agl = plane.position.y - ground;
  const speedKt = plane.speed * 1.94384;
  let warning = null;
  if (state.banner) warning = null;
  else if (plane.stalled) warning = 'STALL';
  else if (agl < 55 && fwd.y < -0.05) warning = 'PULL UP';
  const cue = ringCue();
  const s = {
    time: state.shot ? 42.7 : performance.now() / 1000,
    speedKt,
    altFt: plane.position.y * 3.28084,
    aglFt: agl * 3.28084,
    heading: att.heading,
    pitch: att.pitch,
    roll: att.roll,
    throttle: plane.throttle,
    g: plane.gForce,
    gear: 1,
    flaps: plane.speed < 70 ? 2 : 0,
    rpm: 900 + plane.throttle * 1900,
    vs: plane.speed * fwd.y * 196.85,
    ringIndex: state.ringIndex,
    ringCount: world.rings.length,
    timer: fmt(state.shot ? (SHOTS[state.shot - 1].time ?? 47.2) : state.time),
    best: state.shot ? fmt(123.6) : (state.best ? fmt(state.best) : '--:--.-'),
    warning,
    ringCue: cue,
    mode: state.view,
    runName: 'SALT COAST',
    cameraLabel: state.view === 'cockpit' ? 'COCKPIT  ·  C' : 'CHASE  ·  C',
    banner: state.banner,
    hideHud: false,
  };
  return s;
}

// --- screenshot staging --------------------------------------------------
function setupShot(n) {
  const shot = SHOTS[n - 1];
  state.mode = 'shot';
  state.shot = n;
  state.view = shot.view;
  plane.position.set(shot.pos[0], shot.pos[1], shot.pos[2]);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(shot.pitch), THREE.MathUtils.degToRad(-shot.heading), THREE.MathUtils.degToRad(shot.roll), 'YXZ'));
  plane.quaternion.copy(q);
  plane.speed = shot.speed;
  plane.throttle = shot.throttle;
  plane.gForce = shot.g;
  plane.stalled = false;
  plane.sync();
  plane.group.visible = shot.view !== 'cockpit';
  state.ringIndex = shot.ring;
  for (let i = 0; i < world.rings.length; i += 1) world.rings[i].group.visible = i >= shot.ring;
  title.style.display = 'none';
  help.style.display = 'none';
  document.getElementById('vignette').style.display = 'block';
  world.update(0);
  // camera: use the shot's explicit framing
  if (shot.view === 'cockpit') {
    camera.position.copy(plane.position).add(new THREE.Vector3(0, 1.26, 1.05).applyQuaternion(plane.quaternion));
    camera.quaternion.copy(plane.quaternion);
    camera.rotateX(THREE.MathUtils.degToRad(-3));
    camera.fov = 72;
  } else {
    const off = new THREE.Vector3(shot.cam[0], shot.cam[1], shot.cam[2]).applyQuaternion(plane.quaternion);
    camera.position.copy(plane.position).add(off);
    const t = shot.target ?? [0, 1.2, -26];
    const look = new THREE.Vector3(t[0], t[1], t[2]).applyQuaternion(plane.quaternion).add(plane.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    camera.fov = shot.fov || 58;
  }
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  hud.draw(hudState(0));
  const gl = renderer.getContext();
  state.banner = shot.banner || null;
  window.__ready = true;
  requestAnimationFrame(frame);
}

let shotFrames = 0;
function updateShotFrame() {
  shotFrames += 1;
  if (shotFrames < 4 || shotFrames % 40 === 0) {
    renderer.render(scene, camera);
    hud.draw(hudState(0));
  }
  requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// Read-only state for tools/playtest.mjs, which flies the game headless and fails the run if the
// clock does not move or the page throws. It changes nothing in the game.
window.__kestrel = () => ({
  mode: state.mode,
  time: Number(state.time.toFixed(2)),
  ring: state.ringIndex,
  crashed: state.crashed,
  paused: state.paused,
  view: state.view,
  speed: Number(plane.speed.toFixed(1)),
});

if (shotIndex) {
  setupShot(shotIndex);
} else {
  restart();
  window.__ready = true;
  state.mode = 'title';
  title.classList.remove('hidden');
  requestAnimationFrame(frame);
}
