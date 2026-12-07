import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y = V(0, 1, 0);
const identity = new THREE.Quaternion();
const box = new THREE.BoxGeometry(1, 1, 1);
const pipe = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const paint = (color, metalness = 0.25) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.56 });
const steel = paint(0x758e90),
  dark = paint(0x263f47),
  rust = paint(0xbc5134);
const bright = paint(0xbac8c8, 0.48),
  concrete = paint(0xaeaa97, 0),
  yellow = paint(0xf4a743);
const lamp = new THREE.MeshBasicMaterial({ color: 0xffca78 });
const board = paint(0x896952, 0);

// Members of the same section/material share a draw call, including in stereo.
export class Members {
  constructor(parent) {
    this.parent = parent;
    this.groups = new Map();
  }
  put(geometry, material, pos, scale, rotation = identity) {
    const key = geometry.uuid + material.uuid;
    if (!this.groups.has(key)) this.groups.set(key, { geometry, material, matrices: [] });
    this.groups.get(key).matrices.push(new THREE.Matrix4().compose(pos, rotation, scale));
  }
  box(pos, x, y, z, mat, rot = identity) {
    this.put(box, mat, pos, V(x, y, z), rot);
  }
  beam(a, b, width, mat, round = true) {
    const axis = b.clone().sub(a),
      length = axis.length();
    if (length < 1e-5) return;
    const rot = new THREE.Quaternion().setFromUnitVectors(Y, axis.divideScalar(length));
    this.put(round ? pipe : box, mat, a.clone().lerp(b, 0.5), V(width, length, width), rot);
  }
  finish() {
    for (const { geometry, material, matrices } of this.groups.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      this.parent.add(mesh);
    }
    this.groups.clear();
  }
}

function at(track, s) {
  const p = V(),
    q = new THREE.Quaternion();
  track.sample(s, p, q);
  return { p, q, local: (x, y, z = 0) => V(x, y, z).applyQuaternion(q).add(p) };
}

function rail(track, offset, height, radius, material) {
  const sides = 8,
    rings = Math.ceil(track.length / 0.65);
  const pos = [],
    normals = [],
    indices = [];
  for (let i = 0; i < rings; i++) {
    const f = at(track, (track.length * i) / rings);
    for (let j = 0; j < sides; j++) {
      const a = (2 * Math.PI * j) / sides,
        x = Math.cos(a),
        y = Math.sin(a);
      pos.push(...f.local(offset + radius * x, height + radius * y).toArray());
      normals.push(...V(x, y, 0).applyQuaternion(f.q).toArray());
      const next = (i + 1) % rings,
        k = (j + 1) % sides;
      indices.push(
        i * sides + j,
        next * sides + j,
        i * sides + k,
        i * sides + k,
        next * sides + j,
        next * sides + k,
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(indices);
  return new THREE.Mesh(g, material);
}

function foot(m, p) {
  m.box(V(p.x, -0.46, p.z), 1.55, 2.7, 1.55, concrete);
  m.box(V(p.x, 0.94, p.z), 1.02, 0.15, 1.02, dark);
  return V(p.x, 1, p.z);
}

export function buildStructure(scene, track) {
  const m = new Members(scene);
  const { marks } = track;
  scene.add(
    rail(track, -0.82, 0, 0.105, bright),
    rail(track, 0.82, 0, 0.105, bright),
    rail(track, 0, -0.68, 0.24, rust),
  );

  const count = Math.ceil(track.length / 1.25),
    step = track.length / count;
  for (let i = 0; i < count; i++) {
    const s = i * step,
      f = at(track, s);
    m.box(f.local(0, -0.12), 1.83, 0.13, 0.16, rust, f.q);
    for (const sign of [-1, 1]) {
      m.beam(f.local(sign * 0.77, -0.16), f.local(0, -0.63, step * 0.42), 0.093, rust);
    }
    if (s > marks.lift - 4 && s < marks.release + 2) {
      // Chain guide, inspection stairs and a handrail all follow the pitch of the track.
      m.box(f.local(-1.46, -0.13), 0.84, 0.12, step + 0.04, dark, f.q);
      m.box(f.local(0, -0.02), 0.21, 0.12, step + 0.02, dark, f.q);
      for (const z of [-0.44, -0.03, 0.38]) {
        m.box(f.local(-1.46, -0.04, z), 0.83, 0.04, 0.075, steel, f.q);
        m.box(f.local(0, 0.07, z), 0.15, 0.06, 0.17, bright, f.q);
      }
      if (i % 2 === 0) {
        const n = at(track, s + 2 * step);
        m.beam(f.local(-1.86, -0.1), f.local(-1.86, 1.03), 0.067, yellow);
        for (const h of [0.48, 1.03]) m.beam(f.local(-1.86, h), n.local(-1.86, h), 0.054, yellow);
      }
    }
    if (s > marks.brakes && s < marks.brakes + 46) {
      for (const x of [-0.4, 0.4]) m.box(f.local(x, 0.1), 0.1, 0.23, step * 0.72, dark, f.q);
    }
  }

  for (let s = 0; s < track.length; s += 8.8) {
    if (s > marks.loopIn - 1 && s < marks.loopOut + 1) continue;
    const f = at(track, s);
    const head = f.local(0, -0.86);
    const ground = foot(m, head);
    m.beam(ground, head, 0.54, steel);
    if (head.y > 11) {
      const toe = f.local(-4.1, 0, 2.5);
      m.beam(foot(m, toe), head.clone().lerp(ground, 0.12), 0.36, dark);
      m.beam(ground.clone().lerp(head, 0.35), V(toe.x, 1, toe.z).lerp(head, 0.55), 0.16, steel);
    }
  }

  // Keep the rider's swept envelope clear: support the crown from outside both lanes.
  const crown = at(track, marks.inverted);
  const joint = crown.local(0, -0.91);
  for (const sign of [-1, 1]) {
    const top = V(joint.x + sign * 11.5, joint.y + 0.6, joint.z);
    m.beam(joint, top, 0.51, rust);
    const a = foot(m, V(top.x + sign * 2.5, 0, top.z - 8));
    const b = foot(m, V(top.x + sign * 2.5, 0, top.z + 8));
    m.beam(a, top, 0.6, steel);
    m.beam(b, top, 0.6, steel);
    m.beam(a.clone().lerp(top, 0.36), b.clone().lerp(top, 0.54), 0.25, dark);
    m.beam(b.clone().lerp(top, 0.36), a.clone().lerp(top, 0.54), 0.25, dark);
    m.beam(top.clone().lerp(b, 0.19), joint.clone().lerp(top, 0.24), 0.27, steel);
  }

  // Low, open-sided wave gallery: the frames give an immediate sense of speed.
  for (let s = marks.galleryIn; s < marks.galleryOut; s += 3.2) {
    const f = at(track, s),
      n = at(track, s + 3.2);
    for (const x of [-2.65, 2.65]) {
      m.beam(f.local(x, -0.8), f.local(x, 3.65), 0.24, dark, false);
      m.beam(f.local(x, 3.57), n.local(x, 3.57), 0.18, steel, false);
      m.beam(f.local(x, -0.35), n.local(x, 3.32), 0.14, steel);
      m.box(f.local(x, 2.42), 0.33, 0.13, 0.18, lamp, f.q);
    }
    m.box(f.local(0, 3.66), 5.65, 0.26, 0.3, dark, f.q);
    const mid = at(track, s + 1.6);
    m.box(mid.local(0, 3.92), 5.78, 0.16, 3.24, steel, mid.q);
  }

  // Timber boarding platform alongside the station.
  for (let i = 0; i < 53; i++) {
    const z = 39.5 + i * 0.45;
    m.box(V(-3.38, 5.17, z), 4.1, 0.2, 0.43, board);
    m.box(V(-1.5, 5.28, z), 0.13, 0.025, 0.43, yellow);
    if (i % 8 === 0) {
      m.beam(V(-5.3, -1.3, z), V(-5.3, 6.35, z), 0.16, dark);
      if (i < 48) m.beam(V(-5.3, 6.32, z), V(-5.3, 6.32, z + 3.6), 0.1, steel);
      m.beam(V(-1.55, -1.3, z), V(-1.55, 5.06, z), 0.28, steel);
    }
  }
  m.finish();
  return track.photos.map((s) => {
    const f = at(track, s);
    const group = new THREE.Group();
    group.position.copy(f.p);
    group.quaternion.copy(f.q);
    scene.add(group);
    const glow = new THREE.MeshStandardMaterial({
      color: 0xffb740,
      emissive: 0xff851a,
      emissiveIntensity: 0.65,
      metalness: 0.25,
      roughness: 0.45,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.13, 8, 36, Math.PI), glow);
    ring.position.y = 1.08;
    group.add(ring);
    for (const x of [-2.55, 2.55]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.1, 8), dark);
      leg.position.set(x, 0.03, 0);
      group.add(leg);
    }
    return glow;
  });
}
