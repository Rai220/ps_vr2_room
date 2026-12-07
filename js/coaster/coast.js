import * as THREE from 'three';
import { Members } from './structure.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const C = (hex) => new THREE.Color(hex);
const SUN = V(-0.34, 0.075, -0.94).normalize();
const TAU = Math.PI * 2;

function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function seaNoise() {
  const n = 128,
    pixels = new Uint8Array(n * n * 4),
    rand = random(501);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = pixels[i + 1] = pixels[i + 2] = rand() * 255;
    pixels[i + 3] = 255;
  }
  const t = new THREE.DataTexture(pixels, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function atmosphere(scene, textures) {
  // Rotate the photographed sunset to line up with the light and its reflection on the sea.
  const skyTurn = 0.408;
  const panorama = textures.load(
    new URL('../../assets/coaster/sky.webp', import.meta.url).href,
    (texture) => {
      const thumbnail = document.createElement('canvas');
      thumbnail.width = 256;
      thumbnail.height = 128;
      thumbnail.getContext('2d').drawImage(texture.image, 0, 0, 256, 128);
      const reflection = new THREE.CanvasTexture(thumbnail);
      reflection.colorSpace = THREE.SRGBColorSpace;
      reflection.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = reflection;
      scene.environmentRotation.y = skyTurn * TAU;
      scene.environmentIntensity = 0.55;
      sky.visible = true;
    },
  );
  panorama.colorSpace = THREE.SRGBColorSpace;
  panorama.wrapS = THREE.RepeatWrapping;
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { panorama: { value: panorama }, turn: { value: skyTurn } },
    vertexShader: `varying vec3 ray;
      void main() {
        ray = (modelMatrix * vec4(position, 1.)).xyz - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `uniform sampler2D panorama; uniform float turn; varying vec3 ray;
      void main() {
        vec3 d = normalize(ray);
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5 + turn,
                       asin(clamp(d.y, -1., 1.)) * 0.31830989 + 0.5);
        gl_FragColor = texture2D(panorama, uv);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(385, 40, 20), material);
  sky.visible = false;
  sky.position.set(25, 9, -44);
  sky.renderOrder = -20;
  scene.add(sky);
}

function ocean(scene, noise) {
  const time = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      clock: time,
      grain: { value: noise },
      sunDir: { value: SUN },
      deep: { value: C(0x134556) },
      shallow: { value: C(0x36757f) },
      haze: { value: C(0xaeb4b4) },
    },
    vertexShader: `varying vec3 world;
      void main(){world=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
    fragmentShader: `uniform float clock; uniform sampler2D grain; uniform vec3 deep,shallow,haze,sunDir;
      varying vec3 world;
      void main(){
        vec2 p=world.xz; vec3 eye=normalize(cameraPosition-world);
        float range=length(cameraPosition-world);
        float noiseX=texture2D(grain,p*.0017).r*3.5;
        float noiseZ=texture2D(grain,p.yx*.0024).r*2.4;
        vec2 w=vec2(sin(.51*p.y+.15*p.x+clock*1.6+noiseX)+.49*sin(1.45*p.x+clock+noiseZ),
                    cos(.64*p.x-.41*p.y+clock*1.35+noiseZ)+.51*cos(1.39*p.y-clock*1.82+noiseX));
        vec2 n=vec2(texture2D(grain,p*.004+vec2(clock*.0013,0.)).r,
                    texture2D(grain,p*.009-vec2(0.,clock*.002)).r)-.5;
        float ripple=texture2D(grain,p*vec2(.033,.079)+clock*.003).r-.5;
        vec2 slope=w*vec2(.068,.083)+n*.17+ripple*vec2(.082,-.072)*(1.-smoothstep(25.,110.,range));
        vec3 normal=normalize(vec3(slope.x,1.,slope.y));
        float sheen=pow(1.-max(0.,dot(normal,eye)),3.);
        float glint=pow(max(0.,dot(normal,normalize(eye+sunDir))),95.);
        vec3 color=mix(deep,shallow,.45+n.y*.55)+sheen*vec3(.15,.19,.19)+glint*vec3(1.,.63,.31);
        float fog=smoothstep(85.,400.,range);
        gl_FragColor=vec4(mix(color,haze,fog*.86),1.);
        #include <colorspace_fragment>
      }`,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1250, 1250), mat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -1.25;
  scene.add(water);
  return time;
}

function cliffMaterial(textures) {
  const load = (file) => {
    const texture = textures.load(new URL('../../assets/coaster/' + file, import.meta.url).href);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  };
  const map = load('cliff.webp');
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map,
    normalMap: load('cliff-normal.jpg'),
    normalScale: new THREE.Vector2(0.78, 0.78),
    vertexColors: true,
    roughness: 0.93,
  });
}

function island(scene, material, x, z, rx, rz, height, seed, distant = false) {
  const count = distant ? 84 : 64;
  const profile = [
    [1.18, -3],
    [1.08, -0.6],
    [1.01, height * 0.12],
    [0.93, height * 0.29],
    [0.88, height * 0.48],
    [0.85, height * 0.63],
    [0.77, height * 0.79],
    [0.69, height * 0.91],
    [0.6, height * 0.98],
    [0.43, height],
    [0.23, height * 1.015],
    [0.07, height * 1.02],
  ];
  const vertices = [],
    colors = [],
    uvs = [],
    indices = [];
  const circumference = TAU * Math.sqrt((rx * rx + rz * rz) * 0.5);
  const repeats = Math.max(2, Math.round(circumference / 13));
  const tide = C(0x829c9c),
    stone = C(0xf5f0eb),
    scrub = C(0xa5b199);
  const tint = new THREE.Color();
  for (let band = 0; band < profile.length; band++) {
    const [scale, elevation] = profile[band];
    for (let i = 0; i <= count; i++) {
      const a = ((i % count) * TAU) / count;
      const headland =
        0.93 + 0.1 * Math.sin(3 * a + seed) + 0.07 * Math.cos(5 * a - seed) + 0.055 * Math.sin(9 * a + 1.3);
      const strata = 0.023 * Math.cos(13 * a + 0.48 * band + seed) + 0.018 * Math.sin(23 * a - 0.55 * band);
      const radius = scale * (headland + strata);
      const crest = distant
        ? 1 + 0.27 * Math.sin(2 * a + 0.4 * seed) + 0.13 * Math.cos(5 * a)
        : 1 + 0.085 * Math.cos(4 * a + seed);
      const bevel = THREE.MathUtils.smoothstep(scale, 0.34, 0.74);
      const y =
        elevation * (1 + (crest - 1) * bevel) + height * 0.021 * Math.sin(9 * a + 0.7 * band) * bevel;
      const px = x + rx * radius * Math.cos(a),
        pz = z + rz * radius * Math.sin(a);
      vertices.push(px, y, pz);
      tint
        .copy(tide)
        .lerp(stone, THREE.MathUtils.smoothstep(y, -0.7, 2.0))
        .lerp(scrub, THREE.MathUtils.smoothstep(y / height + 0.035 * Math.sin(9 * a), 0.74, 0.99));
      colors.push(tint.r, tint.g, tint.b);
      // Wrap the exposed strata and lay the texture across the crown.
      uvs.push((i / count) * repeats, (y + (1 - scale) * Math.min(rx, rz)) / 13);
      if (band === 0 || i === 0) continue;
      const d = vertices.length / 3 - 1,
        c = d - 1,
        b = d - count - 1,
        a0 = b - 1;
      indices.push(a0, c, b, b, c, d);
    }
  }
  const center = vertices.length / 3,
    lastRing = center - count - 1;
  vertices.push(x, height * 1.025, z);
  colors.push(scrub.r, scrub.g, scrub.b);
  uvs.push(repeats * 0.5, (height + Math.min(rx, rz)) / 13);
  for (let i = 0; i < count; i++) indices.push(lastRing + i, center, lastRing + i + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  scene.add(new THREE.Mesh(geometry, material));
}

function lighthouse(scene, m) {
  const x = -37,
    z = -132,
    base = 12.6;
  const stone = new THREE.MeshStandardMaterial({ color: 0xeed9b9, roughness: 0.82 });
  const red = new THREE.MeshStandardMaterial({ color: 0xa84430, roughness: 0.7 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x36474a, roughness: 0.57 });
  const light = new THREE.MeshBasicMaterial({ color: 0xffe2a6 });
  function tier(bottom, top, h, y, mat) {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, 24), mat);
    o.position.set(x, base + y + h / 2, z);
    scene.add(o);
  }
  tier(3, 2.8, 1.1, 0, iron);
  tier(2.58, 2.25, 6, 1.1, stone);
  tier(2.25, 1.96, 4.7, 7.1, red);
  tier(1.96, 1.69, 4.2, 11.8, stone);
  tier(1.7, 2.54, 0.7, 16, iron);
  tier(1.64, 1.64, 1.95, 16.7, light);
  tier(2.05, 0.14, 1.25, 18.65, red);
  for (let i = 0; i < 16; i++) {
    const a = (i * TAU) / 16,
      b = ((i + 1) * TAU) / 16;
    const rail = (ang, h) => V(x + 2.38 * Math.cos(ang), base + h, z + 2.38 * Math.sin(ang));
    m.beam(rail(a, 16.6), rail(a, 17.55), 0.08, iron);
    m.beam(rail(a, 17.55), rail(b, 17.55), 0.1, iron);
    if (i % 2 === 0)
      m.beam(
        V(x + 1.68 * Math.cos(a), base + 16.7, z + 1.68 * Math.sin(a)),
        V(x + 1.68 * Math.cos(a), base + 18.65, z + 1.68 * Math.sin(a)),
        0.12,
        iron,
      );
  }
  m.box(V(x + 6, base + 1.45, z + 1), 6.5, 3.0, 4.5, stone);
  for (const sign of [-1, 1]) {
    const rot = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), sign * 0.42);
    m.box(V(x + 6, base + 3.4, z + 1 + sign * 1.24), 7.0, 0.22, 2.8, red, rot);
  }
  m.box(V(x + 9.31, base + 1.65, z + 0.5), 0.06, 1.1, 1.0, iron);
  m.box(V(x + 9.32, base + 1.65, z + 0.5), 0.07, 0.87, 0.78, light);
}

function pineCrown() {
  const positions = [],
    colors = [];
  const randomBranch = random(394);
  const shaded = C(0x2a4240),
    lit = C(0x627968);
  for (let tier = 0; tier < 7; tier++) {
    const t = tier / 7,
      width = 0.245 * (1 - t),
      y = 0.13 + t * 0.78,
      ring = [];
    for (let i = 0; i < 23; i++) {
      const angle = (TAU * i) / 23 + tier * 0.62;
      const spread = width * (i % 2 === 0 ? 1 : 0.56) * (0.83 + 0.25 * randomBranch());
      ring.push(
        V(spread * Math.cos(angle), y + (i % 2 === 0 ? -0.07 : 0.03) * (1 - t), spread * Math.sin(angle)),
      );
    }
    const tip = V(0, y + 0.27 * (1 - t) + 0.11, 0),
      underside = V(0, y - 0.035, 0);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      for (const p of [a, tip, b, a, b, underside]) {
        positions.push(p.x, p.y, p.z);
        const color = p === tip ? lit : shaded;
        colors.push(color.r, color.g, color.b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildCoast(scene) {
  const noise = seaNoise(),
    textures = new THREE.TextureLoader();
  scene.background = C(0xc9bab0);
  scene.fog = new THREE.FogExp2(0xaaa9a4, 0.0033);
  scene.add(new THREE.HemisphereLight(0xfff4e9, 0x66838d, 1.55));
  const key = new THREE.DirectionalLight(0xffdfad, 2.3);
  key.position.copy(SUN).multiplyScalar(100);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xd6efff, 0.6);
  fill.position.set(65, 48, 28);
  scene.add(fill);
  atmosphere(scene, textures);
  const waterTime = ocean(scene, noise),
    members = new Members(scene);
  const rock = cliffMaterial(textures);
  const wooded = [
    [-37, -132, 19, 16, 12.5],
    [-92, -60, 40, 58, 25],
    [131, -130, 31, 53, 22],
    [126, 40, 26, 35, 16],
    [-49, 112, 37, 28, 10],
  ];
  for (const [i, spec] of wooded.entries()) island(scene, rock, ...spec, 27 + i * 37);
  for (const [i, spec] of [
    [16, -220, 38, 18, 14],
    [-130, -192, 76, 26, 44],
    [108, -240, 78, 35, 48],
    [-181, 35, 45, 100, 32],
    [190, -22, 33, 112, 39],
  ].entries())
    island(scene, rock, ...spec, 211 + i * 43, true);
  for (const [i, spec] of [
    [-13, -154, 4, 5, 3],
    [-21, -144, 6, 4, 5],
    [93, -158, 6, 10, 7],
    [22, -202, 9, 8, 5],
    [-34, 13, 8, 11, 7],
  ].entries())
    island(scene, rock, ...spec, 10 + i);
  const pine = pineCrown(),
    foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const rand = random(8201),
    up = V(0, 1, 0);
  for (const [ix, [x, z, rx, rz, h]] of wooded.entries()) {
    for (let i = 0; i < (ix === 0 ? 12 : 55); i++) {
      const a = TAU * rand(),
        r = 0.53 * Math.sqrt(rand()),
        tx = x + r * rx * Math.cos(a),
        tz = z + r * rz * Math.sin(a);
      if (ix === 0 && Math.hypot(tx - x, tz - z) < 9) continue;
      const size = 2.4 + rand() * 4.2;
      const rotation = new THREE.Quaternion().setFromAxisAngle(up, rand() * TAU);
      members.put(pine, foliage, V(tx, h * 0.974 - size * 0.06, tz), V(size, size, size), rotation);
    }
  }
  lighthouse(scene, members);
  const floatPaint = new THREE.MeshStandardMaterial({ color: 0xc65a31 });
  const beacon = new THREE.MeshBasicMaterial({ color: 0xffd891 });
  const buoy = new THREE.ConeGeometry(0.69, 1.6, 10);
  for (const [x, z] of [
    [-13, -81],
    [21, -177],
    [89, -89],
    [15, -29],
    [-16, 8],
  ]) {
    members.put(buoy, floatPaint, V(x, -0.58, z), V(1, 1, 1));
    members.beam(V(x, -0.5, z), V(x, 1.2, z), 0.14, floatPaint);
    members.box(V(x, 1.23, z), 0.25, 0.31, 0.25, beacon);
  }
  members.finish();
  return waterTime;
}
