// Synthesised sound: no audio files, everything is WebAudio oscillators and
// filtered noise, composed for this game. The context starts on the first
// user gesture, as browsers require; until then every call is a no-op.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ambientNodes = null;
  }

  ensureStarted() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    this.startAmbient();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  // A low, slow-breathing pad: two detuned triangles through a dark filter.
  startAmbient() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.035;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.value = 110;
    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 164.8;
    oscB.detune.value = 6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.016;
    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    oscA.start();
    oscB.start();
    lfo.start();
    this.ambientNodes = { oscA, oscB, lfo, gain };
  }

  tone(freq, dur, { type = 'sine', vol = 0.2, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, { vol = 0.2, freq = 900, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0);
  }

  step(sprinting) {
    this.noise(0.05, { vol: sprinting ? 0.05 : 0.03, freq: 500 });
  }

  coin(combo) {
    const base = 880 * Math.pow(2, Math.min(combo, 12) / 12);
    this.tone(base, 0.12, { type: 'triangle', vol: 0.16 });
    this.tone(base * 1.5, 0.16, { type: 'triangle', vol: 0.1, delay: 0.045 });
  }

  shard() {
    [1318, 1760, 2349].forEach((f, i) =>
      this.tone(f, 0.5, { type: 'sine', vol: 0.16, delay: i * 0.09 }));
  }

  key() {
    this.tone(1046, 0.14, { type: 'square', vol: 0.06 });
    this.tone(1568, 0.3, { type: 'square', vol: 0.06, delay: 0.1 });
    this.noise(0.08, { vol: 0.05, freq: 3200, delay: 0.05 });
  }

  oil() {
    this.tone(392, 0.25, { type: 'sine', vol: 0.14, slideTo: 587 });
    this.noise(0.18, { vol: 0.05, freq: 700 });
  }

  heart() {
    this.tone(659, 0.2, { type: 'triangle', vol: 0.16 });
    this.tone(988, 0.35, { type: 'triangle', vol: 0.16, delay: 0.12 });
  }

  hurt() {
    this.tone(220, 0.3, { type: 'sawtooth', vol: 0.16, slideTo: 110 });
    this.noise(0.2, { vol: 0.14, freq: 400 });
  }

  sentryAlarm() {
    this.tone(740, 0.16, { type: 'square', vol: 0.05 });
    this.tone(740, 0.16, { type: 'square', vol: 0.05, delay: 0.2 });
  }

  gateOpen() {
    [523, 659, 784, 1046].forEach((f, i) =>
      this.tone(f, 0.7, { type: 'triangle', vol: 0.15, delay: i * 0.13 }));
    this.noise(0.6, { vol: 0.04, freq: 2400, delay: 0.2 });
  }

  hint() {
    this.tone(1568, 0.4, { type: 'sine', vol: 0.1, slideTo: 2093 });
  }

  ui() {
    this.tone(784, 0.08, { type: 'triangle', vol: 0.08 });
  }

  win() {
    [523, 659, 784, 1046, 1318].forEach((f, i) =>
      this.tone(f, 0.9, { type: 'triangle', vol: 0.16, delay: i * 0.14 }));
  }

  lose() {
    [392, 330, 262, 196].forEach((f, i) =>
      this.tone(f, 0.8, { type: 'triangle', vol: 0.15, delay: i * 0.2 }));
  }
}
