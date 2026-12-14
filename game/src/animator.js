import * as THREE from 'three';

// Animation blender.
//  - Locomotion (idle / walk / run / sprint) is driven by a single shared phase,
//    so feet stay in step while the weights slide with speed (no foot pops).
//  - One-shot moves (attacks, dodges, hits) cross-fade over the locomotion
//    layer and over each other, with weights normalised every frame.
export class Animator {
  constructor(root, clips, loco) {
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = {};
    for (const c of clips) this.clips[c.name] = c;
    this.actions = {};
    this.layers = []; // {name, w, tw, rate}
    this.loco = loco; // [{name, speed}] ascending
    this.locoW = 1; this.locoTW = 1; this.locoRate = 8;
    this.phase = 0;
    this.speed = 0;
    for (const l of loco) {
      const a = this.action(l.name);
      a.play(); a.timeScale = 0; a.setEffectiveWeight(0);
    }
  }
  action(name) {
    if (!this.actions[name]) {
      const clip = this.clips[name];
      if (!clip) throw new Error('missing clip ' + name);
      this.actions[name] = this.mixer.clipAction(clip);
    }
    return this.actions[name];
  }
  duration(name) { return this.clips[name].duration; }

  // play a one-shot (or looping) move on top of everything else
  play(name, { fade = 0.1, ts = 1, loop = false, from = 0 } = {}) {
    const a = this.action(name);
    const rate = 1 / Math.max(0.001, fade);
    for (const L of this.layers) { L.tw = 0; L.rate = rate; }
    this.locoTW = 0; this.locoRate = rate;
    let L = this.layers.find(l => l.name === name);
    if (L) {
      // restart of the same clip: snap, since one action can't overlap itself
      L.tw = 1; L.rate = rate;
    } else {
      L = { name, w: 0, tw: 1, rate };
      this.layers.push(L);
    }
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = true;
    a.timeScale = ts;
    a.time = from * a.getClip().duration;
    a.play();
    this.current = name;
    return a;
  }
  toLoco(fade = 0.2) {
    const rate = 1 / Math.max(0.001, fade);
    for (const L of this.layers) { L.tw = 0; L.rate = rate; }
    this.locoTW = 1; this.locoRate = rate;
    this.current = null;
  }
  // normalised progress of the current one-shot
  progress(name = this.current) {
    const a = name && this.actions[name];
    if (!a) return 1;
    return a.time / a.getClip().duration;
  }
  setTimeScale(ts) { const a = this.current && this.actions[this.current]; if (a) a.timeScale = ts; }

  update(dt) {
    // fade weights
    const step = (w, tw, rate) => (w < tw ? Math.min(tw, w + rate * dt) : Math.max(tw, w - rate * dt));
    this.locoW = step(this.locoW, this.locoTW, this.locoRate);
    for (const L of this.layers) L.w = step(L.w, L.tw, L.rate);
    // smoothstep the fades for an ease-in/out cross fade
    const ease = (x) => x * x * (3 - 2 * x);
    let total = ease(this.locoW);
    for (const L of this.layers) total += ease(L.w);
    total = Math.max(total, 1e-4);
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const L = this.layers[i];
      const a = this.actions[L.name];
      if (L.w <= 0 && L.tw <= 0) { a.stop(); this.layers.splice(i, 1); continue; }
      a.setEffectiveWeight(ease(L.w) / total);
    }
    // locomotion: shared phase
    const lw = ease(this.locoW) / total;
    const L = this.loco;
    const s = this.speed;
    const ws = new Array(L.length).fill(0);
    if (s <= L[0].speed) ws[0] = 1;
    else if (s >= L[L.length - 1].speed) ws[L.length - 1] = 1;
    else for (let i = 0; i < L.length - 1; i++) {
      if (s >= L[i].speed && s <= L[i + 1].speed) {
        const k = (s - L[i].speed) / (L[i + 1].speed - L[i].speed);
        ws[i] = 1 - k; ws[i + 1] = k;
      }
    }
    // cycles per second, blended across the moving clips
    let cps = 0, wm = 0;
    for (let i = 1; i < L.length; i++) {
      if (!ws[i]) continue;
      const d = this.duration(L[i].name);
      cps += ws[i] * (1 / d) * (Math.max(s, 0.6) / L[i].speed); wm += ws[i];
    }
    if (ws[0] && L.length > 1) { const d = this.duration(L[1].name); cps += ws[0] * (1 / d) * (s / L[1].speed); }
    this.phase = (this.phase + cps * dt) % 1;
    this.idleT = ((this.idleT || 0) + dt);
    for (let i = 0; i < L.length; i++) {
      const a = this.actions[L[i].name];
      const d = this.duration(L[i].name);
      a.time = i === 0 ? this.idleT % d : this.phase * d;
      a.setEffectiveWeight(lw * ws[i]);
    }
    this.mixer.update(dt);
  }
}

// Remove horizontal root drift baked into a clip's hip track, keeping the
// vertical bob. Movement is then driven by gameplay code instead.
export function stripRootXZ(clip, bone = 'hips') {
  for (const t of clip.tracks) {
    if (t.name === bone + '.position') {
      const v = t.values;
      const x0 = v[0], z0 = v[2];
      for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
    }
  }
  return clip;
}
