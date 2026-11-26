// Procedural sound: a small radial engine, wind over the wings, the stall horn, the ring chime and
// the thud of tyres. Nothing is loaded from disk; every voice is built from oscillators and noise.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
  }

  start() {
    if (this.ready) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // engine: two detuned saws through a low-pass, plus a little exhaust noise
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 3;
    this.engineGain.connect(this.engineFilter);
    this.engineFilter.connect(this.master);
    this.engineOsc = [];
    for (const [type, mult, level] of [['sawtooth', 1, 0.5], ['square', 1.5, 0.22], ['sawtooth', 2.02, 0.18]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 46 * mult;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g); g.connect(this.engineGain);
      o.start();
      this.engineOsc.push({ o, mult });
    }

    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = noiseBuf;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf; windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter); this.windFilter.connect(this.windGain); this.windGain.connect(this.master);
    windSrc.start();

    this.hornOsc = ctx.createOscillator();
    this.hornOsc.type = 'square';
    this.hornOsc.frequency.value = 480;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.hornOsc.connect(this.hornGain); this.hornGain.connect(this.master);
    this.hornOsc.start();

    this.ready = true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  /** Called every frame with the aircraft's state. */
  update(s) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const rpm = 900 + s.throttle * 1900 + s.speed * 3.2;
    for (const { o, mult } of this.engineOsc) o.frequency.setTargetAtTime((rpm / 60) * mult, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + s.throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(s.engineOn ? 0.09 + s.throttle * 0.1 : 0, t, 0.12);
    const wind = Math.min(1, s.speed / 150);
    this.windGain.gain.setTargetAtTime(0.02 + wind * wind * 0.11, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(400 + wind * 1100, t, 0.15);
    const horn = s.stall && !s.crashed ? 0.055 : 0;
    this.hornGain.gain.setTargetAtTime(horn, t, 0.03);
    this.hornOsc.frequency.setTargetAtTime(430 + Math.sin(t * 22) * 30, t, 0.02);
  }

  chime(index) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const base = [523.25, 587.33, 659.25, 783.99, 880, 1046.5][index % 6];
    for (const [mult, amp, delay] of [[1, 0.16, 0], [1.5, 0.1, 0.05], [2, 0.06, 0.1]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = base * mult;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t + delay);
      g.gain.linearRampToValueAtTime(amp, t + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.9);
      o.connect(g); g.connect(this.master);
      o.start(t + delay); o.stop(t + delay + 1);
    }
  }

  thud() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 220;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.55);
  }

  finish() {
    if (!this.ready) return;
    const notes = [659.25, 783.99, 987.77, 1318.5];
    notes.forEach((n, i) => setTimeout(() => this.chime(i + 2), i * 120));
  }
}
