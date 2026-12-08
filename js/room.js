// The living room: walls, a sofa in front of the TV, furniture, lamps and a few
// things to pick up. Built from code, no model files. The origin is the middle
// of the sofa seat on the floor; the TV is towards −Z.
//
// The room is fitted around the screen: `layout()` moves the TV wall, the side
// walls and the ceiling so that any screen size and distance fits inside.
import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/RoundedBoxGeometry.js';
import { Prop, PropWorld } from './props.js';

const SEAT_TOP = 0.45;
const TABLE_TOP = 0.425;
const STAND_TOP = 0.46;
const SIDE_TOP = 0.535;
const BACK_WALL = 2.6;

// ---------- small helpers ----------

const lambert = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, ...opts });

function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}
const box = (w, h, d, material, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z);
const rbox = (w, h, d, r, material, x, y, z) => mesh(new RoundedBoxGeometry(w, h, d, 3, r), material, x, y, z);
const cyl = (rt, rb, h, material, x, y, z, seg = 24) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material, x, y, z);

function canvasTexture(w, h, draw, { repeat = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Small deterministic random generator so the room looks the same every visit.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------- textures ----------

function woodTexture() {
  const rand = rng(7);
  const tones = ['#8a5c3b', '#96673f', '#7d5335', '#a06e45', '#8f6240'];
  return canvasTexture(
    1024,
    1024,
    (ctx, w, h) => {
      const plank = w / 8;
      for (let col = 0; col < 8; col++) {
        const x = col * plank;
        let y = -rand() * 500;
        while (y < h) {
          const len = 300 + rand() * 420;
          const tone = tones[Math.floor(rand() * tones.length)];
          const grains = Array.from({ length: 16 }, () => [rand() * plank, 1 + rand() * 2.5, 0.03 + rand() * 0.07]);
          // each plank is drawn wrapped so the tile repeats without a seam
          for (const oy of [y, y - h, y + h]) {
            ctx.fillStyle = tone;
            ctx.fillRect(x, oy, plank, len);
            for (const [gx, gw, ga] of grains) {
              ctx.fillStyle = `rgba(40, 20, 8, ${ga})`;
              ctx.fillRect(x + gx, oy, gw, len);
            }
            ctx.fillStyle = 'rgba(20, 10, 4, 0.5)';
            ctx.fillRect(x, oy, plank, 2);
          }
          y += len;
        }
        ctx.fillStyle = 'rgba(20, 10, 4, 0.45)';
        ctx.fillRect(x, 0, 2, h);
      }
    },
    { repeat: true },
  );
}

function rugTexture() {
  return canvasTexture(512, 720, (ctx, w, h) => {
    ctx.fillStyle = '#e6dccb';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2f5d6b';
    ctx.lineWidth = 16;
    ctx.strokeRect(30, 30, w - 60, h - 60);
    ctx.strokeStyle = '#c4664a';
    ctx.lineWidth = 5;
    ctx.strokeRect(58, 58, w - 116, h - 116);
    // a band of diamonds down the middle
    for (let i = 0; i < 6; i++) {
      const cy = 110 + i * 100;
      ctx.beginPath();
      ctx.moveTo(w / 2, cy - 42);
      ctx.lineTo(w / 2 + 70, cy);
      ctx.lineTo(w / 2, cy + 42);
      ctx.lineTo(w / 2 - 70, cy);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? '#2f5d6b' : '#d8a13a';
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(47, 93, 107, 0.5)';
    for (let i = 0; i < 13; i++) {
      ctx.fillRect(96, 100 + i * 43, 60, 6);
      ctx.fillRect(w - 156, 100 + i * 43, 60, 6);
    }
  });
}

function windowTexture() {
  const rand = rng(21);
  return canvasTexture(512, 360, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0a1030');
    sky.addColorStop(0.5, '#2a2a5e');
    sky.addColorStop(0.8, '#b9577a');
    sky.addColorStop(1, '#f2975d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + rand() * 0.6})`;
      ctx.fillRect(rand() * w, rand() * h * 0.45, 1.5, 1.5);
    }
    // skyline
    let x = 0;
    while (x < w) {
      const bw = 26 + rand() * 46;
      const bh = 50 + rand() * 130;
      ctx.fillStyle = '#080b17';
      ctx.fillRect(x, h - bh, bw, bh);
      for (let wy = h - bh + 8; wy < h - 6; wy += 11) {
        for (let wx = x + 5; wx < x + bw - 6; wx += 9) {
          if (rand() < 0.35) {
            ctx.fillStyle = rand() < 0.8 ? '#ffd58a' : '#9fd0ff';
            ctx.fillRect(wx, wy, 4, 5);
          }
        }
      }
      x += bw + 2;
    }
  });
}

function artTexture(kind) {
  return canvasTexture(512, 640, (ctx, w, h) => {
    ctx.fillStyle = '#efe6d6';
    ctx.fillRect(0, 0, w, h);
    if (kind === 0) {
      const dots = [
        ['#c4664a', 200, 250, 150],
        ['#2f5d6b', 320, 330, 130],
        ['#d8a13a', 230, 430, 110],
      ];
      ctx.globalAlpha = 0.88;
      for (const [c, x, y, r] of dots) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#d8a13a';
      ctx.beginPath();
      ctx.arc(w / 2, 250, 95, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 16;
      const hills = ['#2f5d6b', '#3f7a86', '#c4664a'];
      hills.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(0, 400 + i * 60);
        ctx.bezierCurveTo(w * 0.3, 320 + i * 70, w * 0.6, 470 + i * 50, w, 380 + i * 65);
        ctx.lineTo(w, h);
        ctx.fill();
      });
    }
  });
}

function blobTexture() {
  return canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

function stripesTexture() {
  return canvasTexture(256, 64, (ctx, w, h) => {
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? '#f4efe6' : '#cf3b33';
      ctx.fillRect((i * w) / 12, 0, w / 12 + 1, h);
    }
  });
}

function ballTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#d9722b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2a1a10';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    for (const x of [0, w / 4, w / 2, (3 * w) / 4, w]) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    ctx.stroke();
  });
}

// ---------- the room ----------

export class LivingRoom {
  constructor() {
    this.group = new THREE.Group();
    this.props = new PropWorld();
    this.onRemote = null; // trigger pressed while holding the TV remote
    this.walk = { minX: -3, maxX: 3, minZ: -3, maxZ: 2 };
    this._layoutKey = '';
    this._L = null;
    this._dim = 1;

    this._shell();
    this._sofa();
    this._furniture();
    this._lights();
    this._props();
    this.group.add(this.props.group);

    this.layout({ screenW: 4.2, screenTop: 2.6, screenBottom: 0.7, distance: 3.4 });
  }

  // ----- construction -----

  _shell() {
    const wallMat = lambert(0xd9d1c5);
    const accentMat = lambert(0x333e4b);
    // Walls and floor are split into small quads: very large triangles that cross
    // the camera's near plane interpolate badly on some drivers.
    const quad = () => new THREE.PlaneGeometry(1, 1, 14, 8);

    this.woodMap = woodTexture();
    this.floor = mesh(new THREE.PlaneGeometry(1, 1, 16, 16), lambert(0xffffff, { map: this.woodMap }));
    this.floor.rotation.x = -Math.PI / 2;

    this.ceiling = mesh(quad(), lambert(0xf1ece3));
    this.ceiling.rotation.x = Math.PI / 2;

    this.wallFront = mesh(quad(), accentMat);
    this.wallBack = mesh(quad(), wallMat);
    this.wallBack.rotation.y = Math.PI;
    this.wallLeft = mesh(quad(), wallMat);
    this.wallLeft.rotation.y = Math.PI / 2;
    this.wallRight = mesh(quad(), wallMat);
    this.wallRight.rotation.y = -Math.PI / 2;

    // skirting boards
    const skirt = lambert(0xf3efe8);
    this.skirts = [0, 1, 2, 3].map(() => box(1, 0.09, 0.02, skirt, 0, 0.045, 0));

    this.group.add(this.floor, this.ceiling, this.wallFront, this.wallBack, this.wallLeft, this.wallRight, ...this.skirts);

    // window with an evening city behind it (left wall)
    const win = new THREE.Group();
    const view = mesh(new THREE.PlaneGeometry(1.9, 1.3), new THREE.MeshBasicMaterial({ map: windowTexture(), toneMapped: false }));
    const frameMat = lambert(0xf6f3ee);
    win.add(
      view,
      box(2.02, 0.07, 0.08, frameMat, 0, 0.685, 0.02),
      box(2.02, 0.07, 0.08, frameMat, 0, -0.685, 0.02),
      box(0.07, 1.44, 0.08, frameMat, -0.975, 0, 0.02),
      box(0.07, 1.44, 0.08, frameMat, 0.975, 0, 0.02),
      box(0.04, 1.3, 0.05, frameMat, 0, 0, 0.02),
      box(2.2, 0.04, 0.2, frameMat, 0, -0.73, 0.08), // sill
    );
    win.rotation.y = Math.PI / 2;
    this.window = win;

    // pictures
    const frame = (tex, w, h) => {
      const g = new THREE.Group();
      g.add(box(w + 0.06, h + 0.06, 0.03, lambert(0x1c1c1f), 0, 0, 0), mesh(new THREE.PlaneGeometry(w, h), lambert(0xffffff, { map: tex }), 0, 0, 0.017));
      return g;
    };
    this.art = [frame(artTexture(0), 0.72, 0.9), frame(artTexture(1), 0.72, 0.9)];
    this.art[0].rotation.y = Math.PI;
    this.art[1].rotation.y = Math.PI;

    // ceiling lamp (the light itself is in _lights)
    this.ceilingLamp = cyl(0.3, 0.3, 0.04, new THREE.MeshBasicMaterial({ color: 0xffeccc, toneMapped: false }), 0, 0, 0, 32);

    this.group.add(win, ...this.art, this.ceilingLamp);
  }

  _sofa() {
    const body = lambert(0x47607a);
    const cushion = lambert(0x587792);
    const wood = lambert(0x2a1d15);
    const g = new THREE.Group();
    g.add(
      rbox(2.3, 0.24, 0.92, 0.05, body, 0, 0.2, 0.1), // base
      rbox(1.12, 0.15, 0.7, 0.06, cushion, -0.57, 0.375, 0.0), // seat cushions
      rbox(1.12, 0.15, 0.7, 0.06, cushion, 0.57, 0.375, 0.0),
      rbox(2.3, 0.64, 0.2, 0.07, body, 0, 0.6, 0.47), // back
      rbox(0.24, 0.5, 0.92, 0.07, body, -1.27, 0.37, 0.1), // arms
      rbox(0.24, 0.5, 0.92, 0.07, body, 1.27, 0.37, 0.1),
    );
    for (const x of [-0.57, 0.57]) {
      const back = rbox(1.08, 0.44, 0.17, 0.07, cushion, x, 0.68, 0.335);
      back.rotation.x = -0.14;
      g.add(back);
    }
    for (const [x, z] of [[-1.2, -0.28], [1.2, -0.28], [-1.2, 0.48], [1.2, 0.48]]) g.add(cyl(0.025, 0.02, 0.09, wood, x, 0.045, z, 10));
    this.group.add(g);

    const s = this.props;
    s.solid(-1.15, 0, -0.36, 1.15, SEAT_TOP, 0.56); // seat
    s.solid(-1.15, 0, 0.3, 1.15, 0.92, 0.58); // back
    s.solid(-1.39, 0, -0.36, -1.15, 0.62, 0.56); // arms
    s.solid(1.15, 0, -0.36, 1.39, 0.62, 0.56);
  }

  _furniture() {
    const darkWood = lambert(0x4a3020);
    const metal = lambert(0x1a1b1e);
    const blob = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, toneMapped: false });
    const shadow = (w, d, x, z, y = 0.004) => {
      const m = mesh(new THREE.PlaneGeometry(w, d), blob, x, y, z);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 1;
      return m;
    };

    // rug
    this.rug = mesh(new THREE.PlaneGeometry(2.0, 2.8), lambert(0xffffff, { map: rugTexture() }), 0, 0.006, -1.5);
    this.rug.rotation.set(-Math.PI / 2, 0, Math.PI / 2);

    // coffee table
    const table = (this.table = new THREE.Group());
    table.add(rbox(1.15, 0.05, 0.62, 0.02, darkWood, 0, 0.4, 0), box(1.0, 0.02, 0.5, darkWood, 0, 0.14, 0), shadow(1.5, 0.95, 0, 0, 0.012));
    for (const [x, z] of [[-0.52, -0.26], [0.52, -0.26], [-0.52, 0.26], [0.52, 0.26]]) table.add(box(0.035, 0.4, 0.035, metal, x, 0.2, z));
    this.tableSolid = this.props.solid(0, 0, 0, 0, 0, 0);

    // TV stand with a soundbar and a set-top box
    const stand = (this.stand = new THREE.Group());
    const topThickness = 0.02;
    const baseY = 0.06;
    const bodyHeight = STAND_TOP - topThickness - baseY;
    this.standBody = rbox(1, bodyHeight, 0.42, 0.02, darkWood, 0, baseY + bodyHeight / 2, 0);
    this.standTop = box(1, topThickness, 0.44, lambert(0x6b4a34), 0, STAND_TOP - topThickness / 2, 0);
    this.standShadow = shadow(1, 0.8, 0, 0);
    stand.add(this.standBody, this.standTop, this.standShadow, rbox(0.9, 0.06, 0.09, 0.02, metal, 0, STAND_TOP + 0.03, 0.12), rbox(0.26, 0.05, 0.2, 0.015, lambert(0xe9e6e0), 0.62, STAND_TOP + 0.025, 0.04));
    this.standSolid = this.props.solid(0, 0, 0, 0, 0, 0);

    // side table by the left arm of the sofa
    const side = new THREE.Group();
    side.add(cyl(0.27, 0.27, 0.03, darkWood, 0, 0.52, 0, 32), cyl(0.02, 0.02, 0.5, metal, 0, 0.26, 0, 10), cyl(0.17, 0.19, 0.02, metal, 0, 0.01, 0, 24), shadow(0.7, 0.7, 0, 0));
    side.position.set(-1.78, 0, 0.12);
    this.props.solid(-2.03, 0, -0.13, -1.53, SIDE_TOP, 0.37);

    // floor lamp behind the right arm
    const lamp = (this.lamp = new THREE.Group());
    const shade = mesh(
      new THREE.CylinderGeometry(0.15, 0.23, 0.3, 28, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffdcaa, side: THREE.DoubleSide, toneMapped: false }),
      0,
      1.52,
      0,
    );
    lamp.add(cyl(0.16, 0.18, 0.025, metal, 0, 0.0125, 0), cyl(0.012, 0.012, 1.4, metal, 0, 0.7, 0, 8), shade, shadow(0.6, 0.6, 0, 0));
    lamp.position.set(1.95, 0, 0.75);

    // big plant in the corner by the TV
    const plant = (this.plant = new THREE.Group());
    const leaf = lambert(0x3a7d46, { flatShading: true });
    const leaf2 = lambert(0x2c6337, { flatShading: true });
    plant.add(cyl(0.2, 0.15, 0.38, lambert(0xb9694a), 0, 0.19, 0, 20), cyl(0.025, 0.035, 0.6, lambert(0x4a3524), 0, 0.65, 0, 8), shadow(0.9, 0.9, 0, 0));
    const blobs = [
      [0, 1.15, 0, 0.34],
      [0.22, 0.95, 0.1, 0.24],
      [-0.2, 0.98, -0.08, 0.26],
      [0.05, 1.42, -0.05, 0.25],
      [-0.1, 0.8, 0.2, 0.2],
    ];
    blobs.forEach(([x, y, z, r], i) => {
      const b = mesh(new THREE.IcosahedronGeometry(r, 1), i % 2 ? leaf2 : leaf, x, y, z);
      b.scale.y = 1.15;
      plant.add(b);
    });

    // bookshelf on the right wall
    const shelf = (this.shelf = new THREE.Group());
    const sw = 1.5; // along the wall
    const sh = 1.9;
    const sd = 0.28;
    const wood = lambert(0x6b4a34);
    shelf.add(box(sd, sh, 0.03, wood, 0, sh / 2, -sw / 2), box(sd, sh, 0.03, wood, 0, sh / 2, sw / 2), box(0.02, sh, sw, lambert(0x58402e), sd / 2 - 0.01, sh / 2, 0));
    const rand = rng(99);
    const palette = [0xc4664a, 0x2f5d6b, 0xd8a13a, 0xe9e1d2, 0x394a5c, 0x7a8c6a, 0x8c4a5a, 0x22252b];
    const levels = [0.02, 0.4, 0.78, 1.16, 1.54, 1.88];
    const books = [];
    levels.forEach((y, li) => {
      shelf.add(box(sd, 0.03, sw, wood, 0, y, 0));
      if (li === levels.length - 1) return;
      let z = -sw / 2 + 0.05;
      while (z < sw / 2 - 0.1) {
        if (rand() < 0.12) {
          z += 0.08 + rand() * 0.14; // a gap
          continue;
        }
        const t = 0.025 + rand() * 0.035;
        const h = 0.2 + rand() * 0.11;
        books.push({ y: y + 0.015 + h / 2, z: z + t / 2, t, h, color: palette[Math.floor(rand() * palette.length)] });
        z += t + 0.003;
      }
    });
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lambert(0xffffff), books.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    books.forEach((b, i) => {
      m.makeScale(0.19, b.h, b.t).setPosition(-0.02, b.y, b.z);
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, c.set(b.color));
    });
    shelf.add(inst, shadow(0.7, sw + 0.4, -0.1, 0));
    this.shelfSolid = this.props.solid(0, 0, 0, 0, 0, 0);

    this.sofaShadow = shadow(3.3, 1.7, 0, 0.12);
    this.group.add(this.rug, table, stand, side, lamp, plant, shelf, this.sofaShadow);
  }

  _lights() {
    this.hemi = new THREE.HemisphereLight(0xfff3e2, 0x4a3b30, 1.5);
    this.ceilingLight = new THREE.PointLight(0xffefd8, 14, 14, 1.7);
    this.lampLight = new THREE.PointLight(0xffc27a, 7, 8, 1.8);
    this.lampLight.position.set(1.95, 1.45, 0.75);
    this.moon = new THREE.DirectionalLight(0x9db4ff, 0.5);
    this.moon.position.set(-5, 3, -1);
    this.group.add(this.hemi, this.ceilingLight, this.lampLight, this.moon, this.moon.target);
  }

  _props() {
    const w = this.props;
    const onTableOr = (onTable, otherwise) => (L) => (L.tableOn ? onTable(L) : otherwise(L));

    // cushions
    const pillow = (color, x, yaw) => {
      const p = w.add(new Prop(rbox(0.44, 0.14, 0.44, 0.065, lambert(color), 0, 0, 0), { r: 0.07, bounce: 0.05, friction: 9 }));
      p.home = () => ({ pos: [x, SEAT_TOP + 0.07, 0.12], yaw });
    };
    pillow(0xd8a13a, 0.74, 0.25);
    pillow(0xc4664a, -0.8, -0.2);

    // TV remote: pressing the trigger while holding it toggles playback
    {
      const g = new THREE.Group();
      g.add(rbox(0.05, 0.024, 0.18, 0.01, lambert(0x1b1d22), 0, 0, 0), cyl(0.008, 0.008, 0.004, lambert(0xd0342c), 0, 0.013, -0.065, 12), cyl(0.014, 0.014, 0.003, lambert(0x8a8f99), 0, 0.013, -0.03, 16));
      for (let i = 0; i < 6; i++) g.add(cyl(0.005, 0.005, 0.003, lambert(0x5d626c), i % 2 ? 0.011 : -0.011, 0.013, 0.01 + Math.floor(i / 2) * 0.022, 8));
      const p = w.add(new Prop(g, { r: 0.012, bounce: 0.15, friction: 8, use: () => this.onRemote?.() }));
      p.home = onTableOr(
        (L) => ({ pos: [0.36, TABLE_TOP + 0.012, L.tableZ + 0.14], yaw: 0.35 }),
        () => ({ pos: [-0.25, SEAT_TOP + 0.012, -0.12], yaw: 0.35 }),
      );
    }

    // mug on the side table
    {
      const g = new THREE.Group();
      const handle = mesh(new THREE.TorusGeometry(0.024, 0.0065, 8, 20), lambert(0xe9e4d8), 0.045, 0, 0);
      g.add(cyl(0.04, 0.036, 0.095, lambert(0xe9e4d8), 0, 0, 0, 24), cyl(0.034, 0.034, 0.002, lambert(0x3a2416), 0, 0.0475, 0, 24), handle);
      const p = w.add(new Prop(g, { r: 0.0475, bounce: 0.2, friction: 7 }));
      p.home = () => ({ pos: [-1.78, SIDE_TOP + 0.0475, 0.12], yaw: 0.8 });
    }

    // popcorn
    {
      const g = new THREE.Group();
      g.add(mesh(new THREE.CylinderGeometry(0.085, 0.062, 0.16, 24, 1, true), lambert(0xffffff, { map: stripesTexture(), side: THREE.DoubleSide }), 0, -0.005, 0));
      g.add(cyl(0.062, 0.062, 0.004, lambert(0xcf3b33), 0, -0.083, 0, 24));
      const corn = lambert(0xf6e7b4, { flatShading: true });
      const rand = rng(5);
      for (let i = 0; i < 11; i++) {
        const a = rand() * Math.PI * 2;
        const rr = rand() * 0.055;
        g.add(mesh(new THREE.IcosahedronGeometry(0.022 + rand() * 0.008, 0), corn, Math.cos(a) * rr, 0.062 + rand() * 0.02, Math.sin(a) * rr));
      }
      const p = w.add(new Prop(g, { r: 0.085, bounce: 0.15, friction: 7 }));
      p.home = onTableOr(
        (L) => ({ pos: [-0.2, TABLE_TOP + 0.085, L.tableZ + 0.02], yaw: 0 }),
        () => ({ pos: [0.2, SEAT_TOP + 0.085, -0.05], yaw: 0 }),
      );
    }

    // books
    const book = (color, dx, dz, yaw) => {
      const g = new THREE.Group();
      g.add(box(0.15, 0.032, 0.21, lambert(color), 0, 0, 0), box(0.142, 0.024, 0.2, lambert(0xf3eee2), 0.006, 0, 0));
      const p = w.add(new Prop(g, { r: 0.016, bounce: 0.1, friction: 9 }));
      p.home = onTableOr(
        (L) => ({ pos: [dx, TABLE_TOP + 0.016, L.tableZ + dz], yaw }),
        (L) => ({ pos: [dx * 2, 0.016, -Math.min(1.2, L.distance - 0.8) + dz], yaw }),
      );
    };
    book(0x2f5d6b, -0.42, -0.14, 0.2);
    book(0xc4664a, 0.12, -0.17, -0.5);

    // toy cube
    {
      const faces = [0xd0342c, 0xe9812f, 0xf2d13a, 0x3f8f4f, 0x2f62b8, 0xf4f1ea].map((c) => lambert(c));
      const p = w.add(new Prop(mesh(new RoundedBoxGeometry(0.07, 0.07, 0.07, 2, 0.008), faces), { r: 0.035, bounce: 0.35, friction: 6 }));
      p.home = onTableOr(
        (L) => ({ pos: [0.44, TABLE_TOP + 0.035, L.tableZ - 0.16], yaw: 0.6 }),
        () => ({ pos: [0.9, 0.035, -0.8], yaw: 0.6 }),
      );
    }

    // balls
    {
      const big = w.add(new Prop(mesh(new THREE.SphereGeometry(0.12, 32, 20), lambert(0xffffff, { map: ballTexture() })), { r: 0.12, bounce: 0.72, friction: 0.9, ball: true }));
      big.home = (L) => ({ pos: [1.5, 0.12, -Math.min(1.0, L.distance - 0.8)], yaw: 0 });
      const small = w.add(new Prop(mesh(new THREE.SphereGeometry(0.034, 20, 14), lambert(0xcfe23a)), { r: 0.034, bounce: 0.68, friction: 1.0, ball: true }));
      small.home = (L) => ({ pos: [-1.05, 0.034, -Math.min(0.85, L.distance - 0.8)], yaw: 0 });
    }

    // a little cactus on the TV stand
    {
      const g = new THREE.Group();
      const green = lambert(0x4f8f55, { flatShading: true });
      const body = mesh(new THREE.IcosahedronGeometry(0.045, 1), green, 0, 0.035, 0);
      body.scale.set(1, 1.6, 1);
      g.add(cyl(0.05, 0.038, 0.08, lambert(0xe6dccb), 0, -0.06, 0, 18), body, mesh(new THREE.IcosahedronGeometry(0.02, 0), green, 0.045, 0.045, 0));
      const p = w.add(new Prop(g, { r: 0.1, bounce: 0.1, friction: 8 }));
      p.home = (L) => (L.standOn ? { pos: [-L.standW / 2 + 0.22, STAND_TOP + 0.1, L.standZ], yaw: 0 } : { pos: [-1.6, 0.1, -Math.min(1.5, L.distance - 0.6)], yaw: 0 });
    }
  }

  // ----- fitting the room around the screen -----

  /**
   * @param {object} o
   * @param {number} o.screenW      screen width, m
   * @param {number} o.screenTop    height of its top edge above the floor
   * @param {number} o.screenBottom height of its bottom edge above the floor
   * @param {number} o.distance     from the sofa to the screen
   */
  layout({ screenW, screenTop, screenBottom, distance }) {
    const W = Math.max(7.2, screenW + 2.6);
    const H = Math.max(3.0, screenTop + 0.45);
    const front = -(distance + 0.4);
    const back = BACK_WALL;
    const D = back - front;
    const zc = (front + back) / 2;
    const hw = W / 2;

    this.floor.scale.set(W, D, 1);
    this.floor.position.set(0, 0, zc);
    this.woodMap.repeat.set(W / 2, D / 2);
    this.ceiling.scale.set(W, D, 1);
    this.ceiling.position.set(0, H, zc);
    this.wallFront.scale.set(W, H, 1);
    this.wallFront.position.set(0, H / 2, front);
    this.wallBack.scale.set(W, H, 1);
    this.wallBack.position.set(0, H / 2, back);
    this.wallLeft.scale.set(D, H, 1);
    this.wallLeft.position.set(-hw, H / 2, zc);
    this.wallRight.scale.set(D, H, 1);
    this.wallRight.position.set(hw, H / 2, zc);

    const [sf, sb, sl, sr] = this.skirts;
    sf.scale.x = W;
    sf.position.set(0, 0.045, front + 0.01);
    sb.scale.x = W;
    sb.position.set(0, 0.045, back - 0.01);
    sl.scale.x = D;
    sl.rotation.y = Math.PI / 2;
    sl.position.set(-hw + 0.01, 0.045, zc);
    sr.scale.x = D;
    sr.rotation.y = Math.PI / 2;
    sr.position.set(hw - 0.01, 0.045, zc);

    this.window.position.set(-hw + 0.012, 1.6, Math.max(front + 1.4, -0.9));
    this.art[0].position.set(-1.1, 1.65, back - 0.02);
    this.art[1].position.set(1.1, 1.65, back - 0.02);
    this.ceilingLamp.position.set(0, H - 0.02, -1.0);
    this.ceilingLight.position.set(0, H - 0.35, -1.0);

    // coffee table: between the sofa and the TV, if there is room for it
    const tableOn = distance >= 2.7;
    const tableZ = -Math.min(1.9, Math.max(1.45, distance * 0.5));
    this.table.visible = tableOn;
    this.table.position.set(0, 0, tableZ);
    this.tableSolid.on = tableOn;
    this.tableSolid.min.set(-0.575, 0, tableZ - 0.31);
    this.tableSolid.max.set(0.575, TABLE_TOP, tableZ + 0.31);
    this.rug.position.z = tableOn ? tableZ + 0.25 : -Math.min(1.2, distance * 0.45);

    // TV stand: under the screen, unless the screen comes down too low
    const standOn = screenBottom > 0.54;
    const standW = Math.min(3.4, Math.max(1.4, screenW * 0.8));
    const standZ = -distance - 0.1;
    this.stand.visible = standOn;
    this.stand.position.set(0, 0, standZ);
    this.standBody.scale.x = standW;
    this.standTop.scale.x = standW + 0.04;
    this.standShadow.scale.set(standW + 0.5, 1, 1);
    this.standSolid.on = standOn;
    this.standSolid.min.set(-standW / 2, 0, standZ - 0.22);
    this.standSolid.max.set(standW / 2, STAND_TOP, standZ + 0.22);

    this.plant.position.set(-hw + 0.6, 0, front + 0.6);
    const shelfZ = Math.max(front + 1.3, -1.4);
    this.shelf.position.set(hw - 0.16, 0, shelfZ);
    this.shelfSolid.min.set(hw - 0.3, 0, shelfZ - 0.78);
    this.shelfSolid.max.set(hw, 1.9, shelfZ + 0.78);

    this.walk = { minX: -hw + 0.35, maxX: hw - 0.35, minZ: front + 0.5, maxZ: back - 0.35 };
    this.props.bounds = { minX: -hw, maxX: hw, minZ: front, maxZ: back, maxY: H };

    // Furniture moved? Then the things standing on it go back to their places.
    this._L = { tableOn, tableZ, standOn, standZ, standW, distance };
    const key = [tableOn, tableZ, standOn, standZ, standW].map((v) => (typeof v === 'number' ? v.toFixed(2) : v)).join('|');
    if (key !== this._layoutKey) {
      this._layoutKey = key;
      this.props.reset(this._L);
    }
  }

  resetProps() {
    this.props.reset(this._L);
  }

  /** 1 = lights on, lower = dimmed for watching. */
  setDim(f) {
    if (f === this._dim) return;
    this._dim = f;
    this.hemi.intensity = 1.5 * f;
    this.ceilingLight.intensity = 14 * f;
    this.lampLight.intensity = 7 * (0.45 + 0.55 * f);
    this.ceilingLamp.material.color.setScalar(0.25 + 0.75 * f).multiply(new THREE.Color(0xffeccc));
  }

  update(dt) {
    this.props.update(dt);
  }
}
