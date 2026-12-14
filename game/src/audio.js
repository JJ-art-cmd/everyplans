// Procedural sound effects (WebAudio). No audio files needed.
let ctx = null, master = null, noiseBuf = null, comp = null;

export function initAudio() {
  if (ctx) { ctx.resume?.(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { return; }
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 6;
  master = ctx.createGain(); master.gain.value = 0.55;
  master.connect(comp); comp.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  ambience();
}

function noise(dur, { type = 'bandpass', f0 = 1000, f1 = 1000, q = 1, gain = 0.5, attack = 0.005, at = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}

function tone(dur, { type = 'sine', f0 = 200, f1 = 60, gain = 0.5, attack = 0.003, at = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  swing(power = 1) {
    noise(0.22 + power * 0.08, { f0: 600, f1: 3200 * power, q: 1.4, gain: 0.22 * power, attack: 0.04 });
  },
  hit(power = 1) {
    noise(0.09, { type: 'highpass', f0: 2500, f1: 1200, gain: 0.5 * power });
    tone(0.18 + power * 0.1, { f0: 160 * (0.8 + Math.random() * 0.3), f1: 40, gain: 0.7 * power });
    tone(0.25, { type: 'triangle', f0: 1800 + Math.random() * 600, f1: 1500, gain: 0.08 * power, at: 0.005 });
    noise(0.25, { f0: 900, f1: 300, q: 0.7, gain: 0.25 * power });
  },
  heavy() {
    tone(0.6, { f0: 110, f1: 28, gain: 0.9 });
    noise(0.5, { type: 'lowpass', f0: 1800, f1: 120, gain: 0.6 });
    noise(0.12, { type: 'highpass', f0: 3000, f1: 1500, gain: 0.4 });
  },
  boom() {
    tone(1.2, { f0: 80, f1: 20, gain: 1 });
    noise(1.1, { type: 'lowpass', f0: 2500, f1: 60, gain: 0.8, attack: 0.01 });
    tone(1.4, { type: 'triangle', f0: 880, f1: 660, gain: 0.12, at: 0.05 });
    tone(1.6, { type: 'sine', f0: 1320, f1: 990, gain: 0.08, at: 0.08 });
  },
  dodge() { noise(0.25, { f0: 400, f1: 2400, q: 0.8, gain: 0.25, attack: 0.03 }); },
  perfect() {
    [0, 0.06, 0.12].forEach((a, i) => tone(1.2, { type: 'sine', f0: [1046, 1568, 2093][i], f1: [1046, 1568, 2093][i] * 0.98, gain: 0.14, at: a }));
    noise(0.8, { type: 'highpass', f0: 6000, f1: 3000, gain: 0.08, attack: 0.1 });
  },
  hurt() { tone(0.3, { type: 'sawtooth', f0: 220, f1: 90, gain: 0.18 }); noise(0.2, { f0: 700, f1: 200, gain: 0.35 }); },
  telegraph() { tone(0.35, { type: 'triangle', f0: 2400, f1: 2600, gain: 0.07 }); },
  bones() {
    for (let i = 0; i < 6; i++) noise(0.06, { type: 'bandpass', f0: 1500 + Math.random() * 2500, f1: 900, q: 6, gain: 0.25, at: i * 0.05 + Math.random() * 0.03 });
  },
  spin() { noise(0.35, { f0: 500, f1: 2600, q: 2, gain: 0.18, attack: 0.1 }); },
  charge() { tone(0.9, { type: 'sawtooth', f0: 120, f1: 520, gain: 0.08, attack: 0.3 }); noise(0.9, { f0: 300, f1: 5000, q: 3, gain: 0.12, attack: 0.5 }); },
  wave() { tone(1.6, { type: 'sine', f0: 196, f1: 196, gain: 0.2, attack: 0.2 }); tone(1.6, { type: 'sine', f0: 293, f1: 293, gain: 0.12, attack: 0.3 }); },
};

function ambience() {
  // low wind bed
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
  const g = ctx.createGain(); g.gain.value = 0.05;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08;
  const lg = ctx.createGain(); lg.gain.value = 160; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
  src.connect(f); f.connect(g); g.connect(master); src.start();
}
