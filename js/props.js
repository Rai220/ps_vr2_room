// Things you can pick up and throw. Deliberately simple physics: every prop is a
// sphere that collides with the floor, the walls and a few boxes (furniture).
// Props do not collide with each other. Coordinates are local to `group`, which
// must stay at the world origin.
import * as THREE from 'three';

const GRAVITY = 9.8;
const STEP = 1 / 240;
const MAX_THROW = 9; // m/s
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _axis = new THREE.Vector3();
const HAND_HOLD = new THREE.Vector3(0, 0, -0.07);
const MOUSE_HOLD = new THREE.Vector3(0.2, -0.17, -0.55);
const IDENTITY = new THREE.Quaternion();

export class Prop {
  /**
   * @param {THREE.Object3D} root model with its centre at the origin
   * @param {object} o
   * @param {number} o.r      collision radius = half the height when standing upright
   * @param {number} [o.bounce] 0..1
   * @param {number} [o.friction] how fast it stops sliding, 1/s
   * @param {boolean} [o.ball]  rolls instead of settling upright
   * @param {Function} [o.use]  called when the trigger is pressed while holding it
   */
  constructor(root, { r, bounce = 0.3, friction = 5, ball = false, use = null }) {
    this.root = root;
    this.r = r;
    this.bounce = bounce;
    this.friction = friction;
    this.ball = ball;
    this.vel = new THREE.Vector3();
    this.spin = new THREE.Vector3(); // angular velocity, rad/s
    this.state = 'rest'; // 'rest' | 'free' | 'held'
    this.restTime = 0;
    this.home = null; // (layout) => { pos: [x, y, z], yaw }
    this.holder = null;
    this.viaMouse = false;
    this.heldVel = new THREE.Vector3();
    this.prevWorld = new THREE.Vector3();
    this.world = null;

    root.userData.grab = true;
    root.userData.onGrab = (holder, viaMouse) => this.world.grab(this, holder, viaMouse);
    root.userData.onDrop = () => this.world.release(this);
    if (use) root.userData.onUse = use;
  }
}

export class PropWorld {
  constructor() {
    this.group = new THREE.Group();
    this.props = [];
    /** Furniture boxes: { min: Vector3, max: Vector3, on: boolean } */
    this.solids = [];
    this.bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3, maxY: 3 };
  }

  add(prop) {
    prop.world = this;
    this.props.push(prop);
    this.group.add(prop.root);
    return prop;
  }

  solid(x0, y0, z0, x1, y1, z1) {
    const s = { min: new THREE.Vector3(x0, y0, z0), max: new THREE.Vector3(x1, y1, z1), on: true };
    this.solids.push(s);
    return s;
  }

  /** Put everything that is not being held back where it belongs. */
  reset(layout) {
    for (const p of this.props) {
      if (p.state === 'held' || !p.home) continue;
      const h = p.home(layout);
      p.root.position.fromArray(h.pos);
      p.root.rotation.set(0, h.yaw ?? 0, 0);
      p.vel.set(0, 0, 0);
      p.spin.set(0, 0, 0);
      p.state = 'rest';
    }
  }

  grab(prop, holder, viaMouse = false) {
    prop.state = 'held';
    prop.holder = holder;
    prop.viaMouse = viaMouse;
    prop.heldVel.set(0, 0, 0);
    if (!viaMouse && holder) {
      holder.updateMatrixWorld();
      prop.prevWorld.copy(HAND_HOLD).applyMatrix4(holder.matrixWorld);
    } else {
      prop.root.getWorldPosition(prop.prevWorld);
    }
  }

  release(prop) {
    if (prop.state !== 'held') return;
    prop.state = 'free';
    prop.restTime = 0;
    if (prop.viaMouse && prop.holder) {
      // no hand motion to inherit from: a gentle toss where the camera looks
      prop.vel.set(0, 0, 0);
      prop.holder.getWorldDirection(_n);
      prop.vel.addScaledVector(_n, 2.6);
      prop.vel.y += 1.4;
    } else {
      prop.vel.copy(prop.heldVel);
    }
    prop.vel.clampLength(0, MAX_THROW);
    const speed = prop.vel.length();
    prop.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(Math.min(speed, 4) * 2.5);
    prop.holder = null;
  }

  update(dt) {
    for (const p of this.props) {
      if (p.state === 'held') this._held(p, dt);
      else if (p.state === 'free') {
        let left = Math.min(dt, 0.05);
        while (left > 1e-5 && p.state === 'free') {
          const h = Math.min(STEP, left);
          this._step(p, h);
          left -= h;
        }
      }
    }
  }

  _held(p, dt) {
    // slide into the hand, then follow it; track the hand's velocity, not the pull-in lerp
    const k = Math.min(1, dt * 14);
    p.root.position.lerp(p.viaMouse ? MOUSE_HOLD : HAND_HOLD, k);
    if (!p.ball) p.root.quaternion.slerp(IDENTITY, Math.min(1, dt * 8));
    if (!p.viaMouse && p.holder) {
      _p.copy(HAND_HOLD).applyMatrix4(p.holder.matrixWorld);
      if (dt > 0) {
        _n.subVectors(_p, p.prevWorld).divideScalar(dt);
        p.heldVel.lerp(_n, 0.35);
      }
      p.prevWorld.copy(_p);
    }
  }

  _hit(p, n) {
    const vn = p.vel.dot(n);
    if (vn < 0) {
      const e = -vn < 0.7 ? 0 : p.bounce;
      p.vel.addScaledVector(n, -(1 + e) * vn);
    }
    return n.y > 0.7;
  }

  _step(p, h) {
    const pos = p.root.position;
    const r = p.r;
    const b = this.bounds;
    let grounded = false;

    p.vel.y -= GRAVITY * h;
    pos.addScaledVector(p.vel, h);

    // room shell
    if (pos.y < r) {
      pos.y = r;
      grounded = this._hit(p, _n.set(0, 1, 0)) || grounded;
    }
    if (pos.y > b.maxY - r) {
      pos.y = b.maxY - r;
      this._hit(p, _n.set(0, -1, 0));
    }
    if (pos.x < b.minX + r) {
      pos.x = b.minX + r;
      this._hit(p, _n.set(1, 0, 0));
    } else if (pos.x > b.maxX - r) {
      pos.x = b.maxX - r;
      this._hit(p, _n.set(-1, 0, 0));
    }
    if (pos.z < b.minZ + r) {
      pos.z = b.minZ + r;
      this._hit(p, _n.set(0, 0, 1));
    } else if (pos.z > b.maxZ - r) {
      pos.z = b.maxZ - r;
      this._hit(p, _n.set(0, 0, -1));
    }

    // furniture
    for (const s of this.solids) {
      if (!s.on) continue;
      const cx = Math.min(Math.max(pos.x, s.min.x), s.max.x);
      const cy = Math.min(Math.max(pos.y, s.min.y), s.max.y);
      const cz = Math.min(Math.max(pos.z, s.min.z), s.max.z);
      const dx = pos.x - cx;
      const dy = pos.y - cy;
      const dz = pos.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      let pen;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        _n.set(dx / d, dy / d, dz / d);
        pen = r - d;
      } else {
        // centre is inside the box: leave through the nearest face
        const faces = [
          [pos.x - s.min.x, -1, 0, 0],
          [s.max.x - pos.x, 1, 0, 0],
          [pos.y - s.min.y, 0, -1, 0],
          [s.max.y - pos.y, 0, 1, 0],
          [pos.z - s.min.z, 0, 0, -1],
          [s.max.z - pos.z, 0, 0, 1],
        ];
        let best = faces[0];
        for (const f of faces) if (f[0] < best[0]) best = f;
        _n.set(best[1], best[2], best[3]);
        pen = best[0] + r;
      }
      pos.addScaledVector(_n, pen);
      grounded = this._hit(p, _n) || grounded;
    }

    // rotation
    if (grounded) {
      const f = Math.max(0, 1 - p.friction * h);
      p.vel.x *= f;
      p.vel.z *= f;
      if (p.ball) {
        p.spin.set(p.vel.z / r, 0, -p.vel.x / r); // rolling without slipping
      } else {
        p.spin.multiplyScalar(Math.max(0, 1 - 14 * h));
        // stand back up, keeping the direction it faces
        _e.setFromQuaternion(p.root.quaternion, 'YXZ');
        _q.setFromEuler(_e.set(0, _e.y, 0, 'YXZ'));
        p.root.quaternion.slerp(_q, Math.min(1, 12 * h));
      }
    } else if (!p.ball) {
      p.spin.multiplyScalar(Math.max(0, 1 - 0.8 * h));
    }
    const w = p.spin.length();
    if (w > 1e-4) {
      _q.setFromAxisAngle(_axis.copy(p.spin).divideScalar(w), w * h);
      p.root.quaternion.premultiply(_q);
    }

    // come to rest
    if (grounded && p.vel.lengthSq() < 0.0036) {
      p.restTime += h;
      if (p.restTime > 0.5) {
        p.state = 'rest';
        p.vel.set(0, 0, 0);
        p.spin.set(0, 0, 0);
      }
    } else {
      p.restTime = 0;
    }
  }
}
