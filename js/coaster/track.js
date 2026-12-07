import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);
const GRAVITY = 9.81;
const { clamp, smoothstep } = THREE.MathUtils;

export class CoasterTrack {
  constructor() {
    const knots = [];
    const marks = {};
    const point = (x, y, z, name) => {
      if (name) marks[name] = knots.length;
      knots.push(new THREE.Vector3(x, y, z));
    };
    point(0, 5, 62, 'station');
    point(0, 5, 48);
    point(0, 5.3, 37, 'lift');
    point(0, 8.5, 26);
    point(0, 20, 5);
    point(0, 36, -24);
    point(0, 42, -37);
    point(0, 44.5, -46);
    point(0, 44.9, -51, 'summit');
    point(0, 42.6, -57, 'release');
    point(0, 34, -63, 'drop');
    point(0, 22, -69);
    point(0, 13.2, -75);
    point(0, 7.1, -83);
    point(0, 4.3, -93);
    // Integrate a varying radius over one turn. The bottom is wider than
    // the crown; the lateral offset separates the entry and exit tracks.
    const radius = 15,
      variation = 8.2,
      loopSteps = 48;
    for (let i = 0; i <= loopSteps; i++) {
      const u = i / loopSteps,
        a = u * Math.PI * 2;
      const sn = Math.sin(a);
      point(
        9 * u * u * (3 - 2 * u),
        3.8 + radius * (1 - Math.cos(a)) + 0.5 * variation * sn * sn,
        -104 - radius * sn - variation * (a / 2 + Math.sin(2 * a) / 4),
        i === 0 ? 'loopIn' : i === loopSteps / 2 ? 'inverted' : i === loopSteps ? 'loopOut' : null,
      );
    }
    point(9, 4, -144);
    point(13, 6.5, -159);
    point(23, 10, -170);
    point(37, 13, -176, 'seaTurn');
    point(51, 12.5, -174);
    point(63, 10, -166);
    point(70, 8.5, -151);
    point(70, 9, -133);
    point(65, 14, -116);
    point(58, 21, -101);
    point(53, 23.2, -89, 'hill');
    point(50, 21, -77);
    point(45, 13, -63);
    point(41, 6, -50);
    point(38, 3.7, -39, 'galleryIn');
    point(35.5, 3.6, -26);
    point(34, 4.3, -14, 'galleryOut');
    point(35.5, 8.4, 1);
    point(43, 14.8, 16);
    point(55, 17.5, 26, 'lastTurn');
    point(69, 15, 33);
    point(78, 11.5, 44);
    point(79, 9, 57, 'brakes');
    point(71, 7, 70);
    point(54, 5.5, 79);
    point(36, 5, 83);
    point(22, 5, 84);
    point(11, 5, 81);
    point(3.8, 5, 74);

    const path = new THREE.CatmullRomCurve3(knots, true, 'centripetal');
    const stepsPerKnot = 40;
    path.arcLengthDivisions = knots.length * stepsPerKnot;
    const lengths = path.getLengths();
    this.length = lengths.at(-1);
    this.marks = Object.fromEntries(
      Object.entries(marks).map(([name, i]) => [name, lengths[i * stepsPerKnot]]),
    );
    this.photos = [
      this.marks.release - 15,
      this.marks.loopOut + 14,
      this.marks.hill - 4,
      this.marks.galleryOut + 9,
      this.marks.brakes + 19,
    ];
    this.count = Math.ceil(this.length / 0.38);
    this.step = this.length / this.count;
    this.points = [];
    this.rotations = [];
    const banking = new Float32Array(this.count);
    const forward = new THREE.Vector3(),
      right = new THREE.Vector3(),
      up = new THREE.Vector3();
    const before = new THREE.Vector3(),
      after = new THREE.Vector3(),
      curve = new THREE.Vector3();
    const back = new THREE.Vector3(),
      basis = new THREE.Matrix4();
    const tangent = (s, out) =>
      path.getTangentAt(THREE.MathUtils.euclideanModulo(s, this.length) / this.length, out);
    for (let i = 0; i < this.count; i++) {
      const s = i * this.step;
      const pos = path.getPointAt(i / this.count);
      tangent(s, forward);
      if (s >= this.marks.loopIn && s <= this.marks.loopOut) {
        // The axle stays transverse throughout the inversion, including both vertical tangents.
        right.copy(RIGHT).addScaledVector(forward, -forward.x).normalize();
      } else {
        right.crossVectors(forward, UP).normalize();
        up.crossVectors(right, forward);
        curve.subVectors(tangent(s + 3, after), tangent(s - 3, before)).multiplyScalar(1 / 6);
        const freeSpeed2 = Math.max(25, 2 * GRAVITY * (43 - pos.y));
        const v2 =
          s < this.marks.release
            ? 25
            : THREE.MathUtils.lerp(
                freeSpeed2,
                25,
                smoothstep(s, this.marks.brakes - 8, this.marks.brakes + 42),
              );
        const bank = Math.atan2(v2 * curve.dot(right), Math.max(4, GRAVITY * up.y + v2 * curve.dot(up)));
        banking[i] = clamp(bank, -1.08, 1.08);
      }
      up.crossVectors(right, forward).normalize();
      basis.makeBasis(right, up, back.copy(forward).negate());
      this.points.push(pos);
      this.rotations.push(new THREE.Quaternion().setFromRotationMatrix(basis));
    }
    // Roll the track into a turn over several car lengths to avoid sudden lateral jolts.
    const span = Math.ceil(10 / this.step),
      roll = new THREE.Quaternion();
    for (let i = 0; i < this.count; i++) {
      let angle = 0,
        sum = 0;
      for (let j = -span; j <= span; j++) {
        const weight = 1 + Math.cos((Math.PI * j) / span);
        angle += weight * banking[(i + j + this.count) % this.count];
        sum += weight;
      }
      this.rotations[i].multiply(roll.setFromAxisAngle(FORWARD, angle / sum));
    }
  }

  sample(distance, position, rotation) {
    const f = THREE.MathUtils.euclideanModulo(distance, this.length) / this.step;
    const i = Math.min(Math.floor(f), this.count - 1),
      j = (i + 1) % this.count;
    position.lerpVectors(this.points[i], this.points[j], f - i);
    rotation.slerpQuaternions(this.rotations[i], this.rotations[j], f - i);
  }
}

export class CoasterMotion {
  constructor(track) {
    this.track = track;
    this.position = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.forward = new THREE.Vector3();
    this.reset();
  }

  reset() {
    this.distance = 0;
    this.speed = 0;
    this.track.sample(0, this.position, this.rotation);
  }

  advance(dt) {
    const { marks, length } = this.track;
    // Bound the integration step even if the browser skips a frame.
    while (dt > 0 && this.distance < length) {
      const h = Math.min(dt, 1 / 90);
      dt -= h;
      const s = this.distance,
        v = this.speed;
      let acceleration;
      if (s < marks.release) {
        const chainSpeed = 4.6 - 1.9 * smoothstep(s, marks.release - 12, marks.release);
        acceleration = clamp((chainSpeed - v) * 2, -1.4, 1.3);
      } else if (s >= marks.brakes) {
        const target = Math.min(4.2, Math.sqrt(1.8 * (length - s)));
        acceleration = clamp((target - v) * 2, -3.8, 1.3);
      } else {
        this.forward.copy(FORWARD).applyQuaternion(this.rotation);
        acceleration = -GRAVITY * this.forward.y - 0.055 - 0.00036 * v * v;
      }
      this.speed = Math.max(0, v + h * acceleration);
      this.distance = Math.min(length, s + 0.5 * (v + this.speed) * h);
      this.track.sample(this.distance, this.position, this.rotation);
    }
    if (this.distance >= length) this.speed = 0;
  }
}
