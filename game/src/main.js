import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildWorld, ARENA_R } from './world.js';
import { FX } from './fx.js';
import { Input } from './input.js';
import { CameraRig } from './camera.js';
import { Player, MOVES } from './player.js';
import { Enemy, setEnemyAssets } from './enemy.js';
import { initAudio, sfx } from './audio.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const $ = (id) => document.getElementById(id);
const BLUE = new THREE.Color(0.45, 0.65, 1.0);
const WHITE = new THREE.Color(1, 1, 1);
const GOLD = new THREE.Color(1.0, 0.72, 0.35);

// ------------------------------------------------------------------ renderer
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const DPR = Math.min(devicePixelRatio, 1.75);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 600);

const rt = new THREE.WebGLRenderTarget(innerWidth * DPR, innerHeight * DPR, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.75, 0.55, 0.82);
composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, uCA: { value: 0 }, uVig: { value: 1 }, uRad: { value: 0 }, uWitch: { value: 0 },
    uHurt: { value: 0 }, uTime: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uFlash: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uCA, uVig, uRad, uWitch, uHurt, uTime, uFlash; uniform vec2 uCenter;
    varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 dc = vUv - uCenter;
      vec3 col = vec3(0.0);
      float ca = 0.0015 + uCA * 0.012;
      for (int i = 0; i < 8; i++) {
        float s = 1.0 - uRad * float(i) / 8.0 * 0.09;
        vec2 uv = uCenter + dc * s;
        col.r += texture2D(tDiffuse, uv + dc * ca).r;
        col.g += texture2D(tDiffuse, uv).g;
        col.b += texture2D(tDiffuse, uv - dc * ca).b;
      }
      col /= 8.0;
      float r2 = dot(dc, dc);
      col *= 1.0 - uVig * r2 * 1.25;
      // witch-time grade: cool desaturation with bright core
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(l) * vec3(0.75, 0.9, 1.35), uWitch * 0.75);
      col += uWitch * vec3(0.02, 0.04, 0.12) * smoothstep(0.1, 0.6, r2 * 3.0);
      col += vec3(0.5, 0.02, 0.04) * smoothstep(0.12, 0.45, r2) * uHurt;
      col += uFlash;
      col += (rnd(vUv * 900.0 + uTime) - 0.5) * 0.015;
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(grade);
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

// ------------------------------------------------------------------ loading
const FILES = ['hero', 'skeleton', 'blade', 'column', 'floor_tile_large', 'floor_tile_large_rocks', 'torch_lit', 'banner_patternA_white'];
async function loadAll() {
  const loader = new GLTFLoader();
  const got = {}, total = {};
  const show = () => {
    const a = Object.values(got).reduce((x, y) => x + y, 0), b = Object.values(total).reduce((x, y) => x + y, 0) || 1;
    $('loadTxt').textContent = `에셋 불러오는 중… ${Math.min(99, Math.round(a / Math.max(b, 8.4e6) * 100))}%`;
  };
  const out = {};
  await Promise.all(FILES.map(async (f) => {
    const res = await fetch(`./assets/${f}.glb.txt`);
    if (!res.ok) throw new Error(f + ' ' + res.status);
    total[f] = +res.headers.get('content-length') || 0;
    const reader = res.body.getReader(); const chunks = []; got[f] = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got[f] += value.length; show(); }
    const txt = new Uint8Array(got[f]); let o = 0; for (const c of chunks) { txt.set(c, o); o += c.length; }
    // base64 text -> binary GLB
    const bin = atob(new TextDecoder().decode(txt));
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    out[f] = await loader.parseAsync(buf.buffer, './assets/');
  }));
  return out;
}

// ------------------------------------------------------------------ game
const game = {
  scene, camera, time: 0, enemies: [], tokens: new Set(),
  queue: [], hitstop: 0, slowmo: 0, ultSlow: 0, combo: 0, comboT: 0, wave: 0, waveT: 0, running: false, kills: 0,
  vfx: { ca: 0, rad: 0, hurt: 0, flash: 0, witch: 0 },
};
window.__game = game;

game.inputDir = function () {
  const m = this.input.move;
  return this.camRig.forward().multiplyScalar(m.y).add(this.camRig.right().multiplyScalar(m.x));
};

game.pickTarget = function (pos, pref, maxD) {
  let best = null, bs = -Infinity;
  for (const e of this.enemies) {
    if (!e.hittable) continue;
    const d = e.pos.clone().sub(pos).setY(0); const dist = d.length();
    if (dist > maxD) continue;
    const align = dist > 0.01 ? d.normalize().dot(pref) : 1;
    if (align < -0.2 && dist > 2.5) continue;
    const s = align * 2.2 - dist * 0.45;
    if (s > bs) { bs = s; best = e; }
  }
  return best;
};

game.takeToken = function (e) { if (this.tokens.has(e)) return true; if (this.tokens.size >= 2) return false; this.tokens.add(e); return true; };
game.releaseToken = function (e) { this.tokens.delete(e); };

game.addHitstop = function (t) { this.hitstop = Math.max(this.hitstop, t); };

game.resolveHit = function (pl, m, idx) {
  const fx = this.fx;
  const fwd = pl.forward;
  let hits = 0;
  const center = m.slam || m.ult ? pl.pos.clone().addScaledVector(fwd, m.ult ? 1.2 : 1.6) : pl.pos;
  for (const e of this.enemies) {
    if (!e.hittable || pl.hitSet.has(e)) continue;
    const rel = e.pos.clone().sub(center).setY(0);
    const dist = rel.length();
    let ok;
    if (m.radius) ok = dist <= m.radius + e.radius;
    else {
      const ang = Math.acos(THREE.MathUtils.clamp(rel.clone().normalize().dot(fwd), -1, 1)) * 180 / Math.PI;
      ok = dist <= m.range + e.radius && (ang <= m.arc / 2 || dist < 1.3 + e.radius);
    }
    if (!ok) continue;
    pl.hitSet.add(e); hits++;
    const crit = Math.random() < (m.finisher || m.ult ? 0.35 : 0.15);
    const dmg = Math.round(m.dmg * (0.9 + Math.random() * 0.2) * (crit ? 1.8 : 1) * (this.slowmo > 0 ? 1.3 : 1));
    const dir = m.radius ? e.pos.clone().sub(center).setY(0) : fwd.clone().lerp(rel.clone().normalize(), 0.4);
    if (dir.lengthSq() < 1e-4) dir.copy(fwd);
    dir.normalize();
    e.takeHit(dmg, m.kb, dir, m.launch || 0, !!(m.finisher || m.ult));
    const hp = e.pos.clone().add(V(0, (e.elite ? 1.7 : 1.2) + e.y, 0)).addScaledVector(dir, -0.45);
    const col = crit ? GOLD : BLUE;
    fx.sparks(hp, dir.clone().add(V(0, 0.3, 0)), crit ? GOLD : WHITE, crit ? 26 : 16, 13);
    fx.flare(hp, col, crit ? 3 : 2.1, 0.16);
    fx.slash(hp, col, crit ? 4.2 : 3.2, (m.slashRot ?? 0) + (Math.random() - 0.5) * 0.5 + (idx % 2) * 1.2, 0.18);
    if (crit || m.finisher) fx.bubble(hp, col, 1.4, 0.25);
    this.dmgText(hp.clone().add(V(0, 0.5, 0)), dmg, crit ? 'crit' : '');
    this.combo++; this.comboT = 3;
    pl.energy = Math.min(100, pl.energy + (m.ult ? 0 : m.skill ? 2 : 5));
  }
  if (hits) {
    this.addHitstop(m.stop * (hits > 1 ? 1.2 : 1));
    this.camRig.shake(m.shake);
    this.camRig.push(this.camera.getWorldDirection(V()).multiplyScalar(-0.15 * m.shake));
    sfx.hit(m.finisher || m.ult ? 1.4 : 1);
    this.vfx.ca = Math.max(this.vfx.ca, m.shake * 0.8);
    this.updateCombo(true);
  }
  if (m.slam) {
    const p = center.clone().setY(0.1);
    fx.ring(p, BLUE, m.radius + 0.6, 0.45, 0.07);
    fx.dustRing(p, 22, 8, 0.55);
    fx.sparks(p.clone().setY(0.3), V(0, 1, 0), WHITE, 30, 10);
    this.camRig.shake(0.35); sfx.heavy();
  }
  if (m.ult) {
    const p = center.clone().setY(0.1);
    fx.ring(p, BLUE, m.radius + 1.5, 0.8, 0.05);
    fx.ring(p, WHITE, m.radius * 0.6, 0.5, 0.12);
    fx.pillar(p, BLUE, 1.5, 18, 0.9);
    fx.dustRing(p, 40, 12, 0.8);
    fx.burst(p.clone().setY(1), BLUE, 90, 14, 0.14, 1.1);
    fx.sparks(p.clone().setY(0.4), V(0, 1, 0), WHITE, 60, 16);
    this.camRig.shake(1); this.camRig.kick(-8);
    this.addHitstop(0.18);
    this.vfx.rad = 1.2; this.vfx.flash = 0.12; this.vfx.ca = 1.2;
    sfx.boom();
  }
};

game.enemyStrike = function (e, a) {
  const p = this.player;
  const rel = p.pos.clone().sub(e.pos).setY(0);
  const dist = rel.length();
  if (a.aoe) {
    const c = e.pos.clone().setY(0.1);
    this.fx.ring(c, new THREE.Color(1, 0.5, 0.2), a.aoe + 0.5, 0.5, 0.07);
    this.fx.dustRing(c, 20, 7, 0.5);
    this.camRig.shake(0.3); sfx.heavy();
  }
  const inRangeAt = (pos, slack) => {
    const r = pos.clone().sub(e.pos).setY(0); const d = r.length();
    const ang = Math.acos(THREE.MathUtils.clamp(r.normalize().dot(e.forward), -1, 1)) * 180 / Math.PI;
    return a.aoe ? d <= a.aoe + 0.4 + slack : (d <= a.range + 0.45 + slack && ang <= a.arc / 2 + 10 + slack * 20);
  };
  if (p.state === 'dead') return;
  // perfect dodge: judged from where the player stood when the dodge began
  if (p.state === 'dodge' && p.stateT < 0.4 && p.dodgeFrom && inRangeAt(p.dodgeFrom, 0.8)) return this.perfectDodge(e);
  if (!inRangeAt(p.pos, 0)) return;
  if (p.hurt(Math.round(a.dmg * (0.9 + Math.random() * 0.2) * (e.elite ? 1.3 : 1)), e.pos)) {
    this.camRig.shake(0.45);
    this.addHitstop(0.07);
    this.vfx.hurt = 1;
    const hp = p.pos.clone().add(V(0, 1.3, 0));
    this.fx.sparks(hp, rel.normalize(), new THREE.Color(1, 0.35, 0.3), 14, 9);
    this.fx.flare(hp, new THREE.Color(1, 0.3, 0.25), 1.8, 0.15);
    this.dmgText(hp.add(V(0, 0.6, 0)), Math.round(a.dmg), 'hurt');
    sfx.hurt(); sfx.hit(0.8);
    this.combo = 0; this.updateCombo();
  }
};

game.perfectDodge = function (e) {
  if (this.slowmo > 0.5) return;
  this.slowmo = 2.4;
  this.player.iframe = Math.max(this.player.iframe, 0.6);
  this.player.energy = Math.min(100, this.player.energy + 22);
  const p = this.player.pos.clone().add(V(0, 1.2, 0));
  this.fx.bubble(p, BLUE, 3.5, 0.5);
  this.fx.burst(p, BLUE, 40, 6, 0.08, 0.8);
  this.vfx.ca = 1; this.vfx.rad = 0.5;
  this.camRig.kick(5);
  this.dmgText(p.clone().add(V(0, 1.2, 0)), '완벽 회피', 'word');
  sfx.perfect();
};

game.onDodgeStart = function () { this.camRig.kick(2.5); };

game.ultCinematic = function () {
  this.ultSlow = 0.75;
  this.camRig.kick(9);
  this.vfx.rad = 0.4;
  const p = this.player.pos.clone().add(V(0, 1.2, 0));
  this.fx.burst(p, BLUE, 50, 4, 0.1, 0.7);
  this.dmgText(p.clone().add(V(0, 1.3, 0)), '월광낙하', 'word');
};

game.onEnemyDeath = function (e) {
  this.kills++;
  this.player.energy = Math.min(100, this.player.energy + (e.elite ? 40 : 8));
  const p = e.pos.clone().add(V(0, 1.2, 0));
  this.fx.burst(p, new THREE.Color(0.6, 0.75, 1), e.elite ? 80 : 30, 5, 0.1, 0.9);
  if (e.elite) { this.slowmo = 1.2; this.camRig.kick(6); }
};

game.onPlayerDeath = function () {
  this.camRig.shake(0.6);
  setTimeout(() => { $('overT').textContent = '쓰러졌다'; $('over').hidden = false; if (document.exitPointerLock) document.exitPointerLock(); }, 1800);
};

// ------------------------------------------------------------------ UI helpers
const labels = $('labels');
const texts = [];
game.dmgText = function (pos, val, cls = '') {
  const el = document.createElement('div');
  el.className = 'dmg ' + cls;
  el.textContent = val;
  labels.appendChild(el);
  texts.push({ el, pos: pos.clone().add(V((Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6)), t: 0 });
};
game.updateCombo = function (pop) {
  const el = $('comboN');
  el.textContent = this.combo;
  $('combo').classList.toggle('on', this.combo > 1);
  if (pop) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
};
let bannerTO;
function banner(t, ms = 2200) {
  const b = $('banner'); b.textContent = t; b.classList.add('on');
  clearTimeout(bannerTO); bannerTO = setTimeout(() => b.classList.remove('on'), ms);
}
const toScreen = (p) => {
  const v = p.clone().project(camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, vis: v.z < 1 };
};

// ------------------------------------------------------------------ waves
const WAVES = [
  { n: 3, elite: 0 },
  { n: 5, elite: 0 },
  { n: 3, elite: 1 },
];
function spawnWave() {
  game.wave++;
  const w = WAVES[game.wave - 1] || { n: 4 + game.wave, elite: game.wave % 2 };
  banner(w.elite ? `제 ${game.wave} 전투 · 해골 장군` : `제 ${game.wave} 전투`);
  $('wave').textContent = `제 ${game.wave} 전투`;
  sfx.wave();
  const base = Math.random() * Math.PI * 2;
  let k = 0;
  const total = w.n + w.elite;
  for (let i = 0; i < total; i++) {
    const elite = i < w.elite;
    const a = base + (i / total) * Math.PI * 2;
    const r = elite ? 8 : 7 + Math.random() * 4;
    const pos = V(Math.cos(a) * r, 0, Math.sin(a) * r);
    game.queue.push({ at: game.time + 0.6 + (k++) * 0.35, pos, elite });
  }
}

// ------------------------------------------------------------------ boot
let world;
async function boot() {
  game.fx = new FX(scene);
  game.input = new Input(canvas);
  game.camRig = new CameraRig(camera);
  let assets;
  try { assets = await loadAll(); }
  catch (err) { $('loadTxt').textContent = '에셋을 불러오지 못했어요: ' + err.message; return; }
  world = buildWorld(scene, assets);
  setEnemyAssets(assets.skeleton, assets.blade);
  const extra = assets.skeleton.animations.filter(c => c.name === '1H_Melee_Attack_Jump_Chop').map(c => c.clone());
  game.player = new Player(game, assets.hero, extra);
  scene.add(game.player.root);
  game.player.root.position.set(0, 0, 4);
  game.player.yaw = Math.PI;
  game.camRig.yaw = 0;
  game.camRig.focus.copy(game.player.pos).add(V(0, 1.55, 0));
  // warm up shaders so the first swing doesn't hitch
  renderer.compile(scene, camera);
  $('loadTxt').textContent = '준비 완료';
  $('start').disabled = false;
  requestAnimationFrame(loop);
}

function start() {
  initAudio();
  $('title').hidden = true;
  $('hud').hidden = false;
  if (game.input.isTouch) $('touch').hidden = false;
  game.input.wantLock = !game.input.isTouch;
  if (game.input.wantLock) game.input.requestLock();
  game.running = true;
  game.waveT = 1.2;
}
$('start').addEventListener('click', start);
$('retry').addEventListener('click', () => {
  for (const e of game.enemies) scene.remove(e.root);
  game.enemies = []; game.queue = []; game.tokens.clear();
  const p = game.player;
  p.hp = p.hpMax; p.energy = 0; p.cdE = 0; p.pos.set(0, 0, 4); p.vel.set(0, 0, 0); p.toMove(0.1);
  game.wave = 0; game.waveT = 1; game.combo = 0; game.updateCombo();
  $('over').hidden = true;
  if (game.input.wantLock) game.input.requestLock();
});

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
let hpLag = 1;
function loop() {
  requestAnimationFrame(loop);
  if (game.paused) return;
  const realDt = Math.min(clock.getDelta(), 1 / 20);
  step(realDt);
  composer.render();
}

function step(realDt) {
  game.realTime = (game.realTime || 0) + realDt;
  const input = game.input;
  input.update(game.realTime);

  // time control: global hit-stop, enemy-only slow motion (perfect dodge)
  let ts = 1;
  if (game.hitstop > 0) { game.hitstop -= realDt; ts = 0.04; }
  if (game.slowmo > 0) game.slowmo -= realDt;
  if (game.ultSlow > 0) game.ultSlow -= realDt;
  const enemyScale = game.slowmo > 0 ? 0.18 : game.ultSlow > 0 ? 0.3 : 1;
  const dt = realDt * ts;
  game.time += dt;

  const p = game.player;
  if (game.running && p) {
    p.update(dt);
    for (const e of game.enemies) e.update(dt * enemyScale);
    for (let i = game.queue.length - 1; i >= 0; i--) {
      const q = game.queue[i];
      if (game.time < q.at) continue;
      game.queue.splice(i, 1);
      const e = new Enemy(game, q.pos, q.elite);
      scene.add(e.root); game.enemies.push(e);
    }
    separate();
    game.enemies = game.enemies.filter(e => { if (e.remove) { scene.remove(e.root); return false; } return true; });
    // waves
    if (!game.enemies.length && !game.queue.length && p.state !== 'dead') {
      if (game.waveT <= 0) game.waveT = game.wave === 0 ? 0.8 : 2.8;
      game.waveT -= realDt;
      if (game.waveT <= 0) { spawnWave(); game.waveT = 0; }
      if (game.wave > 0 && game.waveT > 2.5) banner('전투 승리');
    }
    game.comboT -= realDt;
    if (game.comboT <= 0 && game.combo) { game.combo = 0; game.updateCombo(); }
  } else if (p) {
    p.anim.speed = 0; p.anim.update(realDt);
  }

  // camera
  let focus = null, fd = 11;
  if (p) for (const e of game.enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(p.pos); if (d < fd) { fd = d; focus = e.pos; } }
  if (p) {
    const look = input.consumeLook();
    if (!game.running) { game.camRig.yaw += realDt * 0.12; }
    const sp = p.state === 'move' ? Math.hypot(p.vel.x, p.vel.z) : 0;
    game.camRig.distT = p.move?.ult ? 11.5 : 9.4;
    game.camRig.update(dt, realDt, p.pos.clone().setY(p.lift * 0.6), look, input, sp, p.yaw, focus);
  }

  world?.update(game.time, dt, game.fx);
  game.fx.update(dt, realDt);

  // post fx
  const v = game.vfx;
  v.ca *= Math.exp(-5 * realDt); v.rad *= Math.exp(-4 * realDt); v.hurt *= Math.exp(-3 * realDt); v.flash *= Math.exp(-7 * realDt);
  v.witch += ((game.slowmo > 0 ? 1 : 0) - v.witch) * (1 - Math.exp(-8 * realDt));
  const u = grade.uniforms;
  u.uCA.value = v.ca + v.witch * 0.25; u.uRad.value = v.rad + v.witch * 0.15; u.uHurt.value = v.hurt * 0.6;
  u.uWitch.value = v.witch; u.uFlash.value = v.flash; u.uTime.value = game.realTime % 100;
  if (p) { const s = toScreen(p.pos.clone().add(V(0, 1.2, 0))); u.uCenter.value.set(s.x / innerWidth, 1 - s.y / innerHeight); }
  bloom.strength = 0.75 + v.flash * 2 + v.witch * 0.2;

  if (p && game.running) hud(realDt);
}

function separate() {
  const p = game.player, E = game.enemies.filter(e => e.alive);
  for (let i = 0; i < E.length; i++) {
    const a = E[i];
    for (let j = i + 1; j < E.length; j++) {
      const b = E[j];
      const d = b.pos.clone().sub(a.pos).setY(0); const l = d.length(); const min = a.radius + b.radius;
      if (l < min && l > 1e-4) { d.multiplyScalar((min - l) / l * 0.5); a.pos.sub(d); b.pos.add(d); }
    }
    if (p.state === 'dodge' || a.state === 'spawn') continue;
    const d = a.pos.clone().sub(p.pos).setY(0); const l = d.length(); const min = a.radius + 0.5;
    if (l < min && l > 1e-4) { d.multiplyScalar((min - l) / l); a.pos.addScaledVector(d, 0.75); p.pos.addScaledVector(d, -0.25); }
  }
}

function hud(realDt) {
  const p = game.player;
  camera.updateMatrixWorld();
  const hp = p.hp / p.hpMax;
  hpLag = hp < hpLag ? hpLag - (hpLag - hp) * (1 - Math.exp(-2.2 * realDt)) : hp;
  $('hpFill').style.transform = `scaleX(${hp})`;
  $('hpLag').style.transform = `scaleX(${hpLag})`;
  $('enFill').style.transform = `scaleX(${p.energy / 100})`;
  $('enFill').parentElement.classList.toggle('full', p.energy >= 100);
  const skE = $('skE'), skR = $('skR'), skD = $('skDodge');
  skE.querySelector('s').style.setProperty('--p', `${(p.cdE / p.cdEMax) * 100}%`);
  skE.classList.toggle('ready', p.cdE <= 0);
  skR.querySelector('s').style.setProperty('--p', `${100 - p.energy}%`);
  skR.classList.toggle('ready', p.energy >= 100);
  skD.querySelector('s').style.setProperty('--p', `${Math.min(1, p.dodgeCd / 0.42) * 100}%`);

  // enemy bars
  const alive = game.enemies.filter(e => e.alive && e.state !== 'spawn');
  while (labels.querySelectorAll('.ehp').length < alive.length) {
    const d = document.createElement('div'); d.className = 'ehp'; d.innerHTML = '<b></b>'; labels.appendChild(d);
  }
  const bars = [...labels.querySelectorAll('.ehp')];
  bars.forEach((el, i) => {
    const e = alive[i];
    if (!e) { el.style.display = 'none'; return; }
    const s = toScreen(e.pos.clone().add(V(0, (e.elite ? 4.7 : 3.35) + e.y, 0)));
    el.style.display = s.vis ? '' : 'none';
    el.className = 'ehp' + (e.elite ? ' elite' : '');
    el.style.left = s.x + 'px'; el.style.top = s.y + 'px';
    el.firstChild.style.transform = `scaleX(${Math.max(0, e.hp / e.hpMax)})`;
  });
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i]; t.t += realDt;
    if (t.t > 0.85) { t.el.remove(); texts.splice(i, 1); continue; }
    const s = toScreen(t.pos);
    t.el.style.left = s.x + 'px'; t.el.style.top = s.y + 'px';
  }
}

// deterministic stepping for automated checks
window.__sim = (sec, press) => {
  game.paused = true;
  const n = Math.round(sec * 60);
  for (let i = 0; i < n; i++) { if (press && i === 0) press.split(',').forEach(k => game.input.press(k)); step(1 / 60); }
  composer.render();
  clock.getDelta();
};
boot();
