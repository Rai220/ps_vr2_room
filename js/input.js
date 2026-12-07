// Pointer input: the mouse in desktop preview, laser rays from the controllers in VR.
// Both drive the same Panel pointer API. Also: grabbing things (grip in VR, mouse
// press on the desktop), the walking stick and gamepad shortcuts.
import * as THREE from 'three';

const RAY_LENGTH = 6;
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _ndc = new THREE.Vector2();

function isShown(obj) {
  for (let o = obj; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function grabRoot(obj) {
  for (let o = obj; o; o = o.parent) if (o.userData.grab) return o;
  return null;
}

export class Input {
  /** `rig` is the group that carries the camera and the controllers around the room. */
  constructor({ renderer, camera, scene, rig, canvas }) {
    this.renderer = renderer;
    this.camera = camera;
    this.scene = scene;
    this.rig = rig;
    this.canvas = canvas;

    this.roomInput = true;
    this.targets = []; // objects the rays can hit
    this.onIdleTrigger = null; // trigger pressed while pointing at nothing
    this.onButton = null; // ('a' | 'b') face button pressed
    this.onStick = null; // ('left' | 'right' | 'up' | 'down') right thumbstick flick / hold
    /** Left thumbstick this frame: x = strafe right, y = forward. */
    this.move = { x: 0, y: 0 };
    /** Things that can also be taken by simply reaching for them (no need to aim). */
    this.reachable = [];

    this.raycaster = new THREE.Raycaster();
    this.raycaster.layers.enableAll();
    this.raycaster.far = 40;

    this.primary = 0;
    this.controllers = [0, 1].map((i) => this._makeController(i));

    // desktop look
    this.yaw = 0;
    this.pitch = -0.15;
    this._look = null;
    this._mousePanel = null;
    this._mouseHeld = null;
    this._hoverPanel = null;
    this._bindMouse();
    this.applyLook();
  }

  get presenting() {
    return this.renderer.xr.isPresenting;
  }

  applyLook() {
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  // ---------- VR controllers ----------

  _makeController(index) {
    const xr = this.renderer.xr;
    const c = xr.getController(index);
    const grip = xr.getControllerGrip(index);

    const rayGeo = new THREE.CylinderGeometry(0.0022, 0.0009, 1, 6, 1, true);
    rayGeo.rotateX(-Math.PI / 2);
    rayGeo.translate(0, 0, -0.5);
    const ray = new THREE.Mesh(
      rayGeo,
      new THREE.MeshBasicMaterial({ color: 0x8dbbff, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }),
    );
    ray.scale.z = RAY_LENGTH;
    c.add(ray);

    const handle = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.017, 0.085, 4, 12),
      new THREE.MeshBasicMaterial({ color: 0x2a3350, toneMapped: false }),
    );
    handle.rotation.x = -Math.PI / 2.6;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.045, 0.006, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x6ea8ff, toneMapped: false }),
    );
    ring.rotation.x = Math.PI / 2 - Math.PI / 2.6;
    ring.position.set(0, 0.02, -0.03);
    grip.add(handle, ring);

    const cursor = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false }),
    );
    cursor.renderOrder = 100;
    cursor.visible = false;

    this.rig.add(c, grip);
    this.scene.add(cursor);

    const s = { index, c, grip, ray, cursor, source: null, hand: 'none', hit: null, pressPanel: null, grabbed: null, buttons: [], stickDir: null, stickAt: 0 };

    c.addEventListener('connected', (e) => {
      if (e.data.targetRayMode !== 'tracked-pointer') return;
      s.source = e.data;
      s.hand = e.data.handedness;
      if (s.hand === 'right') this.primary = index;
    });
    c.addEventListener('disconnected', () => {
      this._cancel(s);
      this._drop(s);
      s.source = null;
      s.cursor.visible = false;
    });
    c.addEventListener('selectstart', () => this._press(s));
    // 'select' counts as a user gesture, so clicks are delivered from it;
    // 'selectend' only cleans up if the gesture was cancelled.
    c.addEventListener('select', () => this._release(s));
    c.addEventListener('selectend', () => this._cancel(s));
    c.addEventListener('squeezestart', () => this._grab(s));
    c.addEventListener('squeezeend', () => this._drop(s));
    return s;
  }

  _aim(s) {
    _m.identity().extractRotation(s.c.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(s.c.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(_m);
    s.hit = this._cast();
    return s.hit;
  }

  _cast() {
    if (!this.roomInput) return null;
    const hits = this.raycaster.intersectObjects(this.targets, true);
    for (const h of hits) if (isShown(h.object)) return h;
    return null;
  }

  static _panelPoint(hit) {
    const panel = hit?.object.userData.panel;
    if (!panel || !hit.uv) return null;
    return { panel, x: hit.uv.x * panel.w, y: (1 - hit.uv.y) * panel.h };
  }

  _press(s) {
    if (!s.source) return;
    if (s.grabbed) {
      s.grabbed.userData.onUse?.(); // e.g. the TV remote
      return;
    }
    this.primary = s.index;
    const p = Input._panelPoint(this._aim(s));
    if (p) {
      p.panel.pointerMove(p.x, p.y);
      p.panel.pointerDown(p.x, p.y);
      s.pressPanel = p.panel;
    } else {
      this.onIdleTrigger?.();
    }
  }

  _release(s) {
    const panel = s.pressPanel;
    if (!panel) return;
    s.pressPanel = null;
    const p = Input._panelPoint(this._aim(s));
    if (p && p.panel === panel) panel.pointerUp(p.x, p.y);
    else panel.pointerUp(null, null);
  }

  _cancel(s) {
    if (s.pressPanel) {
      s.pressPanel.pointerUp(null, null);
      s.pressPanel = null;
    }
  }

  /** The closest reachable thing within arm's reach of a controller, if any. */
  _near(s) {
    _a.setFromMatrixPosition(s.c.matrixWorld);
    let best = null;
    let bestD = 0.2;
    for (const o of this.reachable) {
      if (!isShown(o) || this.controllers.some((k) => k.grabbed === o) || o === this._mouseHeld) continue;
      const d = o.getWorldPosition(_b).distanceTo(_a);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  clearMouse() {
    if (this._mousePanel) {
      this._mousePanel.pointerUp(null, null);
      this._mousePanel = null;
    }
    if (this._mouseHeld) {
      this._putBack(this._mouseHeld);
      this._mouseHeld = null;
    }
    this._hoverPanel?.pointerLeave();
    this._hoverPanel = null;
    this._look = null;
    this.canvas.classList.remove('dragging', 'pointing');
  }

  suspendRoomInput() {
    this.roomInput = false;
    for (const s of this.controllers) {
      this._cancel(s);
      this._drop(s);
    }
    this.clearMouse();
  }

  _take(root, holder, viaMouse) {
    root.userData.home ??= root.parent;
    holder.attach(root);
    root.userData.onGrab?.(holder, viaMouse);
  }

  _putBack(root) {
    (root.userData.home ?? this.scene).attach(root);
    root.userData.onDrop?.();
  }

  _grab(s) {
    if (!this.roomInput || !s.source || s.grabbed) return;
    let root = this._near(s) ?? grabRoot(this._aim(s)?.object);
    // one thing cannot be in two hands
    if (!root || this.controllers.some((k) => k.grabbed === root)) return;
    this._take(root, s.c, false);
    s.grabbed = root;
  }

  _drop(s) {
    if (!s.grabbed) return;
    this._putBack(s.grabbed);
    s.grabbed = null;
  }

  _pollGamepad(s, now) {
    const gp = s.source?.gamepad;
    if (!gp) return;
    // xr-standard mapping: 0 trigger, 1 grip, 3 stick click, 4 lower face button, 5 upper face button
    const names = { 4: 'a', 5: 'b' };
    for (const i of [4, 5]) {
      const down = !!gp.buttons[i]?.pressed;
      if (down && !s.buttons[i]) this.onButton?.(names[i]);
      s.buttons[i] = down;
    }
    const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0;
    const ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;
    if (s.hand === 'left') {
      // the left stick walks
      const dead = 0.18;
      this.move.x = Math.abs(ax) > dead ? ax : 0;
      this.move.y = Math.abs(ay) > dead ? -ay : 0;
      return;
    }
    let dir = null;
    if (Math.abs(ax) > 0.7 && Math.abs(ax) >= Math.abs(ay)) dir = ax > 0 ? 'right' : 'left';
    else if (Math.abs(ay) > 0.7) dir = ay > 0 ? 'down' : 'up';
    if (dir) {
      const repeat = dir === s.stickDir && now - s.stickAt > 320;
      if (dir !== s.stickDir || repeat) {
        s.stickDir = dir;
        s.stickAt = now;
        this.onStick?.(dir);
      }
    } else if (Math.abs(ax) < 0.3 && Math.abs(ay) < 0.3) {
      s.stickDir = null;
    }
  }

  /** Call once per frame. */
  update(now) {
    this.move.x = this.move.y = 0;
    if (!this.presenting) {
      for (const s of this.controllers) s.cursor.visible = false;
      return;
    }
    let hover = null;
    for (const s of this.controllers) {
      if (!s.source) continue;
      const hit = s.grabbed ? null : this._aim(s);
      const isPrimary = s.index === this.primary;
      s.ray.scale.z = hit ? hit.distance : RAY_LENGTH;
      s.ray.material.opacity = isPrimary ? 0.8 : 0.25;
      s.ray.visible = this.roomInput && !s.grabbed;
      s.cursor.visible = !!hit && isPrimary;
      if (s.cursor.visible) {
        s.cursor.position.copy(hit.point);
        s.cursor.scale.setScalar(hit.distance * 0.007);
      }
      if (isPrimary || s.pressPanel) {
        const p = Input._panelPoint(hit);
        if (s.pressPanel) {
          // keep feeding the pressed panel so sliders follow the ray
          if (p && p.panel === s.pressPanel) p.panel.pointerMove(p.x, p.y);
        } else if (p) {
          p.panel.pointerMove(p.x, p.y);
          hover = p.panel;
        }
      }
      this._pollGamepad(s, now);
    }
    if (this._hoverPanel && this._hoverPanel !== hover) this._hoverPanel.pointerLeave();
    this._hoverPanel = hover;
  }

  // ---------- mouse (desktop preview) ----------

  _mouseHit(e) {
    const r = this.canvas.getBoundingClientRect();
    _ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(_ndc, this.camera);
    this._mouseCast = this._cast();
    return Input._panelPoint(this._mouseCast);
  }

  _bindMouse() {
    const el = this.canvas;

    el.addEventListener('pointerdown', (e) => {
      if (this.presenting || e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      const p = this._mouseHit(e);
      if (p) {
        p.panel.pointerMove(p.x, p.y);
        p.panel.pointerDown(p.x, p.y);
        this._mousePanel = p.panel;
      } else {
        this._look = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch };
        el.classList.add('dragging');
        // pressing on a thing picks it up; it is carried while the button is held
        const root = grabRoot(this._mouseCast?.object);
        if (root?.userData.onGrab) {
          this._take(root, this.camera, true);
          this._mouseHeld = root;
        } else {
          this.onIdleTrigger?.();
        }
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (this.presenting) return;
      if (this._look) {
        const k = (this.camera.fov / 70) * 0.0026;
        this.yaw = this._look.yaw + (e.clientX - this._look.x) * k;
        this.pitch = THREE.MathUtils.clamp(this._look.pitch + (e.clientY - this._look.y) * k, -1.45, 1.45);
        this.applyLook();
        return;
      }
      const p = this._mouseHit(e);
      if (this._mousePanel) {
        if (p && p.panel === this._mousePanel) p.panel.pointerMove(p.x, p.y);
        return;
      }
      const over = p ? p.panel.pointerMove(p.x, p.y) : false;
      if (this._hoverPanel && this._hoverPanel !== p?.panel) this._hoverPanel.pointerLeave();
      this._hoverPanel = p?.panel ?? null;
      el.classList.toggle('pointing', over);
    });

    const end = (e) => {
      if (this._mousePanel) {
        const panel = this._mousePanel;
        this._mousePanel = null;
        const p = e.type === 'pointerup' ? this._mouseHit(e) : null;
        if (p && p.panel === panel) panel.pointerUp(p.x, p.y);
        else panel.pointerUp(null, null);
      }
      if (this._mouseHeld) {
        this._putBack(this._mouseHeld);
        this._mouseHeld = null;
      }
      this._look = null;
      el.classList.remove('dragging');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);

    el.addEventListener('pointerleave', () => {
      if (this._mousePanel) return;
      this._hoverPanel?.pointerLeave();
      this._hoverPanel = null;
      el.classList.remove('pointing');
    });

    el.addEventListener(
      'wheel',
      (e) => {
        if (this.presenting) return;
        e.preventDefault();
        this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + e.deltaY * 0.03, 25, 95);
        this.camera.updateProjectionMatrix();
      },
      { passive: false },
    );
  }
}
