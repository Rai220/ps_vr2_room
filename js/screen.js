// The big display: a flat (optionally curved) screen, or a 180°/360° dome
// around the viewer. Stereo content is split per eye with camera layers:
// layer 1 is seen by the left eye only, layer 2 by the right eye only.
import * as THREE from 'three';

const DOME_RADIUS = 80;
const IDLE_ASPECT = 16 / 9;

function eyeRect(stereo, eye) {
  if (stereo === 'sbs') return eye === 'L' ? [0, 0.5, 0, 1] : [0.5, 1, 0, 1];
  if (stereo === 'tb') return eye === 'L' ? [0, 1, 0.5, 1] : [0, 1, 0, 0.5];
  return [0, 1, 0, 1];
}

function remapUV(geometry, [u0, u1, v0, v1]) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
  return geometry;
}

/** A W×H sheet centred on the origin, bent around a vertical axis in front of it. */
function sheetGeometry(W, H, radius) {
  const N = radius ? 64 : 1;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let x = (t - 0.5) * W;
    let z = 0;
    if (radius) {
      const a = x / radius;
      x = radius * Math.sin(a);
      z = radius * (1 - Math.cos(a));
    }
    pos.push(x, -H / 2, z, x, H / 2, z);
    uv.push(t, 0, t, 1);
    if (i < N) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Inside-out sphere (or front half of it) with the image centre straight ahead (−Z). */
function domeGeometry(half) {
  const g = half
    ? new THREE.SphereGeometry(DOME_RADIUS, 64, 48, Math.PI / 2, Math.PI)
    : new THREE.SphereGeometry(DOME_RADIUS, 96, 48);
  g.scale(-1, 1, 1);
  g.rotateY(-Math.PI / 2);
  return g;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 20, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export class MediaScreen {
  constructor() {
    this.group = new THREE.Group(); // flat screen, lives in the stage
    this.group.userData.grab = true;
    this.dome = new THREE.Group(); // 180/360, follows the head
    this.dome.visible = false;

    this.material = new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide });
    this.meshL = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.meshR = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.meshL.frustumCulled = this.meshR.frustumCulled = false;

    this.glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: glowTexture(),
        color: 0x223355,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.glow.renderOrder = -1;
    // thin black frame around the picture, like a TV bezel
    this.bezel = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x050506, toneMapped: false }));
    this.bezel.frustumCulled = false;
    this.group.add(this.glow, this.bezel);
    /** Average colour of the picture: drives the backlight and the light the TV casts. */
    this.tint = new THREE.Color(0x223355);

    this.projection = 'flat'; // 'flat' | '180' | '360'
    this.stereo = 'mono'; // 'mono' | 'sbs' | 'tb'
    this.packing = 'auto';
    this.width = 4.2;
    this.distance = 3.4;
    this.curve = 0.5; // 0 = flat, 1 = radius equals distance
    this.glowOn = true;
    this.displayWidth = this.width;
    this.height = this.width / IDLE_ASPECT;
    this.media = null; // { texture, w, h }
    this.onMediaChange = null;

    this._idleCanvas = document.createElement('canvas');
    this._idleCanvas.width = 1920;
    this._idleCanvas.height = 1080;
    this._idleTexture = new THREE.CanvasTexture(this._idleCanvas);
    this._idleTexture.colorSpace = THREE.SRGBColorSpace;
    this._idleStamp = '';

    this._probeAt = -Infinity;
    this._probePending = false;
    this._glowTarget = new THREE.Color(0x223355);
    this._camPos = new THREE.Vector3();

    this._drawIdle();
    this.rebuild();
  }

  /** True while a 180°/360° picture surrounds the viewer. */
  get immersive() {
    return !!this.media && this.projection !== 'flat';
  }

  setMedia(texture, w, h) {
    this.media = { texture, w: w || 16, h: h || 9 };
    this.rebuild();
    this.onMediaChange?.();
  }

  clear() {
    this.media = null;
    this._glowTarget.set(0x223355);
    this.rebuild();
    this.onMediaChange?.();
  }

  setFormat({ projection, stereo, packing }) {
    if (projection) this.projection = projection;
    if (stereo) this.stereo = stereo;
    if (packing) this.packing = packing;
    this.rebuild();
    this.onMediaChange?.();
  }

  /** Effective flat screen dimensions, capping height for portrait media. */
  _size() {
    const aspect = this._aspect();
    const h = Math.min(this.width / aspect, this.width * 0.75);
    return { w: h * aspect, h };
  }

  /** Width/height of what one eye sees on the flat screen. */
  _aspect() {
    if (!this.media) return IDLE_ASPECT;
    const { w, h } = this.media;
    const full = w / h;
    // "Half" 3D packs each eye squeezed into a normal 16:9 frame; "full" doubles the frame.
    if (this.stereo === 'mono' || this.packing === 'half') return full;
    const perEye = this.stereo === 'sbs' ? full / 2 : full * 2;
    if (this.packing === 'full') return perEye;
    // Auto assumes a conventional movie aspect. Ambiguous frames have a manual override.
    if (this.stereo === 'sbs' ? full > 2.5 : full < 1.25) return perEye;
    return full;
  }

  rebuild() {
    const immersive = this.immersive;
    const stereo = this.media ? this.stereo : 'mono';
    const isStereo = stereo !== 'mono';

    this.material.map = this.media ? this.media.texture : this._idleTexture;
    this.material.needsUpdate = true;

    const make = (eye) => {
      let g;
      if (immersive) {
        g = domeGeometry(this.projection === '180');
      } else {
        const { w: W, h: H } = this._size();
        const radius = this.curve > 0.02 ? this.distance / this.curve : 0;
        g = sheetGeometry(W, H, radius);
        this.displayWidth = W;
        this.height = H;
        this.glow.scale.set(W * 2.1, H * 2.6, 1);
        this.glow.position.set(0, 0, -0.25);
        if (eye === 'L') {
          this.bezel.geometry.dispose();
          this.bezel.geometry = sheetGeometry(W + 0.07, H + 0.07, radius);
          this.bezel.position.z = -0.012;
        }
      }
      return remapUV(g, eyeRect(stereo, eye));
    };

    this.meshL.geometry.dispose();
    this.meshR.geometry.dispose();
    this.meshL.geometry = make('L');
    this.meshR.geometry = isStereo ? make('R') : new THREE.BufferGeometry();
    this.meshL.layers.set(isStereo ? 1 : 0);
    this.meshR.layers.set(2);
    this.meshR.visible = isStereo;

    const parent = immersive ? this.dome : this.group;
    parent.add(this.meshL, this.meshR);
    this.group.visible = !immersive;
    this.dome.visible = immersive;
    this.glow.visible = this.glowOn && !immersive;
  }

  _drawIdle() {
    const now = new Date();
    const stamp = `${now.getHours()}:${now.getMinutes()}`;
    if (stamp === this._idleStamp) return;
    this._idleStamp = stamp;
    const c = this._idleCanvas;
    const ctx = c.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, c.width, c.height);
    bg.addColorStop(0, '#0b1226');
    bg.addColorStop(0.55, '#101a3a');
    bg.addColorStop(1, '#1b1140');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
    const halo = ctx.createRadialGradient(1500, 240, 0, 1500, 240, 900);
    halo.addColorStop(0, 'rgba(110,168,255,0.28)');
    halo.addColorStop(1, 'rgba(110,168,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, c.width, c.height);

    const font = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#eef2ff';
    ctx.font = `200 300px ${font}`;
    ctx.textAlign = 'left';
    const time = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    ctx.fillText(time, 130, 560);
    ctx.font = `400 54px ${font}`;
    ctx.fillStyle = '#9aa6c4';
    const date = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    ctx.fillText(date.charAt(0).toUpperCase() + date.slice(1), 140, 660);
    ctx.font = `600 46px ${font}`;
    ctx.fillStyle = '#6ea8ff';
    ctx.fillText('PS VR2 Room', 140, 170);
    ctx.font = `400 44px ${font}`;
    ctx.fillStyle = '#c9d3ee';
    ctx.fillText('Выберите приложение на пульте перед собой', 140, 930);
    this._idleTexture.needsUpdate = true;
  }

  async _samplePixels(media) {
    // Even the snapshot for the backlight can wait until after the XR frame.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (this.media !== media) return null;
    const image = media.texture.image;
    if (typeof VideoFrame === 'function' && typeof OffscreenCanvas === 'function' &&
        typeof Worker === 'function' && this._probeWorker !== null) {
      let frame;
      try {
        frame = new VideoFrame(image, { timestamp: 0 });
      } catch (error) {
        if (error.name === 'SecurityError') return null;
      }
      if (frame) {
        try {
          const worker = this._probeWorker ??= new Worker(new URL('./screen-tint-worker.js', import.meta.url));
          return await new Promise((resolve, reject) => {
            worker.onmessage = (event) => resolve(event.data);
            worker.onerror = worker.onmessageerror = reject;
            worker.postMessage(frame, [frame]);
          });
        } catch {
          this._probeWorker?.terminate();
          this._probeWorker = null;
        } finally {
          frame.close();
        }
      }
    }
    // Older browsers can still sample the picture between renders.
    if (!this._probeCtx) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      this._probeCtx = canvas.getContext('2d', { willReadFrequently: true });
    }
    try {
      this._probeCtx.drawImage(image, 0, 0, 8, 8);
      return this._probeCtx.getImageData(0, 0, 8, 8).data;
    } catch {
      this._probeCtx = null; // A tainted canvas cannot be used for the next source.
      return null;
    }
  }

  _probeColor(now) {
    const media = this.media;
    if (!media || this._probePending || media.probeBlocked || now - this._probeAt < 220) return;
    const { texture } = media;
    if (!texture.image || texture.image.readyState < 2 || media.sampledVersion === texture.version) return;
    this._probeAt = now;
    this._probePending = true;
    media.sampledVersion = texture.version;
    this._samplePixels(media).catch(() => null).then((pixels) => {
      this._probePending = false;
      if (this.media !== media) return;
      if (!pixels) {
        media.probeBlocked = true;
        this._glowTarget.set(0x223355);
        return;
      }
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        r += pixels[i];
        g += pixels[i + 1];
        b += pixels[i + 2];
      }
      const n = (pixels.length / 4) * 255;
      this._glowTarget.setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace);
    });
  }

  update(camera, dt, now, lightRoom) {
    if (this.immersive) {
      camera.getWorldPosition(this._camPos);
      this.dome.position.copy(this._camPos);
    } else {
      if (this.glowOn || lightRoom) this._probeColor(now);
      this.tint.lerp(this._glowTarget, Math.min(1, dt * 4));
      this.glow.material.color.copy(this.tint);
    }
    if (!this.media) this._drawIdle();
  }
}
