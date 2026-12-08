// PS VR2 Room — a WebXR room with a big screen and a console of apps.
import * as THREE from 'three';
import { Panel, T, formatTime } from './ui.js';
import { MediaScreen } from './screen.js';
import { matchVideoRefresh } from './video-refresh.js';
import { Environment } from './env.js';
import { Input } from './input.js';
import { GamesApp } from './apps/games.js';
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

const SETTINGS_KEY = 'psvr2room.v2';
const DEFAULTS = { env: 'room', width: 4.2, distance: 3.4, curve: 0.5, glow: true, volume: 0.8, ytHistory: [] };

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

const DESKTOP_EYE = 1.2; // sitting on the sofa
const DESKTOP_FOV = 80;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(DESKTOP_FOV, 1, 0.05, 600);
camera.position.set(0, DESKTOP_EYE, 0);
camera.layers.enable(1); // on a monitor, show the left-eye picture of 3D content

// The user's body: the camera and the controllers ride on this group. Walking and
// turning move the rig; the room, the screen and the console stay where they are.
const rig = new THREE.Group();
rig.add(camera);

const stage = new THREE.Group(); // the screen and the console; the sofa is at its origin
const env = new Environment();
const screen = new MediaScreen();
screen.glow.raycast = () => {};
const panel = new Panel({ w: 1500, h: 900, width: 1.2, anisotropy: renderer.capabilities.getMaxAnisotropy() });
panel.mesh.userData.grab = true;
stage.add(screen.group, panel.mesh);
scene.add(env.group, stage, screen.dome, rig);

// The light the TV throws into the living room, coloured by the picture.
const tvLight = new THREE.PointLight(0xffffff, 0, 11, 1.6);
tvLight.position.set(0, 0, 0.8);
screen.group.add(tvLight);

const input = new Input({
  renderer, camera, scene, rig, canvas, xrMouseSurface: document.getElementById('xr-mouse-surface'),
});
input.targets.push(panel.mesh, screen.group, env.living.props.group);
input.reachable = env.living.props.props.map((p) => p.root);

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
    const H = screen.height;
    // Keep the bottom edge about 9° below eye level, but never push a huge screen up into the sky.
    const lift = Math.min(H / 2 - 0.158 * s.distance, H * 0.25);
    const y = eye + lift;
    if (screen.group.parent === stage) {
      screen.group.position.set(0, y, -s.distance);
      screen.group.rotation.set(0, 0, 0);
    }
    // The living room is fitted around the screen (leave headroom for 4:3 pictures).
    env.living.layout({
      screenW: s.width,
      screenTop: y + Math.max(H, s.width * 0.75) / 2,
      screenBottom: y - H / 2,
      distance: s.distance,
    });
    keepInside();
  },

  /**
   * Bring the user back to the sofa, facing the screen, with the console at hand.
   * The room does not move: the rig is shifted so that the head ends up over the seat.
   */
  recenter() {
    const yaw = headingOf(_v.set(0, 0, -1).applyQuaternion(camera.quaternion)); // within the rig
    rig.rotation.set(0, -yaw, 0);
    _v.copy(camera.position).applyAxisAngle(UP, -yaw);
    rig.position.set(-_v.x, 0, -_v.z);
    eye = camera.position.y;
    room.applyLayout();
    summonPanel();
    setPanelVisible(true);
  },

  resetProps() {
    env.living.resetProps();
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

screen.onMediaChange = () => room.applyLayout();

const video = new VideoApp(room);
const youtube = new YouTubeApp(room);
const mirror = new MirrorApp(room);
const photos = new PhotoApp(room);
const settingsApp = new SettingsApp(room);
const gameButton = document.getElementById('games-btn');
let desktopLookBeforeRide;
const games = new GamesApp(room, {
  rig, camera, setVolume,
  enter() {
    if (!renderer.xr.isPresenting) {
      desktopLookBeforeRide = { yaw: input.yaw, pitch: input.pitch };
      input.yaw = input.pitch = 0;
      input.applyLook();
    }
    input.suspendRoomInput();
    recenterIn = 0;
    keys.clear();
    document.body.classList.add('on-coaster');
    gameButton.textContent = 'В комнату';
  },
  leave() {
    if (desktopLookBeforeRide) {
      Object.assign(input, desktopLookBeforeRide);
      if (!renderer.xr.isPresenting) input.applyLook();
      desktopLookBeforeRide = null;
    }
    document.body.classList.remove('on-coaster');
    input.roomInput = true;
    gameButton.textContent = 'Игры';
    summonPanel();
    setPanelVisible(true);
  },
});
room.apps = [video, youtube, mirror, photos, games, settingsApp];
gameButton.addEventListener('click', () => {
  if (games.playing) games.stop();
  else {
    room.showApp('games');
    summonPanel();
    setPanelVisible(true);
  }
  gameButton.blur();
});

function setPanelVisible(v) {
  if (panel.mesh.visible === v) return;
  panel.mesh.visible = v;
  if (!v) panel.pointerLeave();
  else panel.invalidate();
}

// ---------- moving around ----------

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _head = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const keys = new Set();
const WALK_SPEED = 1.7; // m/s
const RUN_SPEED = 3.4;
const SNAP_TURN = Math.PI / 6;

/** Compass heading of a direction: 0 looks at the screen (−Z), positive turns left. */
function headingOf(dir) {
  return Math.atan2(-dir.x, -dir.z);
}

/** Never let the head leave the room. */
function keepInside() {
  camera.getWorldPosition(_head);
  const b = env.bounds();
  rig.position.x += Math.min(Math.max(_head.x, b.minX), b.maxX) - _head.x;
  rig.position.z += Math.min(Math.max(_head.z, b.minZ), b.maxZ) - _head.z;
}

function walk(dt) {
  let mx = input.move.x + Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
  let my = input.move.y + Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
  if (!mx && !my) return;
  camera.getWorldDirection(_fwd);
  _fwd.y = 0;
  if (_fwd.lengthSq() < 1e-6) return;
  _fwd.normalize();
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const step = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN_SPEED : WALK_SPEED) * dt;
  // forward is _fwd, right is (−fwd.z, 0, fwd.x)
  rig.position.x += (_fwd.x * my - _fwd.z * mx) * step;
  rig.position.z += (_fwd.z * my + _fwd.x * mx) * step;
  keepInside();
}

/** Turn the body on the spot (around the head, not around the rig's origin). */
function turn(angle) {
  camera.getWorldPosition(_head);
  rig.rotation.y += angle;
  camera.getWorldPosition(_v);
  rig.position.x += _head.x - _v.x;
  rig.position.z += _head.z - _v.z;
}

/** Put the console within reach, in front of where the user is and looks now. */
function summonPanel() {
  if (panel.mesh.parent !== stage) return; // being carried
  camera.getWorldPosition(_head);
  camera.getWorldDirection(_fwd);
  const yaw = headingOf(_fwd);
  panel.mesh.position.set(_head.x - Math.sin(yaw) * 1.05, _head.y - 0.62, _head.z - Math.cos(yaw) * 1.05);
  panel.mesh.rotation.set(-0.52, yaw, 0, 'YXZ');
}

function panelAtHand() {
  camera.getWorldPosition(_head);
  camera.getWorldDirection(_fwd);
  panel.mesh.getWorldPosition(_v).sub(_head);
  _v.y = 0;
  const d = _v.length();
  return d < 1.8 && _v.dot(_fwd) / (d || 1) > 0.2;
}

/** Hide the console if it is at hand; otherwise call it over. */
function togglePanel() {
  if (panel.mesh.visible && panelAtHand()) {
    setPanelVisible(false);
  } else {
    summonPanel();
    setPanelVisible(true);
  }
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
  if (tr?.ready && Number.isFinite(tr.duration) && tr.duration > 0) tr.seek(tr.time + seconds);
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

const PACKING = ['auto', 'half', 'full'];
const PACKING_LABEL = { auto: 'Авто', half: 'Half', full: 'Full' };

let clockText = '';
let panelSecond = -1;
const clockFormat = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const clockNow = () => clockFormat.format(Date.now());

panel.builder = (p) => {
  const W = p.w;
  const H = p.h;
  const M = 40;
  const app = room.active;
  const tr = app.transport;

  // tabs
  const tabW = 178;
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
    p.segmented('fmt:p', M + 130, fy, 405, 72, PROJECTIONS, off ? null : screen.projection, (v) => room.setFormat({ projection: v }), { disabled: off });
    p.segmented('fmt:s', M + 556, fy, 440, 72, STEREO, off ? null : screen.stereo, (v) => room.setFormat({ stereo: v }), { disabled: off });
    if (!off && screen.stereo !== 'mono' && screen.projection === 'flat') {
      p.button('fmt:packing', M + 1012, fy, 180, 72, {
        label: PACKING_LABEL[screen.packing],
        onClick: () => room.setFormat({ packing: PACKING[(PACKING.indexOf(screen.packing) + 1) % PACKING.length] }),
      });
    }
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
    const time = tr.time;
    const shown = sliding ? p.dragValue * dur : time;
    panelSecond = Math.floor(time);
    const live = ready && (dur === Infinity || (dur === 0 && tr.playing));
    const label = !ready ? '' : seekable ? `${formatTime(shown)} / ${formatTime(dur)}` : live ? 'Прямой эфир' : '';
    p.text(label, M + 462, fy + 56, { size: 28, color: T.muted, maxW: 250 });
    p.slider('t:seek', M + 720, fy + 16, 350, 80, seekable ? time / dur : 0, (v, final) => final && tr.seek(v * dur), { disabled: !seekable });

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

input.onIdleTrigger = () => {
  if (games.playing) return games.ride.collect();
  if (panel.mesh.visible) return;
  summonPanel();
  setPanelVisible(true);
};
input.onButton = (name) => {
  if (games.playing) return name === 'a' ? games.pause() : games.stop();
  if (name === 'a') room.active?.transport?.toggle();
  else if (name === 'b') togglePanel();
};
input.onStick = (dir) => {
  if (games.playing) {
    if (dir === 'up' || dir === 'down') setVolume(room.settings.volume + (dir === 'up' ? 0.05 : -0.05));
    return;
  }
  if (dir === 'left') turn(SNAP_TURN);
  else if (dir === 'right') turn(-SNAP_TURN);
  else setVolume(room.settings.volume + (dir === 'up' ? 0.05 : -0.05));
};
env.living.onRemote = () => room.active?.transport?.toggle();

// Keys are matched by position (e.code), so they work in any keyboard layout.
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement || e.metaKey || e.ctrlKey || e.altKey) return;
  if (games.playing) {
    if (!e.repeat) {
      if (e.code === 'Escape') games.stop();
      if (e.code === 'KeyP') games.pause();
      if (e.code === 'Space') games.ride.collect();
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown') setVolume(room.settings.volume + (e.code === 'ArrowUp' ? 0.05 : -0.05));
    }
    if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    return;
  }
  keys.add(e.code);
  if (e.code === 'Space') room.active?.transport?.toggle();
  else if (e.code === 'ArrowLeft') seekBy(-10);
  else if (e.code === 'ArrowRight') seekBy(10);
  else if (e.code === 'ArrowUp') setVolume(room.settings.volume + 0.05);
  else if (e.code === 'ArrowDown') setVolume(room.settings.volume - 0.05);
  else if (e.code === 'KeyH' && !e.repeat) togglePanel();
  else if (e.code === 'KeyQ') turn(SNAP_TURN / 2);
  else if (e.code === 'KeyE') turn(-SNAP_TURN / 2);
  else if (e.code === 'KeyR' && !e.repeat) room.recenter();
  else return;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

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
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) document.body.classList.remove('dropping');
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

let startingXR = false;

async function checkXR() {
  if (startingXR || renderer.xr.isPresenting) return;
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
  if (startingXR || renderer.xr.isPresenting) return;
  vrBtn.disabled = !ok;
  if (ok) setStatus('Шлем готов', 'ok');
  else setStatus('Шлем не найден — режим предпросмотра', 'warn');
}
navigator.xr?.addEventListener?.('devicechange', checkXR);

vrBtn.addEventListener('click', async () => {
  if (renderer.xr.isPresenting) return room.exitVR();
  if (startingXR) return;
  startingXR = true;
  vrBtn.disabled = true;
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    await renderer.xr.setSession(session);
  } catch (e) {
    if (session) await session.end().catch(() => {});
    setStatus(`Не удалось запустить VR: ${e.message}`, 'warn');
  } finally {
    startingXR = false;
    vrBtn.disabled = false;
  }
});

renderer.xr.addEventListener('sessionstart', () => {
  games.stop();
  matchVideoRefresh(renderer.xr.getSession(), video.video);
  camera.layers.disable(1); // each eye now gets its own layer from the XR cameras
  recenterIn = 10; // wait for real head poses
  vrBtn.textContent = 'Выйти из VR';
  setStatus('В VR', 'ok');
  for (const app of room.apps) app.onXR?.();
  panel.invalidate();
});

renderer.xr.addEventListener('sessionend', () => {
  games.stop();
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
let dim = 1;

renderer.setAnimationLoop((t) => {
  const dt = Math.max(0, Math.min(0.1, (t - last) / 1000));
  last = t;

  if (games.playing) {
    if (games.ride.update(dt)) games.stop(true);
    else {
      games.ride.car.updateMatrixWorld(true);
      input.update(t);
      if (games.playing) renderer.render(games.ride.scene, camera);
      return;
    }
  }
  if (recenterIn > 0 && --recenterIn === 0) room.recenter();

  walk(dt);
  rig.updateMatrixWorld(true); // controllers and camera where they are this frame
  input.update(t);

  if (t - slowTick > 250) {
    slowTick = t;
    if (toast && t > toast.until) {
      toast = null;
      panel.invalidate();
    }
    if (panel.mesh.visible) {
      const tr = room.active.transport;
      if ((tr?.playing && Number.isFinite(tr.duration) && Math.floor(tr.time) !== panelSecond) || clockNow() !== clockText) panel.invalidate();
    }
  }

  env.setHidden(screen.immersive);
  screen.update(camera, dt, t, env.inRoom);
  env.update(t, dt);

  // Living room mood: the lights go down while something is playing, and the TV lights the room.
  const watching = !!screen.media && (room.active.transport ? room.active.transport.playing : true);
  dim += ((watching ? 0.3 : 1) - dim) * Math.min(1, dt * 1.5);
  env.living.setDim(Math.round(dim * 50) / 50);
  tvLight.color.copy(screen.tint);
  tvLight.intensity = env.inRoom ? 2.4 * screen.displayWidth * screen.height : 0;
  if (panel.mesh.visible) panel.update();
  renderer.render(scene, camera);
});

// Handy for debugging from the console.
window.room = room;
window.rig = rig;
