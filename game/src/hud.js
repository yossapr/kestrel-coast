// The glass cockpit: a HUD drawn on a 2D canvas over the 3D scene (speed and altitude tapes,
// compass, pitch ladder, the next ring's cue and the run's progress) and, in cockpit view, the
// Kestrel's instrument panel with six live gauges lit for the evening.
import { clamp } from './noise.js';

const AMBER = '#ffce8c';
const GREEN = '#9dffc4';
const RED = '#ff6b57';
const INK = 'rgba(240, 236, 226, 0.92)';

function font(ctx, size, weight = 500, family = '"Segoe UI", system-ui, sans-serif') {
  ctx.font = `${weight} ${size}px ${family}`;
}

function text(ctx, s, x, y, size, color = INK, align = 'left', weight = 500, family) {
  font(ctx, size, weight, family);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

function line(ctx, x1, y1, x2, y2, color, width = 1.5) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function headingText(h) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(((h % 360) + 360) % 360 / 45) % 8];
}

export class Hud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 0; this.h = 0; this.dpr = 1;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth; this.h = innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  draw(s) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);
    const w = this.w, h = this.h;
    if (s.hideHud) return;
    if (s.mode === 'cockpit') this.drawPanel(ctx, w, h, s);
    this.drawHud(ctx, w, h, s);
    if (s.banner) this.drawBanner(ctx, w, h, s.banner);
  }

  /** The end of a run, or the ground: one line and how to fly again. */
  drawBanner(ctx, w, h, b) {
    const cx = w / 2, cy = h * 0.42;
    const g = ctx.createLinearGradient(0, cy - 90, 0, cy + 100);
    g.addColorStop(0, 'rgba(8,10,14,0)');
    g.addColorStop(0.45, 'rgba(8,10,14,.66)');
    g.addColorStop(1, 'rgba(8,10,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, cy - 90, w, 190);
    font(ctx, 52, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = AMBER;
    ctx.fillText(b.title, cx, cy - 6);
    text(ctx, b.sub, cx, cy + 44, 16, 'rgba(255,236,206,.92)', 'center', 600);
    text(ctx, 'R  FLY AGAIN      ESC  TITLE', cx, cy + 74, 12, 'rgba(255,214,160,.66)', 'center', 600);
  }

  // ------------------------------------------------------------------ HUD
  drawHud(ctx, w, h, s) {
    const cx = w / 2, cy = h / 2;
    const dim = s.mode === 'cockpit' ? 0.72 : 1;
    ctx.save();
    ctx.globalAlpha = dim;

    // heading tape across the top
    const tapeW = 560;
    const pxPerDeg = tapeW / 90;
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - tapeW / 2, 22, tapeW, 62); ctx.clip();
    for (let d = Math.floor(s.heading / 5) * 5 - 55; d <= s.heading + 55; d += 5) {
      const x = cx + (d - s.heading) * pxPerDeg;
      const major = ((d % 10) + 10) % 10 === 0;
      const len = major ? 14 : 7;
      line(ctx, x, 58, x, 58 - len, AMBER, major ? 1.6 : 1);
      if (((d % 30) + 30) % 30 === 0) {
        text(ctx, String(((d % 360) + 360) % 360).padStart(3, '0'), x, 40, 11, 'rgba(255,214,160,.75)', 'center', 600);
      }
    }
    ctx.restore();
    line(ctx, cx - tapeW / 2, 62, cx + tapeW / 2, 62, 'rgba(255,206,140,.35)', 1);
    ctx.fillStyle = 'rgba(12,14,18,.72)';
    ctx.fillRect(cx - 34, 58, 68, 30);
    ctx.strokeStyle = AMBER; ctx.lineWidth = 1.4; ctx.strokeRect(cx - 34, 58, 68, 30);
    text(ctx, String(Math.round(s.heading) % 360).padStart(3, '0'), cx, 73, 19, AMBER, 'center', 700, '"Consolas", monospace');
    text(ctx, headingText(s.heading) + ' / ' + s.runName, cx, 104, 11, 'rgba(255,214,160,.6)', 'center', 600);
    const trail = 8;
    ctx.beginPath(); ctx.moveTo(cx, 88); ctx.lineTo(cx - trail, 100); ctx.lineTo(cx + trail, 100); ctx.closePath();
    ctx.fillStyle = AMBER; ctx.fill();

    // speed tape, left (stepped in behind the canopy pillar in cockpit view)
    const inset = s.mode === 'cockpit' ? 250 : 132;
    const spdX = inset;
    this.tape(ctx, spdX, cy, s.speedKt, 20, 40, 220, 'KT', AMBER, true);
    text(ctx, 'IAS', spdX, cy - 168, 11, 'rgba(255,214,160,.6)', 'center', 700);
    if (s.stall) {
      const blink = Math.sin(s.time * 12) > 0;
      if (blink) text(ctx, 'STALL', spdX, cy + 96, 18, RED, 'center', 800);
    }

    // altitude tape, right
    const altX = w - inset;
    this.tape(ctx, altX, cy, s.altFt, 500, 1000, 12000, 'FT', AMBER, false);
    text(ctx, 'ALT', altX, cy - 168, 11, 'rgba(255,214,160,.6)', 'center', 700);
    const vs = Math.round(s.vs / 10) * 10;
    if (Math.abs(vs) > 30) {
      text(ctx, (vs > 0 ? '+' : '') + vs, altX, cy + 96, 13, vs > 0 ? GREEN : AMBER, 'center', 700, '"Consolas", monospace');
      text(ctx, 'FPM', altX, cy + 112, 9, 'rgba(255,214,160,.5)', 'center', 600);
    }

    // The ground comes up fast in the fjord: below 600 ft the HUD says so in the same red the
    // stall warning uses, with the height under it, so a low pass is a choice and not a surprise.
    if (s.aglFt !== undefined && s.aglFt < 400 && s.mode !== 'cockpit') {
      if (Math.sin(s.time * 10) > -0.2) {
        text(ctx, 'LOW ALT', cx, cy + 92, 15, RED, 'center', 800);
        text(ctx, Math.round(s.aglFt) + ' FT AGL', cx, cy + 112, 11, 'rgba(255,107,87,.85)', 'center', 700, '"Consolas", monospace');
      }
    }

    // horizon, pitch ladder and boresight
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-s.roll * Math.PI / 180);
    const pScale = 7.2;
    for (let p = -30; p <= 30; p += 10) {
      if (p === 0) continue;
      const y = (p - s.pitch) * pScale;
      if (Math.abs(y) > 190) continue;
      const half = p > 0 ? 118 : 104;
      const gap = p > 0 ? 46 : 46;
      line(ctx, -half - 30, y, -gap, y, 'rgba(255,214,160,.5)', 1.2);
      line(ctx, gap, y, half + 30, y, 'rgba(255,214,160,.5)', 1.2);
      if (p > 0) {
        line(ctx, -half - 30, y, -half - 30, y + 5, 'rgba(255,214,160,.36)', 1);
        line(ctx, half + 30, y, half + 30, y + 5, 'rgba(255,214,160,.36)', 1);
      }
      text(ctx, String(Math.abs(p)), -half - 44, y, 9, 'rgba(255,214,160,.5)', 'right', 600, '"Consolas", monospace');
      text(ctx, String(Math.abs(p)), half + 44, y, 9, 'rgba(255,214,160,.5)', 'left', 600, '"Consolas", monospace');
    }
    line(ctx, -260, (0 - s.pitch) * pScale, -64, (0 - s.pitch) * pScale, 'rgba(255,214,160,.85)', 1.8);
    line(ctx, 64, (0 - s.pitch) * pScale, 260, (0 - s.pitch) * pScale, 'rgba(255,214,160,.85)', 1.8);
    ctx.restore();

    ctx.strokeStyle = GREEN; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.stroke();
    line(ctx, cx - 26, cy, cx - 10, cy, GREEN, 1.6);
    line(ctx, cx + 10, cy, cx + 26, cy, GREEN, 1.6);
    line(ctx, cx, cy - 26, cx, cy - 10, GREEN, 1.6);

    // the next ring's cue
    if (s.ringCue && s.ringCue.onScreen) {
      const { x, y, dist } = s.ringCue;
      const pulse = 1 + Math.sin(s.time * 4) * 0.08;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.scale(pulse, pulse);
      ctx.strokeStyle = AMBER; ctx.lineWidth = 2;
      ctx.strokeRect(-9, -9, 18, 18);
      ctx.restore();
      text(ctx, (dist / 1000).toFixed(1) + ' KM', x, y + 24, 11, AMBER, 'center', 700, '"Consolas", monospace');
    } else if (s.ringCue && !s.ringCue.onScreen) {
      const a = Math.atan2(s.ringCue.y - cy, s.ringCue.x - cx);
      const rx = Math.min(w, h) * 0.36;
      const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * rx;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, 8); ctx.lineTo(-6, -8); ctx.closePath();
      ctx.fillStyle = AMBER; ctx.fill(); ctx.restore();
    }

    // throttle bar, bottom left
    const bx = 92, by = h - 118, bh = 88;
    ctx.strokeStyle = 'rgba(255,206,140,.55)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(bx, by, 16, bh);
    ctx.fillStyle = AMBER;
    ctx.fillRect(bx + 2, by + bh - (bh - 4) * s.throttle, 12, (bh - 4) * s.throttle);
    text(ctx, 'THR', bx + 8, by - 12, 10, 'rgba(255,214,160,.7)', 'center', 700);
    text(ctx, Math.round(s.throttle * 100) + '%', bx + 8, by + bh + 16, 11, AMBER, 'center', 700, '"Consolas", monospace');
    text(ctx, 'G ' + s.g.toFixed(1), bx + 60, by + 6, 11, s.g > 3 ? RED : 'rgba(255,214,160,.8)', 'left', 700, '"Consolas", monospace');
    text(ctx, 'GEAR ' + (s.gear > 0.5 ? 'DOWN' : 'UP'), bx + 60, by + 24, 10, 'rgba(255,214,160,.65)', 'left', 600);
    text(ctx, 'FLAPS ' + (s.flaps || 0), bx + 60, by + 40, 10, 'rgba(255,214,160,.65)', 'left', 600);

    // run progress, bottom centre
    const py = h - 64;
    text(ctx, 'RING ' + Math.min(s.ringIndex + 1, s.ringCount) + ' / ' + s.ringCount, cx, py - 16, 13, AMBER, 'center', 700, '"Consolas", monospace');
    const barW = 360;
    line(ctx, cx - barW / 2, py, cx + barW / 2, py, 'rgba(255,206,140,.3)', 3);
    line(ctx, cx - barW / 2, py, cx - barW / 2 + barW * (s.ringIndex / s.ringCount), py, GREEN, 3);
    for (let i = 0; i <= s.ringCount; i += 1) {
      const x = cx - barW / 2 + (i / s.ringCount) * barW;
      line(ctx, x, py - 4, x, py + 4, i <= s.ringIndex ? GREEN : 'rgba(255,206,140,.4)', 1);
    }
    text(ctx, s.timer, cx, py + 20, 12, 'rgba(255,214,160,.8)', 'center', 600, '"Consolas", monospace');
    text(ctx, 'BEST ' + s.best, cx, py + 38, 10, 'rgba(255,214,160,.45)', 'center', 600, '"Consolas", monospace');

    // warnings
    if (s.warning) {
      const blink = Math.sin(s.time * 10) > 0;
      if (blink) text(ctx, s.warning, cx, 150, 18, RED, 'center', 800, '"Consolas", monospace');
    }

    // plate
    text(ctx, 'KESTREL K-7', 34, 40, 12, 'rgba(255,214,160,.65)', 'left', 700, '"Consolas", monospace');
    text(ctx, 'SALT COAST RUN', 34, 58, 10, 'rgba(255,214,160,.4)', 'left', 600, '"Consolas", monospace');
    text(ctx, s.cameraLabel, w - 34, 40, 11, 'rgba(255,214,160,.5)', 'right', 600, '"Consolas", monospace');
    ctx.restore();
  }

  /** One vertical tape centred on the current value. */
  tape(ctx, x, cy, value, minor, major, span, unit, color, leftSide) {
    const half = 150;
    ctx.save();
    ctx.beginPath(); ctx.rect(x - 58, cy - half, 116, half * 2); ctx.clip();
    const pxPerUnit = (half * 2) / span;
    const first = Math.floor((value - span / 2) / minor) * minor;
    for (let v = first; v <= value + span / 2; v += minor) {
      if (v < 0) continue;
      const y = cy + (value - v) * pxPerUnit;
      const isMajor = v % major === 0;
      line(ctx, leftSide ? x + 26 : x - 26, y, leftSide ? x + 26 + (isMajor ? 14 : 7) : x - 26 - (isMajor ? 14 : 7), y, color, isMajor ? 1.5 : 0.9);
      if (isMajor) {
        text(ctx, String(v), leftSide ? x + 46 : x - 46, y, 11, 'rgba(255,214,160,.72)', leftSide ? 'left' : 'right', 600, '"Consolas", monospace');
      }
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(12,14,18,.8)';
    const bw = 66, bh = 26;
    const bx = leftSide ? x - 6 : x - bw + 6;
    ctx.fillRect(bx, cy - bh / 2, bw, bh);
    ctx.strokeStyle = color; ctx.lineWidth = 1.3; ctx.strokeRect(bx, cy - bh / 2, bw, bh);
    text(ctx, String(Math.round(value)), x, cy, 17, color, 'center', 700, '"Consolas", monospace');
    text(ctx, unit, x, cy + 140, 10, 'rgba(255,214,160,.5)', 'center', 600);
  }

  // -------------------------------------------------------------- cockpit
  drawPanel(ctx, w, h, s) {
    const panelH = Math.min(360, h * 0.4);
    const y0 = h - panelH;
    const g = ctx.createLinearGradient(0, y0, 0, h);
    g.addColorStop(0, '#20242a');
    g.addColorStop(0.06, '#161a1f');
    g.addColorStop(1, '#0d1013');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, y0 + 26);
    ctx.quadraticCurveTo(w * 0.5, y0 - 34, w, y0 + 26);
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
    ctx.fill();
    // glareshield lip
    ctx.strokeStyle = 'rgba(255,206,140,.22)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, y0 + 26); ctx.quadraticCurveTo(w * 0.5, y0 - 34, w, y0 + 26); ctx.stroke();

    const cy = y0 + panelH * 0.52;
    const gauges = [
      { x: w * 0.5 - 330, kind: 'asi', label: 'AIRSPEED', value: s.speedKt, max: 220 },
      { x: w * 0.5 - 190, kind: 'adi', label: 'ATTITUDE', value: s.pitch, roll: s.roll },
      { x: w * 0.5 - 50, kind: 'alt', label: 'ALTIMETER', value: s.altFt, max: 12000 },
      { x: w * 0.5 + 110, kind: 'hsi', label: 'HEADING', value: s.heading },
      { x: w * 0.5 + 250, kind: 'vsi', label: 'VERT SPEED', value: s.vs, max: 2000 },
      { x: w * 0.5 + 390, kind: 'rpm', label: 'ENGINE', value: s.rpm ?? 2200, max: 2800 },
    ];
    const R = Math.min(56, panelH * 0.17);
    for (const gg of gauges) this.gauge(ctx, gg.x, cy, R, gg);
    // centre stack: flaps, trim, fuel, clock
    const sx = w * 0.5 - 330;
    this.placard(ctx, sx, cy + R + 22, 'FLAPS', s.flaps === 1 ? '10' : s.flaps === 2 ? '20' : 'UP');
    this.placard(ctx, sx + 120, cy + R + 22, 'TRIM', 'NOSE UP');
    this.placard(ctx, sx + 240, cy + R + 22, 'FUEL', '62%');
    this.placard(ctx, sx + 360, cy + R + 22, 'COM', '118.30');
    text(ctx, 'KESTREL K-7  /  G-KSLT', w * 0.5, y0 + 40, 11, 'rgba(255,206,140,.5)', 'center', 600, '"Consolas", monospace');

    // The canopy is a curve, not two flat wedges: a bow across the top and two pillars that
    // sweep down to the glareshield, each with one lit edge so the cockpit reads as a cockpit.
    const bow = ctx.createLinearGradient(0, 0, 0, 132);
    bow.addColorStop(0, 'rgba(8,10,13,.94)');
    bow.addColorStop(0.55, 'rgba(8,10,13,.45)');
    bow.addColorStop(1, 'rgba(8,10,13,0)');
    ctx.fillStyle = bow;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, 58);
    ctx.quadraticCurveTo(w * 0.5, 138, 0, 58);
    ctx.closePath(); ctx.fill();
    for (const side of [0, 1]) {
      const x0 = side ? w : 0;
      const dir = side ? -1 : 1;
      const foot = x0 + dir * w * 0.135;
      const grad = ctx.createLinearGradient(x0, 0, foot, h);
      grad.addColorStop(0, 'rgba(9,11,14,.9)');
      grad.addColorStop(1, 'rgba(13,16,20,.96)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.quadraticCurveTo(x0 + dir * w * 0.03, y0 * 0.55, foot, y0 + 8);
      ctx.lineTo(x0, y0 + 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,206,140,.2)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x0 + dir * w * 0.05, 0);
      ctx.quadraticCurveTo(x0 + dir * w * 0.035, y0 * 0.55, foot, y0 + 8);
      ctx.stroke();
    }
  }

  placard(ctx, x, y, label, value) {
    ctx.fillStyle = 'rgba(8,10,12,.6)';
    ctx.fillRect(x - 48, y - 16, 96, 34);
    ctx.strokeStyle = 'rgba(255,206,140,.25)'; ctx.lineWidth = 1; ctx.strokeRect(x - 48, y - 16, 96, 34);
    text(ctx, label, x, y - 6, 9, 'rgba(255,206,140,.55)', 'center', 700);
    text(ctx, value, x, y + 9, 10, AMBER, 'center', 600, '"Consolas", monospace');
  }

  gauge(ctx, x, y, R, g) {
    // bezel
    const bez = ctx.createLinearGradient(x - R, y - R, x + R, y + R);
    bez.addColorStop(0, '#63686c'); bez.addColorStop(0.5, '#2c3034'); bez.addColorStop(1, '#15181b');
    ctx.beginPath(); ctx.arc(x, y, R + 7, 0, Math.PI * 2); ctx.fillStyle = bez; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2);
    const face = ctx.createRadialGradient(x - R * 0.3, y - R * 0.4, 2, x, y, R);
    face.addColorStop(0, '#14181b'); face.addColorStop(1, '#05070a');
    ctx.fillStyle = face; ctx.fill();
    ctx.strokeStyle = 'rgba(255,206,140,.18)'; ctx.lineWidth = 1; ctx.stroke();

    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    ctx.strokeStyle = 'rgba(255,206,140,.55)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(x, y, R - 6, a0, a1); ctx.stroke();
    for (let i = 0; i <= 10; i += 1) {
      const a = a0 + (i / 10) * (a1 - a0);
      const r1 = R - 6, r2 = R - (i % 5 === 0 ? 16 : 11);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2);
      ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      ctx.stroke();
    }
    text(ctx, g.label, x, y + R * 0.52, 8.5, 'rgba(255,206,140,.6)', 'center', 700);

    let frac = 0;
    let needle = a0;
    if (g.kind === 'asi') {
      frac = clamp(g.value / g.max, 0, 1);
      needle = a0 + frac * (a1 - a0);
      // white arc for the flap range and a red line at Vne
      ctx.strokeStyle = 'rgba(120,220,150,.8)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, R - 15, a0 + 0.1 * (a1 - a0), a0 + 0.22 * (a1 - a0)); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,90,70,.9)';
      ctx.beginPath(); ctx.arc(x, y, R - 15, a0 + 0.93 * (a1 - a0), a1); ctx.stroke();
      text(ctx, String(Math.round(g.value)), x, y + R * 0.28, 12, AMBER, 'center', 700, '"Consolas", monospace');
    } else if (g.kind === 'alt') {
      frac = clamp(g.value / g.max, 0, 1);
      needle = a0 + frac * (a1 - a0);
      for (let i = 0; i < 3; i += 1) {
        const a = a0 + ((g.value / 1000 + i / 3) % 1) * (a1 - a0);
        const r1 = R - 8, r2 = R - 22;
        ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2); ctx.stroke();
      }
      text(ctx, String(Math.round(g.value)), x, y + R * 0.28, 11, AMBER, 'center', 700, '"Consolas", monospace');
    } else if (g.kind === 'adi') {
      // artificial horizon: the sky/ground split moves with pitch and banks with roll
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, R - 9, 0, Math.PI * 2); ctx.clip();
      ctx.translate(x, y);
      ctx.rotate(-g.roll * Math.PI / 180);
      const py = clamp(g.value * 2.4, -R, R);
      ctx.fillStyle = '#3f6f9e'; ctx.fillRect(-R, -R, R * 2, R * 2);
      ctx.fillStyle = '#6b5433'; ctx.fillRect(-R, py, R * 2, R * 2);
      ctx.strokeStyle = '#fff6e2'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-R, py); ctx.lineTo(R, py); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,246,226,.55)'; ctx.lineWidth = 1;
      for (const p of [-20, -10, 10, 20]) {
        const yy = py - p * 2.4;
        ctx.beginPath(); ctx.moveTo(-R * 0.4, yy); ctx.lineTo(R * 0.4, yy); ctx.stroke();
      }
      ctx.restore();
      // fixed aircraft symbol
      ctx.strokeStyle = '#ffcf8a'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x - R * 0.55, y); ctx.lineTo(x - R * 0.18, y); ctx.lineTo(x - R * 0.1, y + 6);
      ctx.moveTo(x + R * 0.55, y); ctx.lineTo(x + R * 0.18, y); ctx.lineTo(x + R * 0.1, y + 6);
      ctx.stroke();
    } else if (g.kind === 'hsi') {
      ctx.save(); ctx.translate(x, y); ctx.rotate(-g.value * Math.PI / 180);
      for (const [a, t] of [[0, 'N'], [Math.PI / 2, 'E'], [Math.PI, 'S'], [-Math.PI / 2, 'W']]) {
        text(ctx, t, Math.sin(a) * (R - 20), -Math.cos(a) * (R - 20), 10, AMBER, 'center', 700);
      }
      ctx.fillStyle = '#ff6b57';
      ctx.beginPath(); ctx.moveTo(0, -(R - 9)); ctx.lineTo(-5, -(R - 17)); ctx.lineTo(5, -(R - 17)); ctx.closePath(); ctx.fill();
      ctx.restore();
      text(ctx, String(Math.round(g.value)).padStart(3, '0'), x, y + R * 0.3, 11, AMBER, 'center', 700, '"Consolas", monospace');
    } else if (g.kind === 'vsi') {
      frac = clamp((g.value + 2000) / 4000, 0, 1);
      needle = a0 + frac * (a1 - a0);
      text(ctx, (g.value > 0 ? '+' : '') + Math.round(g.value / 10) * 10, x, y + R * 0.3, 10, AMBER, 'center', 700, '"Consolas", monospace');
    } else if (g.kind === 'rpm') {
      frac = clamp(g.value / g.max, 0, 1);
      needle = a0 + frac * (a1 - a0) * 0.95;
      ctx.strokeStyle = 'rgba(120,220,150,.8)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, R - 15, a0 + 0.78 * (a1 - a0), a0 + 0.9 * (a1 - a0)); ctx.stroke();
      text(ctx, String(Math.round(g.value)), x, y + R * 0.3, 11, AMBER, 'center', 700, '"Consolas", monospace');
    }

    // needle
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(needle + Math.PI / 2);
    ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, R * 0.18); ctx.lineTo(0, -(R - 12)); ctx.stroke();
    ctx.fillStyle = '#c0392b';
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // glass glint
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R - 1, Math.PI * 1.05, Math.PI * 1.45);
    ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 6; ctx.stroke();
    ctx.restore();
  }
}
