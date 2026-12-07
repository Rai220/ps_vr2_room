// Tiny immediate-mode UI drawn on a canvas and shown as a textured plane.
// Works the same for the mouse and for VR controller rays: both end up as
// pointerMove / pointerDown / pointerUp in canvas pixels.
import * as THREE from 'three';

export const T = {
  bg: 'rgba(12, 16, 29, 0.95)',
  card: 'rgba(255, 255, 255, 0.065)',
  cardHot: 'rgba(255, 255, 255, 0.15)',
  cardDown: 'rgba(255, 255, 255, 0.22)',
  line: 'rgba(255, 255, 255, 0.13)',
  text: '#eef2ff',
  muted: '#9aa6c4',
  accent: '#6ea8ff',
  accentHot: '#8dbbff',
  accentInk: '#06122b',
  warn: '#ffd58a',
  font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
};

// 24×24 icon paths, filled with the even-odd rule.
const ICON_PATHS = {
  games: 'M6 6h12l4 12-2 2-5-4H9l-5 4-2-2zM6 10v2H4.8v1.5H6V15h1.5v-1.5H9V12H7.5v-2zM15 10v2h2v-2zM18 13v2h2v-2z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  prev: 'M6 6h2v12H6zM9.5 12l8.5 6V6z',
  next: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
  rewind: 'M11.5 18V6L3 12zM20.5 18V6L12 12z',
  forward: 'M3.5 18l8.5-6-8.5-6zM12.5 6v12l8.5-6z',
  volume: 'M3 9v6h4l5 5V4L7 9zM14 7.2v9.6a5 5 0 0 0 0-9.6z',
  video: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM10 8.5v7l6-3.5z',
  tube: 'M5 5h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM10 8.6v6.8l5.8-3.4z',
  monitor: 'M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 6v9h16V6z',
  photo: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 7v10h16V7zM5.5 16l4-5 2.6 3 2.4-2.6 4 4.6zM8 8a1.5 1.5 0 0 1 0 3a1.5 1.5 0 0 1 0-3z',
  sliders: 'M3 6h9v2H3zM16 6h5v2h-5zM12.5 4h2.5v6h-2.5zM3 16h4v2H3zM11 16h10v2H11zM7.5 14H10v6H7.5z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  close: 'M6.4 5L5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z',
  paste: 'M9 3h6v2h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3zM7 7v12h10V7z',
  target: 'M11 2h2v3.1A7 7 0 0 1 18.9 11H22v2h-3.1A7 7 0 0 1 13 18.9V22h-2v-3.1A7 7 0 0 1 5.1 13H2v-2h3.1A7 7 0 0 1 11 5.1zM12 7a5 5 0 0 1 0 10a5 5 0 0 1 0-10zM12 10a2 2 0 0 1 0 4a2 2 0 0 1 0-4z',
  up: 'M12 7l7 8H5z',
  down: 'M12 17l7-8H5z',
  hide: 'M4 11h16v2H4z',
  exit: 'M4 4h9v2H6v12h7v2H4zM15 8l5 4-5 4v-3H9v-2h6z',
  link: 'M10 7H7a5 5 0 0 0 0 10h3v-2H7a3 3 0 0 1 0-6h3zM14 7v2h3a3 3 0 0 1 0 6h-3v2h3a5 5 0 0 0 0-10zM8 11h8v2H8z',
};
const iconCache = {};
function iconPath(name) {
  return (iconCache[name] ??= new Path2D(ICON_PATHS[name]));
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function formatTime(s) {
  if (!Number.isFinite(s) || s < 0) return '–:––';
  s = Math.floor(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export class Panel {
  /**
   * @param {object} o
   * @param {number} o.w canvas width, px
   * @param {number} o.h canvas height, px
   * @param {number} o.width physical width, m
   */
  constructor({ w, h, width, anisotropy = 8 }) {
    this.w = w;
    this.h = h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = anisotropy;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;

    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, (width * h) / w),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }),
    );
    this.mesh.userData.panel = this;

    this.builder = null; // (panel) => void, draws everything
    this.widgets = [];
    this.hot = null;
    this.pressed = null;
    this.drag = null;
    this.dragValue = 0;
    this.dirty = true;
  }

  invalidate() {
    this.dirty = true;
  }

  /** Redraws if something changed. Call once per frame. */
  update() {
    if (!this.dirty) return;
    this.dirty = false;
    const { ctx, w, h } = this;
    this.widgets = [];
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = T.bg;
    ctx.beginPath();
    ctx.roundRect(3, 3, w - 6, h - 6, 44);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = T.line;
    ctx.stroke();
    this.builder?.(this);
    this.texture.needsUpdate = true;
  }

  // ---------- drawing ----------

  icon(name, x, y, size, color = T.text) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 24, size / 24);
    ctx.fillStyle = color;
    ctx.fill(iconPath(name), 'evenodd');
    ctx.restore();
  }

  /** Single line of text, truncated with an ellipsis to maxW. */
  text(str, x, y, { size = 30, color = T.text, weight = 400, align = 'left', maxW = Infinity } = {}) {
    const { ctx } = this;
    ctx.font = `${weight} ${size}px ${T.font}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    let s = String(str);
    if (ctx.measureText(s).width > maxW) {
      while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
      s += '…';
    }
    ctx.fillText(s, x, y);
  }

  /** Word-wrapped text. Returns the y after the last line. */
  paragraph(str, x, y, maxW, { size = 28, color = T.muted, weight = 400, lineH = 1.4 } = {}) {
    const { ctx } = this;
    ctx.font = `${weight} ${size}px ${T.font}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const step = size * lineH;
    let cy = y + step / 2;
    for (const para of String(str).split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const probe = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(probe).width > maxW) {
          ctx.fillText(line, x, cy);
          cy += step;
          line = word;
        } else {
          line = probe;
        }
      }
      ctx.fillText(line, x, cy);
      cy += step;
    }
    return cy - step / 2;
  }

  box(x, y, w, h, { fill = T.card, radius = 22, stroke = null } = {}) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  // ---------- widgets ----------

  /**
   * opts: label, sub, icon, on (selected), primary, disabled, align ('center'|'left'),
   *       size (font px), iconSize, onClick
   */
  button(id, x, y, w, h, opts = {}) {
    const { label, sub, icon, on, primary, disabled, align = 'center', size = 30, onClick } = opts;
    const hot = this.hot === id && !disabled;
    const down = this.pressed === id && !disabled;
    const filled = primary || on;

    let fill = down ? T.cardDown : hot ? T.cardHot : T.card;
    if (filled) fill = hot ? T.accentHot : T.accent;
    this.ctx.globalAlpha = disabled ? 0.38 : 1;
    this.box(x, y, w, h, { fill, radius: Math.min(22, h / 2), stroke: filled ? null : hot ? 'rgba(255,255,255,0.3)' : null });

    const ink = filled ? T.accentInk : T.text;
    const iconSize = opts.iconSize ?? Math.min(h * 0.5, 44);
    const cy = y + h / 2;
    if (icon && !label) {
      this.icon(icon, x + (w - iconSize) / 2, cy - iconSize / 2, iconSize, ink);
    } else if (align === 'left') {
      let tx = x + 24;
      if (icon) {
        this.icon(icon, tx, cy - iconSize / 2, iconSize, ink);
        tx += iconSize + 16;
      }
      const maxW = x + w - tx - 20;
      if (sub) {
        this.text(label, tx, cy - size * 0.52, { size, color: ink, weight: 550, maxW });
        this.text(sub, tx, cy + size * 0.62, { size: size * 0.8, color: filled ? T.accentInk : T.muted, maxW });
      } else {
        this.text(label, tx, cy, { size, color: ink, weight: 500, maxW });
      }
    } else {
      this.ctx.font = `550 ${size}px ${T.font}`;
      const tw = Math.min(this.ctx.measureText(label).width, w - (icon ? iconSize + 40 : 24));
      const total = tw + (icon ? iconSize + 12 : 0);
      let tx = x + (w - total) / 2;
      if (icon) {
        this.icon(icon, tx, cy - iconSize / 2, iconSize, ink);
        tx += iconSize + 12;
      }
      this.text(label, tx, cy + 1, { size, color: ink, weight: 550, maxW: tw + 2 });
    }
    this.ctx.globalAlpha = 1;
    this.widgets.push({ id, x, y, w, h, type: 'button', disabled, onClick });
  }

  /** Horizontal slider. onChange(value 0..1, final) — final is true on release. */
  slider(id, x, y, w, h, value, onChange, { disabled = false, buffered = null } = {}) {
    const { ctx } = this;
    const dragging = this.drag?.id === id;
    const v = clamp01(dragging ? this.dragValue : value || 0);
    const hot = (this.hot === id || dragging) && !disabled;
    const cy = y + h / 2;
    const track = hot ? 14 : 10;
    ctx.globalAlpha = disabled ? 0.38 : 1;
    this.box(x, cy - track / 2, w, track, { fill: 'rgba(255,255,255,0.16)', radius: track / 2 });
    if (buffered != null) this.box(x, cy - track / 2, w * clamp01(buffered), track, { fill: 'rgba(255,255,255,0.18)', radius: track / 2 });
    if (v > 0) this.box(x, cy - track / 2, Math.max(track, w * v), track, { fill: T.accent, radius: track / 2 });
    ctx.beginPath();
    ctx.arc(x + w * v, cy, hot ? 20 : 15, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.globalAlpha = 1;
    // Generous hit area: the whole row height, slightly wider than the track.
    this.widgets.push({ id, x: x - 20, y, w: w + 40, h, type: 'slider', disabled, onChange, tx: x, tw: w });
  }

  /** Row of mutually exclusive buttons. options: [{value, label, icon}] */
  segmented(id, x, y, w, h, options, value, onPick, { gap = 10, size = 28, disabled = false } = {}) {
    const bw = (w - gap * (options.length - 1)) / options.length;
    options.forEach((o, i) => {
      this.button(`${id}:${o.value}`, x + i * (bw + gap), y, bw, h, {
        label: o.label,
        icon: o.icon,
        size,
        on: o.value === value,
        disabled,
        onClick: () => onPick(o.value),
      });
    });
  }

  // ---------- pointer ----------

  hit(x, y) {
    for (let i = this.widgets.length - 1; i >= 0; i--) {
      const w = this.widgets[i];
      if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) return w;
    }
    return null;
  }

  /** @returns {boolean} whether the pointer is over something clickable */
  pointerMove(x, y) {
    if (this.drag) {
      this.dragValue = clamp01((x - this.drag.tx) / this.drag.tw);
      this.drag.onChange?.(this.dragValue, false);
      this.dirty = true;
      return true;
    }
    const w = this.hit(x, y);
    const id = w && !w.disabled ? w.id : null;
    if (id !== this.hot) {
      this.hot = id;
      this.dirty = true;
    }
    return id !== null;
  }

  pointerDown(x, y) {
    const w = this.hit(x, y);
    if (!w || w.disabled) return;
    this.pressed = w.id;
    if (w.type === 'slider') {
      this.drag = w;
      this.dragValue = clamp01((x - w.tx) / w.tw);
      w.onChange?.(this.dragValue, false);
    }
    this.dirty = true;
  }

  pointerUp(x, y) {
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      d.onChange?.(this.dragValue, true);
    } else if (this.pressed != null && x != null) {
      const w = this.hit(x, y);
      if (w && w.id === this.pressed && !w.disabled) w.onClick?.();
    }
    this.pressed = null;
    this.dirty = true;
  }

  pointerLeave() {
    if (this.hot !== null) {
      this.hot = null;
      this.dirty = true;
    }
  }
}
