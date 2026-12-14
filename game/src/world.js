import * as THREE from 'three';

export const ARENA_R = 17;

// Moonlit ruined temple arena: tiled floor, ring of columns with torches,
// banners, starry gradient sky with a large moon, drifting embers.
export function buildWorld(scene, assets) {
  scene.background = null;
  scene.fog = new THREE.FogExp2(0x1d1d3c, 0.03);

  // sky dome
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uMoon: { value: new THREE.Vector3(-0.35, 0.42, -0.84).normalize() }, uT: { value: 0 } },
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: /* glsl */`
        uniform vec3 uMoon; uniform float uT; varying vec3 vD;
        float h(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          float y = vD.y;
          vec3 top = vec3(0.015,0.02,0.07);
          vec3 mid = vec3(0.07,0.08,0.2);
          vec3 hor = vec3(0.2,0.17,0.32);
          vec3 c = mix(hor, mid, smoothstep(-0.05, 0.25, y));
          c = mix(c, top, smoothstep(0.25, 0.9, y));
          // stars
          vec3 q = floor(vD*260.0);
          float s = step(0.997, h(q)) * smoothstep(0.05, 0.4, y);
          c += s * (0.6 + 0.4*sin(uT*2.0 + h(q+3.0)*30.0)) * vec3(0.8,0.85,1.0);
          // moon
          float md = dot(vD, uMoon);
          float disc = smoothstep(0.9985, 0.9991, md);
          float halo = pow(max(md,0.0), 400.0)*0.8 + pow(max(md,0.0), 30.0)*0.18;
          vec3 moonCol = vec3(0.92,0.95,1.0);
          float crater = 0.85 + 0.15*h(floor(vD*900.0));
          c += disc * moonCol * 3.0 * crater + halo * vec3(0.55,0.62,1.0);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
  sky.renderOrder = -1;
  scene.add(sky);

  // lights
  scene.add(new THREE.HemisphereLight(0x8a9cff, 0x1a1420, 0.9));
  const moon = new THREE.DirectionalLight(0xc8d4ff, 2.6);
  moon.position.set(-14, 26, -20);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera; sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 1; sc.far = 80;
  moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.03;
  scene.add(moon);
  const rim = new THREE.DirectionalLight(0xff9a6a, 0.6);
  rim.position.set(18, 8, 16); scene.add(rim);

  // ground: large dark plane + tiled arena
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x14141f, roughness: 0.95 });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(160, 64), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true;
  scene.add(ground);

  const tileA = assets.floor_tile_large.scene, tileB = assets.floor_tile_large_rocks.scene;
  const tiles = new THREE.Group();
  for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) {
    const cx = x * 4, cz = z * 4;
    const d = Math.hypot(cx, cz);
    if (d > ARENA_R + 3.5) continue;
    const useRocks = d > ARENA_R - 1 && Math.random() < 0.55;
    const t = (useRocks ? tileB : tileA).clone();
    t.position.set(cx, -0.05, cz);
    t.rotation.y = (Math.floor(Math.random() * 4)) * Math.PI / 2;
    tiles.add(t);
  }
  tiles.traverse(o => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = false; tint(o, 0.36, 0.38, 0.5); } });
  scene.add(tiles);

  // central rune circle (emissive decal)
  const rune = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: /* glsl */`
      uniform float uT; varying vec2 vUv;
      void main(){
        vec2 p = vUv*2.0-1.0; float d = length(p); float a = atan(p.y,p.x);
        float r1 = exp(-pow((d-0.92)/0.012,2.0));
        float r2 = exp(-pow((d-0.80)/0.008,2.0));
        float r3 = exp(-pow((d-0.45)/0.01,2.0));
        float ticks = step(0.8, fract(a*24.0/6.2831 + uT*0.02)) * step(0.82,d)*step(d,0.9);
        float star = 0.0;
        for(int i=0;i<6;i++){ float th = float(i)*1.0472 + uT*0.05; vec2 n = vec2(cos(th),sin(th)); star += exp(-pow(dot(p,n)/0.006,2.0)) * step(d,0.80) * step(0.45,d);}
        float v = r1 + r2*0.7 + r3*0.6 + ticks*0.5 + star*0.35;
        float pulse = 0.55 + 0.25*sin(uT*1.3);
        gl_FragColor = vec4(vec3(0.35,0.5,1.0) * v * pulse * 0.55, 1.0);
      }`,
  }));
  rune.rotation.x = -Math.PI / 2; rune.position.y = 0.06;
  scene.add(rune);

  // columns + torches + banners around the ring
  const torches = [];
  const N = 14;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.11;
    const r = ARENA_R + 1.2;
    const col = assets.column.scene.clone();
    const broken = i % 5 === 2;
    col.scale.set(2.2, broken ? 2.4 + Math.random() : 4.8, 2.2);
    col.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    col.rotation.y = Math.random() * 6;
    col.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; tint(o, 0.6, 0.62, 0.78); } });
    scene.add(col);
    if (i % 2 === 0 && !broken) {
      const t = assets.torch_lit.scene.clone();
      const tr = r - 0.95;
      t.position.set(Math.cos(a) * tr, 3.4, Math.sin(a) * tr);
      t.scale.setScalar(1.6);
      scene.add(t);
      torches.push(t.position.clone().add(new THREE.Vector3(0, 0.9, 0)));
    }
    if (i % 4 === 1) {
      const b = assets.banner_patternA_white.scene.clone();
      b.scale.setScalar(1.5);
      b.position.set(Math.cos(a) * (r - 0.4), 0.6, Math.sin(a) * (r - 0.4));
      b.lookAt(0, 0.6, 0);
      b.traverse(o => { if (o.isMesh) { o.castShadow = true; tint(o, 0.55, 0.6, 1.0); } });
      scene.add(b);
    }
  }
  // distant broken columns for depth
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 45;
    const col = assets.column.scene.clone();
    col.scale.set(3, 2 + Math.random() * 8, 3);
    col.position.set(Math.cos(a) * r, -0.5, Math.sin(a) * r);
    col.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * 6, (Math.random() - 0.5) * 0.25);
    col.traverse(o => { if (o.isMesh) tint(o, 0.4, 0.42, 0.6); });
    scene.add(col);
  }

  // torch lights (a few real lights, flickering)
  const lights = torches.slice(0, 7).map(p => {
    const l = new THREE.PointLight(0xff8a3c, 14, 13, 1.6);
    l.position.copy(p); scene.add(l); return l;
  });

  return {
    torches, lights, sky, rune, moon,
    update(t, dt, fx) {
      sky.material.uniforms.uT.value = t;
      rune.material.uniforms.uT.value = t;
      lights.forEach((l, i) => { l.intensity = 12 + 3 * Math.sin(t * 13 + i * 3) + 2 * Math.sin(t * 29 + i); });
      // torch flames and embers
      for (let i = 0; i < torches.length; i++) {
        if (Math.random() < dt * 22) {
          const p = torches[i];
          fx.add.emit({ pos: p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, -0.15, (Math.random() - 0.5) * 0.25)), vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.6 + Math.random(), (Math.random() - 0.5) * 0.4), color: new THREE.Color(1.0, 0.45, 0.12), life: 0.5 + Math.random() * 0.3, size: 0.22, sizeEnd: 0.02, drag: 1, floor: false });
        }
      }
      // ambient motes
      if (Math.random() < dt * 14) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * ARENA_R;
        fx.add.emit({ pos: new THREE.Vector3(Math.cos(a) * r, Math.random() * 0.5, Math.sin(a) * r), vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3), color: new THREE.Color(0.45, 0.6, 1.0), life: 4 + Math.random() * 3, size: 0.03, sizeEnd: 0.0, drag: 0.1, floor: false, alpha: 0.9 });
      }
    },
  };
}

function tint(mesh, r, g, b) {
  const m = mesh.material.clone();
  if (m.color) m.color.multiply(new THREE.Color(r, g, b));
  mesh.material = m;
}
