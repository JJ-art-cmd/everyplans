import * as THREE from 'three';

const rand = (a, b) => a + Math.random() * (b - a);
const tmpV = new THREE.Vector3();

// ---------------------------------------------------------------- particles
// One instanced draw call. Each particle is a camera-facing quad that is
// stretched along its screen-space velocity, so fast sparks read as streaks
// and slow embers read as soft dots.
class Particles {
  constructor(scene, max, blending) {
    this.max = max;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aVel = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.aDat = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    for (const a of [this.aPos, this.aVel, this.aCol, this.aDat]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iVel', this.aVel);
    g.setAttribute('iCol', this.aCol); g.setAttribute('iDat', this.aDat);
    g.instanceCount = 0;
    const additive = blending === THREE.AdditiveBlending;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending,
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iCol; attribute vec2 iDat;
        varying vec2 vUv; varying vec4 vCol;
        void main(){
          vec4 mv = modelViewMatrix * vec4(iPos,1.0);
          vec3 vv = (modelViewMatrix * vec4(iVel,0.0)).xyz;
          float sp = length(vv.xy);
          vec2 ax = sp > 1e-4 ? vv.xy / sp : vec2(1.0,0.0);
          vec2 ay = vec2(-ax.y, ax.x);
          float len = iDat.x * (1.0 + sp * iDat.y);
          mv.xy += ax * position.x * len + ay * position.y * iDat.x;
          gl_Position = projectionMatrix * mv;
          vUv = position.xy; vCol = iCol;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec4 vCol;
        void main(){
          float d = length(vUv);
          float a = smoothstep(1.0, 0.0, d);
          a *= a;
          ${additive
            ? 'gl_FragColor = vec4(vCol.rgb * vCol.a * a, 1.0);'
            : 'gl_FragColor = vec4(vCol.rgb, vCol.a * a);'}
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);
    this.p = [];
  }
  emit(o) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({
      pos: o.pos.clone(), vel: o.vel ? o.vel.clone() : new THREE.Vector3(),
      col: o.color || new THREE.Color(1, 1, 1), life: 0, max: o.life || 0.5,
      s0: o.size ?? 0.1, s1: o.sizeEnd ?? 0, drag: o.drag ?? 2, grav: o.grav ?? 0,
      st: o.stretch ?? 0, a: o.alpha ?? 1, floor: o.floor ?? true,
    });
  }
  update(dt) {
    const P = this.p;
    let n = 0;
    for (let i = 0; i < P.length; i++) {
      const q = P[i];
      q.life += dt;
      if (q.life >= q.max) continue;
      q.vel.multiplyScalar(Math.exp(-q.drag * dt));
      q.vel.y -= q.grav * dt;
      q.pos.addScaledVector(q.vel, dt);
      if (q.floor && q.pos.y < 0.02) { q.pos.y = 0.02; q.vel.y *= -0.3; q.vel.x *= 0.6; q.vel.z *= 0.6; }
      const k = q.life / q.max;
      P[n++] = q;
      const j = n - 1;
      this.aPos.array.set([q.pos.x, q.pos.y, q.pos.z], j * 3);
      this.aVel.array.set([q.vel.x, q.vel.y, q.vel.z], j * 3);
      const fade = (1 - k) * Math.min(1, q.life * 30);
      this.aCol.array.set([q.col.r, q.col.g, q.col.b, q.a * fade], j * 4);
      this.aDat.array.set([q.s0 + (q.s1 - q.s0) * k, q.st], j * 2);
    }
    P.length = n;
    const g = this.mesh.geometry;
    g.instanceCount = n;
    for (const a of [this.aPos, this.aVel, this.aCol, this.aDat]) { a.needsUpdate = true; a.addUpdateRange?.(0, n * a.itemSize); }
  }
}

// ---------------------------------------------------------------- weapon trail
// Ribbon between blade base and tip, sampled each frame and smoothed with
// Catmull-Rom so fast swings still give a clean arc.
export class Trail {
  constructor(scene, color = new THREE.Color(0.55, 0.7, 1), life = 0.16) {
    this.life = life; this.samples = []; this.on = false;
    this.SEG = 96;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.SEG * 2 * 3);
    this.uv = new Float32Array(this.SEG * 2 * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < this.SEG - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.color = color.clone();
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uCol: { value: this.color }, uInt: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: /* glsl */`
        uniform vec3 uCol; uniform float uInt; varying vec2 vUv;
        void main(){
          float age = vUv.x;            // 0 = newest
          float across = vUv.y;         // 0 = base, 1 = tip
          float edge = smoothstep(0.0, 0.85, across) * smoothstep(1.0, 0.93, across);
          float fade = pow(1.0 - age, 1.6);
          float core = smoothstep(0.75, 0.97, across) * pow(1.0 - age, 3.0);
          vec3 c = uCol * edge * fade * 1.3 + vec3(1.0) * core * 1.6;
          gl_FragColor = vec4(c * uInt, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11;
    scene.add(this.mesh);
  }
  push(base, tip, t) {
    if (!this.on) return;
    this.samples.unshift({ b: base.clone(), t: tip.clone(), time: t });
    if (this.samples.length > 40) this.samples.pop();
  }
  update(t) {
    const S = this.samples;
    while (S.length && t - S[S.length - 1].time > this.life) S.pop();
    const g = this.mesh.geometry;
    if (S.length < 3) { g.setDrawRange(0, 0); return; }
    // catmull-rom subdivide
    const pts = [];
    const sub = Math.max(1, Math.floor((this.SEG - 1) / (S.length - 1)));
    for (let i = 0; i < S.length - 1; i++) {
      const p0 = S[Math.max(0, i - 1)], p1 = S[i], p2 = S[i + 1], p3 = S[Math.min(S.length - 1, i + 2)];
      for (let s = 0; s < sub; s++) {
        const u = s / sub;
        pts.push({ b: cr(p0.b, p1.b, p2.b, p3.b, u), t: cr(p0.t, p1.t, p2.t, p3.t, u), time: p1.time + (p2.time - p1.time) * u });
        if (pts.length >= this.SEG - 1) break;
      }
      if (pts.length >= this.SEG - 1) break;
    }
    pts.push(S[S.length - 1]);
    const n = Math.min(pts.length, this.SEG);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const age = Math.min(1, (t - p.time) / this.life);
      this.pos.set([p.b.x, p.b.y, p.b.z, p.t.x, p.t.y, p.t.z], i * 6);
      this.uv.set([age, 0, age, 1], i * 4);
    }
    g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true;
    g.setDrawRange(0, (n - 1) * 6);
  }
}
function cr(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return new THREE.Vector3(
    0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3));
}

// ---------------------------------------------------------------- one-shot shader meshes
const quad = new THREE.PlaneGeometry(1, 1);
const BILL_VS = /* glsl */`
  uniform float uRot; uniform vec2 uScale; varying vec2 vUv;
  void main(){
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(0.,0.,0.,1.);
    vec2 p = position.xy * uScale;
    float c = cos(uRot), s = sin(uRot);
    mv.xy += vec2(c*p.x - s*p.y, s*p.x + c*p.y);
    gl_Position = projectionMatrix * mv;
  }`;
const FLARE_FS = /* glsl */`
  uniform vec3 uCol; uniform float uK; varying vec2 vUv;
  void main(){
    vec2 p = vUv*2.0-1.0;
    float d = length(p);
    float glow = exp(-d*d*9.0) * 1.4;
    float sx = exp(-abs(p.y)*38.0) * exp(-abs(p.x)*2.2);
    float sy = exp(-abs(p.x)*38.0) * exp(-abs(p.y)*2.6);
    float a = (glow + (sx + sy*0.6)*1.4) * (1.0-uK);
    vec3 c = mix(uCol, vec3(1.0), clamp(glow*0.8 + sx*0.5, 0.0, 1.0));
    gl_FragColor = vec4(c * a, 1.0);
  }`;
const SLASH_FS = /* glsl */`
  uniform vec3 uCol; uniform float uK; varying vec2 vUv;
  void main(){
    vec2 p = vUv*2.0-1.0;
    float w = (1.0 - p.x*p.x);                // thick in middle
    float line = exp(-abs(p.y) / max(0.02, 0.14*w*(1.0-uK)));
    float cut = smoothstep(-1.0, -1.0 + uK*2.2, p.x) ; // wipe-out from one side
    float a = line * w * (1.0 - cut*0.0) * (1.0-uK*uK);
    vec3 c = mix(uCol, vec3(1.0), smoothstep(0.4, 1.0, line));
    gl_FragColor = vec4(c * a * 1.8, 1.0);
  }`;
const RING_FS = /* glsl */`
  uniform vec3 uCol; uniform float uK; uniform float uW; varying vec2 vUv;
  void main(){
    vec2 p = vUv*2.0-1.0;
    float d = length(p);
    float r = 0.15 + 0.82*(1.0 - pow(1.0-uK, 3.0));
    float w = uW * (1.0 - uK*0.6);
    float ring = exp(-pow((d - r)/w, 2.0));
    float inner = smoothstep(r, 0.0, d) * 0.18 * (1.0-uK);
    float a = (ring + inner) * (1.0 - uK) * step(d, 1.0);
    vec3 c = mix(uCol, vec3(1.0), ring*0.5);
    gl_FragColor = vec4(c * a * 1.6, 1.0);
  }`;
const PILLAR_FS = /* glsl */`
  uniform vec3 uCol; uniform float uK; uniform float uT; varying vec2 vUv;
  void main(){
    float h = vUv.y;
    float band = 0.6 + 0.4*sin(vUv.x*6.2831*3.0 + uT*8.0 - h*12.0);
    float a = pow(1.0-h, 1.5) * band * (1.0 - uK) * smoothstep(0.0, 0.08, uK+0.02);
    vec3 c = mix(uCol, vec3(1.0), pow(1.0-h, 4.0));
    gl_FragColor = vec4(c * a * 0.55, 1.0);
  }`;
const SWIRL_FS = /* glsl */`
  uniform vec3 uCol; uniform float uK; uniform float uT; varying vec2 vUv;
  void main(){
    vec2 p = vUv*2.0-1.0;
    float d = length(p);
    float ang = atan(p.y, p.x);
    float arms = pow(0.5+0.5*sin(ang*3.0 - d*7.0 + uT*16.0), 5.0);
    float ring = smoothstep(0.35, 0.85, d) * smoothstep(1.0, 0.85, d);
    float a = arms * ring * (1.0 - uK) * smoothstep(0.0, 0.1, uK + 0.01);
    gl_FragColor = vec4(mix(uCol, vec3(1.0), arms*0.4) * a * 1.5, 1.0);
  }`;

function makeMat(fs, vs, extra = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uCol: { value: new THREE.Color() }, uK: { value: 0 }, uT: { value: 0 }, uRot: { value: 0 }, uScale: { value: new THREE.Vector2(1, 1) }, uW: { value: 0.08 }, ...extra },
    vertexShader: vs || `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: fs,
  });
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.add = new Particles(scene, 3000, THREE.AdditiveBlending);
    this.dust = new Particles(scene, 800, THREE.NormalBlending);
    this.items = [];
    this.time = 0;
    this.pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true).translate(0, 0.5, 0);
  }
  _spawn(mesh, life, update) {
    this.scene.add(mesh);
    this.items.push({ mesh, life, t: 0, update });
    return mesh;
  }
  flare(pos, color, size = 1.4, life = 0.18, rot = Math.random() * Math.PI) {
    const m = new THREE.Mesh(quad, makeMat(FLARE_FS, BILL_VS));
    m.material.uniforms.uCol.value.copy(color);
    m.material.uniforms.uRot.value = rot;
    m.position.copy(pos); m.frustumCulled = false; m.renderOrder = 12;
    this._spawn(m, life, (k) => {
      const s = size * (0.6 + 0.6 * Math.sqrt(k));
      m.material.uniforms.uScale.value.set(s, s); m.material.uniforms.uK.value = k;
    });
  }
  slash(pos, color, len = 3.2, rot = Math.random() * Math.PI, life = 0.2) {
    const m = new THREE.Mesh(quad, makeMat(SLASH_FS, BILL_VS));
    m.material.uniforms.uCol.value.copy(color);
    m.material.uniforms.uRot.value = rot;
    m.position.copy(pos); m.frustumCulled = false; m.renderOrder = 12;
    this._spawn(m, life, (k) => {
      m.material.uniforms.uScale.value.set(len * (0.7 + 0.5 * k), len * 0.12);
      m.material.uniforms.uK.value = k;
    });
  }
  ring(pos, color, radius = 3, life = 0.5, width = 0.08, vertical = false) {
    const m = new THREE.Mesh(quad, makeMat(RING_FS));
    m.material.uniforms.uCol.value.copy(color);
    m.material.uniforms.uW.value = width;
    m.position.copy(pos);
    if (!vertical) m.rotation.x = -Math.PI / 2;
    m.scale.setScalar(radius * 2);
    m.renderOrder = 12;
    this._spawn(m, life, (k) => { m.material.uniforms.uK.value = k; });
  }
  bubble(pos, color, radius = 2, life = 0.3) { // camera facing shock ring
    const m = new THREE.Mesh(quad, makeMat(RING_FS, BILL_VS));
    m.material.uniforms.uCol.value.copy(color);
    m.material.uniforms.uW.value = 0.05;
    m.material.uniforms.uScale.value.set(radius * 2, radius * 2);
    m.position.copy(pos); m.frustumCulled = false; m.renderOrder = 12;
    this._spawn(m, life, (k) => { m.material.uniforms.uK.value = k; });
  }
  pillar(pos, color, radius = 1.6, height = 14, life = 0.9) {
    const m = new THREE.Mesh(this.pillarGeo, makeMat(PILLAR_FS));
    m.material.uniforms.uCol.value.copy(color);
    m.position.copy(pos); m.renderOrder = 12;
    this._spawn(m, life, (k, t) => {
      const r = radius * (0.4 + 1.2 * Math.pow(k, 0.4));
      m.scale.set(r, height * (0.6 + 0.4 * Math.min(1, k * 4)), r);
      m.material.uniforms.uK.value = k; m.material.uniforms.uT.value = t;
    });
  }
  swirl(follow, color, radius = 3.2, life = 1.4) {
    const m = new THREE.Mesh(quad, makeMat(SWIRL_FS));
    m.material.uniforms.uCol.value.copy(color);
    m.rotation.x = -Math.PI / 2; m.renderOrder = 12;
    m.scale.setScalar(radius * 2);
    this._spawn(m, life, (k, t) => {
      m.position.set(follow.x, 0.6, follow.z);
      m.material.uniforms.uK.value = Math.max(0, (k - 0.75) * 4);
      m.material.uniforms.uT.value = t;
    });
    return m;
  }
  // --- particle presets
  sparks(pos, dir, color, n = 18, speed = 12) {
    for (let i = 0; i < n; i++) {
      tmpV.set(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize().multiplyScalar(0.7).add(dir).normalize();
      this.add.emit({ pos, vel: tmpV.clone().multiplyScalar(speed * rand(0.35, 1.2)), color, life: rand(0.15, 0.45), size: rand(0.025, 0.05), sizeEnd: 0.0, drag: 3.5, grav: 14, stretch: 0.06 });
    }
  }
  burst(pos, color, n = 30, speed = 6, size = 0.12, life = 0.6) {
    for (let i = 0; i < n; i++) {
      tmpV.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.2, 1));
      this.add.emit({ pos, vel: tmpV.clone(), color, life: rand(life * 0.5, life), size: size * rand(0.5, 1.2), sizeEnd: 0, drag: 4, grav: -1, stretch: 0.02 });
    }
  }
  dustRing(pos, n = 26, speed = 7, size = 0.6) {
    const c = new THREE.Color(0.32, 0.31, 0.36);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.1, 0.1);
      const v = new THREE.Vector3(Math.cos(a), rand(0.05, 0.4), Math.sin(a)).multiplyScalar(speed * rand(0.5, 1));
      this.dust.emit({ pos: tmpV.set(pos.x + Math.cos(a) * 0.4, 0.15, pos.z + Math.sin(a) * 0.4), vel: v, color: c, life: rand(0.6, 1.1), size: size * rand(0.6, 1), sizeEnd: size * 2.2, drag: 3.2, grav: 0, alpha: 0.35 });
    }
  }
  puff(pos, n = 6, size = 0.35) {
    const c = new THREE.Color(0.35, 0.34, 0.4);
    for (let i = 0; i < n; i++) {
      this.dust.emit({ pos: tmpV.copy(pos).add(new THREE.Vector3(rand(-0.3, 0.3), 0.1, rand(-0.3, 0.3))), vel: new THREE.Vector3(rand(-1, 1), rand(0.3, 1.2), rand(-1, 1)), color: c, life: rand(0.4, 0.8), size, sizeEnd: size * 2.5, drag: 3, alpha: 0.28 });
    }
  }
  update(dt, realDt) {
    this.time += dt;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = Math.min(1, it.t / it.life);
      it.update(k, it.t);
      if (k >= 1) { this.scene.remove(it.mesh); it.mesh.material.dispose(); this.items.splice(i, 1); }
    }
    this.add.update(dt); this.dust.update(dt);
  }
}
