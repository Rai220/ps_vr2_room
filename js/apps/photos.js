// Photo viewer: flat pictures and 180°/360° panoramas, mono or 3D.
import * as THREE from 'three';
import { formatLabel, guessFormat, listView, titleFromUrl } from './common.js';

const DEMOS = [
  {
    title: 'Панорама 360°',
    kind: 'Демо',
    url: 'https://threejs.org/examples/textures/2294472375_24a3b8ef46_o.jpg',
    projection: '360',
    stereo: 'mono',
  },
];

export class PhotoApp {
  id = 'photos';
  title = 'Фото';
  icon = 'photo';
  media = true;

  constructor(room) {
    this.room = room;
    this.items = DEMOS.map((d) => ({ ...d }));
    this.index = -1;
    this._loadedIndex = -1;
    this.list = { page: 0 };
    this.texture = null;
    this.loader = new THREE.TextureLoader();
    this.loader.setCrossOrigin('anonymous');
    this._token = 0;
  }

  get current() {
    return this.items[this.index];
  }

  show(i) {
    const item = this.items[i];
    if (!item) return;
    this.index = i;
    this.list.reveal = i;
    const token = ++this._token;
    this.room.refresh();
    this.loader.load(
      item.url,
      (tex) => {
        if (token !== this._token) return tex.dispose();
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        this.texture?.dispose();
        this.texture = tex;
        this._loadedIndex = i;
        this._present();
      },
      undefined,
      () => {
        if (token !== this._token) return;
        this.index = this._loadedIndex;
        this.room.notify('Не удалось открыть изображение', 'warn');
        this.room.refresh();
      },
    );
  }

  _present() {
    if (this.room.active !== this || !this.texture || !this.current) return;
    const img = this.texture.image;
    this.room.screen.setMedia(this.texture, img.width, img.height);
    this.room.setFormat({ projection: this.current.projection, stereo: this.current.stereo, packing: this.current.packing ?? 'auto' });
  }

  addFiles(files) {
    const first = this.items.length;
    for (const f of files) {
      this.items.push({ title: f.name, kind: 'Файл', url: URL.createObjectURL(f), ...guessFormat(f.name) });
    }
    if (this.items.length > first) {
      this.room.showApp(this.id);
      this.show(first);
    }
  }

  addUrl(url) {
    this.items.push({ title: titleFromUrl(url), kind: 'Ссылка', url, ...guessFormat(url) });
    this.room.showApp(this.id);
    this.show(this.items.length - 1);
  }

  onFormat(fmt) {
    if (this.current) Object.assign(this.current, fmt);
  }

  activate() {
    if (this.texture && this.current && this.index === this._loadedIndex) this._present();
    else this.room.screen.clear();
  }

  deactivate() {}

  build(p, r) {
    const n = this.items.length;
    p.button('p:add', r.x, r.y, 330, 76, { label: 'Добавить фото', icon: 'plus', primary: true, onClick: () => this.room.pickFiles('photo') });
    p.button('p:paste', r.x + 346, r.y, 340, 76, { label: 'Ссылка из буфера', icon: 'paste', onClick: () => this.room.pasteLink() });
    p.button('p:prev', r.x + r.w - 196, r.y, 90, 76, { icon: 'prev', disabled: this.index <= 0, onClick: () => this.show(this.index - 1) });
    p.button('p:next', r.x + r.w - 90, r.y, 90, 76, {
      icon: 'next',
      disabled: this.index >= n - 1,
      onClick: () => this.show(this.index + 1),
    });

    const rows = this.items.map((it) => ({ title: it.title, sub: `${it.kind} · ${formatLabel(it)}`, icon: 'photo' }));
    listView(p, 'p:list', { x: r.x, y: r.y + 96, w: r.w, h: r.h - 96 }, rows, this.list, {
      active: this.index,
      onPick: (i) => this.show(i),
    });
  }
}
