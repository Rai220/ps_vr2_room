// Screen mirror: any window, browser tab or the whole desktop on the big screen.
// The way to use full sites (youtube.com, Twitch, streaming services) or a game:
// drive them with the real mouse and keyboard while looking at the virtual screen.
import * as THREE from 'three';
import { T } from '../ui.js';

export class MirrorApp {
  id = 'mirror';
  title = 'Экран';
  icon = 'monitor';
  media = true;

  constructor(room) {
    this.room = room;
    this.stream = null;
    this.format = { projection: 'flat', stereo: 'mono', packing: 'auto' };
    this.label = '';
    const v = (this.video = document.createElement('video'));
    v.muted = true;
    v.playsInline = true;
    this.texture = new THREE.VideoTexture(v);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    v.addEventListener('resize', () => this._present());
  }

  get supported() {
    return !!navigator.mediaDevices?.getDisplayMedia;
  }

  async start() {
    if (!this.supported) {
      this.room.notify('Этот браузер не умеет захватывать экран — нужен Chrome или Edge на компьютере', 'warn');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60 }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false, // the sound keeps playing from its own window
        selfBrowserSurface: 'exclude',
      });
      this.stop(true);
      this.stream = stream;
      const track = stream.getVideoTracks()[0];
      const kind = { monitor: 'Весь экран', window: 'Окно', browser: 'Вкладка' }[track.getSettings().displaySurface];
      this.label = kind || 'Захват';
      track.addEventListener('ended', () => {
        if (this.stream === stream) this.stop();
      });
      this.video.srcObject = stream;
      await this.video.play().catch(() => {});
      this._present();
    } catch (e) {
      this.room.notify(
        e.name === 'NotAllowedError'
          ? 'Захват не разрешён. Диалог выбора окна появляется на мониторе.'
          : 'Не удалось начать захват экрана',
        'warn',
      );
    } finally {
      this.room.refresh();
    }
  }

  stop(silent = false) {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    if (!silent) {
      if (this.room.active === this) this.room.screen.clear();
      this.room.refresh();
    }
  }

  _present() {
    const v = this.video;
    if (this.room.active !== this || !this.stream || !v.videoWidth) return;
    this.room.screen.setMedia(this.texture, v.videoWidth, v.videoHeight);
    this.room.setFormat(this.format);
    this.room.refresh();
  }

  onFormat(fmt) {
    Object.assign(this.format, fmt);
  }

  activate() {
    if (this.stream && this.video.videoWidth) this._present();
    else this.room.screen.clear();
  }

  deactivate() {}

  build(p, r) {
    if (this.stream) {
      const v = this.video;
      p.box(r.x, r.y, r.w, 96, { fill: 'rgba(110,168,255,0.10)', stroke: 'rgba(110,168,255,0.35)' });
      p.icon('monitor', r.x + 26, r.y + 26, 44, T.accent);
      p.text(`${this.label} · ${v.videoWidth}×${v.videoHeight}`, r.x + 92, r.y + 48, { size: 32, weight: 550, maxW: r.w - 560 });
      p.button('m:other', r.x + r.w - 440, r.y + 12, 220, 72, { label: 'Другое', onClick: () => this.start() });
      p.button('m:stop', r.x + r.w - 208, r.y + 12, 196, 72, { label: 'Стоп', icon: 'close', onClick: () => this.stop() });
    } else {
      p.button('m:start', r.x, r.y, 520, 96, {
        label: 'Выбрать экран или окно',
        icon: 'monitor',
        primary: true,
        size: 32,
        disabled: !this.supported,
        onClick: () => this.start(),
      });
    }
    const text = this.supported
      ? 'Покажет на большом экране любое окно, вкладку или весь рабочий стол. Так можно смотреть youtube.com, стриминги и игры: управляйте мышью и клавиатурой, глядя на виртуальный экран.\n' +
        'Окно выбирается в диалоге Chrome на мониторе, поэтому удобнее сделать это до входа в VR. Звук идёт из самого окна. 3D-видео из обычного плеера включается кнопками SBS / TB ниже.'
      : 'Захват экрана работает в Chrome и Edge на компьютере.';
    p.paragraph(text, r.x + 4, r.y + 122, r.w - 8, { size: 27 });
  }
}
