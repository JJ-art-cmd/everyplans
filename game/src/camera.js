import * as THREE from 'three';

// Third-person orbit camera with spring follow, auto-recentre behind the
// player when the user is not steering it, trauma-based shake and FOV kicks.
export class CameraRig {
  constructor(camera) {
    this.cam = camera;
    this.yaw = Math.PI; this.pitch = 0.46;
    this.dist = 7.2; this.distT = 7.2;
    this.focus = new THREE.Vector3();
    this.focusVel = new THREE.Vector3();
    this.trauma = 0;
    this.fovBase = 55; this.fovKick = 0;
    this.t = 0;
    this.punch = new THREE.Vector3();
    this.lookBias = new THREE.Vector3();
  }
  shake(a) { this.trauma = Math.min(1, this.trauma + a); }
  kick(f) { this.fovKick = f; }
  push(v) { this.punch.add(v); }

  update(dt, realDt, target, look, input, playerSpeed, playerYaw, enemyFocus) {
    this.t += realDt;
    // look input
    this.yaw -= look.x * 0.0032;
    this.pitch += look.y * 0.0026;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -0.25, 1.05);
    // auto recentre behind the runner after a pause in manual look
    const idleLook = input.now - input.lastLookT;
    if (idleLook > 1.2 && playerSpeed > 1.5) {
      const behind = playerYaw + Math.PI;
      let d = behind - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      const strength = input.locked ? 0.6 : 1.6;
      this.yaw += d * (1 - Math.exp(-strength * realDt)) * Math.min(1, playerSpeed / 6);
    }
    // keep nearby fight in frame: blend focus slightly toward enemies
    const want = target.clone().add(new THREE.Vector3(0, 1.9, 0));
    if (enemyFocus) this.lookBias.lerp(enemyFocus.clone().sub(target).multiplyScalar(0.18).setY(0), 1 - Math.exp(-3 * realDt));
    else this.lookBias.multiplyScalar(Math.exp(-3 * realDt));
    want.add(this.lookBias);
    // critically damped spring follow (smooth, no jitter, slight lag)
    const w = 11;
    const x = this.focus.clone().sub(want);
    const acc = x.multiplyScalar(-w * w).sub(this.focusVel.clone().multiplyScalar(2 * w));
    this.focusVel.addScaledVector(acc, realDt);
    this.focus.addScaledVector(this.focusVel, realDt);
    if (this.focus.distanceTo(want) > 8) this.focus.copy(want);

    this.dist += (this.distT - this.dist) * (1 - Math.exp(-4 * realDt));
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const off = new THREE.Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp).multiplyScalar(this.dist);
    const pos = this.focus.clone().add(off);
    if (pos.y < 0.4) pos.y = 0.4;

    // shake
    this.trauma = Math.max(0, this.trauma - realDt * 1.6);
    const s = this.trauma * this.trauma;
    const n = (f, o) => Math.sin(this.t * f + o) * 0.6 + Math.sin(this.t * f * 2.31 + o * 1.7) * 0.4;
    this.punch.multiplyScalar(Math.exp(-14 * realDt));
    this.cam.position.copy(pos).add(this.punch);
    this.cam.lookAt(this.focus);
    this.cam.rotateZ(n(37, 1) * 0.035 * s);
    this.cam.rotateX(n(41, 2) * 0.03 * s);
    this.cam.rotateY(n(43, 3) * 0.03 * s);
    this.cam.position.x += n(51, 4) * 0.18 * s;
    this.cam.position.y += n(47, 5) * 0.18 * s;

    this.fovKick *= Math.exp(-6 * realDt);
    const fov = this.fovBase + this.fovKick + Math.min(6, playerSpeed * 0.55);
    this.cam.fov += (fov - this.cam.fov) * (1 - Math.exp(-8 * realDt));
    this.cam.updateProjectionMatrix();
  }
  forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  right() { return new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }
}
