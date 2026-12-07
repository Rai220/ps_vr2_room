// Video player: local files and direct links, on a flat screen or as 180°/360°, mono or 3D.
import * as THREE from 'three';
import { formatLabel, guessFormat, listView, titleFromUrl } from './common.js';

const DEMOS = [
  {
    title: 'Big Buck Bunny',
    kind: 'Демо',
    url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/c0/Big_Buck_Bunny_4K.webm/Big_Buck_Bunny_4K.webm.720p.vp9.webm',
    projection: 'flat',
    stereo: 'mono',
  },
  { title: 'Панорама 360°', kind: 'Демо', url: 'https://threejs.org/examples/textures/pano.webm', projection: '360', stereo: 'mono' },
  { title: 'Стерео 360° 3D', kind: 'Демо', url: 'https://threejs.org/examples/textures/MaryOculus.webm', projection: '360', stereo: 'sbs' },
];

export class VideoApp {
  id = 'video';
  title = 'Видео';
  icon = 'video';
  media = true;

  constructor(room) {
    this.room = room;
    this.items = DEMOS.map((d) => ({ ...d }));
    this.index = -1;
    this.list = { page: 0 };
    this.loop = false;

    const v = (this.video = document.createElement('video'));
    v.crossOrigin = 'anonymous';
    v.playsInline = true;
    v.preload = 'auto';
    v.volume = room.settings.volume;
    this.texture = new THREE.VideoTexture(v);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    v.addEventListener('loadedmetadata', () => this._present());
    v.addEventListener('ended', () => {
      if (this.loop) {
        v.currentTime = 0;
        v.play().catch(() => {});
      } else if (this.index < this.items.length - 1) {
        this.play(this.index + 1);
      }
    });
    v.addEventListener('error', () => {
      if (!v.getAttribute('src')) return;
      room.notify('Не удалось открыть видео: формат не поддерживается или сайт не разрешает показ на других страницах', 'warn');
    });
    for (const ev of ['play', 'pause', 'durationchange', 'seeked']) v.addEventListener(ev, () => room.refresh());

    const self = this;
    this.transport = {
      get ready() {
        return self.index >= 0;
      },
      get playing() {
        return !v.paused && !v.ended;
      },
      get time() {
        return v.currentTime;
      },
      get duration() {
        return v.duration;
      },
      toggle() {
        if (self.index < 0) self.play(0);
        else if (v.paused) v.play().catch(() => {});
        else v.pause();
      },
      seek(t) {
        if (Number.isFinite(v.duration)) v.currentTime = Math.min(Math.max(t, 0), v.duration - 0.05);
      },
      setVolume(x) {
        v.volume = x;
      },
      prev: () => this.index > 0 && this.play(this.index - 1),
      next: () => this.index < this.items.length - 1 && this.play(this.index + 1),
    };
  }

  get current() {
    return this.items[this.index];
  }

  _present() {
    const v = this.video;
    if (this.room.active !== this || !this.current || !v.videoWidth) return;
    this.room.screen.setMedia(this.texture, v.videoWidth, v.videoHeight);
    this.room.setFormat({ projection: this.current.projection, stereo: this.current.stereo, packing: this.current.packing ?? 'auto' });
  }

  play(i) {
    const item = this.items[i];
    if (!item) return;
    this.index = i;
    this.list.reveal = i;
    this.video.src = item.url;
    this.video.play().catch((e) => {
      if (e.name === 'NotAllowedError') this.room.notify('Нажмите ▶, чтобы начать воспроизведение');
    });
    this.room.refresh();
  }

  addFiles(files) {
    const first = this.items.length;
    for (const f of files) {
      this.items.push({ title: f.name, kind: 'Файл', url: URL.createObjectURL(f), ...guessFormat(f.name) });
    }
    if (this.items.length > first) {
      this.room.showApp(this.id);
      this.play(first);
    }
  }

  addUrl(url) {
    this.items.push({ title: titleFromUrl(url), kind: 'Ссылка', url, ...guessFormat(url) });
    this.room.showApp(this.id);
    this.play(this.items.length - 1);
  }

  onFormat(fmt) {
    if (this.current) Object.assign(this.current, fmt);
  }

  activate() {
    if (this.current && this.video.videoWidth) this._present();
    else this.room.screen.clear();
  }

  deactivate() {
    this.video.pause();
  }

  build(p, r) {
    const room = this.room;
    p.button('v:add', r.x, r.y, 330, 76, { label: 'Добавить файлы', icon: 'plus', primary: true, onClick: () => room.pickFiles('video') });
    p.button('v:paste', r.x + 346, r.y, 340, 76, { label: 'Ссылка из буфера', icon: 'paste', onClick: () => room.pasteLink() });
    p.button('v:loop', r.x + r.w - 220, r.y, 220, 76, {
      label: 'Повтор',
      on: this.loop,
      onClick: () => {
        this.loop = !this.loop;
        p.invalidate();
      },
    });

    const rows = this.items.map((it) => ({ title: it.title, sub: `${it.kind} · ${formatLabel(it)}`, icon: 'video' }));
    listView(p, 'v:list', { x: r.x, y: r.y + 96, w: r.w, h: r.h - 96 }, rows, this.list, {
      active: this.index,
      onPick: (i) => this.play(i),
    });
  }
}
