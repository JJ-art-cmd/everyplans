import * as THREE from 'three';
import { Animator, stripRootXZ } from './animator.js';
import { applyRim } from './shading.js';
import { Trail } from './fx.js';
import { sfx } from './audio.js';
import { ARENA_R } from './world.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const smooth = (x) => x * x * (3 - 2 * x);

const BLUE = new THREE.Color(0.45, 0.65, 1.0);
const GOLD = new THREE.Color(1.0, 0.75, 0.35);

// Move list. Times are normalised clip time (0..1); hit times sit on the
// measured peak velocity of the blade in each clip.
export const MOVES = {
  L1: { anim: '1H_Melee_Attack_Slice_Diagonal', ts: 1.55, hits: [0.40], dmg: 14, range: 2.9, arc: 150, kb: 3, lunge: [0.12, 0.42, 1.8], cancel: 0.5, end: 0.8, next: 'L2', heavy: 'H', trail: 'R', shake: 0.22, stop: 0.055, swing: 0.32, slashRot: -0.7 },
  L2: { anim: '1H_Melee_Attack_Slice_Horizontal', ts: 1.5, hits: [0.25], dmg: 15, range: 3.0, arc: 170, kb: 3, lunge: [0.08, 0.28, 1.6], cancel: 0.4, end: 0.72, next: 'L3', heavy: 'HF', trail: 'R', shake: 0.24, stop: 0.06, swing: 0.16, slashRot: 0.05 },
  L3: { anim: 'Dualwield_Melee_Attack_Chop', ts: 1.55, hits: [0.37], dmg: 18, range: 3.0, arc: 140, kb: 4, lunge: [0.18, 0.38, 1.8], cancel: 0.5, end: 0.76, next: 'L4', heavy: 'HF', trail: 'RL', shake: 0.3, stop: 0.07, swing: 0.28, slashRot: 1.45 },
  L4: { anim: 'Dualwield_Melee_Attack_Slice', ts: 1.4, hits: [0.49, 0.63], dmg: 20, range: 3.3, arc: 200, kb: 9, launch: 6, lunge: [0.3, 0.6, 2.4], cancel: 0.78, end: 0.9, next: 'L1', heavy: 'HF', trail: 'RL', shake: 0.5, stop: 0.11, swing: 0.42, slashRot: 0.2, finisher: true },
  H: { anim: 'Dualwield_Melee_Attack_Stab', ts: 1.7, hits: [0.24], dmg: 30, range: 3.4, arc: 70, kb: 10, lunge: [0.12, 0.3, 6.5], pierce: true, cancel: 0.42, end: 0.56, next: 'L2', heavy: null, trail: 'RL', shake: 0.45, stop: 0.1, swing: 0.12, slashRot: 0, charge: true },
  HF: { anim: '2H_Melee_Attack_Chop', ts: 1.6, hits: [0.51], dmg: 38, range: 3.6, arc: 120, radius: 3.8, kb: 11, launch: 4, lunge: [0.3, 0.5, 2.0], cancel: 0.7, end: 0.82, next: 'L1', heavy: null, trail: 'R', shake: 0.75, stop: 0.13, swing: 0.4, slashRot: 1.5, slam: true, finisher: true },
  E: { anim: '2H_Melee_Attack_Spin', ts: 1.75, hits: [0.26, 0.33, 0.40, 0.47, 0.54], dmg: 12, radius: 3.8, kb: 5, lunge: [0, 0, 0], cancel: 0.66, end: 0.72, trail: 'RL', shake: 0.2, stop: 0.035, swing: 0.25, steer: 3.5, skill: true },
  R: { anim: '1H_Melee_Attack_Jump_Chop', ts: 1.0, hits: [0.52], dmg: 110, radius: 6.8, kb: 14, launch: 9, lunge: [0.12, 0.5, 7], cancel: 0.85, end: 0.86, trail: 'R', shake: 1.0, stop: 0.2, swing: 0.25, ult: true },
};

export class Player {
  constructor(game, gltf, extraClips) {
    this.game = game;
    this.root = new THREE.Group();
    this.pivot = new THREE.Group();
    this.root.add(this.pivot);
    this.model = gltf.scene;
    this.pivot.add(this.model);
    this.model.scale.setScalar(1.7);
    for (const n of ['2H_Sword', 'Badge_Shield', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield']) {
      const o = this.model.getObjectByName(n); if (o) o.visible = false;
    }
    this.mats = applyRim(this.model, 0x6f8dff, 0.45);
    this.swordR = this.model.getObjectByName('1H_Sword');
    this.swordL = this.model.getObjectByName('1H_Sword_Offhand');
    // make blades glow a little
    for (const s of [this.swordR, this.swordL]) s?.traverse(o => { if (o.isMesh) o.material.userData.rim.value.set(0.4, 0.55, 1.6); });

    const clips = [...gltf.animations, ...extraClips];
    for (const c of clips) if (/^Dodge_|Jump_Chop|Death/.test(c.name)) stripRootXZ(c);
    this.anim = new Animator(this.model, clips, [
      { name: 'Idle', speed: 0 }, { name: 'Walking_A', speed: 2.2 }, { name: 'Running_A', speed: 6.4 },
    ]);
    this.trailR = new Trail(game.scene, BLUE, 0.15);
    this.trailL = new Trail(game.scene, BLUE, 0.15);

    this.vel = V(); this.yaw = 0; this.yawVel = 0; this.lean = 0; this.pitchLean = 0;
    this.state = 'move'; this.stateT = 0;
    this.hpMax = 260; this.hp = this.hpMax;
    this.energy = 0; this.cdE = 0; this.cdEMax = 7; this.dodgeCd = 0;
    this.iframe = 0; this.move = null; this.hitIdx = 0; this.hitSet = new Set();
    this.lift = 0; this.target = null;
    this.lastSpeed = 0;
    this.pos = this.root.position;
  }

  get forward() { return V(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }

  bladePoints(sword, base = 0.22, tip = 1.38) {
    sword.updateWorldMatrix(true, false);
    return [sword.localToWorld(V(0, base, 0)), sword.localToWorld(V(0, tip, 0))];
  }

  // ------------------------------------------------------------------ actions
  startMove(key) {
    const m = MOVES[key];
    this.state = 'attack'; this.stateT = 0;
    this.moveKey = key; this.move = m; this.hitIdx = 0; this.hitSet.clear();
    this.swung = false;
    this.anim.play(m.anim, { fade: key === 'L1' ? 0.08 : 0.1, ts: m.ts, from: m.from || 0 });
    this.lungeDone = 0;
    // attack magnetism: turn to the best target before the swing
    const g = this.game;
    const inDir = g.inputDir();
    const pref = inDir.lengthSq() > 0.01 ? inDir.clone().normalize() : this.forward;
    this.target = g.pickTarget(this.pos, pref, m.ult ? 12 : m.charge ? 9 : 6.5);
    if (this.target) {
      const d = this.target.pos.clone().sub(this.pos);
      this.yawTarget = Math.atan2(d.x, d.z);
    } else if (inDir.lengthSq() > 0.01) this.yawTarget = Math.atan2(pref.x, pref.z);
    else this.yawTarget = this.yaw;
    this.vel.multiplyScalar(0.25);
    if (m.skill) { this.cdE = this.cdEMax; this.iframe = 0.25; this.swirl = g.fx.swirl(this.pos, BLUE, 4.0, 1.1); sfx.spin(); }
    if (m.ult) {
      this.energy = 0; this.iframe = 99; g.ultCinematic();
      sfx.charge();
    }
    if (m.charge) { g.fx.flare(this.pos.clone().add(V(0, 1.3, 0)).addScaledVector(this.forward, 0.6), BLUE, 1.6, 0.25); sfx.charge(); }
  }

  startDodge() {
    const g = this.game;
    const inDir = g.inputDir();
    this.state = 'dodge'; this.stateT = 0;
    let dir, anim;
    if (inDir.lengthSq() > 0.01) {
      dir = inDir.clone().normalize();
      this.yaw = Math.atan2(dir.x, dir.z); // commit instantly: dodges must feel immediate
      anim = 'Dodge_Forward';
    } else { dir = this.forward.multiplyScalar(-1); anim = 'Dodge_Backward'; }
    this.dodgeDir = dir;
    this.dodgeFrom = this.pos.clone();
    this.anim.play(anim, { fade: 0.05, ts: 0.95 });
    this.iframe = 0.3; this.dodgeCd = 0.42;
    this.trailR.on = this.trailL.on = false;
    sfx.dodge();
    g.fx.puff(this.pos, 5, 0.3);
    g.onDodgeStart();
  }

  hurt(dmg, from) {
    if (this.state === 'dead' || this.iframe > 0) return false;
    this.hp = Math.max(0, this.hp - dmg);
    const d = this.pos.clone().sub(from).setY(0).normalize();
    this.vel.copy(d.multiplyScalar(7));
    this.trailR.on = this.trailL.on = false;
    this.swirl = null;
    if (this.hp <= 0) {
      this.state = 'dead'; this.stateT = 0;
      this.anim.play('Death_A', { fade: 0.1, ts: 0.8 });
      this.game.onPlayerDeath();
    } else {
      this.state = 'hit'; this.stateT = 0;
      this.yaw = Math.atan2(-d.x, -d.z);
      this.anim.play(Math.random() < 0.5 ? 'Hit_A' : 'Hit_B', { fade: 0.05, ts: 1.4 });
      this.iframe = 0.55;
    }
    for (const m of this.mats) m.userData.flash.value.setRGB(0.5, 0.05, 0.08);
    this.flashT = 0.12;
    return true;
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    const g = this.game, input = g.input;
    this.stateT += dt;
    this.iframe = Math.max(0, this.iframe - dt);
    this.cdE = Math.max(0, this.cdE - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) for (const m of this.mats) m.userData.flash.value.setRGB(0, 0, 0); }

    const inDir = g.inputDir();
    const canDodge = this.dodgeCd <= 0 && this.state !== 'dead' && !(this.move?.ult && this.state === 'attack');

    if (this.state === 'move') {
      const sprint = input.sprint && inDir.lengthSq() > 0.25;
      const maxS = sprint ? 9.6 : 6.4;
      const want = inDir.clone().multiplyScalar(maxS);
      const accel = want.lengthSq() > this.vel.lengthSq() ? 9 : 7;
      // sharp reversals: brake harder so the turn reads as a plant-and-go
      const k = (this.vel.lengthSq() > 4 && want.lengthSq() > 1 && this.vel.dot(want) < 0) ? 14 : accel;
      this.vel.lerp(want, 1 - Math.exp(-k * dt));
      if (this.vel.lengthSq() > 0.04) this.yawTarget = Math.atan2(this.vel.x, this.vel.z);
      const speed = this.vel.length();
      this.turnRate = 10 + speed * 0.6;
      if (speed > 0.5 && Math.random() < dt * speed * 0.35) g.fx.puff(this.pos, 1, 0.18);

      if (input.take('light')) this.startMove('L1');
      else if (input.take('heavy')) this.startMove('H');
      else if (input.take('skill', 0.2) && this.cdE <= 0) this.startMove('E');
      else if (input.take('ult', 0.2) && this.energy >= 100) this.startMove('R');
      else if (canDodge && input.take('dodge', 0.2)) this.startDodge();
    }
    else if (this.state === 'attack') this.updateAttack(dt, inDir, canDodge);
    else if (this.state === 'dodge') {
      const T = 0.4 / 0.95;
      const k = Math.min(1, this.stateT / T);
      const dist = this.anim.current === 'Dodge_Backward' ? 4.2 : 6.0;
      // ease-out burst: fast start, soft landing
      const speed = dist * 2.6 * Math.pow(1 - k, 1.6) / T;
      this.vel.copy(this.dodgeDir).multiplyScalar(speed);
      this.turnRate = 0;
      if (Math.random() < 0.6) g.fx.add.emit({ pos: this.pos.clone().add(V((Math.random() - .5) * .6, 0.3 + Math.random() * 1.4, (Math.random() - .5) * .6)), vel: this.dodgeDir.clone().multiplyScalar(-4), color: BLUE, life: 0.3, size: 0.04, stretch: 0.08, drag: 2 });
      if (k > 0.55) {
        if (input.peek('light', 0.25) || input.peek('heavy', 0.25)) {
          if (input.take('heavy')) this.startMove('H'); else { input.take('light'); this.startMove(g.slowmo > 0 ? 'L3' : 'L1'); }
        } else if (canDodge && input.take('dodge', 0.2)) this.startDodge();
      }
      if (k >= 1 && this.state === 'dodge') this.toMove(0.2);
    }
    else if (this.state === 'hit') {
      this.vel.multiplyScalar(Math.exp(-8 * dt));
      this.turnRate = 0;
      if (this.stateT > 0.38) { if (canDodge && input.take('dodge', 0.3)) this.startDodge(); else this.toMove(0.25); }
    }
    else if (this.state === 'dead') { this.vel.multiplyScalar(Math.exp(-6 * dt)); this.turnRate = 0; }

    // integrate
    this.pos.addScaledVector(this.vel, dt);
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > ARENA_R - 0.6) { this.pos.x *= (ARENA_R - 0.6) / r; this.pos.z *= (ARENA_R - 0.6) / r; }

    // rotation with angular velocity tracking, used for lean
    const prevYaw = this.yaw;
    if (this.yawTarget !== undefined && this.turnRate > 0) {
      this.yaw += angDiff(this.yaw, this.yawTarget) * (1 - Math.exp(-this.turnRate * dt));
    }
    const yawVel = dt > 0 ? angDiff(prevYaw, this.yaw) / dt : 0;
    this.yawVel += (yawVel - this.yawVel) * (1 - Math.exp(-10 * dt));
    this.root.rotation.y = this.yaw;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const acc = dt > 0 ? (speed - this.lastSpeed) / dt : 0; this.lastSpeed = speed;
    const leanT = this.state === 'move' ? THREE.MathUtils.clamp(-this.yawVel * speed * 0.028, -0.32, 0.32) : 0;
    const pitchT = this.state === 'move' ? THREE.MathUtils.clamp(acc * 0.012, -0.12, 0.14) + Math.min(0.08, speed * 0.008) : 0;
    this.lean += (leanT - this.lean) * (1 - Math.exp(-8 * dt));
    this.pitchLean += (pitchT - this.pitchLean) * (1 - Math.exp(-6 * dt));
    this.pivot.rotation.set(this.pitchLean, 0, this.lean);
    this.pivot.position.y = this.lift;

    this.anim.speed = this.state === 'move' ? speed : 0;
    this.anim.update(dt);

    // weapon trails
    const t = g.time;
    if (this.swordR) { const [b, p] = this.bladePoints(this.swordR); this.trailR.push(b, p, t); this.tipR = p; }
    if (this.swordL) { const [b, p] = this.bladePoints(this.swordL); this.trailL.push(b, p, t); }
    this.trailR.update(t); this.trailL.update(t);
  }

  toMove(fade) {
    this.state = 'move'; this.stateT = 0;
    this.anim.toLoco(fade);
    this.trailR.on = this.trailL.on = false;
    this.lift = 0;
    if (this.swirl) this.swirl = null;
    if (this.move?.ult) this.iframe = 0.3;
    this.move = null;
  }

  updateAttack(dt, inDir, canDodge) {
    const g = this.game, m = this.move, input = g.input;
    const n = this.anim.progress(m.anim);
    this.turnRate = n < (m.hits[0] - 0.05) ? 22 : 4;
    if (m.steer && inDir.lengthSq() > 0.01) {
      this.vel.lerp(inDir.clone().multiplyScalar(m.steer), 1 - Math.exp(-6 * dt));
    } else this.vel.multiplyScalar(Math.exp(-14 * dt));

    // lunge (scripted root motion), stops short of the target
    const [l0, l1, ldist] = m.lunge;
    if (ldist > 0 && n > l0 && n < l1) {
      const dur = (l1 - l0) * this.anim.duration(m.anim) / m.ts;
      let spd = ldist / dur * 1.5 * (1 - smooth((n - l0) / (l1 - l0)));
      if (this.target && !m.pierce) {
        const d = this.target.pos.distanceTo(this.pos);
        if (d < 1.7) spd = 0; else spd = Math.min(spd, (d - 1.6) / Math.max(dt, 1e-3));
      }
      this.pos.addScaledVector(this.forward, spd * dt);
    }
    // ult leap arc
    if (m.ult) {
      const a = THREE.MathUtils.clamp((n - 0.1) / (m.hits[0] - 0.1), 0, 1);
      this.lift = Math.sin(a * Math.PI) * 2.6 * (1 - a * 0.25);
      if (n > m.hits[0]) this.lift = 0;
    }
    // trail on during the swing
    const sw0 = m.hits[0] - (m.swing ?? 0.25), sw1 = m.hits[m.hits.length - 1] + 0.1;
    const on = n > sw0 && n < sw1;
    this.trailR.on = on && m.trail.includes('R');
    this.trailL.on = on && m.trail.includes('L');
    if (on && !this.swung) { this.swung = true; sfx.swing(m.finisher || m.ult ? 1.3 : 1); }
    if (m.skill && Math.random() < 0.5) g.fx.add.emit({ pos: this.pos.clone().add(V((Math.random() - .5) * 6, 0.4 + Math.random(), (Math.random() - .5) * 6)), vel: V(0, 2, 0), color: BLUE, life: 0.4, size: 0.05 });

    // hit events
    while (this.hitIdx < m.hits.length && n >= m.hits[this.hitIdx]) {
      g.resolveHit(this, m, this.hitIdx);
      this.hitIdx++;
      if (m.skill) { this.hitSet.clear(); sfx.spin(); }
    }

    // combo / cancel windows
    if (n >= m.cancel) {
      if (m.next && input.take('light', 0.45)) return this.startMove(m.next);
      if (m.heavy && input.take('heavy', 0.45)) return this.startMove(m.heavy);
      if (!m.skill && !m.ult && input.take('skill', 0.3) && this.cdE <= 0) return this.startMove('E');
      if (!m.ult && input.take('ult', 0.3) && this.energy >= 100) return this.startMove('R');
    }
    // dodge cancel: any time except the ult, after the first hit for heavy moves
    if (canDodge && (n >= m.hits[0] || !m.finisher) && input.take('dodge', 0.2)) return this.startDodge();
    if (n >= m.end) {
      if (inDir.lengthSq() > 0.05 || n >= 0.98) this.toMove(0.28);
    }
  }
}
