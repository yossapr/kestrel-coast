// The Salt Coast: one deterministic stretch of coast built from noise, with a sea, a fjord, a
// mountain spine, a grass airstrip on the headland, eight golden rings and the props that make the
// place recognisable (lighthouse, village, wind turbines, boats, trees). Everything is generated
// in code: no textures are loaded from disk except the ones painted into canvases here.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, fbm, lerp, makeRng, ridge, smoothstep } from './noise.js';

export const SEA_LEVEL = 0;
export const WORLD_SIZE = 14000;
export const RUNWAY = { x: 1200, z: 2450, heading: 295 * Math.PI / 180, length: 900, width: 34, elevation: 14 };

const SEED = 4211;

/** The x of the coastline at a given z: sea to the west of it, land to the east. */
export function coastX(z) {
  return -1900 + 780 * Math.sin(z * 0.00033) + 380 * Math.sin(z * 0.00115 + 1.3) + 120 * Math.sin(z * 0.0031 + 0.4);
}

/** Distance from (x,z) to the fjord's centre line, a channel that cuts inland from the coast. */
function fjordDistance(x, z) {
  const ax = coastX(2600), az = 2600, bx = 780, bz = 4550;
  const vx = bx - ax, vz = bz - az;
  const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
  const px = ax + vx * t, pz = az + vz * t;
  return Math.hypot(x - px, z - pz);
}

/** How far (x,z) is from the middle of the runway, along the ground. */
function runwayDistance(x, z) {
  const dx = Math.cos(RUNWAY.heading), dz = Math.sin(RUNWAY.heading);
  const along = (x - RUNWAY.x) * dx + (z - RUNWAY.z) * dz;
  const across = -(x - RUNWAY.x) * dz + (z - RUNWAY.z) * dx;
  const beyond = Math.max(0, Math.abs(along) - RUNWAY.length / 2);
  return Math.hypot(across, beyond);
}

/** Ground height in metres at (x,z). The one source of truth for terrain, collision and props. */
export function terrainHeight(x, z) {
  const d = x - coastX(z);
  const shelf = smoothstep(-1100, -300, d);
  let h = -62 + 62 * shelf;
  const land = smoothstep(-90, 120, d);
  const cliff = smoothstep(-160, 30, d) * (32 + 92 * fbm(x * 0.0009, z * 0.0009, 4, SEED + 3));
  const hills = (fbm(x * 0.00021, z * 0.00021, 5, SEED) - 0.34) * 245 + (fbm(x * 0.0011, z * 0.0011, 4, SEED + 13) - 0.5) * 34;
  const reach = smoothstep(500, 3900, d) * (0.55 + 0.45 * fbm(x * 0.00007, z * 0.00007, 3, SEED + 9));
  const peaks = 880 * Math.pow(ridge(x * 0.00013, z * 0.00013, 5, SEED + 21), 1.75) * reach;
  h += land * (cliff + 14 + Math.max(0, hills) + peaks);

  const fj = fjordDistance(x, z);
  h = lerp(h, -46, smoothstep(560, 150, fj));

  h = lerp(h, RUNWAY.elevation, smoothstep(1050, 430, runwayDistance(x, z)));
  h = lerp(h, 26, smoothstep(560, 240, Math.hypot(x - 2150, z - 3260)));
  return Math.max(h, -70);
}

const COL = {
  sand: new THREE.Color(0xc9b184),
  wetSand: new THREE.Color(0xa89571),
  grass: new THREE.Color(0x6d8248),
  grassDry: new THREE.Color(0x8c8a4e),
  forest: new THREE.Color(0x435a35),
  rock: new THREE.Color(0x6e6a60),
  cliff: new THREE.Color(0x585349),
  snow: new THREE.Color(0xdfe3e6),
};

function groundColor(x, z, h, slope, out) {
  const n = fbm(x * 0.0016, z * 0.0016, 3, SEED + 31);
  const dry = fbm(x * 0.00042, z * 0.00042, 3, SEED + 41);
  const d = x - coastX(z);
  if (h < 0.8) {
    out.copy(COL.wetSand);
  } else {
    out.copy(COL.grass).lerp(COL.grassDry, dry * 0.5).lerp(COL.forest, smoothstep(0.5, 0.85, n) * 0.55);
    // sand only in the few metres before the water, and only low down
    const shore = smoothstep(130, -40, d) * smoothstep(38, 2, h);
    out.lerp(COL.sand, shore * 0.95);
    // a mown strip round the airstrip, so the runway sits in grass rather than desert
    const rd = runwayDistance(x, z);
    if (rd < 150) out.lerp(COL.grass, smoothstep(150, 45, rd) * 0.4);
  }
  if (slope > 0.44) out.lerp(h > 90 ? COL.rock : COL.cliff, smoothstep(0.44, 0.78, slope));
  if (h > 640) out.lerp(COL.snow, smoothstep(640, 820, h) * 0.85);
  out.offsetHSL(0, 0, (n - 0.5) * 0.045);
  return out;
}

function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function glowTexture(inner = 'rgba(255,214,150,1)', outer = 'rgba(255,170,80,0)') {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.35, inner.replace(/1\)$/, '0.55)'));
    g.addColorStop(1, outer);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}

export function buildWorld(scene, renderer) {
  const rng = makeRng(SEED);
  const group = new THREE.Group();
  scene.add(group);

  // ---- sky ---------------------------------------------------------------
  const sunDir = new THREE.Vector3(0.62, 0.30, -0.72).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uSun: { value: sunDir },
      uTop: { value: new THREE.Color(0x3f6f9e) },
      uHorizon: { value: new THREE.Color(0xf7cf9b) },
      uSunColor: { value: new THREE.Color(0xffd9a4) },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 uSun, uTop, uHorizon, uSunColor;
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.58));
        float sd = max(dot(d, normalize(uSun)), 0.0);
        col += uSunColor * pow(sd, 320.0) * 1.35;
        col += uSunColor * pow(sd, 9.0) * 0.22;
        col = mix(col, vec3(0.93,0.80,0.66), smoothstep(0.0, -0.15, d.y) * 0.35);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(26000, 40, 24), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);

  // ---- light -------------------------------------------------------------
  scene.fog = new THREE.FogExp2(0xd9b48a, 0.00022);
  const sun = new THREE.DirectionalLight(0xffd9a8, 2.35);
  sun.position.copy(sunDir).multiplyScalar(9000);
  scene.add(sun);
  const hemi = new THREE.HemisphereLight(0xa9c8e6, 0x4c4636, 0.95);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0xffe6c8, 0.16));

  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('rgba(255,232,190,1)', 'rgba(255,180,90,0)'),
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, fog: false,
  }));
  sunSprite.scale.setScalar(620);
  sunSprite.material.fog = false;
  sunSprite.position.copy(sunDir).multiplyScalar(23500);
  scene.add(sunSprite);

  // ---- terrain -----------------------------------------------------------
  const SEG = 200;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    const e = 12;
    const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
    const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
    const slope = Math.min(1, Math.hypot(hx, hz) / (2 * e));
    groundColor(x, z, h, slope, c);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  const terrain = new THREE.Mesh(flat, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  terrain.receiveShadow = false;
  group.add(terrain);

  // ---- sea ---------------------------------------------------------------
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSun: { value: sunDir },
      uDeep: { value: new THREE.Color(0x1d4a63) },
      uShallow: { value: new THREE.Color(0x3f7f8f) },
      uSky: { value: new THREE.Color(0xc9d5dd) },
      uFog: { value: new THREE.Color(0xdcbd97) },
      uFogDensity: { value: 0.00022 },
      uCoastA: { value: new THREE.Vector3(-1900, 780, 0.00033) },
    },
    vertexShader: `
      uniform float uTime; varying vec3 vWorld; varying float vWave;
      void main(){
        vec3 p = position;
        float w = sin(p.x * 0.021 + uTime * 1.15) * 0.42
                + sin(p.z * 0.017 - uTime * 0.9) * 0.36
                + sin((p.x + p.z) * 0.008 + uTime * 0.55) * 0.7;
        p.y += w;
        vWave = w;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 uSun, uDeep, uShallow, uSky, uFog; uniform float uFogDensity, uTime;
      varying vec3 vWorld; varying float vWave;
      void main(){
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(v, vec3(0.0,1.0,0.0)), 0.0), 3.0);
        vec3 col = mix(uDeep, uShallow, clamp(vWave * 0.35 + 0.45, 0.0, 1.0));
        col = mix(col, uSky, fres * 0.65);
        vec3 h = normalize(normalize(uSun) + v);
        float spec = pow(max(dot(vec3(0.0,1.0,0.0), h), 0.0), 220.0);
        float sparkle = pow(max(dot(vec3(0.0,1.0,0.0), h), 0.0), 40.0) * (0.5 + 0.5 * sin(vWorld.x * 0.6 + uTime * 2.0 + vWorld.z * 0.4));
        col += vec3(1.0, 0.82, 0.55) * (spec * 1.4 + sparkle * 0.12);
        float dist = length(cameraPosition - vWorld);
        float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFog, clamp(f, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE * 2.6, WORLD_SIZE * 2.6, 120, 120), oceanMat);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(-1500, 0.4, 1500);
  group.add(ocean);

  // ---- clouds ------------------------------------------------------------
  // Low-poly puff clusters rather than soft sprites: they keep the faceted look of the coast and
  // stay crisp at any distance, which matters on the cover shot.
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const puffMat = new THREE.MeshLambertMaterial({ color: 0xfff0d8, emissive: 0x6b4a33, emissiveIntensity: 0.35, flatShading: true });
  const puffs = [];
  const cloudRng = makeRng(SEED + 303);
  for (let i = 0; i < 34; i += 1) {
    const a = cloudRng() * Math.PI * 2;
    const r = 2400 + cloudRng() * 8200;
    const cxp = Math.cos(a) * r - 600;
    const czp = Math.sin(a) * r + 1600;
    const cyp = 780 + cloudRng() * 1650;
    const n = 4 + Math.floor(cloudRng() * 4);
    const base = 55 + cloudRng() * 90;
    for (let k = 0; k < n; k += 1) {
      const sx = base * (0.7 + cloudRng() * 1.1);
      puffs.push({
        x: cxp + (cloudRng() - 0.5) * base * 3.4,
        y: cyp + (cloudRng() - 0.5) * base * 0.6,
        z: czp + (cloudRng() - 0.5) * base * 2.2,
        sx, sy: sx * (0.42 + cloudRng() * 0.22), sz: sx * (0.78 + cloudRng() * 0.3),
      });
    }
  }
  const clouds = new THREE.InstancedMesh(puffGeo, puffMat, puffs.length);
  const m4c = new THREE.Matrix4();
  const qc = new THREE.Quaternion();
  puffs.forEach((p, i) => {
    qc.setFromAxisAngle(new THREE.Vector3(0, 1, 0), cloudRng() * Math.PI);
    m4c.compose(new THREE.Vector3(p.x, p.y, p.z), qc, new THREE.Vector3(p.sx, p.sy, p.sz));
    clouds.setMatrixAt(i, m4c);
  });
  clouds.instanceMatrix.needsUpdate = true;
  clouds.frustumCulled = false;
  group.add(clouds);

  // ---- airstrip ----------------------------------------------------------
  const runway = new THREE.Group();
  runway.position.set(RUNWAY.x, RUNWAY.elevation, RUNWAY.z);
  runway.rotation.y = -RUNWAY.heading - Math.PI / 2;
  group.add(runway);
  const asphalt = new THREE.Mesh(new THREE.BoxGeometry(RUNWAY.length, 0.8, RUNWAY.width),
    new THREE.MeshLambertMaterial({ color: 0x33373a }));
  asphalt.position.y = 0.4;
  runway.add(asphalt);
  const shoulder = new THREE.Mesh(new THREE.BoxGeometry(RUNWAY.length + 40, 0.25, RUNWAY.width + 26),
    new THREE.MeshLambertMaterial({ color: 0x5b6b45 }));
  shoulder.position.y = 0.15;
  runway.add(shoulder);
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf2f0e4 });
  for (let i = -10; i <= 10; i += 1) {
    if (i === 0) continue;
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(26, 1.1), lineMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(i * 42, 0.85, 0);
    runway.add(dash);
  }
  for (const end of [-1, 1]) {
    for (let i = -6; i <= 6; i += 1) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 18), lineMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(end * (RUNWAY.length / 2 - 22), 0.85, i * 2.4);
      runway.add(bar);
    }
    const numTex = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(0,0,0,0)'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f2f0e4'; ctx.font = 'bold 190px "Segoe UI", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(end < 0 ? Math.PI : 0); ctx.fillText('27', 0, 0); ctx.restore();
    });
    const num = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshBasicMaterial({ map: numTex, transparent: true }));
    num.rotation.x = -Math.PI / 2;
    num.position.set(-end * (RUNWAY.length / 2 - 70), 0.9, 0);
    runway.add(num);
  }
  const lightMat = new THREE.SpriteMaterial({ map: glowTexture('rgba(190,240,255,1)', 'rgba(120,200,255,0)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  for (let i = 0; i <= 16; i += 1) {
    for (const side of [-1, 1]) {
      const l = new THREE.Sprite(lightMat);
      l.position.set(-RUNWAY.length / 2 + (i / 16) * RUNWAY.length, 1.4, side * (RUNWAY.width / 2 + 3));
      l.scale.setScalar(8);
      runway.add(l);
    }
  }
  // approach lights leading in to the 27 threshold
  for (let i = 0; i < 7; i += 1) {
    const l = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,255,235,1)', 'rgba(255,220,150,0)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    l.position.set(RUNWAY.length / 2 + 70 + i * 65, 2.5, 0);
    l.scale.setScalar(13);
    runway.add(l);
  }
  const windsockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 12, 8), new THREE.MeshLambertMaterial({ color: 0xd8d3c4 }));
  windsockPole.position.set(-RUNWAY.length / 2 + 60, 6, RUNWAY.width / 2 + 26);
  runway.add(windsockPole);
  const sock = new THREE.Mesh(new THREE.ConeGeometry(3.2, 12, 10, 1, true), new THREE.MeshLambertMaterial({ color: 0xff8a3c, side: THREE.DoubleSide }));
  sock.rotation.z = Math.PI / 2;
  sock.position.set(-RUNWAY.length / 2 + 66, 12, RUNWAY.width / 2 + 26);
  runway.add(sock);
  // hangar and tower on the apron
  const apron = new THREE.Mesh(new THREE.BoxGeometry(220, 0.3, 90), new THREE.MeshLambertMaterial({ color: 0x8c8a7c }));
  apron.position.set(-120, 0.2, -70);
  runway.add(apron);
  const hangar = new THREE.Group();
  const hangarBody = new THREE.Mesh(new THREE.BoxGeometry(78, 16, 54), new THREE.MeshLambertMaterial({ color: 0xb9b3a2 }));
  hangarBody.position.y = 8;
  const hangarRoof = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 78, 18, 1, false, 0, Math.PI), new THREE.MeshLambertMaterial({ color: 0x8e5f4a }));
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.position.y = 16;
  hangar.add(hangarBody, hangarRoof);
  hangar.position.set(-170, 0, -66);
  runway.add(hangar);
  const tower = new THREE.Group();
  const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(9, 11, 26, 12), new THREE.MeshLambertMaterial({ color: 0xd6cfbd }));
  towerBase.position.y = 13;
  const towerCab = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 8, 12), new THREE.MeshLambertMaterial({ color: 0x25323a }));
  towerCab.position.y = 30;
  const towerGlass = new THREE.Mesh(new THREE.CylinderGeometry(13.2, 13.2, 4, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.55 }));
  towerGlass.position.y = 31;
  tower.add(towerBase, towerCab, towerGlass);
  tower.position.set(-40, 0, -74);
  runway.add(tower);

  // ---- rings -------------------------------------------------------------
  const course = [
    new THREE.Vector3(700, 205, 1560),
    new THREE.Vector3(-820, 250, 1180),
    new THREE.Vector3(-2460, 285, 1520),
    new THREE.Vector3(-3080, 360, 2790),
    new THREE.Vector3(-1880, 470, 4050),
    new THREE.Vector3(-360, 555, 4520),
    new THREE.Vector3(1150, 330, 3620),
    new THREE.Vector3(1200, 120, 2960),
  ];
  const rings = [];
  const ringGeo = new THREE.TorusGeometry(56, 3.4, 10, 64);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x3a2a10, emissive: 0xffb347, emissiveIntensity: 1.15, metalness: 0.55, roughness: 0.35 });
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.14, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < course.length; i += 1) {
    const p = course[i];
    const next = course[Math.min(i + 1, course.length - 1)];
    const prev = course[Math.max(i - 1, 0)];
    const dir = new THREE.Vector3().subVectors(next === p ? prev : next, p).normalize();
    const ring = new THREE.Group();
    ring.position.copy(p);
    ring.lookAt(p.clone().add(dir));
    const torus = new THREE.Mesh(ringGeo, ringMat);
    ring.add(torus);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(54, 48), haloMat);
    ring.add(halo);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,196,110,0.9)', 'rgba(255,150,50,0)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55 }));
    glow.scale.setScalar(90);
    ring.add(glow);
    scene.add(ring);
    rings.push({ index: i, group: ring, position: p.clone(), normal: dir.clone(), radius: 56 });
  }

  // ---- lighthouse --------------------------------------------------------
  const lightPos = new THREE.Vector3(-1520, 0, 1760);
  lightPos.y = terrainHeight(lightPos.x, lightPos.z);
  const lighthouse = new THREE.Group();
  const towerW = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 8.5, 44, 14), new THREE.MeshLambertMaterial({ color: 0xf1ece0 }));
  towerW.position.y = 22;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(6.9, 7.4, 9, 14), new THREE.MeshLambertMaterial({ color: 0xb2352a }));
  band.position.y = 26;
  const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.4, 7, 12), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  lampRoom.position.y = 47;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 5, 12), new THREE.MeshLambertMaterial({ color: 0x2c333a }));
  roof.position.y = 53;
  const lampGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,248,210,1)', 'rgba(255,210,120,0)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  lampGlow.position.y = 47;
  lampGlow.scale.setScalar(46);
  lighthouse.add(towerW, band, lampRoom, roof, lampGlow);
  lighthouse.position.copy(lightPos);
  group.add(lighthouse);

  // ---- village -----------------------------------------------------------
  const village = new THREE.Group();
  village.position.set(2150, 26, 3260);
  const wallMat = new THREE.MeshLambertMaterial({ color: 0xefe8d8 });
  const roofMats = [0xa4402f, 0x7a3a2c, 0x35434d].map((color) => new THREE.MeshLambertMaterial({ color }));
  const windowMat = new THREE.MeshBasicMaterial({ color: 0xffbf72 });
  for (let i = 0; i < 16; i += 1) {
    const h = new THREE.Group();
    const w = 14 + rng() * 12, d = 10 + rng() * 8, ht = 6 + rng() * 3;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, ht, d), wallMat);
    body.position.y = ht / 2;
    const roofM = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.74, 4.5, 4), roofMats[i % 3]);
    roofM.position.y = ht + 2.1;
    roofM.rotation.y = Math.PI / 4;
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.8), windowMat);
    win.position.set(0, ht * 0.55, d / 2 + 0.06);
    h.add(body, roofM, win);
    const a = (i / 16) * Math.PI * 2;
    h.position.set(Math.cos(a) * (60 + rng() * 130), 0, Math.sin(a) * (40 + rng() * 90));
    h.rotation.y = rng() * Math.PI;
    village.add(h);
  }
  group.add(village);

  // ---- wind turbines on the ridge ---------------------------------------
  const turbines = [];
  for (const [tx, tz] of [[3300, 1750], [3980, 2320], [2850, 3780]]) {
    const g = new THREE.Group();
    const ty = terrainHeight(tx, tz);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.4, 62, 10), new THREE.MeshLambertMaterial({ color: 0xe9e6dc }));
    mast.position.y = 31;
    const nac = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 5), new THREE.MeshLambertMaterial({ color: 0xd8d4c8 }));
    nac.position.y = 62;
    const hub = new THREE.Group();
    hub.position.set(5, 62, 0);
    for (let i = 0; i < 3; i += 1) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.6, 32, 3.2), new THREE.MeshLambertMaterial({ color: 0xf2efe4 }));
      blade.position.y = 16;
      const arm = new THREE.Group();
      arm.rotation.x = (i / 3) * Math.PI * 2;
      arm.add(blade);
      hub.add(arm);
    }
    g.add(mast, nac, hub);
    g.position.set(tx, ty, tz);
    g.rotation.y = 0.7;
    group.add(g);
    turbines.push(hub);
  }

  // ---- boats -------------------------------------------------------------
  for (const [bx, bz, ang] of [[-1180, 2480, 0.5], [-820, 3020, -0.9]]) {
    const b = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(14, 3.2, 5), new THREE.MeshLambertMaterial({ color: 0xf3efe2 }));
    hull.position.y = 0.6;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 17, 6), new THREE.MeshLambertMaterial({ color: 0x8a8374 }));
    mast.position.y = 9;
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(7, 13), new THREE.MeshLambertMaterial({ color: 0xfff6e6, side: THREE.DoubleSide }));
    sail.position.set(0, 10, 0.2);
    b.add(hull, mast, sail);
    b.position.set(bx, 0.7, bz);
    b.rotation.y = ang;
    group.add(b);
  }

  // ---- trees and rocks ---------------------------------------------------
  const treeRng = makeRng(SEED + 77);
  const trunkGeo = new THREE.CylinderGeometry(0.5, 0.9, 7, 5);
  const crownGeo = new THREE.ConeGeometry(4.4, 16, 6);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x5a4632 }), 2400);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), 2400);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const tint = new THREE.Color();
  let trees = 0;
  for (let i = 0; i < 9000 && trees < 2400; i += 1) {
    const x = -6800 + treeRng() * 13400;
    const z = -6800 + treeRng() * 13400;
    const h = terrainHeight(x, z);
    if (h < 10 || h > 560) continue;
    if (runwayDistance(x, z) < 520) continue;
    if (fjordDistance(x, z) < 420) continue;
    const hx = terrainHeight(x + 8, z) - terrainHeight(x - 8, z);
    const hz = terrainHeight(x, z + 8) - terrainHeight(x, z - 8);
    if (Math.hypot(hx, hz) / 16 > 0.55) continue;
    if (fbm(x * 0.0022, z * 0.0022, 3, SEED + 5) < 0.42) continue;
    const s = 0.7 + treeRng() * 0.9;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), treeRng() * Math.PI);
    m4.compose(new THREE.Vector3(x, h + 3.2 * s, z), q, sc.set(s, s, s));
    trunks.setMatrixAt(trees, m4);
    m4.compose(new THREE.Vector3(x, h + 13 * s, z), q, sc.set(s, s, s));
    crowns.setMatrixAt(trees, m4);
    tint.setHSL(0.24 + treeRng() * 0.07, 0.34, 0.26 + treeRng() * 0.14);
    crowns.setColorAt(trees, tint);
    trees += 1;
  }
  trunks.count = trees; crowns.count = trees;
  crowns.instanceMatrix.needsUpdate = true;
  group.add(trunks, crowns);

  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ color: 0x6b6459, flatShading: true }), 260);
  let nrocks = 0;
  for (let i = 0; i < 1600 && nrocks < 260; i += 1) {
    const x = -6200 + treeRng() * 12000;
    const z = -6200 + treeRng() * 12000;
    const h = terrainHeight(x, z);
    if (h < -1 || h > 260) continue;
    const s = 2 + treeRng() * 9;
    q.setFromEuler(new THREE.Euler(treeRng() * 3, treeRng() * 3, treeRng() * 3));
    m4.compose(new THREE.Vector3(x, h + s * 0.3, z), q, sc.set(s, s * 0.7, s));
    rocks.setMatrixAt(nrocks, m4);
    nrocks += 1;
  }
  rocks.count = nrocks;
  group.add(rocks);

  // ---- update ------------------------------------------------------------
  const clock = { t: 0 };
  function update(dt) {
    clock.t += dt;
    oceanMat.uniforms.uTime.value = clock.t;
    clouds.children.forEach((s, i) => {
      s.position.x += dt * (3 + (i % 5));
      if (s.position.x > 8200) s.position.x = -8200;
    });
    for (const hub of turbines) hub.rotation.x += dt * 0.55;
    lampGlow.material.opacity = 0.55 + 0.2 * Math.sin(clock.t * 2.2);
  }

  return { group, terrain, ocean, rings, course, runway, update, sunDir, lightPos, lighthouse, village, sky };
}
