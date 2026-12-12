// Keyboard + mouse + touch input, with press buffering for combat.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Map(); // action -> time pressed (buffered)
    this.look = { x: 0, y: 0 };
    this.move = { x: 0, y: 0 };
    this.touchMove = null;
    this.locked = false;
    this.mouseDrag = false;
    this.lastLookT = -10;
    this.now = 0;
    this.canvas = canvas;

    const map = { Space: 'dodge', KeyE: 'skill', KeyR: 'ult', KeyJ: 'light', KeyK: 'heavy', KeyL: 'dodge' };
    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (map[e.code]) { this.press(map[e.code]); e.preventDefault(); }
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('mousedown', e => {
      if (e.button === 0) this.press('light');
      if (e.button === 2) this.press('heavy');
      if (e.button === 1) { this.mouseDrag = true; e.preventDefault(); }
      if (!this.locked && this.wantLock) this.requestLock();
    });
    addEventListener('mouseup', e => { if (e.button === 1) this.mouseDrag = false; });
    addEventListener('mousemove', e => {
      if (this.locked || this.mouseDrag) {
        this.look.x += e.movementX; this.look.y += e.movementY; this.lastLookT = this.now;
      }
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });

    this._touch();
  }
  requestLock() {
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && p.catch) p.catch(() => {});
    } catch { /* sandbox may refuse; camera falls back to auto follow + middle drag */ }
  }
  press(a) { this.pressed.set(a, this.now); }
  // consume a buffered press if it happened within `buf` seconds
  take(a, buf = 0.3) {
    const t = this.pressed.get(a);
    if (t !== undefined && this.now - t <= buf) { this.pressed.delete(a); return true; }
    return false;
  }
  peek(a, buf = 0.3) { const t = this.pressed.get(a); return t !== undefined && this.now - t <= buf; }
  update(now) {
    this.now = now;
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (this.touchMove) { x = this.touchMove.x; y = this.touchMove.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    this.move.x = x; this.move.y = y;
    this.sprint = k.has('ShiftLeft') || k.has('ShiftRight') || (this.touchMove && Math.hypot(x, y) > 0.95);
    if (k.has('KeyQ')) { this.look.x -= 9; this.lastLookT = now; }
  }
  consumeLook() { const l = { ...this.look }; this.look.x = 0; this.look.y = 0; return l; }

  _touch() {
    const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
    this.isTouch = isTouch;
    if (!isTouch) return;
    document.body.classList.add('touch');
    const stick = document.getElementById('stick'), knob = stick.querySelector('i');
    let sid = null, cx = 0, cy = 0;
    stick.addEventListener('touchstart', e => {
      const t = e.changedTouches[0]; sid = t.identifier;
      const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      e.preventDefault();
    }, { passive: false });
    addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) {
          let dx = (t.clientX - cx) / 55, dy = (t.clientY - cy) / 55;
          const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
          this.touchMove = { x: dx, y: -dy };
          knob.style.transform = `translate(${dx * 40}px,${dy * 40}px)`;
        } else if (t.identifier === this._lookId) {
          this.look.x += (t.clientX - this._lx) * 1.4; this.look.y += (t.clientY - this._ly) * 1.4;
          this._lx = t.clientX; this._ly = t.clientY; this.lastLookT = this.now;
        }
      }
    }, { passive: false });
    const end = e => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) { sid = null; this.touchMove = null; knob.style.transform = ''; }
        if (t.identifier === this._lookId) this._lookId = null;
      }
    };
    addEventListener('touchend', end); addEventListener('touchcancel', end);
    this.canvas.addEventListener('touchstart', e => {
      const t = e.changedTouches[0];
      this._lookId = t.identifier; this._lx = t.clientX; this._ly = t.clientY;
    });
    document.querySelectorAll('.tb').forEach(b => b.addEventListener('touchstart', e => {
      e.preventDefault(); this.press(b.dataset.k);
    }, { passive: false }));
  }
}
