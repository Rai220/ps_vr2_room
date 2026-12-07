// PS VR2 Room — a WebXR room with a big screen and a console of apps.
import * as THREE from 'three';
import { Panel, T, formatTime } from './ui.js';
import { MediaScreen } from './screen.js';
import { Environment } from './env.js';
import { Input } from './input.js';
import { VideoApp } from './apps/video.js';
import { YouTubeApp, parseYouTube } from './apps/youtube.js';
import { MirrorApp } from './apps/mirror.js';
import { PhotoApp } from './apps/photos.js';
import { SettingsApp } from './apps/settings.js';

// ?emu — run against an emulated headset (for development without hardware).
if (new URLSearchParams(location.search).has('emu')) {
  const { XRDevice, metaQuest3 } = await import('../vendor/iwer.module.min.js');
  const device = new XRDevice(metaQuest3);
  device.installRuntime({ forceInstall: true });
  window.xrDevice = device;
}

// ---------- settings ----------

const SETTINGS_KEY = 'psvr2room.v1';
const DEFAULTS = { env: 'space', width: 4.2, distance: 3.4, curve: 0.5, glow: true, volume: 0.8, ytHistory: [] };

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

// ---------- scene ----------

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');

const DESKTOP_EYE = 1.5;
const DESKTOP_FOV = 80;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(DESKTOP_FOV, 1, 0.05, 600);
camera.position.set(0, DESKTOP_EYE, 0);
camera.layers.enable(1); // on a monitor, show the left-eye picture of 3D content

const stage = new THREE.Group(); // everything placed "in front of the user"
const env = new Environment();
const screen = new MediaScreen();
screen.glow.raycast = () => {};
const panel = new Panel({ w: 1500, h: 900, width: 1.2, anisotropy: renderer.capabilities.getMaxAnisotropy() });
panel.mesh.userData.grab = true;
stage.add(screen.group, panel.mesh);
scene.add(env.group, stage, screen.dome);

const input = new Input({ renderer, camera, scene, canvas });
input.targets.push(panel.mesh, screen.group);

// ---------- room: what the apps talk to ----------

let eye = DESKTOP_EYE;
let toast = null;
let saveTimer = 0;
let recenterIn = 0;

const fileInputs = { video: document.getElementById('file-video'), photo: document.getElementById('file-photo') };

const room = {
  settings: loadSettings(),
  screen,
  env,
  panel,
  apps: [],
  active: null,

  get presenting() {
    return renderer.xr.isPresenting;
  },

  refresh() {
    panel.invalidate();
  },

  notify(msg, kind = 'info') {
    toast = { msg, kind, until: performance.now() + 7000 };
    setPanelVisible(true);
    panel.invalidate();
  },

  saveSettings() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(room.settings));
      } catch {
        /* private mode: settings just don't persist */
      }
    }, 300);
  },

  showApp(id) {
    const app = room.apps.find((a) => a.id === id);
    if (!app || app === room.active) return;
    room.active?.deactivate();
    room.active = app;
    app.activate();
    panel.invalidate();
  },

  setFormat(fmt) {
    screen.setFormat(fmt);
    room.active?.onFormat?.(fmt);
    panel.invalidate();
  },

  /** Apply screen settings (size, distance, curvature). */
  applyLayout() {
    const s = room.settings;
    screen.width = s.width;
    screen.distance = s.distance;
    screen.curve = s.curve;
    screen.glowOn = s.glow;
    screen.rebuild();
    const H = s.width / screen._aspect();
    // Keep the bottom edge about 9° below eye level, but never push a huge screen up into the sky.
    const lift = Math.min(H / 2 - 0.158 * s.distance, H * 0.25);
    screen.group.position.set(0, eye + lift, -s.distance);
    screen.group.rotation.set(0, 0, 0);
  },

  /** Put the screen and the console in front of where the user is looking now. */
  recenter() {
    const p = new THREE.Vector3();
    const d = new THREE.Vector3();
    camera.getWorldPosition(p);
    camera.getWorldDirection(d);
    eye = p.y;
    stage.position.set(p.x, 0, p.z);
    stage.rotation.set(0, Math.atan2(-d.x, -d.z), 0);
    env.group.position.copy(stage.position);
    env.group.rotation.copy(stage.rotation);
    panel.mesh.position.set(0, eye - 0.62, -1.05);
    panel.mesh.rotation.set(-0.52, 0, 0);
    room.applyLayout();
    setPanelVisible(true);
  },

  exitVR() {
    renderer.xr.getSession()?.end();
  },

  pickFiles(kind) {
    fileInputs[kind].click();
    if (room.presenting) room.notify('Окно выбора файлов открылось на мониторе');
  },

  async pasteLink() {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      room.notify('Нет доступа к буферу обмена. Разрешите его в браузере или вставьте ссылку в строку вверху страницы.', 'warn');
      return;
    }
    if (!text.trim()) room.notify('Буфер обмена пуст — сначала скопируйте ссылку');
    else room.openLink(text);
  },

  /** YouTube link → YouTube app, image link → photos, anything else → video player. */
  openLink(text) {
    text = String(text).trim();
    const yt = parseYouTube(text);
    if (yt) return youtube.open(yt);
    if (/^[\w.-]+\.[a-z]{2,}\//i.test(text)) text = `https://${text}`;
    let u = null;
    try {
      u = new URL(text);
    } catch {
      /* handled below */
    }
    if (!u || !/^https?:$/.test(u.protocol)) {
      room.notify('Это не похоже на ссылку на YouTube, видео или фото', 'warn');
      return;
    }
    if (/\.(jpe?g|png|webp|avif|gif)$/i.test(u.pathname)) photos.addUrl(u.href);
    else video.addUrl(u.href);
  },
};

const video = new VideoApp(room);
const youtube = new YouTubeApp(room);
const mirror = new MirrorApp(room);
const photos = new PhotoApp(room);
const settingsApp = new SettingsApp(room);
room.apps = [video, youtube, mirror, photos, settingsApp];

function setPanelVisible(v) {
  if (panel.mesh.visible === v) return;
  panel.mesh.visible = v;
  if (!v) panel.pointerLeave();
  else panel.invalidate();
}

function setVolume(v) {
  v = Math.min(1, Math.max(0, v));
  room.settings.volume = v;
  for (const app of room.apps) app.transport?.setVolume(v);
  room.saveSettings();
  panel.invalidate();
}

function seekBy(seconds) {
  const tr = room.active?.transport;
  if (tr?.ready && Number.isFinite(tr.duration)) tr.seek(tr.time + seconds);
}

// ---------- console panel ----------

const PROJECTIONS = [
  { value: 'flat', label: 'Экран' },
  { value: '180', label: '180°' },
  { value: '360', label: '360°' },
];
const STEREO = [
  { value: 'mono', label: '2D' },
  { value: 'sbs', label: '3D SBS' },
  { value: 'tb', label: '3D TB' },
];

let clockText = '';
const clockNow = () => new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

panel.builder = (p) => {
  const W = p.w;
  const H = p.h;
  const M = 40;
  const app = room.active;
  const tr = app.transport;

  // tabs
  const tabW = 208;
  const tabH = 88;
  room.apps.forEach((a, i) => {
    p.button(`tab:${a.id}`, M + i * (tabW + 12), 30, tabW, tabH, {
      label: a.title,
      icon: a.icon,
      on: a === app,
      size: 28,
      iconSize: 34,
      onClick: () => room.showApp(a.id),
    });
  });
  clockText = clockNow();
  p.text(clockText, W - M - 124, 30 + tabH / 2, { size: 40, weight: 300, color: T.muted, align: 'right' });
  p.button('hide', W - M - 100, 30, 100, tabH, { icon: 'hide', onClick: () => setPanelVisible(false) });

  // app content
  const footerH = (app.media ? 92 : 0) + (tr ? 112 : 0);
  const content = { x: M, y: 148, w: W - 2 * M, h: H - 148 - 34 - footerH - (footerH ? 10 : 0) };
  app.build(p, content);

  let fy = H - 34 - footerH;

  // picture format
  if (app.media) {
    const off = !screen.media;
    p.text('Формат', M + 4, fy + 36, { size: 28, color: T.muted });
    p.segmented('fmt:p', M + 130, fy, 560, 72, PROJECTIONS, off ? null : screen.projection, (v) => room.setFormat({ projection: v }), { disabled: off });
    p.segmented('fmt:s', M + 720, fy, 470, 72, STEREO, off ? null : screen.stereo, (v) => room.setFormat({ stereo: v }), { disabled: off });
    p.button('center', W - M - 200, fy, 200, 72, { label: 'Центр', icon: 'target', size: 28, onClick: () => room.recenter() });
    fy += 92;
  }

  // transport
  if (tr) {
    const ready = tr.ready;
    const dur = tr.duration;
    const seekable = ready && Number.isFinite(dur) && dur > 0;
    const by = fy + 18;
    p.button('t:prev', M, by, 76, 76, { icon: 'prev', disabled: !ready, onClick: () => tr.prev() });
    p.button('t:rew', M + 84, by, 76, 76, { icon: 'rewind', disabled: !seekable, onClick: () => seekBy(-10) });
    p.button('t:play', M + 168, fy + 6, 100, 100, { icon: tr.playing ? 'pause' : 'play', primary: true, iconSize: 52, onClick: () => tr.toggle() });
    p.button('t:fwd', M + 276, by, 76, 76, { icon: 'forward', disabled: !seekable, onClick: () => seekBy(10) });
    p.button('t:next', M + 360, by, 76, 76, { icon: 'next', disabled: !ready, onClick: () => tr.next() });

    const sliding = p.drag?.id === 't:seek';
    const shown = sliding ? p.dragValue * dur : tr.time;
    const label = !ready ? '' : seekable ? `${formatTime(shown)} / ${formatTime(dur)}` : 'Прямой эфир';
    p.text(label, M + 462, fy + 56, { size: 28, color: T.muted, maxW: 250 });
    p.slider('t:seek', M + 720, fy + 16, 350, 80, seekable ? tr.time / dur : 0, (v, final) => final && tr.seek(v * dur), { disabled: !seekable });

    p.icon('volume', M + 1118, fy + 36, 40, T.muted);
    p.slider('t:vol', M + 1180, fy + 16, 220, 80, room.settings.volume, (v) => setVolume(v));
  }

  // toast
  if (toast) {
    const th = 104;
    const ty = content.y + content.h - th;
    p.box(M, ty, W - 2 * M, th, { fill: 'rgba(8, 11, 20, 0.97)', stroke: toast.kind === 'warn' ? T.warn : T.accent, radius: 24 });
    p.paragraph(toast.msg, M + 28, ty + 14, W - 2 * M - 56, { size: 26, color: T.text, lineH: 1.45 });
  }
};

// ---------- input wiring ----------

input.onIdleTrigger = () => setPanelVisible(true);
input.onButton = (name) => {
  if (name === 'a') room.active?.transport?.toggle();
  else if (name === 'b') setPanelVisible(!panel.mesh.visible);
};
input.onStick = (dir) => {
  if (dir === 'left') seekBy(-10);
  else if (dir === 'right') seekBy(10);
  else setVolume(room.settings.volume + (dir === 'up' ? 0.05 : -0.05));
};

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement || e.metaKey || e.ctrlKey) return;
  if (e.key === ' ') room.active?.transport?.toggle();
  else if (e.key === 'ArrowLeft') seekBy(-10);
  else if (e.key === 'ArrowRight') seekBy(10);
  else if (e.key === 'ArrowUp') setVolume(room.settings.volume + 0.05);
  else if (e.key === 'ArrowDown') setVolume(room.settings.volume - 0.05);
  else if (e.key === 'h' || e.key === 'р') setPanelVisible(!panel.mesh.visible);
  else return;
  e.preventDefault();
});

// ---------- page chrome ----------

const hint = document.getElementById('hint');
const fadeHint = () => hint.classList.add('faded');
setTimeout(fadeHint, 12000);
canvas.addEventListener('pointerdown', fadeHint, { once: true });

document.getElementById('link-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const el = document.getElementById('link-input');
  if (!el.value.trim()) return;
  room.openLink(el.value);
  el.value = '';
  el.blur();
});

const help = document.getElementById('help');
document.getElementById('help-btn').addEventListener('click', () => help.showModal());

fileInputs.video.addEventListener('change', (e) => {
  video.addFiles([...e.target.files]);
  e.target.value = '';
});
fileInputs.photo.addEventListener('change', (e) => {
  photos.addFiles([...e.target.files]);
  e.target.value = '';
});

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  document.body.classList.add('dropping');
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) document.body.classList.remove('dropping');
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dropping');
  const files = [...(e.dataTransfer?.files ?? [])];
  const images = files.filter((f) => f.type.startsWith('image/'));
  const videos = files.filter((f) => !f.type.startsWith('image/'));
  if (images.length) photos.addFiles(images);
  if (videos.length) video.addFiles(videos);
  if (!files.length) {
    const link = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
    if (link) room.openLink(link.split('\n')[0]);
  }
});

// ---------- WebXR ----------

const vrBtn = document.getElementById('vr-btn');
const statusEl = document.getElementById('xr-status');

function setStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.title = text;
  statusEl.className = `chip ${kind}`;
}

async function checkXR() {
  if (!navigator.xr) {
    setStatus('WebXR недоступен — режим предпросмотра', 'warn');
    return;
  }
  let ok = false;
  try {
    ok = await navigator.xr.isSessionSupported('immersive-vr');
  } catch {
    /* blocked by policy */
  }
  vrBtn.disabled = !ok;
  if (ok) setStatus('Шлем готов', 'ok');
  else setStatus('Шлем не найден — режим предпросмотра', 'warn');
}
navigator.xr?.addEventListener?.('devicechange', checkXR);

vrBtn.addEventListener('click', async () => {
  if (renderer.xr.isPresenting) return room.exitVR();
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    await renderer.xr.setSession(session);
  } catch (e) {
    setStatus(`Не удалось запустить VR: ${e.message}`, 'warn');
  }
});

renderer.xr.addEventListener('sessionstart', () => {
  camera.layers.disable(1); // each eye now gets its own layer from the XR cameras
  recenterIn = 10; // wait for real head poses
  vrBtn.textContent = 'Выйти из VR';
  setStatus('В VR', 'ok');
  for (const app of room.apps) app.onXR?.();
  panel.invalidate();
});

renderer.xr.addEventListener('sessionend', () => {
  camera.layers.enable(1);
  camera.position.set(0, DESKTOP_EYE, 0);
  camera.fov = DESKTOP_FOV;
  input.applyLook();
  resize();
  room.recenter();
  vrBtn.textContent = 'Войти в VR';
  checkXR();
  for (const app of room.apps) app.onXR?.();
  panel.invalidate();
});

function resize() {
  if (renderer.xr.isPresenting) return;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------- start ----------

env.set(room.settings.env);
resize();
room.recenter();
room.showApp('video');
checkXR();

let last = performance.now();
let slowTick = 0;

renderer.setAnimationLoop((t) => {
  const dt = Math.min(0.1, (t - last) / 1000);
  last = t;

  if (recenterIn > 0 && --recenterIn === 0) room.recenter();

  input.update(t);

  if (t - slowTick > 250) {
    slowTick = t;
    if (toast && t > toast.until) {
      toast = null;
      panel.invalidate();
    }
    if (panel.mesh.visible && (room.active.transport?.playing || clockNow() !== clockText)) panel.invalidate();
  }

  env.setHidden(screen.immersive);
  screen.update(camera, dt, t);
  env.update(t);
  if (panel.mesh.visible) panel.update();
  renderer.render(scene, camera);
});

// Handy for debugging from the console.
window.room = room;
