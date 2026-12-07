// Surroundings: a living room, a starry void, a dark cinema hall, or pure black
// (best contrast on OLED). Everything stays cheap — the headset wants 90–120 fps
// at ~2000×2040 per eye.
import * as THREE from 'three';
import { LivingRoom } from './room.js';

function buildSpace() {
  const g = new THREE.Group();

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = smoothstep(-0.25, 0.75, d.y);
          vec3 col = mix(vec3(0.050, 0.060, 0.130), vec3(0.008, 0.010, 0.024), h);
          // two soft nebula lobes near the horizon
          float a = max(dot(d, normalize(vec3(-0.6, 0.12, -0.8))), 0.0);
          float b = max(dot(d, normalize(vec3(0.85, 0.2, 0.35))), 0.0);
          col += vec3(0.09, 0.05, 0.20) * pow(a, 5.0);
          col += vec3(0.03, 0.09, 0.16) * pow(b, 6.0);
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  sky.renderOrder = -10;
  g.add(sky);

  const N = 2600;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    v.randomDirection().multiplyScalar(260);
    pos.set([v.x, Math.abs(v.y) * 0.9 - 20, v.z], i * 3);
    const b = 0.25 + Math.pow(Math.random(), 3) * 0.75;
    const warm = Math.random();
    col.set([b * (0.85 + warm * 0.15), b * 0.9, b * (1.0 - warm * 0.2)], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, depthWrite: false, toneMapped: false }),
  );
  stars.renderOrder = -9;
  stars.frustumCulled = false;
  g.add(stars);
  g.userData.stars = stars;

  const floor = new THREE.Mesh(
    // Many small triangles rather than a fan of huge ones: long triangles that pass
    // under the viewer and through the near plane interpolate badly on some drivers.
    new THREE.RingGeometry(0.001, 40, 96, 40),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() {
          vP = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        void main() {
          // Distance to the nearest grid line, in metres. The line gets wider with
          // distance instead of using screen-space derivatives, which are not
          // reliable in every XR render path.
          vec2 g = abs(fract(vP - 0.5) - 0.5);
          float r = length(vP);
          float w = 0.006 + r * 0.0035;
          float line = 1.0 - smoothstep(w, w * 2.2, min(g.x, g.y));
          float fade = exp(-r * 0.16);
          vec3 col = mix(vec3(0.03, 0.04, 0.08), vec3(0.32, 0.50, 0.95), line);
          gl_FragColor = vec4(col, (0.55 * line + 0.35) * fade);
        }`,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.renderOrder = -8;
  g.add(floor);
  return g;
}

function buildCinema() {
  const g = new THREE.Group();
  const W = 15, H = 6.5, D = 20;
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(W, H, D, 15, 6, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vP;
        varying vec3 vN;
        void main() {
          vP = position;
          vN = normal;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        varying vec3 vN;
        void main() {
          float y = (vP.y + ${(H / 2).toFixed(2)}) / ${H.toFixed(2)};   // 0 floor .. 1 ceiling
          vec3 col;
          if (vN.y > 0.5) {                       // ceiling (normals point outwards)
            col = vec3(0.012, 0.013, 0.020);
          } else if (vN.y < -0.5) {               // floor: carpet with aisle lights
            col = vec3(0.060, 0.022, 0.030);
            float aisle = abs(abs(vP.x) - 2.6);
            col += vec3(1.0, 0.62, 0.28) * 0.55 * exp(-aisle * 5.0);
            col *= 0.55 + 0.45 * exp(-abs(vP.z) * 0.08);
          } else {                                // walls: slatted acoustic panels
            float along = abs(vN.x) > 0.5 ? vP.z : vP.x;
            float slat = smoothstep(0.42, 0.5, abs(fract(along * 0.8) - 0.5));
            col = mix(vec3(0.050, 0.054, 0.086), vec3(0.020, 0.022, 0.036), slat);
            col *= 0.35 + 0.65 * (1.0 - y);
            col += vec3(0.30, 0.19, 0.09) * exp(-y * 9.0) * 0.35;   // warm wash near the floor
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  room.position.set(0, H / 2, -2);
  g.add(room);
  return g;
}

export const ENVIRONMENTS = [
  { value: 'room', label: 'Гостиная' },
  { value: 'space', label: 'Космос' },
  { value: 'cinema', label: 'Кинозал' },
  { value: 'void', label: 'Темнота' },
];

export class Environment {
  constructor() {
    this.group = new THREE.Group();
    this.living = new LivingRoom();
    this.sets = { room: this.living.group, space: buildSpace(), cinema: buildCinema(), void: new THREE.Group() };
    for (const s of Object.values(this.sets)) {
      s.visible = false;
      this.group.add(s);
    }
    this.current = 'room';
    this.hidden = false;
    this._apply();
  }

  set(name) {
    if (!this.sets[name]) return;
    this.current = name;
    this._apply();
  }

  /** Hide the surroundings while a 180°/360° picture is shown. */
  setHidden(hidden) {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this._apply();
  }

  _apply() {
    for (const [name, s] of Object.entries(this.sets)) s.visible = !this.hidden && name === this.current;
  }

  /** True while the living room (with its lights and things) is what the user sees. */
  get inRoom() {
    return this.current === 'room' && !this.hidden;
  }

  /** How far the user may walk: { minX, maxX, minZ, maxZ } around the sofa. */
  bounds() {
    if (this.current === 'room') return this.living.walk;
    if (this.current === 'cinema') return { minX: -7, maxX: 7, minZ: -11.5, maxZ: 7.5 };
    return { minX: -25, maxX: 25, minZ: -25, maxZ: 25 };
  }

  update(t, dt) {
    const stars = this.sets.space.userData.stars;
    if (stars.parent.visible) stars.rotation.y = t * 0.000004;
    if (this.inRoom) this.living.update(dt);
  }
}
