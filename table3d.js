// The 3D table. The page's normal elements decide where things go on screen,
// and this file puts real 3D objects in those places, so clicks and layout keep working.
import * as THREE from './three.min.js';
import { cardSvg, backSvg, ringSvg, PACE, WHEEL_TIME, drawGap } from './art.js';

const { PI, sin, cos, min, max, abs, random } = Math;
const TABLE = 0; // layers: floor and glows, things standing on it, the cards in your hand
const PROPS = 1;
const HAND = 2;
const HAND_DEPTH = 7;
const THICK = 0.011; // about twice a real card, so edges still catch the light
const SHEET = 0.02; // height of one layer in the deck
const PALETTE = {
  red: ['#ff8a1f', '#c92203', '#260301'],
  yellow: ['#ffd940', '#cf7a00', '#2e1500'],
  green: ['#9be33f', '#12752a', '#021a0a'],
  blue: ['#52c1ff', '#0b4fbd', '#020c29'],
  // The dark side of the Flip cards
  pink: ['#ff3d95', '#7d0843', '#0d0008'],
  teal: ['#1fd6ae', '#04574a', '#000d0b'],
  orange: ['#ff8a1c', '#873500', '#0f0400'],
  purple: ['#b052e0', '#3d0b63', '#06000f'],
};
const DRAW_POWER = { draw5: 5, wild2: 2, wildcolor: 6, draw4: 4, wild4: 4, rdraw4: 4, draw6: 6, draw10: 10 };

const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const turn = (x, y, z, order = 'YXZ') => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, order));
const easeOut = (k) => 1 - (1 - k) ** 3;
const easeBoth = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

// ---------- shapes and textures ----------

/** One card: rounded, with real thickness. The texture holds the face on its left half and the back on its right. */
function cardGeometry() {
  const outline = [];
  const r = 0.11;
  for (const [cx, cy, from] of [[0.5 - r, 0.75 - r, 0], [r - 0.5, 0.75 - r, 1], [r - 0.5, r - 0.75, 2], [0.5 - r, r - 0.75, 3]]) {
    for (let i = 0; i <= 5; i++) {
      const a = ((from + i / 5) * PI) / 2;
      outline.push([cx + r * cos(a), cy + r * sin(a)]);
    }
  }
  const position = [];
  const normal = [];
  const uv = [];
  const point = (x, y, z, n, u, v) => {
    position.push(x, y, z);
    normal.push(...n);
    uv.push(u, v);
  };
  const h = THICK / 2;
  outline.forEach(([x, y], i) => {
    const [x2, y2] = outline[(i + 1) % outline.length];
    const front = (px, py) => point(px, py, h, [0, 0, 1], (px + 0.5) / 2, py / 1.5 + 0.5);
    front(0, 0); front(x, y); front(x2, y2);
    const back = (px, py) => point(px, py, -h, [0, 0, -1], 0.5 + (0.5 - px) / 2, py / 1.5 + 0.5);
    back(0, 0); back(x2, y2); back(x, y);
    const l = Math.hypot(x2 - x, y2 - y) || 1;
    const side = (px, py, pz) => point(px, py, pz, [(y2 - y) / l, (x - x2) / l, 0], 0.25, 0.982);
    side(x, y, h); side(x, y, -h); side(x2, y2, -h);
    side(x, y, h); side(x2, y2, -h); side(x2, y2, h);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

function drawSvg(svg, width, height) {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" `))}`;
  return image.decode().then(() => image);
}

function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  paint(canvas.getContext('2d'), texture);
  return texture;
}

const softDot = () =>
  canvasTexture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#fff');
    g.addColorStop(0.35, '#fff9');
    g.addColorStop(1, '#fff0');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });

/** A soft halo in the shape of a card. */
const halo = () =>
  canvasTexture(160, 220, (c) => {
    c.shadowColor = '#fff';
    c.shadowBlur = 26;
    c.fillStyle = '#fff';
    for (let i = 0; i < 2; i++) {
      c.beginPath();
      c.roundRect(30, 35, 100, 150, 13);
      c.fill();
    }
  });

const FLOOR_VERTEX = `varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FLOOR_FRAGMENT = `
  varying vec2 p;
  uniform vec3 hot, mid, dark; uniform float time, burst, pulse; uniform vec2 size; uniform vec3 comet;
  float hash(vec2 v) { return fract(sin(dot(v, vec2(41.7, 289.3))) * 43758.5); }
  // Shade of the triangle under a point, for the cut-glass look.
  float facet(vec2 v) {
    v += 0.35 * vec2(sin(v.y * 1.3), cos(v.x * 1.1));
    vec2 g = vec2(v.x - v.y * 0.577, v.y * 1.155);
    vec2 c = floor(g), f = fract(g);
    return hash(c + (f.x + f.y > 1.0 ? 0.5 : 0.0));
  }
  void main() {
    vec2 q = p / size;
    float r = length(q), a = atan(q.y, q.x);
    vec3 color = mix(hot, mid, smoothstep(0.0, 0.95, r));
    color = mix(color, dark, smoothstep(0.8, 1.75, r));
    float cut = facet(q * 3.6) * 0.65 + facet(q * 7.0 + 9.0) * 0.35;
    color *= 1.0 + (cut - 0.5) * 0.75 * (1.0 - smoothstep(0.55, 1.5, r));
    color *= 1.0 - burst * (0.16 + 0.34 * smoothstep(-0.05, 0.05, sin(a * 14.0)) * smoothstep(0.12, 0.5, r));
    float sweep = 0.55 + 0.45 * sin(a * 2.0 - time * 0.9);
    float ring = exp(-abs(r - 1.0) * 95.0) * (0.55 + sweep) + exp(-abs(r - 1.09) * 150.0) * 0.55 * sweep + exp(-abs(r - 1.0) * 14.0) * 0.16;
    color += mix(hot, vec3(1.0), 0.12) * ring * (0.75 + pulse);
    // The turn runs along the rim to the next player, with a tail behind it.
    float behind = mod((a - comet.x) * comet.z, 6.2831853), near = min(behind, 6.2831853 - behind);
    color += vec3(1.0, 0.86, 0.5) * comet.y * (exp(-behind * 2.0) * (exp(-abs(r - 1.0) * 46.0) * 3.6 + exp(-abs(r - 1.0) * 10.0) * 0.7) + exp(-near * 14.0) * exp(-abs(r - 1.0) * 18.0) * 2.4);
    gl_FragColor = vec4(color, 0.76);
    #include <colorspace_fragment>
  }`;

// ---------- the table ----------

export function createTable({ canvas, find, moved, calm }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.autoClear = false;
  let ratio = min(devicePixelRatio, 2);
  renderer.setPixelRatio(ratio);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 120);
  const still = camera.clone(); // the camera without sway or shake, used for measuring
  const props = new THREE.Group();
  const hand = new THREE.Group();
  camera.add(hand);
  scene.add(camera, props);

  const sky = new THREE.HemisphereLight('#ffffff', '#d8b8a4', 1.75);
  const lamp = new THREE.DirectionalLight('#fff6e6', 1.75);
  lamp.position.set(-4, 12, 7);
  sky.layers.enableAll();
  lamp.layers.enableAll();
  scene.add(sky, lamp);

  const dot = softDot();
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2);
  const glow = (color, opacity, additive = true) => {
    const m = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({
      map: dot, color, opacity, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    scene.add(m);
    return m;
  };

  const uniforms = {
    hot: { value: new THREE.Color(PALETTE.red[0]) }, mid: { value: new THREE.Color(PALETTE.red[1]) }, dark: { value: new THREE.Color(PALETTE.red[2]) },
    time: { value: 0 }, burst: { value: 0 }, pulse: { value: 0 }, comet: { value: vec(0, 0, 1) }, size: { value: new THREE.Vector2(5, 5) },
  };
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160),
    new THREE.ShaderMaterial({ vertexShader: FLOOR_VERTEX, fragmentShader: FLOOR_FRAGMENT, uniforms, transparent: true }),
  );
  floor.rotation.x = -PI / 2;
  floor.renderOrder = -10;
  scene.add(floor);

  const arrows = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0 }));
  drawSvg(ringSvg, 512, 512).then((image) => {
    arrows.material.map = canvasTexture(512, 512, (c) => c.drawImage(image, 0, 0));
    arrows.material.opacity = 1;
    arrows.material.needsUpdate = true;
  });
  arrows.position.y = 0.006;
  const spinner = new THREE.Group();
  spinner.add(arrows);
  scene.add(spinner);

  const turnGlow = glow('#ffd24a', 0);
  const deckGlow = glow('#4dff3a', 0);
  const flash = glow('#ffffff', 0); // the table lights up when the color changes
  const pileShade = glow('#000000', 0.42, false);
  const deckShade = glow('#000000', 0.42, false);
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  wave.position.y = 0.012;
  scene.add(wave);

  // Strong cards land in a burst of light and sparks
  const rays = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({
    map: canvasTexture(256, 256, (c) => {
      const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, '#fff');
      g.addColorStop(0.45, '#fff8');
      g.addColorStop(1, '#fff0');
      c.fillStyle = g;
      for (let i = 0; i < 30; i++) {
        const a = (i / 30) * PI * 2 + sin(i * 9) * 0.08;
        const wide = 0.045 + 0.05 * abs(sin(i * 5));
        const long = 90 + 38 * abs(cos(i * 7));
        c.beginPath();
        c.moveTo(128, 128);
        c.lineTo(128 + cos(a - wide) * long, 128 + sin(a - wide) * long);
        c.lineTo(128 + cos(a + wide) * long, 128 + sin(a + wide) * long);
        c.fill();
      }
    }),
    color: '#ffd83d', opacity: 0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  rays.position.y = 0.014;
  scene.add(rays);

  // The green arrow over the deck when you may draw
  const pointer = new THREE.Group();
  const gem = new THREE.MeshStandardMaterial({ color: '#3fe524', emissive: '#1f9c0c', roughness: 0.35, flatShading: true });
  const cut = new THREE.BufferGeometry();
  const rim = [[0.38, 0], [0, 0.38], [-0.38, 0], [0, -0.38]].map(([x, z]) => [x, 0.62, z]);
  cut.setAttribute('position', new THREE.Float32BufferAttribute(rim.flatMap((a, i) => {
    const b = rim[(i + 1) % 4];
    return [...a, ...b, 0, 0, 0, ...b, ...a, 0, 0.84, 0];
  }), 3));
  cut.computeVertexNormals();
  pointer.add(new THREE.Mesh(cut, gem));
  pointer.traverse((o) => o.layers.set(PROPS));
  pointer.userData.size = 0;
  props.add(pointer);

  // Shards of light drifting over the table
  const SHARDS = 64;
  const shard = new THREE.BufferGeometry();
  shard.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.5, 0, -0.42, -0.3, 0, 0.36, -0.2, 0], 3));
  const shards = new THREE.InstancedMesh(shard, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), SHARDS);
  shards.frustumCulled = false;
  const drift = Array.from({ length: SHARDS }, () => ({ x: random() * 2 - 1, y: random(), z: random() * 2 - 1, size: 0.05 + random() ** 3 * 0.28, speed: 0.012 + random() * 0.03, spin: random() * 6 }));
  scene.add(shards);
  const SPARKS = 44;
  const sparks = new THREE.InstancedMesh(shard, new THREE.MeshBasicMaterial({ color: '#ffe257', transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), SPARKS);
  sparks.frustumCulled = false;
  sparks.visible = false;
  sparks.layers.set(PROPS);
  props.add(sparks);
  const fly = Array.from({ length: SPARKS }, () => ({ a: random() * PI * 2, out: 1.6 + random() * 3.6, up: 2.2 + random() * 3.4, size: 0.1 + random() * 0.2, spin: random() * 20 - 10 }));

  // ---------- card meshes ----------

  const geometry = cardGeometry();
  const haloGeometry = new THREE.PlaneGeometry(1.6, 2.2);
  const haloTexture = halo();
  const materials = new Map();
  let look = 'classic';

  const nameOf = (face) => (face ? `${face.dark ? 'dark ' : ''}${face.color} ${face.value}` : 'back');
  /** `other` is what the other side shows: the normal card back, or in Flip another face. */
  function material(card, chosen, other = look === 'flip' ? card : null) {
    const key = `${look}|${nameOf(card)}|${card?.color === null ? chosen ?? '' : ''}|${nameOf(other)}`;
    if (!materials.has(key)) {
      const mode = look;
      const map = canvasTexture(640, 480, (c, texture) => {
        [card, other].forEach((face, side) => {
          c.fillStyle = mode === 'nomercy' || (mode === 'flip' && (!face || face.dark)) ? '#141210' : '#ffffff';
          c.fillRect(side * 320, 0, 320, 480);
        });
        const face = card ? cardSvg(card, chosen, mode) : backSvg(mode);
        Promise.all([drawSvg(face, 320, 480), drawSvg(other ? cardSvg(other, null, mode) : backSvg(mode), 320, 480)]).then(([a, b]) => {
          c.drawImage(a, 0, 0);
          c.drawImage(b, 320, 0);
          texture.needsUpdate = true;
          texture.userData.ready = true;
        });
      });
      map.anisotropy = min(8, renderer.capabilities.getMaxAnisotropy());
      const made = new THREE.MeshStandardMaterial({ map, roughness: 0.4 });
      materials.set(key, made);
    }
    return materials.get(key);
  }

  /** Two-sided cards come in many pairs, so pictures no card on the table uses are thrown away. */
  function tidy() {
    if (materials.size < 110) return;
    const used = new Set([reveal?.face.map, ...(turning?.faces ?? []).map((m) => m.map)]);
    scene.traverse((o) => o.material?.map && used.add(o.material.map));
    for (const w of tweens.values()) if (w.skin) used.add(w.skin.map);
    for (const [key, m] of materials) {
      if (used.has(m.map)) continue;
      m.map.dispose();
      m.dispose();
      materials.delete(key);
    }
  }

  /** Give a card another picture. Your own cards have a material each, because they are dimmed one by one. */
  function reface(mesh, skin) {
    if (!mesh.userData.own) return void (mesh.material = skin);
    const lit = mesh.material.color.r;
    mesh.material.dispose();
    mesh.material = skin.clone();
    mesh.material.color.setScalar(lit);
  }

  const setLayer = (mesh, layer) => mesh.traverse((o) => o.layers.set(layer));

  function newCard(card, chosen, other) {
    const mesh = new THREE.Mesh(geometry, material(card, chosen, other));
    mesh.userData = {};
    setLayer(mesh, PROPS);
    return mesh;
  }

  /** Move a card to another group without it jumping on screen. */
  function moveTo(mesh, group) {
    group.attach(mesh);
    setLayer(mesh, group === hand ? HAND : PROPS);
  }

  function drop(mesh) {
    tweens.delete(mesh);
    if (mesh.userData.own) mesh.material.dispose();
    mesh.removeFromParent();
  }

  // ---------- movement ----------

  const tweens = new Map();
  const now = () => performance.now();

  function go(mesh, to, { time = 260, delay = 0, arc = 0, ease = easeOut, spin = 0, skin, done, exact } = {}) {
    if (!exact) {
      if (time > 300) time *= PACE; // moves in the game are unhurried, answers to the mouse stay quick
      delay *= PACE;
    }
    const from = { p: mesh.position.clone(), q: mesh.quaternion.clone(), s: mesh.scale.x };
    tweens.set(mesh, { from, to, start: now() + delay, time: max(1, time), arc, ease, spin, skin, done });
  }

  /** Several moves in a row, in real milliseconds. A place can be worked out at the last moment. */
  function route(mesh, [leg, ...rest]) {
    if (!leg) return;
    if (!mesh.material.map.userData.ready) mesh.visible = false;
    if (leg.group) moveTo(mesh, leg.group);
    go(mesh, typeof leg.to === 'function' ? leg.to() : leg.to, { exact: true, ...leg, done: () => {
      leg.done?.();
      route(mesh, rest);
    } });
  }

  const spinQ = new THREE.Quaternion();
  const axisY = vec(0, 1, 0);
  function stepTweens(t) {
    for (const [mesh, w] of tweens) {
      if (!mesh.visible) mesh.visible = !!mesh.material.map.userData.ready || t > w.start + 700; // never show a blank card
      const k = min(1, (t - w.start) / w.time);
      if (k < 0) continue;
      if (w.skin) {
        // A card turning over gets its new picture as it starts to turn. Wait a moment if that isn't drawn yet.
        w.late ??= t;
        if (!w.skin.map.userData.ready && t - w.late < 1500) {
          w.start = t;
          continue;
        }
        reface(mesh, w.skin);
        w.skin = null;
      }
      const e = w.ease(k);
      mesh.position.lerpVectors(w.from.p, w.to.p, e);
      mesh.position.y += w.arc * sin(PI * e);
      mesh.quaternion.slerpQuaternions(w.from.q, w.to.q, e);
      if (w.spin) mesh.quaternion.multiply(spinQ.setFromAxisAngle(axisY, w.spin * (1 - e)));
      mesh.scale.setScalar(w.from.s + (w.to.s - w.from.s) * e);
      if (k === 1) {
        tweens.delete(mesh);
        w.done?.();
      }
    }
  }

  // ---------- turning screen places into table places ----------

  let W = 1;
  let H = 1;
  const ray = new THREE.Raycaster();
  const ground = new THREE.Plane(vec(0, 1, 0), 0);

  function floorAt(x, y) {
    ray.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), still);
    return ray.ray.intersectPlane(ground, vec()) ?? vec();
  }
  /** World size of so many pixels at a distance from the camera. */
  const pixels = (px, distance) => (px / H) * 2 * distance * Math.tan((still.fov * PI) / 360);
  const centerOf = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, bottom: r.bottom, w: r.width, h: r.height };
  };

  const seats = new Map(); // seat number -> { group, cards }
  const pile = { group: new THREE.Group(), cards: [], size: 1 };
  const deck = { group: new THREE.Group(), cards: [], size: 1 };
  props.add(pile.group, deck.group);
  const mine = new Map(); // card id -> mesh
  let game = null;
  let slots = [];
  let hovered = null;
  let measured = ''; // where the page's elements were when the scene was last laid out

  function measure() {
    const parts = [canvas, find.pile(), find.deck(), ...[...seats.keys()].map((i) => find.fan(i))];
    return parts.map((el) => {
      const r = el?.getBoundingClientRect();
      return r ? `${r.left | 0},${r.top | 0},${r.width | 0},${r.height | 0}` : '';
    }).join(';');
  }

  function resize() {
    const box = canvas.parentElement.getBoundingClientRect();
    if (box.width === W && box.height === H) return;
    W = box.width || 1;
    H = box.height || 1;
    renderer.setSize(W, H, false);
    const tall = W < H;
    still.aspect = camera.aspect = W / H;
    still.fov = camera.fov = tall ? 44 : 36;
    const tilt = tall ? 0.98 : 0.76;
    still.position.set(0, 17 * sin(tilt), 17 * cos(tilt));
    still.lookAt(0, 0, 0);
    still.updateProjectionMatrix();
    camera.updateProjectionMatrix();
    still.updateMatrixWorld();
  }

  function layout() {
    resize();
    measured = measure();
    const put = (thing, el, scale) => {
      const c = centerOf(el);
      thing.group.position.copy(floorAt(c.x, c.y));
      thing.size = pixels(c.w * scale, still.position.distanceTo(thing.group.position));
      thing.group.scale.setScalar(thing.size);
      thing.base = thing.group.position.clone();
    };
    put(pile, find.pile(), 1.12);
    put(deck, find.deck(), 0.86);

    const middle = pile.group.position;
    const c = centerOf(find.pile());
    const rx = abs(floorAt(W * 0.96, c.y).x - middle.x);
    const rz = (floorAt(W / 2, min(H * 0.84, c.y + H * 0.34)).z - floorAt(W / 2, max(H * 0.17, c.y - H * 0.3)).z) / 2;
    floor.position.set(middle.x, 0, middle.z);
    uniforms.size.value.set(rx, max(rz, rx * 0.6));
    spinner.position.copy(middle);
    spinner.scale.setScalar(pile.size * 4.1);
    shards.position.copy(middle);
    shards.scale.set(rx * 1.5, 6, max(rz, rx) * 1.4);
    pileShade.position.set(middle.x + 0.1, 0.004, middle.z + 0.12);
    pileShade.scale.setScalar(pile.size * 2.7);
    const d = deck.group.position;
    deckShade.position.set(d.x + 0.1, 0.004, d.z + 0.15);
    deckShade.scale.setScalar(deck.size * 2.4);
    deckGlow.position.set(d.x, 0.008, d.z);
    deckGlow.scale.setScalar(deck.size * 4);

    for (const [i, seat] of seats) {
      const el = find.fan(i);
      const box = el && centerOf(el);
      seat.hidden = !box || box.h < 12;
      seat.group.visible = !seat.hidden;
      if (seat.hidden) {
        // Cards still need somewhere to fly to.
        const s = find.seat(i);
        if (s) seat.group.position.copy(floorAt(centerOf(s).x, centerOf(s).y));
        seat.group.scale.setScalar(0.01);
        continue;
      }
      const p = floorAt(box.x, box.bottom);
      seat.group.position.copy(p);
      seat.group.scale.setScalar(pixels(box.h, still.position.distanceTo(p)) / 1.5 / 0.86);
      // Backs face a point in front of the pile, so side players are seen at an angle.
      seat.group.rotation.y = Math.atan2(p.x - middle.x * 0.5, p.z - (middle.z + rz * 0.75));
    }
  }

  // ---------- where cards rest ----------

  // At a big table every hand is drawn smaller, so neighbours don't run together.
  const crowded = () => game.players.length > 7;

  /** Standing in front of an opponent, faces towards them. A teammate's cards face you. */
  function seatSlot(i, n, open) {
    const off = i - (n - 1) / 2;
    const step = open ? min(0.42, (W < H && game.players.length > 3 ? 1.9 : 3.4) / max(1, n)) : crowded() ? 0.24 : game.players.length > 4 ? min(0.3, 1.5 / max(1, n)) : min(0.36, (W < H && game.players.length > 3 ? 1.7 : 2.9) / max(1, n));
    return { p: vec(off * step, 0.76 - off * off * 0.004, (open ? 0 : -abs(off) * 0.05) + i * 0.035), q: open ? turn(0.13, 0, -off * 0.035).multiply(turn(0, PI, 0)) : turn(0.13, 0, -off * 0.035), s: 1 };
  }

  const pileSlot = (card, level) => ({
    p: vec((((card.id * 13) % 11) - 5) * 0.045, 0.02 + level * THICK * 1.15, (((card.id * 29) % 11) - 5) * 0.045),
    q: turn(-PI / 2, ((((card.id * 47) % 60) - 30) * PI) / 180, 0),
    s: 1,
  });

  const deckTop = () => ({ p: vec(0, 0.03 + deck.cards.length * SHEET, 0), q: turn(PI / 2, PI + 0.12, 0), s: 1 });

  function handSlot(slot) {
    const lift = slot.id === hovered && slot.can ? 26 : 0;
    const depth = HAND_DEPTH - slot.order * 0.02 - (lift ? 0.35 : 0);
    const unit = pixels(1, depth);
    return {
      p: vec((slot.x - W / 2) * unit, (H / 2 - slot.y + lift) * unit, -depth),
      q: turn(lift ? -0.2 : -0.07, 0, (-slot.angle * PI) / 180),
      s: slot.w * unit,
    };
  }

  function styleHandCard(mesh, slot) {
    if (!mesh.userData.own) {
      // Your cards are dimmed one by one, so each needs its own material.
      mesh.material = mesh.material.clone();
      mesh.userData.own = true;
      const ring = new THREE.Mesh(haloGeometry, new THREE.MeshBasicMaterial({ map: haloTexture, color: '#ffe27a', transparent: true, depthWrite: false }));
      ring.position.z = -0.03;
      ring.layers.set(HAND);
      mesh.add(ring);
      mesh.userData.ring = ring;
    }
    mesh.userData.shade = slot.can || game.winner !== null || game.dealing || (game.staged && game.turn === game.seat) ? 1 : slot.card.dark ? 0.36 : 0.2; // black symbols need more light
    mesh.userData.ring.visible = slot.can && game.winner === null;
    mesh.renderOrder = slot.order;
  }

  /** A card that used to be in your hand and now lies on the table for everyone. */
  function unstyle(mesh, card, chosen) {
    if (mesh.userData.own) {
      mesh.material.dispose();
      mesh.remove(mesh.userData.ring);
      mesh.userData = {};
    }
    mesh.material = material(card, chosen);
    mesh.renderOrder = 0;
  }

  // ---------- effects ----------

  let shake = 0;
  let swoop = 0;
  function boom(power) {
    shake = max(shake, power * 0.035);
    wave.userData.start = now();
    wave.userData.size = pile.size * (2 + power * 0.7);
    wave.material.color.set('#fff');
    uniforms.pulse.value = min(2, power * 0.25);
  }

  let burstStart = -1e6;
  /** Rays and sparks around the pile, for cards that do something. */
  function burst(power) {
    boom(power);
    if (calm()) return;
    burstStart = now();
    rays.rotation.y = random() * 6;
    for (const d of fly) d.a += random() * 2;
  }

  // The light that carries the turn to the next player
  let comet = null;
  const angleOf = (i) => {
    const at = seats.get(i)?.group.position;
    return at ? Math.atan2(-(at.z - floor.position.z) / uniforms.size.value.y, (at.x - floor.position.x) / uniforms.size.value.x) : -PI / 2;
  };
  function passTurn(from, to, delay) {
    const a = angleOf(from);
    const way = (((a - angleOf(to)) * game.dir) % (2 * PI) + 2 * PI) % (2 * PI) || 2 * PI; // turns go clockwise unless reversed
    comet = { a, way, dir: game.dir, start: now() + delay, time: 330 + way * 130 };
  }

  let shown = 'red'; // the color the table has now
  let reveal = null; // a color somebody picked, shown when the wheel is done
  function showColor() {
    shown = reveal.color;
    reveal = null;
    const top = game.pile.at(-1);
    if (top && pile.cards.at(-1)?.id === top.id) pile.cards.at(-1).mesh.material = material(top, shown);
    burst(3);
    wave.material.color.set(PALETTE[shown][0]);
    flash.material.color.set(PALETTE[shown][0]);
    flash.material.opacity = 1;
  }

  // ---------- turning over ----------

  let turning = null; // a Flip card was played, and the pile and deck turn over soon
  let turnStart = -1e6;
  let deckFace = null; // what the top of the deck shows

  /** The pile and the deck turn over. What was underneath has the old picture until it is out of sight. */
  function turnOver(animate) {
    const { oldTop, at } = turning;
    turning = null;
    pile.cards.splice(0).forEach((c) => drop(c.mesh));
    game.pile.forEach((card, i) => {
      const mesh = newCard(card, i === game.pile.length - 1 ? game.color : null, i === 0 ? oldTop : undefined);
      pile.group.add(mesh);
      place(mesh, pileSlot(card, i + 1));
      pile.cards.push({ id: card.id, mesh });
    });
    const skin = material(deckFace, null, game.deckBack);
    deckFace = game.deckBack;
    for (const mesh of deck.cards) mesh.material = skin;
    if (animate) {
      turnStart = now();
      boom(5);
    }
  }

  /** Where a pile or deck is while it turns over: lifted up, and rolled around its own middle. */
  function rollOver(thing, height, t) {
    const e = easeBoth(min(1, max(0, (t - turnStart) / (600 * PACE))));
    const angle = PI * (1 - e);
    thing.group.rotation.z = angle;
    thing.group.position.copy(thing.base);
    thing.group.position.x += thing.size * sin(angle) * (height / 2);
    thing.group.position.y += thing.size * ((height / 2) * (1 - cos(angle)) + sin(PI * e) * 0.95);
  }

  // ---------- following the game ----------

  function clear() {
    for (const seat of seats.values()) {
      seat.cards.forEach(drop);
      seat.group.removeFromParent();
    }
    seats.clear();
    for (const mesh of mine.values()) drop(mesh);
    mine.clear();
    pile.cards.splice(0).forEach((c) => drop(c.mesh));
    deck.cards.splice(0).forEach(drop);
    for (const mesh of [...props.children, ...hand.children]) if (mesh.isMesh) drop(mesh);
    turning = null;
    comet = null;
    turnStart = -1e6;
  }

  function stackDeck(count) {
    const layers = count ? min(32, max(1, Math.ceil(count / 4))) : 0;
    while (deck.cards.length > layers) drop(deck.cards.pop());
    while (deck.cards.length < layers) {
      const mesh = newCard(null);
      const i = deck.cards.length;
      mesh.scale.set(1, 1, 1.45);
      mesh.position.set(sin(i * 5) * 0.014, 0.012 + i * SHEET, cos(i * 3) * 0.014);
      mesh.quaternion.copy(turn(PI / 2, PI + 0.12 + sin(i * 7) * 0.02, 0));
      deck.group.add(mesh);
      deck.cards.push(mesh);
    }
    if (look === 'flip' && !turning) {
      deckFace = game.deckBack;
      for (const mesh of deck.cards) mesh.material = material(deckFace);
    }
  }

  function fromDeck(card, other) {
    const mesh = newCard(card, null, other);
    const top = deckTop();
    mesh.position.copy(top.p);
    mesh.quaternion.copy(top.q);
    deck.group.add(mesh);
    return mesh;
  }

  function toPile(mesh, card, chosen, options = {}) {
    mesh.userData.showing = false;
    moveTo(mesh, pile.group);
    unstyle(mesh, card, chosen);
    pile.cards.push({ id: card.id, mesh });
    while (pile.cards.length > 16) {
      drop(pile.cards.shift().mesh);
      pile.cards.forEach((c) => (c.mesh.position.y -= THICK * 1.15));
    }
    go(mesh, pileSlot(card, pile.cards.length), { time: 440, arc: 1.5, ease: easeBoth, ...options });
  }

  /** Extra cards that disappear under the pile. */
  function sweepUnder(mesh, delay) {
    mesh.userData.showing = false;
    moveTo(mesh, pile.group);
    go(mesh, { p: vec(0, 0.02, 0), q: turn(-PI / 2, random() * 3, 0), s: 1 }, { time: 420, delay, arc: 0.9, ease: easeBoth, done: () => drop(mesh) });
  }

  /** Opponents' cards look alike, except in Flip or with a teammate. Then the right one has to leave the hand. */
  const takeFrom = (cards, i) => (cards && i < cards.length ? cards.splice(i, 1)[0] : cards?.pop());

  function update(next, events, newSlots) {
    const fresh = !game || events.some((e) => e.type === 'deal') || next.players.length !== game.players.length || next.mode !== look;
    look = next.mode;
    const me = next.seat;
    if (turning && events.length) turnOver(false); // someone was very quick
    const oldDeck = game?.deckBack ?? null;
    const wasTurn = game?.turn ?? -1;
    const one = events.find((e) => e.type === 'card'); // one card comes off the deck
    const round = events.find((e) => e.pace && (e.type === 'deal' || e.type === 'round')); // one card for everybody
    if (fresh) {
      clear();
      if (events.some((e) => e.type === 'deal')) swoop = 1;
    }
    game = next;
    slots = newSlots;
    next.players.forEach((_, i) => {
      if (i === me || seats.has(i)) return;
      const seat = { group: new THREE.Group(), cards: [] };
      seats.set(i, seat);
      props.add(seat.group);
    });
    if (!fresh && events.some((e) => e.type === 'flip')) {
      // The Flip card lands first, then everything turns.
      const oldTop = events.find((e) => e.type === 'play').card;
      turning = { oldTop, at: now() + 560 * PACE, faces: [...next.pile.map((c, i) => material(c, null, i === 0 ? oldTop : undefined)), material(deckFace, null, next.deckBack)] };
      reveal = { color: next.color, face: turning.faces[0], at: turning.at + 380 * PACE };
    }
    const over = turning ? 560 : 0;
    stackDeck(next.deck);
    layout();
    scene.updateMatrixWorld(true);

    // Someone picked a color: everyone sees the wheel first, except the player who just used it.
    const picked = fresh || next.winner !== null ? null
      : events.filter((e) => e.type === 'roulette' || e.type === 'spin' || (e.type === 'play' && e.card.color === null && e.card.value !== 'roulette')).at(-1);
    if (picked) {
      const mine = picked.seat === me;
      // Its picture is prepared now, so the card doesn't turn blank when the color shows.
      reveal = { color: next.color, face: material(next.pile.at(-1), next.color), at: now() + PACE * (mine ? 330 : (picked.type === 'play' ? 280 : 0) + WHEEL_TIME) };
      if (!next.pile.length) reveal = null;
    } else if (!turning && reveal?.color !== next.color) {
      shown = next.color;
      reveal = null;
    }

    const turnMoved = !fresh && wasTurn !== next.turn && wasTurn >= 0 && next.turn >= 0 && next.winner === null;
    if (turnMoved) passTurn(wasTurn, next.turn, picked ? 1500 : events.some((e) => e.type === 'play') ? 520 : 0);

    let at = 0;
    const arriving = {}; // seat -> when its new cards leave the deck, and how fast they follow each other
    let handOrigins = []; // cards passed to you by a 7 or 0
    const dealt = events.some((e) => e.type === 'deal');

    // 1. What happened
    for (const e of events) {
      if (e.type === 'play') {
        let mesh = e.seat === me ? mine.get(e.card.id) : takeFrom(seats.get(e.seat)?.cards, e.at);
        if (e.seat === me) mine.delete(e.card.id);
        if (!mesh) {
          mesh = newCard(e.card);
          (seats.get(e.seat)?.group ?? pile.group).add(mesh);
        }
        const power = DRAW_POWER[e.card.value] ?? 0;
        const waiting = mesh.userData.offered; // it already lies on the pile
        const strong = e.card.color === null || !/^\d$/.test(e.card.value);
        toPile(mesh, e.card, e === picked ? null : e.color, { done: () => (strong ? burst(power || 1.5) : boom(0.6)), ...(e.seat === me && { time: 340, arc: 0.45 }), ...(waiting && { time: 200, arc: 0 }) });
        at = waiting ? 200 : 430;
        if (e === picked) at += e.seat === me ? 250 : WHEEL_TIME;
      } else if (e.type === 'discard') {
        const seat = seats.get(e.seat);
        for (let i = 0; seat && i < e.count && seat.cards.length; i++) sweepUnder(seat.cards.pop(), 60 + i * 60);
      } else if (e.type === 'swap' || e.type === 'rotate') {
        handOrigins = passHands(e, me);
        at += 300;
      } else if (['draw', 'penalty', 'caught', 'roulette'].includes(e.type)) {
        const count = e.count ?? e.cards.length;
        if (e === picked && e.seat !== me) at += WHEEL_TIME;
        arriving[e.seat] = { at, gap: drawGap(count) };
        at += count * drawGap(count);
      } else if (e.type === 'out') {
        const cards = e.seat === me ? [...mine.values()] : seats.get(e.seat).cards.splice(0);
        if (e.seat === me) mine.clear();
        cards.forEach((mesh, i) => scatter(mesh, at + 350 + i * 15));
      }
    }

    // 2. Make every hand match the real one
    let order = 0;
    for (const [i, seat] of seats) {
      const { open } = next.players[i]; // a teammate: you see every card
      seat.open = open;
      const want = min(next.players[i].count, open ? 30 : crowded() ? 5 : 12);
      while (seat.cards.length > want) sweepUnder(seat.cards.pop(), 0);
      const had = seat.cards.length;
      for (let c = 0; c < want; c++) {
        const isNew = c >= had;
        const face = next.players[i].backs?.[c] ?? null;
        const mesh = isNew ? fromDeck(face, open && look === 'flip' ? oldDeck : undefined) : seat.cards[c];
        const old = mesh.userData.face;
        mesh.userData.face = face;
        if (isNew) {
          moveTo(mesh, seat.group);
          seat.cards.push(mesh);
        }
        const slot = seatSlot(c, want, open);
        if (!isNew && nameOf(old) !== nameOf(face)) {
          if (over) {
            // Half a turn: the new side was on the inside of their hand.
            go(mesh, slot, { time: 560, delay: over + c * 35, ease: easeBoth, spin: PI, skin: material(old, null, face) });
            continue;
          }
          mesh.material = material(face);
        }
        if (fresh && !dealt) place(mesh, slot);
        else if (isNew && one?.seat === i) passOver(mesh, seat, face, one);
        else if (isNew && round) go(mesh, slot, { time: 420, delay: (round.first ? 700 : 0) + (order * round.pace) / next.players.length, arc: 1.2, ease: easeBoth, exact: true });
        else if (mesh.userData.showing) continue;
        else if (isNew) go(mesh, slot, { time: 430, delay: dealt ? 700 + c * 110 + order * 35 : (arriving[i]?.at ?? at) + (c - had) * (arriving[i]?.gap ?? 90), arc: 1.3, ease: easeBoth });
        else if (mesh.userData.travelling) finishTrip(mesh, slot, at);
        else settle(mesh, slot, 240);
      }
      if (one?.seat === i && had >= want && !seat.hidden) {
        const mesh = fromDeck(null);
        moveTo(mesh, seat.group);
        passOver(mesh, seat, null, one);
      }
      order++;
    }

    const wanted = new Set(newSlots.map((s) => s.id));
    for (const [id, mesh] of mine) {
      if (wanted.has(id)) continue;
      mine.delete(id);
      sweepUnder(mesh, 60);
    }
    const drew = events.filter((e) => e.type === 'draw' && e.seat === me).at(-1);
    let count = 0;
    for (const slot of newSlots) {
      let mesh = mine.get(slot.id);
      const isNew = !mesh;
      if (isNew) {
        const origin = handOrigins.shift();
        mesh = origin ?? fromDeck(slot.card);
        mesh.material = material(slot.card, null, look === 'flip' ? oldDeck ?? next.deckBack : null);
        moveTo(mesh, hand);
        mine.set(slot.id, mesh);
        const delay = dealt ? 700 + count * 110 : origin ? at - 250 + count * 25 : (arriving[me]?.at ?? 0) + (slot.held ? drew?.count - 1 || 0 : count) * (arriving[me]?.gap ?? 90);
        styleHandCard(mesh, slot);
        if (fresh && !dealt) place(mesh, handSlot(slot));
        else if (one?.seat === me) present(mesh, slot, one.pace, slot.held);
        else if (round) go(mesh, handSlot(slot), { time: 460, delay: (round.first ? 700 : 0) + (order * round.pace) / next.players.length, ease: easeBoth, arc: 0.6, exact: true });
        else if (drew?.count === 1 && !slot.held) present(mesh, slot, 1300, false);
        else go(mesh, handSlot(slot), { time: slot.held ? 620 : 520, delay, ease: easeBoth, arc: 0.5 });
        if (!slot.held) count++;
      } else if (!mesh.userData.offered) {
        styleHandCard(mesh, slot);
        const old = mesh.userData.face;
        if (over && old && nameOf(old) !== nameOf(slot.card)) {
          go(mesh, handSlot(slot), { time: 560, delay: over + slot.order * 35, ease: easeBoth, spin: PI, skin: material(slot.card, null, old) });
        } else if (one?.seat === me && !mesh.userData.showing && !(tweens.get(mesh)?.time > 400)) {
          go(mesh, handSlot(slot), { time: 260, delay: one.held ? 0 : one.pace * 0.56, exact: true }); // make room just before the new card drops in
        } else if (!mesh.userData.showing) settle(mesh, handSlot(slot), mesh.userData.held && !slot.held ? 380 : 200);
      }
      mesh.userData.held = slot.held;
      mesh.userData.face = slot.card;
    }
    handOrigins.forEach(drop);

    // 3. The pile (after a reload there is nothing to animate)
    const top = next.pile.at(-1);
    tidy();
    if (turning || !top) return;
    if (events.some((e) => e.type === 'turnup')) toPile(fromDeck(top), top, next.color, { time: 480, arc: 1.6, done: () => boom(1) });
    if (pile.cards.at(-1)?.id !== top.id) {
      pile.cards.splice(0).forEach((c) => drop(c.mesh));
      next.pile.forEach((card, i) => {
        const mesh = newCard(card, card === top ? next.color : null);
        pile.group.add(mesh);
        place(mesh, pileSlot(card, i + 1));
        pile.cards.push({ id: card.id, mesh });
      });
    }
    pile.cards.at(-1).mesh.material = material(top, reveal ? null : next.color);
  }

  const lift = (mesh, up, target, turned) => ({
    p: mesh.position.clone().add(up).lerp(target.p, 0.06), q: mesh.quaternion.clone().slerp(target.q, turned), s: mesh.scale.x,
  });

  /** A card you drew: it rises off the deck, turns over in the air, waits right in front of you, and drops into your hand. */
  function present(mesh, slot, pace, held) {
    const k = min(1, pace / 1300);
    const show = handSlot(held ? slot : { ...slot, ...find.show(), angle: 6, order: 60 });
    mesh.userData.showing = true;
    route(mesh, [
      { to: lift(mesh, vec(0.05, 0.75 * deck.size, 0.5), show, 0.34), time: 230 * k },
      { to: show, time: 450 * k, ease: easeBoth, arc: 0.35, done: () => held && (mesh.userData.showing = false) },
      ...(held ? [] : [{
        to: () => handSlot(slots.find((s) => s.id === slot.id) ?? slot), delay: 330 * k, time: 290 * k, ease: (x) => x * x * (3 - 2 * x),
        done: () => (mesh.userData.showing = false),
      }]),
    ]);
  }

  /** A card for someone else. If everyone may see it, it stops over the pile with its face up. */
  function passOver(mesh, seat, face, { card, pace }) {
    const k = min(1, pace / 715);
    const extra = !seat.cards.includes(mesh); // long hands don't show every card
    const home = () => seatSlot(extra ? seat.cards.length - 1 : max(0, seat.cards.indexOf(mesh)), seat.cards.length, seat.open);
    const done = () => {
      if (extra) return drop(mesh);
      mesh.userData.showing = false;
      mesh.material = material(face);
    };
    mesh.userData.showing = true;
    if (card) {
      mesh.material = material(card, null, seat.open ? undefined : face);
      const over = { p: pile.group.position.clone().add(vec(0, 1.9 * pile.size, 0.7 * pile.size)), q: still.quaternion.clone(), s: pile.size * 1.25 };
      route(mesh, [
        { group: props, to: () => lift(mesh, vec(0, 0.7 * deck.size, 0), over, 0.3), time: 130 * k },
        { to: over, time: 260 * k, ease: easeBoth },
        { group: seat.group, to: home, delay: 190 * k, time: 300 * k, ease: easeBoth, done },
      ]);
      return;
    }
    const slot = home();
    const size = seat.group.scale.x;
    route(mesh, [
      { to: lift(mesh, vec(0, (0.8 * deck.size) / size, 0), slot, 0.3), time: 170 * k },
      { to: home, time: 470 * k, arc: 0.7, ease: easeBoth, done },
    ]);
  }

  function place(mesh, slot) {
    tweens.delete(mesh);
    mesh.position.copy(slot.p);
    mesh.quaternion.copy(slot.q);
    mesh.scale.setScalar(slot.s);
  }

  /** Move over a little, or if the card is still flying in, just correct where it lands. */
  function settle(mesh, slot, time) {
    const flight = tweens.get(mesh);
    if (flight?.time > 400) flight.to = slot;
    else go(mesh, slot, { time });
  }

  function finishTrip(mesh, slot, at) {
    mesh.userData.travelling = false;
    go(mesh, slot, { time: 650, delay: max(0, at - 300), arc: 1.6, ease: easeBoth });
  }

  /** Hands change owner. Returns the cards now flying to you. */
  function passHands(e, me) {
    const n = game.players.length;
    const goesTo = new Map();
    if (e.type === 'swap') goesTo.set(e.seat, e.target).set(e.target, e.seat);
    else {
      game.players.forEach((p, i) => {
        if (p.out) return;
        let to = i;
        do to = (to + e.dir + n) % n;
        while (game.players[to].out);
        goesTo.set(i, to);
      });
    }
    const bundles = [...goesTo].map(([from, to]) => {
      const cards = from === me ? [...mine.values()] : seats.get(from).cards.splice(0);
      if (from === me) mine.clear();
      return { from, to, cards };
    });
    let toMe = [];
    for (const { from, to, cards } of bundles) {
      if (to === me) {
        for (const mesh of cards) mesh.userData.showing = false;
        toMe = cards;
        continue;
      }
      const seat = seats.get(to);
      for (const mesh of cards) {
        mesh.userData.showing = false;
        moveTo(mesh, seat.group);
        if (from === me) unstyle(mesh, null);
        mesh.userData.travelling = true;
        seat.cards.push(mesh);
      }
    }
    return toMe;
  }

  /** Knocked out: the whole hand is thrown off the table. */
  function scatter(mesh, delay) {
    mesh.userData.showing = false;
    moveTo(mesh, props);
    const away = mesh.position.clone().sub(pile.group.position).setY(0).normalize();
    const to = mesh.position.clone().addScaledVector(away, 5 + random() * 5).add(vec((random() - 0.5) * 6, -4, (random() - 0.5) * 3));
    go(mesh, { p: to, q: turn(random() * 9, random() * 9, random() * 9), s: mesh.scale.x }, { time: 1150, delay, arc: 4 + random() * 3, ease: (k) => k, done: () => drop(mesh) });
  }

  // ---------- drawing a frame ----------

  let sway = { x: 0, y: 0 };
  let aim = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') aim = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 };
  });

  const paint = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const spot = vec();
  let last = now();
  let slow = 0;
  let frames = 0;

  function frame() {
    if (!canvas.offsetParent && getComputedStyle(canvas).display === 'none') return;
    const t = now();
    const gap = (t - last) / 1000;
    const dt = min(0.1, gap);
    last = t;
    if (!game || W < 2) return;
    // The page can move without telling us (fonts loading, a badge appearing).
    if (++frames % 12 === 0 && measure() !== measured) moved();
    // Weak device: draw fewer pixels rather than stutter. Very long gaps only mean the window is in the background.
    slow = gap > 0.4 ? 0 : gap > 0.034 ? slow + 1 : max(0, slow - 0.5);
    if (slow > 45 && ratio > 1) {
      ratio = max(1, ratio - 0.5);
      renderer.setPixelRatio(ratio);
      slow = 0;
    }
    stepTweens(t);
    const ease = 1 - 0.002 ** dt;
    const quiet = calm();

    if (turning && t >= turning.at && (turning.faces.every((m) => m.map.userData.ready) || t > turning.at + 1500)) turnOver(true);
    if (reveal && !turning && t >= reveal.at && (reveal.face.map.userData.ready || t > reveal.at + 2000)) showColor();
    flash.material.opacity *= 0.1 ** dt;
    const lit = (t - burstStart) / 750;
    rays.material.opacity = lit < 1 ? 1 - lit ** 2 : 0;
    rays.visible = sparks.visible = lit < 1.3;
    if (rays.visible) {
      rays.position.set(pile.group.position.x, 0.014, pile.group.position.z);
      rays.scale.setScalar(pile.size * (3.5 + 6 * easeOut(min(1, max(0, lit)))));
      const s = max(0, (t - burstStart) / 1000);
      fly.forEach((d, i) => {
        const size = d.size * max(0, 1 - s / 0.97) * pile.size;
        matrix.makeRotationFromEuler(new THREE.Euler(d.spin * s, d.spin * s * 1.7, d.a));
        matrix.scale(spot.set(size, size, size));
        matrix.setPosition(pile.group.position.x + cos(d.a) * d.out * s * 1.5 * pile.size, max(0.03, (0.1 + d.up * s - 4.6 * s * s) * pile.size), pile.group.position.z + sin(d.a) * d.out * s * 1.5 * pile.size);
        sparks.setMatrixAt(i, matrix);
      });
      sparks.instanceMatrix.needsUpdate = true;
    }
    const run = comet ? (t - comet.start) / comet.time : -1;
    uniforms.comet.value.set(comet ? comet.a - comet.dir * comet.way * easeBoth(min(1, max(0, run))) : 0, run < 0 ? 0 : min(1, run * 8) * max(0, 1 - max(0, run - 1) * 1.6), comet?.dir ?? 1);
    flash.position.copy(pile.group.position).setY(0.01);
    flash.scale.setScalar(pile.size * 15);
    const colors = PALETTE[shown];
    ['hot', 'mid', 'dark'].forEach((k, i) => uniforms[k].value.lerp(paint.set(colors[i]), ease));
    uniforms.burst.value += ((look === 'nomercy' ? 1 : 0) - uniforms.burst.value) * ease;
    uniforms.pulse.value *= 1 - ease * 0.6;
    if (!quiet) uniforms.time.value += dt;
    shards.material.color.copy(uniforms.hot.value);

    spinner.scale.x += (pile.size * 4.1 * game.dir - spinner.scale.x) * ease;
    if (!quiet) arrows.rotation.y -= dt * 0.55;
    if (arrows.material.map) arrows.material.opacity += ((game.dealing ? 0 : 1) - arrows.material.opacity) * ease;

    // Whose turn it is
    const playing = game.winner === null;
    const seat = seats.get(game.turn);
    turnGlow.material.opacity += ((playing && seat && !seat.hidden ? 0.75 + 0.2 * sin(t / 260) : 0) - turnGlow.material.opacity) * ease;
    if (seat) {
      turnGlow.position.copy(seat.group.position).setY(0.009);
      turnGlow.scale.setScalar(seat.group.scale.x * 5.2);
    }
    for (const [i, s] of seats) {
      const active = playing && i === game.turn && !quiet;
      s.group.position.y += ((active ? abs(sin(t / 230)) * 0.13 * s.group.scale.x : 0) - s.group.position.y) * min(1, ease * 3);
    }
    const hot = playing && game.canDraw && !game.playable.length;
    deckGlow.material.opacity += ((hot ? 0.75 + 0.25 * sin(t / 180) : 0) - deckGlow.material.opacity) * ease;
    deck.bob = (deck.bob ?? 0) + ((hot && !quiet ? abs(sin(t / 260)) * 0.16 : 0) - (deck.bob ?? 0)) * min(1, ease * 3);
    rollOver(pile, 0.08, t);
    rollOver(deck, deck.cards.length * SHEET, t);
    deck.group.position.y += deck.bob;

    const want = playing && game.canDraw ? (hot ? 1 : 0.72) : 0;
    pointer.userData.size += (want - pointer.userData.size) * ease * 1.5;
    pointer.visible = pointer.userData.size > 0.02;
    pointer.scale.setScalar(max(0.001, pointer.userData.size * deck.size * 1.15));
    pointer.position.copy(deck.group.position);
    pointer.position.y += deck.size * (0.95 + (quiet ? 0 : 0.16 * sin(t / 210)));
    if (!quiet) pointer.rotation.y = t / 700;

    for (const mesh of mine.values()) {
      const c = mesh.material.color;
      const lit = mesh.userData.showing || tweens.get(mesh)?.time > 400 ? 1 : mesh.userData.shade; // bright until it is in your hand
      c.setScalar(c.r + (lit - c.r) * min(1, ease * 1.6));
      mesh.userData.ring.material.opacity = 0.72 + 0.28 * sin(t / 240);
    }

    const age = (t - (wave.userData.start ?? -1e4)) / 650;
    wave.material.opacity = age < 1 && !quiet ? 0.75 * (1 - age) : 0;
    wave.position.set(pile.group.position.x, 0.012, pile.group.position.z);
    wave.scale.setScalar(max(0.01, (wave.userData.size ?? 1) * easeOut(min(1, max(0, age)))));

    drift.forEach((d, i) => {
      if (!quiet) d.y = (d.y + d.speed * dt * 2) % 1;
      matrix.makeRotationFromEuler(new THREE.Euler(d.spin + t / 2600, d.spin * 2 + t / 1900, d.spin));
      const fade = d.size * sin(PI * d.y);
      matrix.scale(spot.set(fade, fade, fade));
      matrix.elements[12] = 0;
      // The group is stretched to the table, so undo that for the shard itself.
      for (let c = 0; c < 3; c++) {
        matrix.elements[c * 4] /= shards.scale.x;
        matrix.elements[c * 4 + 1] /= shards.scale.y;
        matrix.elements[c * 4 + 2] /= shards.scale.z;
      }
      matrix.setPosition(d.x, d.y, d.z);
      shards.setMatrixAt(i, matrix);
    });
    shards.instanceMatrix.needsUpdate = true;

    // Camera: a little life, a swoop when a game starts, a kick for heavy cards
    sway.x += (aim.x - sway.x) * ease * 0.5;
    sway.y += (aim.y - sway.y) * ease * 0.5;
    if (quiet) swoop = shake = sway.x = sway.y = 0;
    swoop = max(0, swoop - dt / 1.5);
    shake *= 0.06 ** dt;
    const s = easeBoth(swoop);
    camera.position.copy(still.position);
    camera.position.x += sway.x * 0.35 + (random() - 0.5) * shake + s * 9;
    camera.position.y += sway.y * -0.18 + (random() - 0.5) * shake + s * 9;
    camera.position.z += s * 6;
    camera.lookAt(0, 0, 0);

    // Mirror image first, then the see-through floor over it, then the real things.
    renderer.setClearColor(uniforms.mid.value.clone().lerp(uniforms.dark.value, 0.35));
    renderer.clear();
    props.scale.y = -1;
    camera.layers.set(PROPS);
    renderer.render(scene, camera);
    props.scale.y = 1;
    camera.layers.set(TABLE);
    renderer.render(scene, camera);
    camera.layers.set(PROPS);
    renderer.render(scene, camera);
    renderer.clearDepth();
    camera.layers.set(HAND);
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(frame);

  return {
    update,
    /** Draw the pictures of cards that are about to come off the deck. */
    prepare(cards, backs) {
      for (const card of cards) for (const back of look === 'flip' ? backs : [null]) material(card, null, back);
    },
    /** The mouse or keyboard focus is on one of your cards. */
    hover(id) {
      if (id === hovered) return;
      const changed = [hovered, id];
      hovered = id;
      for (const slot of slots) {
        const mesh = mine.get(slot.id);
        if (mesh && changed.includes(slot.id) && !mesh.userData.offered && !mesh.userData.showing && !(tweens.get(mesh)?.time > 400)) go(mesh, handSlot(slot), { time: 170 });
      }
    },
    /** Lay a card on the pile while you still choose its color or target. */
    offer(id) {
      const mesh = mine.get(id);
      const slot = slots.find((s) => s.id === id);
      if (!mesh || !slot) return;
      moveTo(mesh, pile.group);
      Object.assign(mesh.userData, { offered: true, showing: false, shade: 1 });
      mesh.userData.ring.visible = false;
      if (slot.card.color === null) for (const color in PALETTE) material(slot.card, color); // have their pictures ready
      const to = pileSlot(slot.card, pile.cards.length + 1);
      to.p.y += 0.12;
      go(mesh, to, { time: 360, arc: 0.45, ease: easeBoth });
    },
    /** You changed your mind, or the move was refused. */
    takeBack() {
      for (const [id, mesh] of mine) {
        const slot = slots.find((s) => s.id === id);
        if (!mesh.userData.offered || !slot) continue;
        mesh.userData.offered = false;
        moveTo(mesh, hand);
        styleHandCard(mesh, slot);
        go(mesh, handSlot(slot), { time: 380, ease: easeBoth });
      }
    },
    refuse(id) {
      const mesh = mine.get(id);
      const slot = slots.find((x) => x.id === id);
      if (!mesh || tweens.has(mesh)) return;
      const rest = handSlot(slot);
      const side = { ...rest, p: rest.p.clone().add(vec(0.12, 0, 0)) };
      go(mesh, side, { time: 260, ease: (k) => sin(k * PI * 4) * (1 - k), done: () => place(mesh, handSlot(slot)) });
    },
    forget() {
      clear();
      game = null;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      renderer.dispose();
    },
  };
}
