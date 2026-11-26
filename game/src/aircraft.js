// The Kestrel K-7: a low-poly taildragger in cream and rust, built from boxes, cones and cylinders,
// plus the small arcade flight model that flies it. The model faces -Z; +X is the right wingtip.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, damp } from './noise.js';
import { RUNWAY, terrainHeight } from './world.js';

const CREAM = 0xf0e3c8;
const RUST = 0xb63a28;
const DARK = 0x2b3036;
const METAL = 0x9aa0a3;

function glowSprite(color, size, opacity = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
  g.addColorStop(0, color);
  g.addColorStop(0.4, color.replace('1)', '0.5)'));
  g.addColorStop(1, color.replace('1)', '0)'));
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
  s.scale.setScalar(size);
  return s;
}

function buildModel() {
  const g = new THREE.Group();
  const cream = new THREE.MeshStandardMaterial({ color: CREAM, roughness: 0.52, metalness: 0.18, flatShading: true });
  const rust = new THREE.MeshStandardMaterial({ color: RUST, roughness: 0.46, metalness: 0.22, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.55, metalness: 0.4, flatShading: true });
  const metal = new THREE.MeshStandardMaterial({ color: METAL, roughness: 0.32, metalness: 0.85, flatShading: true });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x27383f, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.8, clearcoat: 1, clearcoatRoughness: 0.08 });

  // fuselage: a lathed spindle, pointed at the nose and tapering to a small tail cone
  const profile = [
    [0.02, -4.85], [0.30, -4.55], [0.56, -4.05], [0.74, -3.30], [0.82, -2.30],
    [0.84, -1.10], [0.80, 0.20], [0.68, 1.55], [0.48, 2.65], [0.26, 3.55], [0.07, 4.10],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const fus = new THREE.Mesh(new THREE.LatheGeometry(profile, 10), cream);
  fus.rotation.x = Math.PI / 2;
  fus.scale.y = 0.94;
  fus.position.y = 0.12;
  g.add(fus);

  // engine cowl, exhausts and a rust spinner
  const cowl = new THREE.Mesh(new THREE.CylinderGeometry(0.80, 0.86, 1.15, 10), rust);
  cowl.rotation.x = Math.PI / 2;
  cowl.position.set(0, 0.13, -3.95);
  g.add(cowl);
  for (const side of [-1, 1]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.55, 6), dark);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(side * 0.66, -0.12, -3.35);
    g.add(ex);
  }

  // spine and canopy: a low fairing behind the glass, then the framed bubble
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.36, 2.5), cream);
  spine.position.set(0, 0.86, 0.55);
  g.add(spine);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), glass);
  canopy.scale.set(0.62, 0.54, 1.2);
  canopy.position.set(0, 0.92, -0.42);
  g.add(canopy);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 2.1), dark);
    rail.position.set(side * 0.58, 0.86, -0.4);
    g.add(rail);
  }
  const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.22), dark);
  headrest.position.set(0, 0.96, 0.28);
  g.add(headrest);

  // wings: an inner panel and a tapered outer panel each side, with dihedral and a rust tip
  for (const side of [-1, 1]) {
    const inner = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.2, 1.95), cream);
    inner.position.set(side * 2.15, -0.22, -0.45);
    inner.rotation.z = side * 0.035;
    g.add(inner);
    const outer = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.15, 1.42), cream);
    outer.position.set(side * 4.85, 0.02, -0.1);
    outer.rotation.z = side * 0.075;
    outer.rotation.y = side * 0.045;
    g.add(outer);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.22, 0.24), rust);
    stripe.position.set(side * 3.0, -0.16, -1.22);
    stripe.rotation.z = side * 0.05;
    g.add(stripe);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 1.3), rust);
    tip.position.set(side * 6.3, 0.12, 0.05);
    tip.rotation.z = side * 0.075;
    g.add(tip);
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff3a2a : 0x4dff8a }));
    nav.position.set(side * 6.36, 0.2, -0.35);
    g.add(nav);
    const navGlow = glowSprite(side < 0 ? 'rgba(255,70,50,1)' : 'rgba(90,255,150,1)', 1.1, 0.55);
    navGlow.position.copy(nav.position);
    g.add(navGlow);
  }

  // tail: swept fin, stabiliser and tail wheel
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.55, 0);
  finShape.lineTo(1.55, 0.62);
  finShape.lineTo(0.62, 1.95);
  finShape.lineTo(0.02, 1.95);
  finShape.lineTo(0, 0);
  const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.13, bevelEnabled: false }), rust);
  fin.rotation.y = Math.PI / 2;
  fin.position.set(0.065, 0.42, 2.55);
  g.add(fin);
  const finStripe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.34, 1.35), cream);
  finStripe.position.set(0, 1.28, 3.45);
  g.add(finStripe);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.11, 0.95), cream);
  stab.position.set(0, 0.42, 3.55);
  g.add(stab);
  const stabRust = new THREE.Mesh(new THREE.BoxGeometry(3.62, 0.12, 0.2), rust);
  stabRust.position.set(0, 0.44, 3.98);
  g.add(stabRust);

  // gear: two sprung legs with rust wheel pants, and a tail wheel
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.0, 6), metal);
    strut.position.set(side * 1.35, -0.8, -0.85);
    strut.rotation.z = side * 0.2;
    g.add(strut);
    const pant = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), rust);
    pant.scale.set(0.72, 0.95, 1.55);
    pant.position.set(side * 1.6, -1.32, -0.9);
    g.add(pant);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.24, 12), dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 1.6, -1.42, -0.9);
    g.add(wheel);
  }
  const tailWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 10), dark);
  tailWheel.rotation.z = Math.PI / 2;
  tailWheel.position.set(0, -0.12, 3.75);
  g.add(tailWheel);

  // propeller: spinner, two blades and the faint disc that reads as spin
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.72, 10), rust);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -5.25;
  g.add(spinner);
  const prop = new THREE.Group();
  prop.position.z = -5.05;
  for (let i = 0; i < 2; i += 1) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.1, 0.06), dark);
    blade.rotation.z = (i * Math.PI) / 2;
    blade.position.y = 0;
    prop.add(blade);
  }
  g.add(prop);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.6, 28), new THREE.MeshBasicMaterial({ color: 0xc9d4d8, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
  disc.position.z = -5.06;
  g.add(disc);

  // a whip antenna and a pitot under the left wing
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.9, 4), dark);
  antenna.position.set(0, 1.15, 1.35);
  antenna.rotation.x = 0.12;
  g.add(antenna);
  const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5), metal);
  pitot.rotation.x = Math.PI / 2;
  pitot.position.set(-3.2, -0.55, -1.3);
  g.add(pitot);
  const beacon = glowSprite('rgba(255,240,200,1)', 0.9, 0.5);
  beacon.position.set(0, 2.42, 3.4);
  g.add(beacon);

  return { group: g, prop, disc, glass, fin };
}

export class Kestrel {
  constructor(scene) {
    const built = buildModel();
    this.group = built.group;
    this.prop = built.prop;
    this.disc = built.disc;
    scene.add(this.group);
    this.position = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.speed = 72;
    this.throttle = 0.68;
    this.pitchRate = 0;
    this.rollRate = 0;
    this.yawRate = 0;
    this.stalled = false;
    this.crashed = false;
    this.landed = false;
    this.gear = 1;
    this.propAngle = 0;
    this.gForce = 1;
    this.trail = [];
    this.trailClock = 0;
    this.trailGroup = new THREE.Group();
    scene.add(this.trailGroup);
    this.bank = 0;
  }

  reset(position, heading, speed = 78) {
    this.position.copy(position);
    this.quaternion.setFromEuler(new THREE.Euler(0, -heading, 0, 'YXZ'));
    this.speed = speed;
    this.crashed = false;
    this.throttle = 0.7;
    this.pitchRate = 0; this.rollRate = 0; this.yawRate = 0;
    this.sync();
  }

  sync() {
    this.group.position.copy(this.position);
    this.group.quaternion.copy(this.quaternion);
  }

  forward(out = new THREE.Vector3()) { return out.set(0, 0, -1).applyQuaternion(this.quaternion); }
  up(out = new THREE.Vector3()) { return out.set(0, 1, 0).applyQuaternion(this.quaternion); }
  right(out = new THREE.Vector3()) { return out.set(1, 0, 0).applyQuaternion(this.quaternion); }

  /** Pitch, roll and bank of the aircraft, in degrees, for the HUD. */
  attitude() {
    const f = this.forward();
    const pitch = Math.asin(clamp(f.y, -1, 1)) * 180 / Math.PI;
    const r = this.right();
    const roll = Math.atan2(r.y, Math.sqrt(Math.max(0.0001, 1 - r.y * r.y))) * 180 / Math.PI;
    const heading = (Math.atan2(f.x, -f.z) * 180 / Math.PI + 360) % 360;
    return { pitch, roll, heading };
  }

  /** Fly one step. input: { pitch, roll, yaw, throttleDelta, brake }. */
  update(dt, input, world) {
    if (this.crashed) return;
    const pitchIn = clamp(input.pitch ?? 0, -1, 1);
    const rollIn = clamp(input.roll ?? 0, -1, 1);
    const yawIn = clamp(input.yaw ?? 0, -1, 1);
    this.throttle = clamp(this.throttle + (input.throttleDelta ?? 0) * dt * 0.45, 0.05, 1);

    this.pitchRate = damp(this.pitchRate, pitchIn * 0.95, 5.5, dt);
    this.rollRate = damp(this.rollRate, rollIn * 2.35, 6.5, dt);
    this.yawRate = damp(this.yawRate, yawIn * 0.5, 4.5, dt);
    this.bank = damp(this.bank, rollIn, 3.5, dt);

    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitchRate * dt, this.yawRate * dt, this.rollRate * dt, 'YXZ'));
    this.quaternion.multiply(q).normalize();

    const fwd = this.forward();
    const up = this.up();
    const bankTan = Math.abs(up.x) / Math.max(0.2, up.y);
    const want = 56 + this.throttle * 96;
    const drag = (this.speed / 118) ** 2 * 7.2;
    let accel = this.throttle * 15.5 - drag;
    accel -= fwd.y * 9.81 * 0.92;
    if (input.brake) accel -= 9;
    this.speed = clamp(this.speed + accel * dt, 30, 168);

    this.stalled = this.speed < 44;
    if (this.stalled) {
      this.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.9 * dt, 0, 0, 'YXZ')));
      this.position.y -= (44 - this.speed) * dt * 1.6;
      this.gForce = damp(this.gForce, 0.4, 3, dt);
    } else {
      const lift = clamp(bankTan * 1.35, 0, 2.4);
      this.gForce = damp(this.gForce, 1 + lift, 4, dt);
      // a banked wing turns: add the horizontal part of the lift as a yaw around world up
      const turn = -Math.sin(this.right().y) * (9.81 / Math.max(60, this.speed)) * 0.9;
      this.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn * dt));
    }

    this.position.addScaledVector(fwd, this.speed * dt);

    const ground = terrainHeight(this.position.x, this.position.z);
    const onRunway = Math.hypot(this.position.x - RUNWAY.x, this.position.z - RUNWAY.z) < RUNWAY.length * 0.55
      && Math.abs(this.position.x - RUNWAY.x) * Math.sin(RUNWAY.heading) - (this.position.z - RUNWAY.z) * Math.cos(RUNWAY.heading) < RUNWAY.width;
    if (this.position.y < ground + 1.9) {
      const roll = Math.abs(this.attitude().roll);
      const sink = fwd.y;
      if (onRunway && sink > -0.12 && roll < 12 && this.speed < 120) {
        this.position.y = ground + 1.9;
        this.landed = true;
        this.speed = Math.max(30, this.speed - 12 * dt);
        this.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4 * dt, 0, 0, 'YXZ')));
      } else {
        this.crash();
      }
    } else {
      this.landed = false;
    }

    this.propAngle += dt * (18 + this.throttle * 55);
    this.prop.rotation.z = this.propAngle;
    this.disc.material.opacity = 0.08 + this.throttle * 0.16;
    this.sync();
    this.updateTrail(dt);
  }

  crash() {
    if (this.crashed) return;
    this.crashed = true;
    this.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, 0, 1.1, 'YXZ')));
  }

  updateTrail(dt) {
    this.trailClock += dt;
    const hard = Math.abs(this.rollRate) > 0.8 || this.gForce > 2.2;
    if (hard && this.trailClock > 0.025) {
      this.trailClock = 0;
      for (const side of [-1, 1]) {
        const p = new THREE.Vector3(side * 5.35, 0.05, -0.2).applyQuaternion(this.quaternion).add(this.position);
        const m = new THREE.SpriteMaterial({ map: TRAIL_TEX, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xfff4e0 });
        const s = new THREE.Sprite(m);
        s.position.copy(p);
        s.scale.setScalar(3.2);
        s.userData.life = 1.6;
        this.trailGroup.add(s);
        this.trail.push(s);
      }
    }
    for (let i = this.trail.length - 1; i >= 0; i -= 1) {
      const s = this.trail[i];
      s.userData.life -= dt;
      s.material.opacity = Math.max(0, s.userData.life / 1.6) * 0.5;
      s.scale.multiplyScalar(1 + dt * 1.2);
      if (s.userData.life <= 0) {
        this.trailGroup.remove(s);
        s.material.dispose();
        this.trail.splice(i, 1);
      }
    }
  }
}

const TRAIL_TEX = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
