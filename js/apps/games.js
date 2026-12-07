import * as THREE from 'three';
import { T } from '../ui.js';

const UP = new THREE.Vector3(0, 1, 0);
const ARCHES = [0.16, 0.34, 0.52, 0.71, 0.89];

function material(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true });
}

function mesh(parent, geometry, color, x, y, z) {
  const m = new THREE.Mesh(geometry, material(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

class Coaster {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xffdfb3);
    this.scene.fog = new THREE.FogExp2(0xffdfb3, 0.008);
    this.scene.add(new THREE.HemisphereLight(0xfff4d6, 0xc59874, 2.2));
    const sun = new THREE.DirectionalLight(0xffe7ad, 2.5);
    sun.position.set(-35, 50, -25);
    this.scene.add(sun);
    this.car = new THREE.Group();
    this.scene.add(this.car);
    this.path = new THREE.CatmullRomCurve3([
      [0,3,0], [0,4,-13], [0,15,-34], [6,18,-44], [17,10,-44],
      [27,3,-35], [30,4,-19], [22,9,-6], [13,8,5], [16,4,21],
      [5,5,32], [-14,12,30], [-24,10,15], [-20,4,0], [-13,3,-8],
      [-7,5,-4], [-5,4,6], [-1,3,7],
    ].map(p => new THREE.Vector3(...p)), true);
    this.path.arcLengthDivisions = 1600;
    this.length = this.path.getLength();
    this.point = new THREE.Vector3();
    this.ahead = new THREE.Vector3();
    this.matrix = new THREE.Matrix4();
    this.buildTrack();
    this.buildScenery();
    mesh(this.car, new THREE.BoxGeometry(1.32, 0.18, 2.1), 0x185666, 0, 0.25, 0);
    mesh(this.car, new THREE.BoxGeometry(1.32, 0.46, 0.17), 0xd64e32, 0, 0.54, -1);
    for (const x of [-0.64, 0.64]) mesh(this.car, new THREE.BoxGeometry(0.1, 0.38, 1.95), 0xee7049, x, 0.48, 0);
    this.display = document.createElement('canvas');
    this.display.width = 768;
    this.display.height = 144;
    this.texture = new THREE.CanvasTexture(this.display);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.22), new THREE.MeshBasicMaterial({map: this.texture}));
    dash.position.set(0, 0.71, -0.88);
    dash.rotation.x = -0.32;
    this.car.add(dash);
  }

  buildTrack() {
    const rails = [[], []];
    const count = Math.ceil(this.length / 0.85);
    const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(1.64, 0.12, 0.18), material(0x24515b), count);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 1, 0.28), material(0x316975), Math.ceil(count / 6));
    const frame = new THREE.Object3D();
    const lateral = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const p = this.path.getPointAt(u);
      const dir = this.path.getTangentAt(u);
      lateral.crossVectors(dir, UP).normalize();
      for (let side = 0; side < 2; side++) rails[side].push(p.clone().addScaledVector(lateral, side ? 0.61 : -0.61));
      frame.position.copy(p);
      frame.position.y -= 0.12;
      frame.quaternion.setFromRotationMatrix(this.matrix.lookAt(p, this.ahead.copy(p).add(dir), UP));
      frame.scale.setScalar(1);
      frame.updateMatrix();
      ties.setMatrixAt(i, frame.matrix);
      if (i % 6 === 0) {
        frame.position.y = p.y / 2 - 0.22;
        frame.quaternion.identity();
        frame.scale.y = p.y;
        frame.updateMatrix();
        posts.setMatrixAt(i / 6, frame.matrix);
      }
    }
    this.scene.add(ties, posts);
    for (const points of rails) {
      const curve = new THREE.CatmullRomCurve3(points, true);
      mesh(this.scene, new THREE.TubeGeometry(curve, count * 2, 0.09, 6, true), 0xe75a36, 0, 0, 0);
    }
    this.arches = ARCHES.map(u => {
      const p = this.path.getPointAt(u);
      const arch = mesh(this.scene, new THREE.TorusGeometry(2.15, 0.17, 8, 32, Math.PI), 0xffc34b, p.x, p.y + 0.2, p.z);
      const dir = this.path.getTangentAt(u);
      arch.rotation.y = Math.atan2(dir.x, dir.z);
      const leg = new THREE.CylinderGeometry(0.14, 0.14, p.y + 0.4, 8);
      for (const side of [-1, 1]) {
        mesh(this.scene, leg, 0x24515b, p.x + side * 2.15 * Math.cos(arch.rotation.y),
          p.y / 2, p.z - side * 2.15 * Math.sin(arch.rotation.y));
      }
      return arch;
    });
  }

  buildScenery() {
    mesh(this.scene, new THREE.CylinderGeometry(210, 210, 1, 80), 0x58a5aa, 0, -1, 0);
    mesh(this.scene, new THREE.CylinderGeometry(48, 50, 2, 40), 0x9fba80, 0, -1.1, -7);
    for (let i = 0; i < 30; i++) {
      const a = i * 2.4;
      const d = 77 + 25 * Math.sin(i * 3.1);
      const h = 22 + 12 * Math.cos(i * 1.7);
      mesh(this.scene, new THREE.ConeGeometry(13 + i % 11, h, 7), i % 2 ? 0x638a91 : 0x799b94,
        d * Math.sin(a), h / 2 - 2, d * Math.cos(a));
    }
    const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), material(0x33786b), 100);
    const tree = new THREE.Object3D();
    for (let i = 0; i < trees.count; i++) {
      const a = i * 2.4;
      const r = 36 + (i % 8) * 1.4;
      const h = 2.2 + (i % 5);
      tree.position.set(r * Math.sin(a), h / 2 - 0.12, r * Math.cos(a) - 7);
      tree.scale.set(h / 3, h, h / 3);
      tree.updateMatrix();
      trees.setMatrixAt(i, tree.matrix);
    }
    this.scene.add(trees);
  }

  reset() {
    this.distance = 0;
    this.speed = 0;
    this.score = 0;
    this.next = 0;
    this.paused = false;
    this.caption = '';
    for (const arch of this.arches) arch.material.color.setHex(0xffc34b);
    this.update(0);
  }

  inRange() {
    return this.next < ARCHES.length && Math.abs(this.distance - ARCHES[this.next] * this.length) <= 4;
  }

  collect() {
    if (this.paused || !this.inRange()) return;
    this.arches[this.next++].material.color.setHex(0x32d5a0);
    this.score++;
    this.draw();
  }

  draw() {
    const prompt = this.paused ? 'Пауза' : this.inRange() ? 'Снимок!' : 'Фотоохота';
    const caption = prompt + '   •   ' + this.score + ' / ' + ARCHES.length;
    if (caption === this.caption) return;
    this.caption = caption;
    const ctx = this.display.getContext('2d');
    ctx.fillStyle = this.inRange() ? '#176b57' : '#163642';
    ctx.fillRect(0, 0, 768, 144);
    ctx.fillStyle = '#fff4dc';
    ctx.font = 'bold 64px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(caption, 384, 92);
    this.texture.needsUpdate = true;
  }

  update(dt) {
    if (!this.paused) {
      const slope = this.path.getTangentAt(this.distance / this.length).y;
      const remaining = this.length - this.distance;
      const target = Math.min(10, Math.max(3.5, 6 - 9 * slope), Math.max(1.1, remaining));
      this.speed += (target - this.speed) * Math.min(1, dt * 1.8);
      this.distance = Math.min(this.length, this.distance + this.speed * dt);
      const u = this.distance / this.length;
      this.path.getPointAt(u, this.point);
      this.path.getTangentAt(u, this.ahead).add(this.point);
      this.car.position.copy(this.point);
      this.car.quaternion.setFromRotationMatrix(this.matrix.lookAt(this.point, this.ahead, UP));
      while (this.next < ARCHES.length && this.distance > ARCHES[this.next] * this.length + 4) this.next++;
    }
    this.draw();
    return this.distance >= this.length;
  }
}

export class GamesApp {
  id = 'games';
  title = 'Игры';
  icon = 'games';
  playing = false;
  result = '';

  constructor(room, {rig, camera, enter, leave}) {
    Object.assign(this, {room, rig, camera, enter, leave});
  }

  activate() { this.room.screen.clear(); }
  deactivate() { this.stop(); }

  start() {
    if (this.playing) return;
    this.ride ??= new Coaster();
    this.ride.reset();
    this.enter();
    this.parent = this.rig.parent;
    this.savedPosition = this.rig.position.clone();
    this.savedRotation = this.rig.quaternion.clone();
    this.ride.car.add(this.rig);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.rig.rotation.set(0, Math.atan2(forward.x, -forward.z), 0);
    this.rig.position.copy(this.camera.position).applyQuaternion(this.rig.quaternion).negate();
    this.rig.position.y += 1.35;
    this.playing = true;
  }

  stop(finished = false) {
    if (!this.playing) return;
    this.playing = false;
    this.parent.add(this.rig);
    this.rig.position.copy(this.savedPosition);
    this.rig.quaternion.copy(this.savedRotation);
    this.result = (finished ? 'Круг пройден' : 'Заезд завершён') + ' · снимки ' + this.ride.score + ' из ' + ARCHES.length;
    this.leave();
    this.room.refresh();
  }

  pause() { this.ride.paused = !this.ride.paused; this.ride.draw(); }

  build(p, r) {
    p.text('Американские горки', r.x + 16, r.y + 58, {size: 55, weight: 650});
    p.paragraph('Проедьте круг над заливом. У каждой золотой арки нажмите курок или пробел, когда на вагонетке появится «Снимок!».', r.x + 16, r.y + 124, r.w - 80, {size: 36});
    p.button('games:start', r.x + 16, r.y + 305, 425, 96, {label: 'Начать заезд', icon: 'play', primary: true, onClick: () => this.start()});
    if (this.result) p.text(this.result, r.x + 470, r.y + 353, {size: 32, color: T.accent});
    p.paragraph('Нижняя кнопка контроллера или P — пауза. Верхняя кнопка или Esc — вернуться в комнату.', r.x + 16, r.y + 465, r.w - 80, {size: 30, color: T.muted});
  }
}
