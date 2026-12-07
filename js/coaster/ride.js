import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { CoasterTrack, CoasterMotion } from './track.js';
import { buildStructure } from './structure.js';
import { buildCoast } from './coast.js';
import { buildCar } from './train.js';
import { CoasterSound } from './sound.js';

export class Coaster {
  constructor(settings) {
    this.settings = settings;
    this.scene = new THREE.Scene();
    this.track = new CoasterTrack();
    this.motion = new CoasterMotion(this.track);
    this.waterTime = buildCoast(this.scene);
    this.arches = buildStructure(this.scene, this.track);
    this.sound = new CoasterSound(this.track);
    this.car = buildCar(false);
    this.lead = buildCar(true);
    this.scene.add(this.car, this.lead);

    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 172;
    this.ctx = canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const housing = new THREE.Mesh(
      new RoundedBoxGeometry(0.9, 0.225, 0.055, 3, 0.023),
      new THREE.MeshStandardMaterial({ color: 0x202b30, roughness: 0.72, metalness: 0.2 }),
    );
    housing.position.set(0, 0.725, -0.94);
    housing.rotation.x = -0.52;
    const dash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.849, 0.19),
      new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false }),
    );
    dash.position.z = 0.029;
    housing.add(dash);
    this.car.add(housing);
  }

  reset() {
    this.motion.reset();
    this.score = 0;
    this.next = 0;
    this.paused = false;
    this.caption = '';
    this.photoUntil = -1;
    this.time = 0;
    for (const a of this.arches) {
      a.color.setHex(0xffb740);
      a.emissive.setHex(0xff851a);
    }
    this.sound.start(this.settings.volume);
    this.update(0);
  }

  inRange() {
    const target = this.track.photos[this.next];
    return (
      target !== undefined &&
      Math.abs(this.motion.distance - target) <= Math.max(4, this.motion.speed * 0.34)
    );
  }

  collect() {
    if (this.paused || !this.inRange()) return;
    const arch = this.arches[this.next++];
    arch.color.setHex(0x35cca6);
    arch.emissive.setHex(0x158768);
    this.score++;
    this.photoUntil = this.time + 0.9;
    this.draw();
  }

  togglePause() {
    this.paused = !this.paused;
    if (this.paused) this.sound.pause();
    else this.sound.resume();
    this.draw();
  }

  phase() {
    const s = this.motion.distance,
      m = this.track.marks;
    if (this.paused) return 'ПАУЗА';
    if (this.inRange()) return 'СНИМОК!';
    if (this.time < this.photoUntil) return 'СНЯТО';
    if (s < m.lift) return 'СТАНЦИЯ';
    if (s < m.release) return 'ПОДЪЁМ';
    if (s < m.loopIn) return 'СПУСК';
    if (s < m.loopOut) return 'ПЕТЛЯ';
    if (s > m.brakes) return 'ТОРМОЖЕНИЕ';
    if (s > m.galleryIn && s < m.galleryOut) return 'ГАЛЕРЕЯ';
    return 'ЗАЛИВ';
  }

  draw() {
    const speed = Math.round(this.motion.speed * 3.6),
      phase = this.phase();
    const caption = [speed, phase, this.score].join('/');
    if (caption === this.caption) return;
    this.caption = caption;
    const ctx = this.ctx;
    ctx.fillStyle = this.inRange() || this.time < this.photoUntil ? '#174f47' : '#10262c';
    ctx.fillRect(0, 0, 768, 172);
    ctx.fillStyle = '#41585d';
    ctx.fillRect(197, 24, 2, 125);
    ctx.fillRect(574, 24, 2, 125);
    ctx.fillStyle = '#a1c8c0';
    ctx.font = 'bold 26px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText('КМ/Ч', 28, 43);
    ctx.fillText('ФОТО', 617, 43);
    ctx.fillStyle = '#fff1d4';
    ctx.font = 'bold 85px system-ui';
    ctx.fillText(String(speed), 22, 135);
    ctx.font = 'bold 48px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(phase, 390, 107, 375);
    ctx.font = 'bold 52px system-ui';
    ctx.fillText(this.score + '/' + this.arches.length, 660, 123);
    this.texture.needsUpdate = true;
  }

  update(dt) {
    if (!this.paused) {
      this.time += dt;
      this.waterTime.value = this.time;
      this.motion.advance(dt);
      const { distance, speed, position, rotation } = this.motion;
      this.car.position.copy(position);
      this.car.quaternion.copy(rotation);
      this.track.sample(distance + 2.58, this.lead.position, this.lead.quaternion);
      while (
        this.next < this.track.photos.length &&
        distance > this.track.photos[this.next] + Math.max(4, speed * 0.34)
      )
        this.next++;
      this.sound.update(distance, speed, this.settings.volume);
      this.draw();
    }
    return this.motion.distance >= this.track.length;
  }
}
