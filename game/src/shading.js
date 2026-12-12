import * as THREE from 'three';

// Adds a fresnel rim light and a hit-flash term to a standard material.
export function addRim(mat, rimColor, strength = 1) {
  const m = mat.clone();
  m.userData.rim = { value: new THREE.Color(rimColor).multiplyScalar(strength) };
  m.userData.flash = { value: new THREE.Color(0, 0, 0) };
  m.userData.dissolve = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = m.userData.rim;
    sh.uniforms.uFlash = m.userData.flash;
    sh.uniforms.uDissolve = m.userData.dissolve;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uRim; uniform vec3 uFlash; uniform float uDissolve; varying vec3 vWPos;
        float hash3(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float vnoise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float dn = vnoise(vWPos*4.0);
        if (uDissolve > 0.0 && dn < uDissolve) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += uRim * rimF + uFlash;
        if (uDissolve > 0.0) totalEmissiveRadiance += vec3(0.4,0.6,1.0) * 6.0 * smoothstep(uDissolve + 0.08, uDissolve, dn);`);
  };
  return m;
}

export function applyRim(root, color, strength) {
  const mats = [];
  root.traverse(o => {
    if (o.isMesh) {
      o.material = addRim(o.material, color, strength);
      o.castShadow = true;
      mats.push(o.material);
    }
  });
  return mats;
}
