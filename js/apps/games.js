import * as THREE from 'three';
import { T } from '../ui.js';
import { Coaster } from '../coaster/ride.js';

export class GamesApp {
  id = 'games';
  title = 'Игры';
  icon = 'games';
  playing = false;
  result = '';

  constructor(room, {rig, camera, enter, leave, setVolume}) {
    Object.assign(this, {room, rig, camera, enter, leave, setVolume});
  }

  activate() { this.room.screen.clear(); }
  deactivate() { this.stop(); }

  start() {
    if (this.playing) return;
    this.ride ??= new Coaster(this.room.settings);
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
    this.ride.sound.stop();
    this.parent.add(this.rig);
    this.rig.position.copy(this.savedPosition);
    this.rig.quaternion.copy(this.savedRotation);
    this.result = (finished ? 'Круг пройден' : 'Заезд завершён') + ' · снимки ' + this.ride.score + ' из ' + this.ride.arches.length;
    this.leave();
    this.room.refresh();
  }

  pause() { if (this.playing) this.ride.togglePause(); }

  build(p, r) {
    p.text('Американские горки', r.x + 16, r.y + 58, {size: 55, weight: 650});
    p.paragraph('Цепь поднимет поезд на 45 метров. За спуском — мёртвая петля и галерея у воды. У золотых арок делайте снимки левой кнопкой мыши, курком или пробелом.', r.x + 16, r.y + 117, r.w - 80, {size: 34});
    p.button('games:start', r.x + 16, r.y + 305, 425, 96, {label: 'Начать заезд', icon: 'play', primary: true, onClick: () => this.start()});
    p.icon('volume', r.x + 507, r.y + 353, 44, T.muted);
    p.slider('games:volume', r.x + 553, r.y + 314, 300, 78, this.room.settings.volume, this.setVolume);
    if (this.result) p.text(this.result, r.x + 16, r.y + 425, {size: 30, color: T.accent});
    p.paragraph('В шлеме нажмите колесо мыши для паузы, правую кнопку — для выхода. На контроллере это нижняя и верхняя кнопки, на клавиатуре — P и Esc.', r.x + 16, r.y + 465, r.w - 80, {size: 30, color: T.muted});
  }
}
