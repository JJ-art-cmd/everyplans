import * as THREE from 'three';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import { Animator, stripRootXZ } from './animator.js';
import { applyRim } from './shading.js';
import { sfx } from './audio.js';
import { ARENA_R } from './world.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const RED = new THREE.Color(1, 0.25, 0.2);

const ATTACKS = {
  chop: { anim: '1H_Melee_Attack_Chop', ts: 1.0, hit: 0.55, range: 2.6, arc: 90, dmg: 22, lunge: [0.3, 0.55, 1.4], end: 0.85 },
  slice: { anim: '1H_Melee_Attack_Slice_Diagonal', ts: 0.95, hit: 0.42, range: 2.6, arc: 120, dmg: 20, lunge: [0.2, 0.42, 1.2], end: 0.8 },
  leap: { anim: '1H_Melee_Attack_Jump_Chop', ts: 0.9, hit: 0.52, range: 3.2, arc: 140, dmg: 38, lunge: [0.12, 0.5, 6.5], end: 0.88, aoe: 3.2 },
};

let template = null, bladeTpl = null, clips = null;
export function setEnemyAssets(gltf, blade) {
  template = gltf.scene; bladeTpl = blade.scene;
  clips = gltf.animations.map(c => /Death|Jump_Chop|Spawn/.test(c.name) ? stripRootXZ(c.clone()) : c);
}

export class Enemy {
  constructor(game, pos, elite = false) {
    this.game = game; this.elite = elite;
    this.root = new THREE.Group();
    this.model = skClone(template);
    this.root.add(this.model);
    const hand = this.model.getObjectByName('handslotr');
    const blade = bladeTpl.clone(); hand.add(blade);
    this.model.scale.setScalar(elite ? 2.4 : 1.7);
    this.mats = applyRim(this.model, elite ? 0xff7a2a : 0x7a3cff, elite ? 0.9 : 0.55);
    this.eyes = [];
    this.model.traverse(o => { if (o.isMesh && /Eyes/.test(o.name)) this.eyes.push(o.material); });
    this.anim = new Animator(this.model, clips, [
      { name: 'Idle_Combat', speed: 0 }, { name: 'Walking_D_Skeletons', speed: 1.5 }, { name: 'Running_C', speed: 5.0 },
    ]);
    this.root.position.copy(pos);
    this.pos = this.root.position;
    this.vel = V(); this.yaw = Math.atan2(-pos.x, -pos.z); this.yawVel = 0;
    this.hpMax = elite ? 900 : 110; this.hp = this.hpMax;
    this.radius = elite ? 0.95 : 0.65;
    this.poise = 0; this.y = 0; this.vy = 0;
    this.atkCd = 1 + Math.random() * 1.5;
    this.state = 'spawn'; this.stateT = 0;
    this.anim.play('Spawn_Ground_Skeletons', { fade: 0.01, ts: 1.9 });
    this.root.rotation.y = this.yaw;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.dissolve = 0;
    game.fx.dustRing(pos, 18, 3, 0.5);
    game.fx.ring(pos.clone().setY(0.08), elite ? new THREE.Color(1, 0.5, 0.2) : new THREE.Color(0.6, 0.3, 1), elite ? 3.5 : 2, 1.4, 0.05);
  }

  get alive() { return this.state !== 'dead'; }
  get hittable() { return this.state !== 'dead' && !(this.state === 'spawn' && this.stateT < 1.0); }
  get forward() { return V(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }

  flash(r, g, b, t = 0.1) { for (const m of this.mats) m.userData.flash.value.setRGB(r, g, b); this.flashT = t; }

  takeHit(dmg, kb, dir, launch, big) {
    this.hp -= dmg;
    this.flash(0.22, 0.26, 0.4, 0.06);
    this.poise += dmg;
    const armored = this.elite && this.state === 'attack' && !big;
    if (!armored) {
      this.vel.copy(dir).setY(0).normalize().multiplyScalar(kb * (this.elite ? 0.35 : 1));
    }
    if (this.hp <= 0) return this.die(dir);
    if (launch && (!this.elite || big)) {
      this.vy = Math.max(this.vy, launch * (this.elite ? 0.4 : 1)); this.y = Math.max(this.y, 0.05);
      this.setState('air');
      this.anim.play('Hit_B', { fade: 0.05, ts: 0.9 });
      this.game.releaseToken(this);
      return;
    }
    if (this.state === 'air') { this.vy = Math.max(this.vy, 3.2); this.anim.play(this.anim.current === 'Hit_A' ? 'Hit_B' : 'Hit_A', { fade: 0.04, ts: 1.4 }); return; }
    if (armored && this.poise < 160) return;
    if (this.elite && this.poise < 60 && !big) return;
    this.poise = 0;
    this.setState('hit');
    this.game.releaseToken(this);
    this.anim.play(Math.random() < 0.5 ? 'Hit_A' : 'Hit_B', { fade: 0.04, ts: 1.35 });
  }

  die(dir) {
    this.setState('dead');
    this.game.releaseToken(this);
    this.anim.play('Death_C_Skeletons', { fade: 0.06, ts: 1.25 });
    this.vel.copy(dir).setY(0).normalize().multiplyScalar(6);
    sfx.bones();
    this.game.onEnemyDeath(this);
  }

  setState(s) { this.state = s; this.stateT = 0; }

  startAttack(kind) {
    this.atk = ATTACKS[kind];
    this.setState('attack');
    this.atkHit = false;
    this.anim.play(this.atk.anim, { fade: 0.12, ts: this.atk.ts * (this.elite ? 0.9 : 1) });
    // telegraph: eye flare + glint on the blade side
    const head = this.pos.clone().add(V(0, this.elite ? 3.2 : 2.25, 0));
    this.game.fx.flare(head.addScaledVector(this.forward, 0.3), this.elite ? new THREE.Color(1, 0.6, 0.2) : RED, this.elite ? 2.6 : 1.8, 0.35);
    for (const m of this.eyes) m.userData.flash.value.setRGB(4, 0.6, 0.4);
    sfx.telegraph();
  }

  update(dt) {
    const g = this.game, p = g.player;
    this.stateT += dt;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) for (const m of this.mats) m.userData.flash.value.setRGB(0, 0, 0); }
    this.atkCd -= dt;
    this.poise = Math.max(0, this.poise - dt * 20);
    const toP = p.pos.clone().sub(this.pos).setY(0);
    const d = toP.length();
    let wantYaw = Math.atan2(toP.x, toP.z);
    let turn = 6, moveSpeed = 0;
    const playerAlive = p.state !== 'dead';

    switch (this.state) {
      case 'spawn':
        turn = 0;
        if (this.anim.progress() > 0.97) { this.setState('chase'); this.anim.toLoco(0.3); }
        break;
      case 'chase': {
        if (!playerAlive) { moveSpeed = 0; break; }
        const reach = (this.elite ? 3.0 : 2.3);
        if (this.atkCd <= 0 && d < reach + 0.4 && g.takeToken(this)) {
          this.startAttack(this.elite && Math.random() < 0.35 ? 'chop' : (Math.random() < 0.5 ? 'chop' : 'slice'));
          break;
        }
        if (this.elite && this.atkCd <= 0 && d > 5 && d < 9 && g.takeToken(this)) { this.startAttack('leap'); break; }
        if (d > 3.4) moveSpeed = d > 8 ? (this.elite ? 4.2 : 4.8) : (this.elite ? 2.0 : 1.6);
        else if (d < reach + 0.4 && this.atkCd <= 0) moveSpeed = 0;
        else {
          // hover at mid range, drifting around the player
          const tang = V(-toP.z, 0, toP.x).normalize().multiplyScalar(this.strafeDir);
          const dir = tang.addScaledVector(toP.clone().normalize(), d > 2.8 ? 0.6 : -0.1).normalize();
          wantYaw = Math.atan2(dir.x, dir.z);
          moveSpeed = 1.3;
          if (Math.random() < dt * 0.3) this.strafeDir *= -1;
        }
        const f = this.forward;
        const s = moveSpeed * Math.max(0, Math.cos(angDiff(this.yaw, wantYaw)));
        this.vel.lerp(f.multiplyScalar(s), 1 - Math.exp(-6 * dt));
        break;
      }
      case 'attack': {
        const a = this.atk;
        const n = this.anim.progress(a.anim);
        turn = n < a.hit - 0.18 ? 7 : 0.6;
        const [l0, l1, dist] = a.lunge;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        if (n > l0 && n < l1 && d > 1.4) {
          const dur = (l1 - l0) * this.anim.duration(a.anim) / a.ts;
          this.pos.addScaledVector(this.forward, Math.min(dist / dur, (d - 1.3) / Math.max(dt, 1e-3)) * dt);
        }
        if (a === ATTACKS.leap) {
          const k = THREE.MathUtils.clamp((n - 0.12) / (a.hit - 0.12), 0, 1);
          this.y = n < a.hit ? Math.sin(k * Math.PI) * 2.2 : 0;
        }
        if (!this.atkHit && n >= a.hit) {
          this.atkHit = true;
          for (const m of this.eyes) m.userData.flash.value.setRGB(0, 0, 0);
          g.enemyStrike(this, a);
        }
        if (n >= a.end) {
          this.setState('chase'); this.anim.toLoco(0.3);
          this.atkCd = (this.elite ? 1.4 : 2.2) + Math.random() * 1.8;
          g.releaseToken(this);
        }
        break;
      }
      case 'hit':
        turn = 2;
        this.vel.multiplyScalar(Math.exp(-7 * dt));
        if (this.stateT > 0.45) { this.setState('chase'); this.anim.toLoco(0.25); this.atkCd = Math.max(this.atkCd, 0.6); }
        break;
      case 'air':
        turn = 0;
        this.vel.multiplyScalar(Math.exp(-2 * dt));
        this.vy -= (this.vy > 0 ? 26 : 34) * dt;
        this.y += this.vy * dt;
        if (this.y <= 0 && this.stateT > 0.1) {
          this.y = 0; this.vy = 0;
          g.fx.puff(this.pos, 8, 0.45); g.camRig.shake(0.08);
          this.setState('hit'); this.stateT = -0.25;
          this.anim.play('Hit_A', { fade: 0.08, ts: 0.9, from: 0.2 });
        }
        break;
      case 'dead':
        turn = 0;
        this.vel.multiplyScalar(Math.exp(-5 * dt));
        this.vy -= 30 * dt; this.y = Math.max(0, this.y + this.vy * dt);
        if (this.stateT > 1.5) {
          this.dissolve = Math.min(1, (this.stateT - 1.5) / 1.1);
          for (const m of this.mats) m.userData.dissolve.value = this.dissolve * 1.05;
          if (Math.random() < dt * 40) g.fx.add.emit({ pos: this.pos.clone().add(V((Math.random() - .5) * 1.2, Math.random() * 0.8, (Math.random() - .5) * 1.2)), vel: V(0, 1.5 + Math.random() * 2, 0), color: new THREE.Color(0.5, 0.7, 1), life: 0.9, size: 0.06, floor: false });
        }
        if (this.stateT > 2.7) this.remove = true;
        break;
    }

    // integrate
    this.pos.addScaledVector(this.vel, dt);
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > ARENA_R - 0.5) { this.pos.x *= (ARENA_R - 0.5) / r; this.pos.z *= (ARENA_R - 0.5) / r; }
    const prev = this.yaw;
    this.yaw += angDiff(this.yaw, wantYaw) * (1 - Math.exp(-turn * dt));
    const yv = dt > 0 ? angDiff(prev, this.yaw) / dt : 0;
    this.yawVel += (yv - this.yawVel) * (1 - Math.exp(-10 * dt));
    this.root.rotation.y = this.yaw;
    this.model.position.y = this.y;
    // when turning on the spot, let the feet shuffle instead of gliding round
    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.anim.speed = Math.max(speed, Math.min(1.2, Math.abs(this.yawVel) * 0.9));
    this.anim.update(dt);
  }
}
