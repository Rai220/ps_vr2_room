import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { Members } from './structure.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (c, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color: c, metalness, roughness: metalness ? 0.47 : 0.79 });
const enamel = mat(0xc95434, 0.34),
  trim = mat(0xe5b369, 0.44),
  rubber = mat(0x202c34);
const upholstery = mat(0x254d59),
  hardware = mat(0x839499, 0.52);
const seatShell = mat(0x28404a, 0.22),
  bead = mat(0x3d6069),
  fastener = mat(0xa4adab, 0.6);
const ellipsoid = new THREE.SphereGeometry(1, 16, 12);
const bolt = new THREE.CylinderGeometry(0.016, 0.016, 0.01, 6);
const boltRotation = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2);

function cushionGrain() {
  const size = 128,
    pixels = new Uint8Array(size * size * 4);
  let seed = 3109;
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = 158 + (seed >>> 27) * 3;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = grain;
    pixels[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
const seat = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
const wheel = new THREE.CylinderGeometry(0.179, 0.179, 0.115, 14);
const axle = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI / 2);

function shell(parent) {
  // An open tub, with a tapered nose, a flared rim and a continuous coachline.
  const sections = [
    [-1.17, 0.58, 0.72],
    [-0.99, 0.76, 0.78],
    [-0.46, 0.87, 0.69],
    [0.42, 0.87, 0.64],
    [1.07, 0.77, 0.76],
  ];
  const verts = [],
    indices = [],
    colors = [];
  const row = (x, y, z, c) => {
    verts.push(x, y, z);
    colors.push(c.r, c.g, c.b);
  };
  const stripes = [
    new THREE.Color(0x513638),
    new THREE.Color(0xb7402b),
    new THREE.Color(0xe5b369),
    new THREE.Color(0xd95331),
  ];
  for (const side of [-1, 1]) {
    const base = verts.length / 3;
    for (const [z, w, h] of sections) {
      row(side * (w - 0.15), 0.21, z, stripes[0]);
      row(side * w, h - 0.13, z, stripes[1]);
      row(side * (w + 0.008), h - 0.075, z, stripes[2]);
      row(side * (w - 0.022), h, z, stripes[3]);
    }
    for (let j = 0; j < sections.length - 1; j++)
      for (let k = 0; k < 3; k++) {
        const a = base + j * 4 + k;
        if (side > 0) indices.push(a, a + 1, a + 4, a + 4, a + 1, a + 5);
        else indices.push(a, a + 4, a + 1, a + 4, a + 5, a + 1);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  parent.add(
    new THREE.Mesh(
      g,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        metalness: 0.22,
        roughness: 0.48,
      }),
    ),
  );
}

function rider(m, x, coat, hair, skin, height) {
  const y = height;
  // Rear view: seated shoulders, neck, ears and a hair cap. Forearms meet the lap bar.
  m.put(ellipsoid, coat, V(x, 0.89 + y, 0.08), V(0.21, 0.3, 0.135));
  m.put(ellipsoid, coat, V(x, 1.015 + y, 0.06), V(0.247, 0.118, 0.136));
  m.put(ellipsoid, skin, V(x, 1.16 + y, 0.05), V(0.068, 0.1, 0.07));
  m.put(ellipsoid, skin, V(x, 1.31 + y, 0.045), V(0.128, 0.158, 0.124));
  m.put(ellipsoid, hair, V(x, 1.355 + y, 0.067), V(0.134, 0.131, 0.127));
  for (const s of [-1, 1]) {
    m.put(ellipsoid, skin, V(x + s * 0.126, 1.295 + y, 0.045), V(0.025, 0.044, 0.033));
    const shoulder = V(x + s * 0.178, 1.024 + y, 0.054),
      elbow = V(x + s * 0.222, 0.78 + y, -0.14),
      hand = V(x + s * 0.141, 0.79, -0.46);
    m.beam(shoulder, elbow, 0.13, coat);
    m.put(ellipsoid, coat, elbow, V(0.07, 0.063, 0.065));
    m.beam(elbow, hand, 0.086, skin);
    m.put(ellipsoid, skin, hand, V(0.058, 0.05, 0.065));
  }
}

export function buildCar(front = false) {
  const car = new THREE.Group(),
    m = new Members(car);
  if (!upholstery.bumpMap) {
    upholstery.bumpMap = cushionGrain();
    upholstery.bumpScale = 0.002;
  }
  shell(car);
  m.put(seat, rubber, V(0, 0.27, 0), V(1.43, 0.21, 2.14));
  m.put(seat, enamel, V(0, 0.51, -1.077), V(1.27, 0.49, 0.21));
  m.put(seat, enamel, V(0, 0.44, 1.0), V(1.48, 0.32, 0.17));
  for (const x of [-0.82, 0.82])
    for (const z of [-0.7, 0.7]) {
      m.put(wheel, rubber, V(x, 0.25, z), V(1, 1, 1), axle);
      m.beam(V(x * 0.82, 0.31, z), V(x, 0.25, z), 0.14, hardware);
    }
  for (const x of front ? [-0.395, 0.395] : [0]) {
    const width = front ? 0.6 : 0.83;
    const tilt = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.105);
    m.put(seat, upholstery, V(x, 0.49, 0.1), V(front ? 0.68 : 0.88, 0.18, 0.68));
    m.put(seat, upholstery, V(x, 0.81, 0.355), V(width, 0.63, 0.15), tilt);
    m.put(seat, seatShell, V(x, 0.79, 0.414), V(width + 0.034, 0.62, 0.13), tilt);
    // Reinforcing ribs, fasteners and the two seat-mounting lugs are visible from the row behind.
    for (const side of [-1, 1]) {
      const lug = x + side * width * 0.29;
      m.put(seat, bead, V(lug, 0.82, 0.478), V(0.036, 0.37, 0.025), tilt);
      m.put(bolt, fastener, V(lug, 0.576, 0.47), V(1, 1, 1), boltRotation);
      m.beam(V(lug, 0.33, 0.49), V(lug, 0.56, 0.438), 0.072, hardware);
    }
    for (const sign of [-1, 1]) {
      const a = V(x + sign * 0.265, 0.42, -0.3),
        b = V(x + sign * 0.265, 0.74, -0.45);
      m.beam(a, b, 0.062, hardware);
    }
    m.beam(V(x - 0.27, 0.755, -0.455), V(x + 0.27, 0.755, -0.455), 0.104, rubber);
  }
  if (front) {
    rider(m, -0.395, mat(0xaa833e), mat(0x372c29), mat(0xb57b5b), 0.025);
    rider(m, 0.395, mat(0x3c656e), mat(0x55372c), mat(0xd49e7c), -0.074);
    m.put(ellipsoid, mat(0x55372c), V(0.397, 1.24, 0.208), V(0.071, 0.087, 0.075));
    m.box(V(0, 0.605, 1.09), 0.46, 0.093, 0.026, trim);
    for (const side of [-1, 1]) {
      m.put(bolt, fastener, V(side * 0.195, 0.605, 1.109), V(1, 1, 1), boltRotation);
      m.beam(V(side * 0.58, 0.36, 0.96), V(side * 0.45, 0.28, 1.15), 0.075, hardware);
    }
  } else {
    m.beam(V(0, 0.28, -1.05), V(0, 0.28, -1.51), 0.13, hardware);
    m.put(ellipsoid, rubber, V(0, 0.28, -1.32), V(0.16, 0.13, 0.13));
  }
  m.finish();
  return car;
}
