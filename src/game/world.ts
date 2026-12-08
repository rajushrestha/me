import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { landmarks, skills, skillGroups } from '../content';

export const PLAY_RADIUS = 98;
export const RING_RADIUS = 48;
/** Direction the sunlight comes from. */
export const SUN_DIR = new THREE.Vector3(-0.66, 0.4, 0.46).normalize();

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface Site {
  id: string;
  x: number;
  z: number;
  r: number;
  marker: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}

export interface Orb {
  id: string;
  x: number;
  z: number;
  group: THREE.Group;
  taken: boolean;
  /** Seconds since it was picked up, drives the pop animation. */
  gone: number;
}

type Animator = (t: number, dt: number) => void;

export interface World {
  scene: THREE.Scene;
  /** Name tags, drawn on top of the finished picture. */
  overlay: THREE.Scene;
  sun: THREE.DirectionalLight;
  sites: Site[];
  orbs: Orb[];
  colliders: Collider[];
  /** Name tags, with the width-to-height ratio the game needs to size them. */
  labels: { sprite: THREE.Sprite; aspect: number }[];
  update: Animator;
}

/* ---------- small helpers ---------- */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mats = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Shared material. `glow` above 0 makes it emissive (and bloom). `flat` keeps
 * hard facets, which only pyramids and prisms want.
 */
function M(color: number, glow = 0, flat = false): THREE.MeshStandardMaterial {
  const key = `${color}:${glow}:${flat}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, flatShading: flat, roughness: 0.78, metalness: 0 });
    if (glow > 0) {
      m.emissive = new THREE.Color(color);
      m.emissiveIntensity = glow;
    }
    mats.set(key, m);
  }
  return m;
}

/** Dark mirrored glass for the office tower. It reflects the sky. */
const GLASS = new THREE.MeshStandardMaterial({ color: 0x1a2342, metalness: 0.92, roughness: 0.1 });

function put<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

function solid(geo: THREE.BufferGeometry, color: number, glow = 0, flat = false) {
  const m = new THREE.Mesh(geo, M(color, glow, flat));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// In all of these, `y` is the height of the BOTTOM of the shape. Round shapes
// are drawn with plenty of sides; three- and four-sided ones stay faceted.
const round = (seg: number) => (seg <= 4 ? seg : Math.max(seg * 2, 20));

const box = (p: THREE.Object3D, w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, glow = 0) =>
  put(p, solid(new THREE.BoxGeometry(w, h, d), c, glow), x, y + h / 2, z);

const cyl = (p: THREE.Object3D, rt: number, rb: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 8, glow = 0) =>
  put(p, solid(new THREE.CylinderGeometry(rt, rb, h, round(seg)), c, glow, seg <= 4), x, y + h / 2, z);

const cone = (p: THREE.Object3D, r: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 6, glow = 0) =>
  put(p, solid(new THREE.ConeGeometry(r, h, round(seg)), c, glow, seg <= 4), x, y + h / 2, z);

const ball = (p: THREE.Object3D, r: number, c: number, x = 0, y = 0, z = 0, glow = 0, _detail = 1) =>
  put(p, solid(new THREE.SphereGeometry(r, 20, 14), c, glow), x, y, z);

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const DISPLAY = '"Bricolage Grotesque", system-ui, sans-serif';

/** A floating name tag that always faces the camera. */
export function makeLabel(text: string, height = 2.6, accent = '#f6ecd9') {
  const font = `700 54px ${DISPLAY}`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width + 84);
  const h = 104;
  const tex = canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = 'rgba(23,21,50,0.86)';
    ctx.beginPath();
    ctx.roundRect(2, 2, w - 4, h - 4, 26);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(34, h / 2, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = font;
    ctx.fillStyle = '#e9dfcc';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 56, h / 2 + 3);
  });
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false, toneMapped: false }),
  );
  sprite.scale.set((w / h) * height, height, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

const FLAG_COLORS = [0x2f6fd6, 0xf4efe6, 0xd83a2e, 0x3a9d4f, 0xf2c230];

/** A sagging line of prayer flags between two points. */
function prayerFlags(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, anim: Animator[], count = 12) {
  const sag = a.distanceTo(b) * 0.12;
  const angle = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
  const pts: THREE.Vector3[] = [];
  const flags: THREE.Mesh[] = [];
  const geo = new THREE.PlaneGeometry(0.62, 0.8);
  geo.translate(0, -0.4, 0);
  for (let i = 0; i <= count * 2; i++) {
    const t = i / (count * 2);
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
    if (i % 2 === 1) {
      const mat = new THREE.MeshStandardMaterial({
        color: FLAG_COLORS[((i - 1) / 2) % 5],
        side: THREE.DoubleSide,
        roughness: 1,
      });
      const f = put(parent, new THREE.Mesh(geo, mat), p.x, p.y, p.z);
      f.rotation.y = angle;
      f.castShadow = true;
      flags.push(f);
    }
  }
  parent.add(
    new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x3a2f2a })),
  );
  anim.push((t) => {
    for (let i = 0; i < flags.length; i++) flags[i].rotation.x = Math.sin(t * 2.6 + i * 0.9) * 0.28;
  });
}

/* ---------- landmark buildings ---------- */
// Each builder draws into `g` with its front facing +z and returns its height.

type Builder = (g: THREE.Group, anim: Animator[]) => number;

const buildHome: Builder = (g, anim) => {
  box(g, 13, 0.5, 13, 0xb9a58c);
  box(g, 10.5, 0.5, 10.5, 0xc9b79c, 0, 0.5);
  box(g, 7, 3.4, 7, 0xa8432f, 0, 1).material = surface(tiled(TEX.brick, 3, 1.6), 0.9, 1);
  box(g, 1.7, 2.3, 0.3, 0x3a2418, 0, 1, 3.45);
  for (const x of [-2.2, 2.2]) box(g, 1, 1.1, 0.2, 0xffc46b, x, 2.4, 3.46, 1.6);
  for (const [x, z] of [[-3.9, 3.9], [3.9, 3.9], [-3.9, -3.9], [3.9, -3.9]]) cyl(g, 0.22, 0.22, 3.4, 0x3a2418, x, 1, z, 6);
  const roofs: [number, number, number, number][] = [
    [7.6, 2, 4.4, 4.4],
    [5.2, 1.8, 7.4, 2.6],
    [3.3, 1.9, 9.9, 0],
  ];
  for (const [r, h, y, body] of roofs) {
    cone(g, r, h, 0x4a2c2a, 0, y, 0, 4).rotation.y = Math.PI / 4;
    if (body) box(g, body, 2.2, body, 0xa8432f, 0, y + 0.8).material = surface(tiled(TEX.brick, 2, 1), 0.9, 1);
  }
  cyl(g, 0.08, 0.32, 1.5, 0xf5c542, 0, 11.6, 0, 6, 1.2);

  // A flag pole beside the house, with flags running out to three low posts.
  const top = new THREE.Vector3(-8.5, 9, 2);
  cyl(g, 0.1, 0.14, 9, 0x6b4a34, top.x, 0, top.z, 6);
  for (const [x, z] of [[-13, 10], [-1, 11], [-15, -4]]) {
    cyl(g, 0.09, 0.09, 1.6, 0x6b4a34, x, 0, z, 5);
    prayerFlags(g, top, new THREE.Vector3(x, 1.6, z), anim, 9);
  }
  return 13;
};

const buildLunover: Builder = (g, anim) => {
  box(g, 12, 0.8, 11, 0x2a2e5e);
  box(g, 6, 12, 6, 0x1c2050, 1.5, 0.8).material = GLASS;
  for (let i = 0; i < 6; i++) box(g, 6.12, 0.45, 6.12, 0xffd98a, 1.5, 2.2 + i * 1.85, 0, 1.05);
  box(g, 4, 5.4, 5, 0x262b63, -3.4, 0.8, 0.4).material = GLASS;
  for (let i = 0; i < 2; i++) box(g, 4.12, 0.45, 5.12, 0xffd98a, -3.4, 2.4 + i * 1.9, 0.4, 1.05);
  box(g, 1.4, 2.2, 0.2, 0xffe7b8, 1.5, 0.8, 3.02, 1.2);
  cyl(g, 0.1, 0.1, 2.2, 0x8c8fb5, 1.5, 12.8, 0, 5);
  const moon = put(
    g,
    new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.62, 6, 18, Math.PI * 1.25), M(0xfff1c9, 1.25)),
    1.5,
    17,
    0,
  );
  moon.rotation.z = Math.PI * 0.85;
  anim.push((t) => {
    moon.rotation.y = Math.sin(t * 0.5) * 0.7;
  });
  return 20.5;
};

const buildNepse: Builder = (g, anim) => {
  cyl(g, 9, 9.4, 0.5, 0x2b2f55, 0, 0, 0, 14);
  const moves = [1.6, -0.9, 2.1, 1.2, -1.4, 2.4, -0.7, 1.9, 2.6];
  const candles: THREE.Mesh[] = [];
  let level = 1;
  moves.forEach((mv, i) => {
    const up = mv > 0;
    const h = Math.abs(mv);
    const base = up ? level : level - h;
    const c = up ? 0x3ecf8e : 0xef5350;
    const x = -6.4 + i * 1.6;
    box(g, 0.12, h + 1.3, 0.12, c, x, base - 0.65, 0, 0.5);
    candles.push(box(g, 1, h, 1, c, x, base, 0, 0.55));
    level += mv;
  });
  anim.push((t) => {
    candles.forEach((c, i) => {
      c.scale.y = 1 + Math.sin(t * 1.4 + i * 1.1) * 0.07;
    });
  });

  // Ticker board behind the candles.
  for (const x of [-5, 5]) cyl(g, 0.16, 0.16, 12, 0x15172f, x, 0.5, -4.6, 6);
  box(g, 12, 3.2, 0.4, 0x15172f, 0, 10.6, -4.6);
  const tex = canvasTexture(768, 192, (ctx) => {
    ctx.fillStyle = '#0d0f22';
    ctx.fillRect(0, 0, 768, 192);
    ctx.strokeStyle = '#3ecf8e';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    [150, 120, 132, 92, 108, 70, 84, 44, 30].forEach((y, i) => ctx[i ? 'lineTo' : 'moveTo'](440 + i * 37, y + 20));
    ctx.stroke();
    ctx.fillStyle = '#f6ecd9';
    ctx.font = `800 78px ${DISPLAY}`;
    ctx.textBaseline = 'middle';
    ctx.fillText('NEPSE EDGE', 34, 100);
  });
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(11.4, 2.7),
    new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.1 }),
  );
  put(g, screen, 0, 12.2, -4.38);
  return 15.5;
};

const buildRupay: Builder = (g, anim) => {
  cyl(g, 8.4, 8.8, 0.5, 0xd9ccb2, 0, 0, 0, 16);
  cyl(g, 7.2, 7.4, 0.5, 0xe9dcc3, 0, 0.5, 0, 16);
  cyl(g, 4.2, 4.2, 5, 0xf1e6d0, 0, 1, 0, 12);
  box(g, 1.5, 2.6, 0.3, 0x3d2c22, 0, 1, 4.1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    cyl(g, 0.38, 0.44, 5, 0xfaf3e3, Math.sin(a) * 5.6, 1, Math.cos(a) * 5.6, 8);
  }
  cyl(g, 6.6, 6.6, 0.8, 0xe9dcc3, 0, 6, 0, 16);
  const dome = solid(new THREE.SphereGeometry(4.6, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), 0x2f8f83);
  put(g, dome, 0, 6.8, 0);

  const coin = put(g, new THREE.Group(), 0, 14.6, 0);
  const disc = solid(new THREE.CylinderGeometry(2.3, 2.3, 0.4, 20), 0xf5b82e, 0.35);
  disc.rotation.x = Math.PI / 2;
  coin.add(disc);
  const face = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#f5b82e';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#a86a12';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#7a4a0a';
    ctx.font = '700 132px "Kohinoor Devanagari", "Noto Sans Devanagari", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('रु', 128, 134);
  });
  const faceMat = new THREE.MeshStandardMaterial({ map: face, roughness: 0.6 });
  for (const s of [1, -1]) {
    const f = put(coin, new THREE.Mesh(new THREE.CircleGeometry(2.1, 20), faceMat), 0, 0, 0.21 * s);
    if (s < 0) f.rotation.y = Math.PI;
  }
  anim.push((t) => {
    coin.rotation.y = t * 0.9;
    coin.position.y = 14.6 + Math.sin(t * 1.3) * 0.35;
  });

  for (const [x, z, n] of [[5.6, 6, 5], [6.9, 4.6, 3], [-6, 5.8, 4]]) {
    for (let i = 0; i < n; i++) cyl(g, 0.8, 0.8, 0.26, i % 2 ? 0xf5b82e : 0xe0a11e, x, 1 + i * 0.28, z, 12, 0.2);
  }
  return 19;
};

const buildHol: Builder = (g, anim) => {
  box(g, 13, 0.4, 9, 0x2a2740);
  box(g, 12, 6, 8, 0x1d1a36, 0, 0.4);
  box(g, 12.5, 0.5, 8.5, 0xe4472b, 0, 6.4);
  box(g, 1.8, 2.8, 0.25, 0xffc46b, -3.4, 0.4, 4.02, 1.3);
  box(g, 3.4, 1.6, 0.25, 0x6fd6ff, 2.6, 1.6, 4.02, 0.5);

  const tex = canvasTexture(512, 160, (ctx) => {
    ctx.fillStyle = '#c81e1e';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#ffd9d0';
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, 488, 136);
    ctx.fillStyle = '#fff4ef';
    ctx.font = `800 104px ${DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ON AIR', 256, 86);
  });
  const signMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.6 });
  box(g, 5.3, 1.9, 0.3, 0x15132a, 0, 7.2, 3.6);
  put(g, new THREE.Mesh(new THREE.PlaneGeometry(5, 1.6), signMat), 0, 8.15, 3.76);
  anim.push((t) => {
    signMat.emissiveIntensity = Math.sin(t * 2.2) > -0.75 ? 1.6 : 0.5;
  });

  // Studio microphone.
  cyl(g, 1, 1.1, 0.25, 0x2a2740, 8.6, 0, 3, 10);
  cyl(g, 0.13, 0.13, 4.2, 0x8c8fb5, 8.6, 0.25, 3, 6);
  cyl(g, 0.85, 0.85, 2, 0xc9c9d6, 8.6, 4.3, 3, 10);
  ball(g, 0.85, 0xc9c9d6, 8.6, 6.3, 3);
  cyl(g, 0.9, 0.9, 0.2, 0xe4472b, 8.6, 4.9, 3, 10);

  // Cinema camera on a tripod.
  cone(g, 1.3, 3, 0x15132a, -8.6, 0, 3.4, 3);
  box(g, 1.5, 1.1, 2.2, 0x2a2740, -8.6, 3, 3.4);
  cyl(g, 0.5, 0.42, 1, 0x15132a, -8.6, 3.05, 5).rotation.x = Math.PI / 2;
  ball(g, 0.12, 0xff3b30, -8.1, 4.25, 2.6, 3, 0);

  // Two sweeping spotlights on the roof.
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffd9a0,
    transparent: true,
    opacity: 0.03,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const beamGeo = new THREE.ConeGeometry(4.5, 34, 12, 1, true);
  beamGeo.translate(0, -17, 0);
  beamGeo.rotateX(Math.PI);
  const beams = [-4.2, 4.2].map((x) => {
    cyl(g, 0.5, 0.7, 0.7, 0x2a2740, x, 6.9, -2, 8);
    return put(g, new THREE.Mesh(beamGeo, beamMat), x, 7.4, -2);
  });
  anim.push((t) => {
    beams[0].rotation.set(Math.sin(t * 0.5) * 0.35, 0, 0.3 + Math.sin(t * 0.7) * 0.3);
    beams[1].rotation.set(Math.cos(t * 0.45) * 0.35, 0, -0.3 - Math.sin(t * 0.6 + 1) * 0.3);
  });
  return 11.5;
};

const buildWeekend: Builder = (g, anim) => {
  const tents: [number, number, number, number, number][] = [
    [-4.6, -0.5, 3.2, 3.1, 0xf08a24],
    [4, -2.6, 2.6, 2.5, 0xf5c542],
    [-0.5, -5.6, 2.8, 2.7, 0xd83a2e],
  ];
  for (const [x, z, r, h, c] of tents) {
    cone(g, r, h, c, x, 0, z, 4).rotation.y = Math.PI / 4;
    box(g, 0.9, h * 0.52, 0.1, 0x2a2018, x, 0, z + r * 0.71 - 0.28).rotation.x = -0.72;
  }

  // Campfire.
  for (let i = 0; i < 3; i++) {
    const log = cyl(g, 0.16, 0.16, 1.7, 0x5a3a26, 0.8, 0.12, 2.4, 5);
    log.rotation.set(Math.PI / 2, 0, (i / 3) * Math.PI);
  }
  const flames = [0xff7a1a, 0xffc12e].map((c, i) => cone(g, 0.55 - i * 0.2, 1.4 - i * 0.4, c, 0.8, 0.2, 2.4, 5, 2.4));
  const fire = put(g, new THREE.PointLight(0xff8a3c, 26, 26, 1.8), 0.8, 1.6, 2.4);
  anim.push((t) => {
    const f = 1 + Math.sin(t * 11) * 0.12 + Math.sin(t * 17.3) * 0.08;
    flames[0].scale.set(f, f * 1.1, f);
    flames[1].scale.set(2 - f, f, 2 - f);
    fire.intensity = 26 * f;
  });
  for (const [x, z] of [[2.6, 3.3], [-0.9, 3.6]]) cyl(g, 0.5, 0.55, 0.45, 0x7a5a3c, x, 0, z, 7);

  // Trail signpost.
  cyl(g, 0.12, 0.14, 4.4, 0x6b4a34, 6.4, 0, 3.6, 6);
  [0xf6ecd9, 0xf5c542, 0xf6ecd9].forEach((c, i) => {
    box(g, 2.2, 0.5, 0.14, c, 6.4 + (i % 2 ? -0.7 : 0.7), 3.6 - i * 0.75, 3.6).rotation.y = i * 0.5 - 0.4;
  });

  // Summit pole with flags.
  const top = new THREE.Vector3(1.5, 9.5, -1.5);
  cyl(g, 0.1, 0.15, 9.5, 0x6b4a34, top.x, 0, top.z, 6);
  for (const [x, z] of [[-9, 4.5], [9.5, 2.5], [6, -9], [-7, -8]]) {
    cyl(g, 0.09, 0.09, 1.2, 0x6b4a34, x, 0, z, 5);
    prayerFlags(g, top, new THREE.Vector3(x, 1.2, z), anim, 11);
  }
  return 12.5;
};

const buildAi: Builder = (g, anim) => {
  cyl(g, 8.6, 9, 0.4, 0x2a2e5e, 0, 0, 0, 14);
  const dome = new THREE.Mesh(
    new THREE.IcosahedronGeometry(5.6, 1),
    new THREE.MeshStandardMaterial({
      color: 0x7fe0d0,
      emissive: 0x1d8f86,
      emissiveIntensity: 0.55,
      flatShading: true,
      roughness: 0.12,
      metalness: 0.55,
    }),
  );
  dome.castShadow = true;
  put(g, dome, 0, 0.6, 0);
  box(g, 1.6, 2.4, 0.5, 0xfff1c9, 0, 0.4, 5.25, 1.3);

  const core = put(g, new THREE.Group(), 0, 9.4, 0);
  ball(core, 1, 0xffb3f0, 0, 0, 0, 2, 0);
  const sats = [0x7fe0d0, 0xffd98a, 0xb693ff].map((c) => ball(core, 0.32, c, 0, 0, 0, 2.4, 0));
  const rings = [0, 1, 2].map(() => {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.05, 5, 28),
      new THREE.MeshBasicMaterial({ color: 0xbff6ec, transparent: true, depthWrite: false }),
    );
    r.rotation.x = Math.PI / 2;
    return put(core, r);
  });
  anim.push((t) => {
    core.position.y = 9.4 + Math.sin(t * 1.1) * 0.3;
    sats.forEach((s, i) => {
      const a = t * (1.1 + i * 0.35) + i * 2.1;
      s.position.set(Math.cos(a) * 2.2, Math.sin(a * 1.3 + i) * 0.9, Math.sin(a) * 2.2);
    });
    rings.forEach((r, i) => {
      const k = (t * 0.45 + i / 3) % 1;
      r.scale.setScalar(1.2 + k * 4.2);
      r.material.opacity = (1 - k) * 0.7;
    });
  });

  // Radio mast with a turning dish.
  cyl(g, 0.12, 0.2, 8, 0x8c8fb5, 6.4, 0.4, -3, 6);
  const dish = put(g, new THREE.Group(), 6.4, 8.6, -3);
  const bowl = solid(new THREE.ConeGeometry(1.5, 0.8, 10, 1, true), 0xe9dfcc);
  (bowl.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  bowl.rotation.x = -Math.PI / 2 - 0.5;
  dish.add(bowl);
  ball(g, 0.16, 0xff3b30, 6.4, 8.5, -3, 3, 0);
  anim.push((t) => {
    dish.rotation.y = t * 0.6;
  });
  return 13.5;
};

const buildLab: Builder = (g, anim) => {
  box(g, 15, 0.3, 12, 0x8f8676, 0, 0, 1);
  box(g, 13, 5, 8, 0x2d6a73, 0, 0.3, -1);
  for (let i = 0; i < 3; i++) {
    const roof = solid(new THREE.CylinderGeometry(1.7, 1.7, 13, 3), 0xd9623a, 0, true);
    roof.rotation.set(0, 0, Math.PI / 2);
    put(g, roof, 0, 6.1, -3.6 + i * 2.65);
  }
  box(g, 4.2, 3.7, 0.3, 0x18343a, -2.6, 0.3, 3.02);
  box(g, 3.6, 0.5, 0.32, 0xffc46b, -2.6, 3.4, 3.03, 1.4);

  const gear = put(g, new THREE.Group(), 3.8, 3.5, 3.2);
  const hub = solid(new THREE.CylinderGeometry(1.2, 1.2, 0.3, 12), 0xf5c542);
  hub.rotation.x = Math.PI / 2;
  gear.add(hub);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    box(gear, 0.5, 0.55, 0.3, 0xf5c542, Math.cos(a) * 1.4, Math.sin(a) * 1.4 - 0.275, 0).rotation.z = a - Math.PI / 2;
  }
  anim.push((t) => {
    gear.rotation.z = t * 0.5;
  });

  // One crate per product.
  const colors = [0xe4472b, 0xf5a623, 0x4fb3bf, 0x3ecf8e, 0xb693ff, 0xf6ecd9, 0xff7a59, 0x5cc8ff, 0xf2c230];
  const spots: [number, number, number][] = [
    [3.4, 0.3, 5.4], [5.1, 0.3, 5.6], [4.2, 1.8, 5.5], [6.8, 0.3, 4.6], [1.6, 0.3, 6.2],
    [-6.6, 0.3, 5.2], [-5.2, 0.3, 6.4], [-5.9, 1.8, 5.7], [0.2, 0.3, 4.9],
  ];
  spots.forEach(([x, y, z], i) => {
    const c = box(g, 1.5, 1.5, 1.5, colors[i], x, y, z);
    c.rotation.y = (i * 0.7) % 0.6;
    box(g, 1.56, 0.18, 1.56, 0x3a2f2a, x, y + 0.66, z).rotation.y = c.rotation.y;
  });

  // Crane lifting the next one.
  cyl(g, 0.2, 0.26, 9, 0xf5a623, 7.4, 0.3, 0.5, 6);
  box(g, 6, 0.3, 0.3, 0xf5a623, 5, 9, 0.5);
  const load = put(g, new THREE.Group(), 2.6, 0, 0.5);
  box(load, 0.05, 3, 0.05, 0x15172f, 0, -3);
  box(load, 1.3, 1.3, 1.3, 0xe4472b, 0, -4.3);
  anim.push((t) => {
    load.position.y = 9 + Math.sin(t * 0.8) * 0.9;
    load.rotation.y = Math.sin(t * 0.5) * 0.5;
  });
  return 11.5;
};

const buildQuests: Builder = (g) => {
  for (const x of [-4.4, 4.4]) cyl(g, 0.24, 0.28, 6.6, 0x6b4a34, x, 0, 0, 6);
  box(g, 9.4, 4.6, 0.4, 0x8a6242, 0, 1.6, 0);
  const roof = solid(new THREE.CylinderGeometry(1.1, 1.1, 10.4, 3), 0x4a2c2a, 0, true);
  roof.rotation.z = Math.PI / 2;
  put(g, roof, 0, 6.75, 0);
  const paper = [0xf6ecd9, 0xf5d76e, 0xffb4a2, 0xb8e6c9, 0xf6ecd9, 0xbfd9ff, 0xf5d76e];
  const notes: [number, number, number, number][] = [
    [-3.4, 4.5, 1.5, 1.3], [-1.5, 4.7, 1.3, 1.1], [0.4, 4.4, 1.6, 1.4], [2.6, 4.6, 1.8, 1.2],
    [-2.7, 2.7, 1.7, 1.3], [-0.4, 2.6, 1.4, 1.2], [2, 2.7, 1.9, 1.4],
  ];
  notes.forEach(([x, y, w, h], i) => {
    box(g, w, h, 0.06, paper[i], x, y - h / 2, 0.24).rotation.z = ((i * 37) % 9) * 0.02 - 0.08;
    ball(g, 0.11, 0xe4472b, x, y + h / 2 - 0.2, 0.32, 0, 0);
  });
  box(g, 3.6, 0.25, 1, 0x8a6242, -1, 0.7, 4.4);
  for (const x of [-2.4, 0.4]) box(g, 0.25, 0.7, 0.9, 0x6b4a34, x, 0, 4.4);
  cyl(g, 0.1, 0.14, 4.4, 0x2a2740, 5.4, 0, 3.6, 6);
  ball(g, 0.36, 0xffd98a, 5.4, 4.6, 3.6, 2.6);
  return 9.5;
};

/** Someone sitting down, facing +z. `hat` draws a dhaka topi instead of hair. */
function seated(parent: THREE.Object3D, jacket: number, hat: boolean) {
  const g = new THREE.Group();
  parent.add(g);
  box(g, 0.7, 0.26, 0.85, 0x23264f, 0, 0.82, 0.36);
  box(g, 0.62, 0.8, 0.26, 0x23264f, 0, 0.02, 0.76);
  box(g, 0.66, 0.14, 0.42, 0x15132a, 0, 0, 0.86);
  box(g, 0.78, 0.98, 0.44, jacket, 0, 0.98, 0);
  for (const x of [-0.47, 0.47]) box(g, 0.17, 0.17, 0.82, jacket, x, 1.42, 0.34).rotation.x = 0.42;
  const head = put(g, new THREE.Group(), 0, 2.3, 0.04);
  ball(head, 0.33, 0xc98f6b);
  if (hat) cyl(head, 0.22, 0.31, 0.26, 0xb3202a, 0, 0.2, 0, 10);
  else put(head, solid(new THREE.SphereGeometry(0.35, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), 0x1c1412), 0, 0.03, -0.04);
  // Headphones.
  const band = solid(new THREE.TorusGeometry(0.38, 0.045, 8, 20, Math.PI), 0x15132a);
  head.add(band);
  for (const x of [-0.37, 0.37]) cyl(head, 0.15, 0.15, 0.1, 0x15132a, x, -0.08, 0, 10).rotation.z = Math.PI / 2;
  return { group: g, head };
}

const buildPodcast: Builder = (g, anim) => {
  // An open set: floor, back wall and one side wall, so you can see in.
  box(g, 11.4, 0.3, 8.4, 0x6b4a34);
  cyl(g, 3.4, 3.4, 0.05, 0x7a2f3d, 0, 0.3, 0.3, 20);
  box(g, 11.4, 5.2, 0.3, 0x22243c, 0, 0.3, -4.05);
  box(g, 0.3, 5.2, 8.4, 0x2a2d4a, -5.55, 0.3, 0);
  // Acoustic foam on the back wall.
  const foam = [0x34385f, 0x3f4474, 0x34385f, 0xe4472b, 0x3f4474, 0x34385f];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      box(g, 1.3, 1.3, 0.16, foam[(col + row * 2) % foam.length], -4.3 + col * 1.5, 1.3 + row * 1.5, -3.86);
    }
  }
  // Timber slats on the side wall.
  for (let i = 0; i < 9; i++) box(g, 0.14, 4.4, 0.34, 0x8a6242, -5.36, 0.6, -3.3 + i * 0.84);
  box(g, 4.6, 0.12, 0.12, 0xffb36b, -2.9, 4.75, -3.84, 2);

  const tex = canvasTexture(512, 160, (ctx) => {
    ctx.fillStyle = '#c81e1e';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#ffd9d0';
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, 488, 136);
    ctx.fillStyle = '#fff4ef';
    ctx.font = `800 104px ${DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ON AIR', 256, 86);
  });
  const signMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.5 });
  box(g, 3.3, 1.2, 0.2, 0x15132a, 3.2, 3.4, -3.84);
  put(g, new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1), signMat), 3.2, 4, -3.72);

  // Table, laptop, mugs.
  cyl(g, 0.18, 0.5, 1, 0x3a2a1f, 0, 0.3, 0.3, 10);
  cyl(g, 1.55, 1.55, 0.12, 0x8a6242, 0, 1.3, 0.3, 24);
  box(g, 0.74, 0.04, 0.5, 0x2a2740, 0, 1.42, -0.35);
  box(g, 0.74, 0.5, 0.04, 0x6fd6ff, 0, 1.44, -0.62, 0.9).rotation.x = -0.25;
  for (const [x, z, c] of [[-0.75, 0.95, 0xf6ecd9], [0.7, 0.9, 0xf5a623]]) cyl(g, 0.11, 0.09, 0.2, c, x, 1.42, z, 10);

  // Two armchairs facing each other, and the people in them.
  const people = [-1, 1].map((side) => {
    const seat = put(g, new THREE.Group(), side * 2.45, 0.3, 0.45);
    seat.rotation.y = -side * (Math.PI / 2 - 0.38);
    cyl(seat, 0.5, 0.6, 0.55, 0x15132a, 0, 0, 0, 12);
    box(seat, 1.4, 0.3, 1.3, 0x394a7a, 0, 0.55, 0);
    box(seat, 1.4, 1.5, 0.3, 0x394a7a, 0, 0.55, -0.6);
    for (const x of [-0.72, 0.72]) box(seat, 0.22, 0.55, 1.2, 0x2f3d66, x, 0.75, 0);
    // That is me on the left, in the marigold jacket and topi.
    const person = seated(seat, side < 0 ? 0xf5a623 : 0x4fb3bf, side < 0);
    // Boom-arm microphone.
    const mic = put(g, new THREE.Group(), side * 0.95, 1.42, 0.55);
    cyl(mic, 0.035, 0.035, 0.85, 0x8c8fb5, 0, 0, 0, 6);
    const capsule = cyl(mic, 0.13, 0.13, 0.46, 0xc9c9d6, side * 0.22, 0.72, 0, 12);
    capsule.rotation.z = Math.PI / 2;
    cyl(mic, 0.14, 0.14, 0.08, 0xe4472b, side * 0.05, 0.86, 0, 12).rotation.z = Math.PI / 2;
    return person;
  });

  // Cameras at the front corners, pointed at the table.
  const recs = [-1, 1].map((side) => {
    const cam = put(g, new THREE.Group(), side * 4.1, 0.3, 3.2);
    cam.rotation.y = Math.atan2(-side * 4.1, -2.9);
    cone(cam, 0.85, 2.3, 0x15132a, 0, 0, 0, 3);
    box(cam, 0.75, 0.6, 1.2, 0x2a2740, 0, 2.3, 0);
    cyl(cam, 0.26, 0.22, 0.6, 0x15132a, 0, 2.34, 0.85, 12).rotation.x = Math.PI / 2;
    return ball(cam, 0.07, 0xff3b30, 0.26, 2.98, -0.4, 3);
  });

  // Softbox lights.
  for (const [x, z, turn] of [[-3.9, 2.3, 0.9], [4.7, -1.6, -1.1]]) {
    cyl(g, 0.05, 0.08, 3.5, 0x15132a, x, 0.3, z, 6);
    const lamp = put(g, new THREE.Group(), x, 4.2, z);
    lamp.rotation.set(0.35, turn, 0);
    box(lamp, 1.7, 1.7, 0.4, 0x15132a, 0, -0.85, -0.12);
    box(lamp, 1.5, 1.5, 0.1, 0xfff1dc, 0, -0.75, 0.12, 1.25);
  }
  put(g, new THREE.PointLight(0xffd9b0, 34, 20, 1.8), 0, 4.4, 1.6);

  // A plant in the corner.
  cyl(g, 0.42, 0.32, 0.7, 0xd9623a, 4.7, 0.3, -3.2, 12);
  for (const [x, y, z, r] of [[4.7, 1.7, -3.2, 0.7], [4.3, 1.4, -3, 0.5], [5, 1.35, -3.3, 0.5]]) ball(g, r, 0x3a6e2a, x, y, z);

  anim.push((t) => {
    // The host talks and nods, the guest listens.
    people[0].head.rotation.set(Math.sin(t * 2.3) * 0.09, Math.sin(t * 0.9) * 0.22, 0);
    people[0].group.rotation.x = Math.sin(t * 1.1) * 0.03 + 0.04;
    people[1].head.rotation.set(Math.max(0, Math.sin(t * 1.7 + 1)) * 0.14, Math.sin(t * 0.6 + 2) * 0.12, 0);
    signMat.emissiveIntensity = 1.3 + Math.sin(t * 2) * 0.3;
    const on = Math.sin(t * 4) > 0 ? 3 : 0.2;
    for (const r of recs) (r.material as THREE.MeshStandardMaterial).emissiveIntensity = on;
  });
  return 6.6;
};

/** A desk robot with a screen for a face and its name on the front of the desk. */
function agentBot(parent: THREE.Object3D, x: number, y: number, z: number, color: number, name: string) {
  const g = put(parent, new THREE.Group(), x, y, z);
  const css = '#' + color.toString(16).padStart(6, '0');
  box(g, 2.05, 0.95, 0.9, 0x2a2d4a, 0, 0, 0.55);
  box(g, 2.15, 0.08, 1, 0x8a6242, 0, 0.95, 0.55);
  const plate = canvasTexture(512, 96, (ctx) => {
    ctx.fillStyle = '#12142a';
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 14, 96);
    ctx.fillStyle = '#f6ecd9';
    ctx.font = `700 50px ${DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 263, 51);
  });
  put(
    g,
    new THREE.Mesh(
      new THREE.PlaneGeometry(1.85, 0.35),
      new THREE.MeshStandardMaterial({ map: plate, emissiveMap: plate, emissive: 0xffffff, emissiveIntensity: 0.7 }),
    ),
    0,
    0.5,
    1.01,
  );
  // Laptop, lid towards us.
  box(g, 0.62, 0.04, 0.42, 0x15132a, 0, 1.03, 0.45);
  box(g, 0.62, 0.42, 0.04, color, 0, 1.05, 0.7, 0.45).rotation.x = 0.22;
  // The robot behind it.
  box(g, 0.78, 0.85, 0.5, 0xaeb3c6, 0, 0.75, -0.3);
  cyl(g, 0.1, 0.1, 0.2, 0x8c8fb5, 0, 1.6, -0.3, 8);
  const arms = [-0.52, 0.52].map((ax) => box(g, 0.15, 0.15, 0.62, 0xaeb3c6, ax, 1.12, 0.02));
  const head = put(g, new THREE.Group(), 0, 2.13, -0.3);
  box(head, 0.95, 0.68, 0.62, 0xb9bed0, 0, -0.34, 0);
  const face = canvasTexture(128, 80, (ctx) => {
    ctx.fillStyle = '#0d0f22';
    ctx.fillRect(0, 0, 128, 80);
    ctx.fillStyle = css;
    ctx.beginPath();
    ctx.roundRect(26, 24, 22, 30, 9);
    ctx.roundRect(80, 24, 22, 30, 9);
    ctx.fill();
  });
  const faceMat = new THREE.MeshStandardMaterial({ map: face, emissiveMap: face, emissive: 0xffffff, emissiveIntensity: 1.4 });
  put(head, new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.5), faceMat), 0, 0, 0.32);
  cyl(head, 0.03, 0.03, 0.34, 0x8c8fb5, 0, 0.34, 0, 6);
  const tip = ball(head, 0.09, color, 0, 0.74, 0, 2.2);
  return { head, arms, faceMat, tip };
}

const buildWorkspace: Builder = (g, anim) => {
  // Open on the two sides that face the valley.
  box(g, 11.6, 0.3, 8.6, 0x4a4f63);
  box(g, 11.6, 5.4, 0.3, 0x1c1f36, 0, 0.3, -4.15);
  box(g, 0.3, 5.4, 8.6, 0x24283f, -5.65, 0.3, 0);
  box(g, 11, 0.4, 3, 0x353a52, 0, 0.3, -2.5);
  cyl(g, 2.6, 2.6, 0.05, 0x2f5d6b, 0, 0.3, 1.9, 20);

  // A wall of scrolling code.
  const code = canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = '#0b0d1c';
    ctx.fillRect(0, 0, 512, 512);
    const inks = ['#8ad4ff', '#9be37a', '#f6ecd9', '#ffb36b', '#b693ff', '#5a6080'];
    for (let row = 0; row < 26; row++) {
      let x = 18 + (row % 4) * 22;
      for (let k = 0; k < 2 + (row * 7) % 4; k++) {
        const w = 30 + ((row * 31 + k * 57) % 110);
        ctx.fillStyle = inks[(row + k * 2) % inks.length];
        ctx.fillRect(x, 10 + row * 19.7, w, 8);
        x += w + 14;
      }
    }
  });
  code.wrapT = THREE.RepeatWrapping;
  const codeMat = new THREE.MeshStandardMaterial({ map: code, emissiveMap: code, emissive: 0xffffff, emissiveIntensity: 0.85 });
  box(g, 10.4, 2.5, 0.2, 0x0b0d1c, 0, 3, -3.96);
  put(g, new THREE.Mesh(new THREE.PlaneGeometry(10.1, 2.2), codeMat), 0, 4.25, -3.84);
  code.repeat.set(1, 0.45);

  // The four agents on a raised row along the back.
  const crew: [string, number][] = [
    ['Claude Code', 0xe08a5f],
    ['Codex', 0x5fd6a8],
    ['Grok', 0xe9ecf5],
    ['Antigravity', 0x7f9cff],
  ];
  const bots = crew.map(([name, color], i) => agentBot(g, -4.05 + i * 2.7, 0.7, -2.7, color, name));

  // My desk out front, facing the valley.
  box(g, 3.4, 0.1, 1.3, 0x8a6242, 0, 1.3, 2.6);
  for (const x of [-1.5, 1.5]) box(g, 0.14, 1, 1.1, 0x2a2d4a, x, 0.3, 2.6);
  box(g, 0.74, 0.04, 0.5, 0x2a2740, 0, 1.4, 2.55);
  box(g, 0.74, 0.5, 0.04, 0xc9c9d6, 0, 1.42, 2.82).rotation.x = 0.22;
  ball(g, 0.06, 0xfff1c9, 0, 1.68, 2.88, 2);
  cyl(g, 0.11, 0.09, 0.2, 0xf5a623, 1.05, 1.4, 2.35, 10);
  box(g, 0.5, 0.03, 0.7, 0xf6ecd9, -1.05, 1.4, 2.5).rotation.y = 0.3;
  const chair = put(g, new THREE.Group(), 0, 0.3, 1.55);
  cyl(chair, 0.07, 0.07, 0.55, 0x15132a, 0, 0, 0, 8);
  cyl(chair, 0.55, 0.55, 0.08, 0x15132a, 0, 0, 0, 12);
  box(chair, 1.1, 0.18, 1.1, 0x394a7a, 0, 0.55, 0);
  box(chair, 1.1, 1.4, 0.18, 0x394a7a, 0, 0.6, -0.55);
  const me = seated(chair, 0xf5a623, true);

  // Work passing from each agent to my desk.
  const parcels = crew.map(([, color]) => ball(g, 0.1, color, 0, 0, 0, 3));

  // Pendant lamps and a plant.
  for (const x of [-3.2, 0, 3.2]) {
    cyl(g, 0.02, 0.02, 1.2, 0x15132a, x, 5.2, 0.6, 5);
    ball(g, 0.24, 0xffe2b0, x, 5.1, 0.6, 2.2);
  }
  put(g, new THREE.PointLight(0xdfe9ff, 13, 20, 1.8), 0, 4.6, 1.2);
  cyl(g, 0.42, 0.32, 0.7, 0xd9623a, 4.9, 0.3, 3.3, 12);
  for (const [x, y, z, r] of [[4.9, 1.7, 3.3, 0.7], [4.5, 1.4, 3.5, 0.5], [5.2, 1.35, 3.1, 0.5]]) ball(g, r, 0x3a6e2a, x, y, z);

  anim.push((t) => {
    code.offset.y = t * 0.06;
    bots.forEach((b, i) => {
      b.head.rotation.set(Math.sin(t * 1.3 + i * 1.7) * 0.07, Math.sin(t * 0.7 + i * 2.1) * 0.3, 0);
      b.arms.forEach((arm, k) => {
        arm.position.y = 1.19 + Math.max(0, Math.sin(t * 9 + i * 2 + k * 1.6)) * 0.06;
      });
      // Blink.
      b.faceMat.emissiveIntensity = Math.sin(t * 0.9 + i * 1.9) > 0.985 ? 0.1 : 1.4;
      b.tip.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.25);
      const k = (t * 0.45 + i * 0.25) % 1;
      const fromX = -4.05 + i * 2.7;
      parcels[i].position.set(fromX * (1 - k), 2 - k * 0.45 + Math.sin(k * Math.PI) * 1.3, -2.2 + k * 4.7);
      parcels[i].scale.setScalar(Math.sin(k * Math.PI) * 1.2 + 0.2);
    });
    me.head.rotation.set(0.12 + Math.sin(t * 0.8) * 0.05, Math.sin(t * 0.5) * 0.25, 0);
  });
  return 7;
};

const builders: Record<string, Builder> = {
  workspace: buildWorkspace,
  podcast: buildPodcast,
  home: buildHome,
  lunover: buildLunover,
  nepse: buildNepse,
  rupay: buildRupay,
  hol: buildHol,
  weekend: buildWeekend,
  ai: buildAi,
  lab: buildLab,
  quests: buildQuests,
};

/* ---------- scenery ---------- */

/* procedural surface textures */

interface Textures {
  detail: THREE.Texture;
  asphalt: THREE.Texture;
  lane: THREE.Texture;
  paving: THREE.Texture;
  brick: THREE.Texture;
}
let TEX: Textures;

function grain(ctx: CanvasRenderingContext2D, size: number, rand: () => number, count: number, strength: number) {
  for (let i = 0; i < count; i++) {
    const v = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${rand() * strength})`;
    const d = 1 + rand() * 3;
    ctx.fillRect(rand() * size, rand() * size, d, d);
  }
}

function makeTextures(rand: () => number): Textures {
  const S = 512;
  const make = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const t = canvasTexture(S, S, draw);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const asphalt = (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = '#5d5a5c';
    ctx.fillRect(0, 0, S, S);
    grain(ctx, S, rand, 9000, 0.16);
  };
  return {
    // Near-white noise: it multiplies the terrain's own colours.
    detail: make((ctx) => {
      ctx.fillStyle = '#e4e4e0';
      ctx.fillRect(0, 0, S, S);
      grain(ctx, S, rand, 14000, 0.2);
    }),
    asphalt: make(asphalt),
    lane: make((ctx) => {
      asphalt(ctx);
      ctx.fillStyle = 'rgba(240,232,210,0.85)';
      ctx.fillRect(S / 2 - 7, 0, 14, S * 0.5);
      ctx.fillStyle = 'rgba(240,232,210,0.5)';
      ctx.fillRect(18, 0, 7, S);
      ctx.fillRect(S - 25, 0, 7, S);
    }),
    paving: make((ctx) => {
      ctx.fillStyle = '#8f8372';
      ctx.fillRect(0, 0, S, S);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const v = Math.floor(rand() * 40);
          ctx.fillStyle = `rgba(${v > 20 ? 255 : 0},${v > 20 ? 250 : 0},${v > 20 ? 235 : 0},${0.04 + rand() * 0.1})`;
          ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
        }
      }
      ctx.strokeStyle = 'rgba(60,50,40,0.55)';
      ctx.lineWidth = 3;
      for (let i = 0; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 64, 0);
        ctx.lineTo(i * 64, S);
        ctx.moveTo(0, i * 64);
        ctx.lineTo(S, i * 64);
        ctx.stroke();
      }
      grain(ctx, S, rand, 5000, 0.12);
    }),
    brick: make((ctx) => {
      ctx.fillStyle = '#c9b8a2';
      ctx.fillRect(0, 0, S, S);
      for (let row = 0; row < 16; row++) {
        for (let col = -1; col < 8; col++) {
          const r = 132 + rand() * 46;
          ctx.fillStyle = `rgb(${r},${r * 0.42},${r * 0.3})`;
          ctx.fillRect(col * 64 + (row % 2) * 32 + 2, row * 32 + 2, 60, 28);
        }
      }
      grain(ctx, S, rand, 6000, 0.14);
    }),
  };
}

function tiled(tex: THREE.Texture, rx: number, ry: number) {
  const t = tex.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function surface(map: THREE.Texture, roughness = 0.92, bump = 1.4) {
  return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: bump, roughness });
}

/* noise and terrain */

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function vnoise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, octaves = 5) {
  let amp = 0.5;
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise(x, y);
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 5.3;
    amp *= 0.5;
  }
  return sum;
}

const smooth = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

const FLAT_RADIUS = 114;

/** Ground height: level where you can ride, hills beyond, the Himalaya to the north. */
export function terrainHeight(x: number, z: number) {
  const d = Math.hypot(x, z);
  if (d <= FLAT_RADIUS) return 0;
  let h = smooth((d - FLAT_RADIUS) / 170) * (6 + 44 * fbm(x * 0.011 + 7, z * 0.011 + 3));
  const north = Math.max(0, -z / d);
  const ridge = 1 - Math.abs(2 * fbm(x * 0.0055 + 31, z * 0.0055 + 17, 6) - 1);
  h += smooth((d - 210) / 300) * Math.pow(north, 1.3) * (30 + 170 * ridge * ridge);
  return h;
}

function makeTerrain() {
  const geo = new THREE.PlaneGeometry(1300, 1300, 380, 380);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const colors = new Float32Array(p.count * 3);
  const grassA = new THREE.Color(0x35591f);
  const grassB = new THREE.Color(0x55742a);
  const scrub = new THREE.Color(0x6d6a3c);
  const rock = new THREE.Color(0x4e4a52);
  const snow = new THREE.Color(0xf4f6fb);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const patch = fbm(x * 0.045, z * 0.045, 4);
    c.copy(grassA).lerp(grassB, smooth(patch * 1.6 - 0.25));
    c.lerp(scrub, smooth((y - 25) / 60));
    c.lerp(rock, Math.max(smooth((0.88 - n.getY(i)) / 0.18), smooth((y - 62) / 40)));
    c.lerp(snow, smooth((y - 78 - patch * 40) / 22) * smooth((n.getY(i) - 0.12) / 0.3));
    c.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = surface(tiled(TEX.detail, 150, 150), 0.96, 2);
  mat.vertexColors = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function makeSky() {
  const sky = new Sky();
  sky.scale.setScalar(1500);
  const u = sky.material.uniforms;
  u.turbidity.value = 5;
  u.rayleigh.value = 1.7;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.copy(SUN_DIR);
  return sky;
}

/** A flat ring with texture coordinates that run along the road. */
function ringStrip(inner: number, outer: number, segments: number, tile: number) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const lap = (Math.PI * (inner + outer)) / tile;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pos.push(Math.cos(a) * inner, Math.sin(a) * inner, 0, Math.cos(a) * outer, Math.sin(a) * outer, 0);
    uv.push(0, (i / segments) * lap, 1, (i / segments) * lap);
    if (i < segments) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* foliage */

/** A lumpy ball of leaves. */
function leafBlob(r: number, x: number, y: number, z: number, seed: number) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, 2);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.78 + 0.5 * fbm(p.getX(i) * 1.3 + seed, p.getY(i) * 1.3 + p.getZ(i) * 1.7 + seed, 3);
    p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.9 + y, p.getZ(i) * k + z);
  }
  return g;
}

function pineTier(r: number, h: number, y: number, seed: number) {
  let g: THREE.BufferGeometry = new THREE.ConeGeometry(r, h, 14, 3);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.82 + 0.4 * hash(i * 1.7 + seed, seed * 3.1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) + y + h / 2, p.getZ(i) * k);
  }
  return g;
}

/** Merge parts into one tree crown, darker underneath, as if shaded by itself. */
function crown(parts: THREE.BufferGeometry[], low: number, high: number) {
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = 0.32 + 0.6 * smooth((p.getY(i) - low) / (high - low));
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** A tuft of grass blades, used thousands of times. */
function grassTuft() {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + b;
    const ox = Math.cos(a * 1.7) * 0.22;
    const oz = Math.sin(a * 2.3) * 0.22;
    const lean = 0.18 + (b % 3) * 0.1;
    const h = 0.75 + (b % 2) * 0.35;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const base = pos.length / 3;
    const pts: [number, number, number][] = [[-0.07, 0, 0], [0.07, 0, 0], [-0.045, 0.5, 0.4], [0.045, 0.5, 0.4], [0, 1, 1]];
    for (const [w, t, bend] of pts) {
      pos.push(ox + cx * w - cz * bend * lean, t * h, oz + cz * w + cx * bend * lean);
      col.push(0.07 + t * 0.2, 0.15 + t * 0.27, 0.03 + t * 0.07);
      nor.push(0, 1, 0);
    }
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/* ---------- the world ---------- */

export function buildWorld(renderer: THREE.WebGLRenderer, lowPower: boolean): World {
  const rand = rng(20160427);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xbfc9d8, 260, 1900);
  const anim: Animator[] = [];
  const colliders: Collider[] = [];
  const labels: World['labels'] = [];
  const overlay = new THREE.Scene();
  TEX = makeTextures(rand);

  // A physically based sky, also used to light and reflect in every surface.
  scene.add(makeSky());
  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyOnly = new THREE.Scene();
  skyOnly.add(makeSky());
  scene.environment = pmrem.fromScene(skyOnly, 0, 0.1, 4000).texture;
  scene.environmentIntensity = 0.13;
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xc6d8ff, 0x7a6a55, 0.72));
  const sun = new THREE.DirectionalLight(0xffe0bd, 4.6);
  sun.castShadow = true;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -70;
  sun.shadow.camera.right = sun.shadow.camera.top = 70;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 280;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);

  /* ground, roads and pads */
  scene.add(makeTerrain());
  const flat = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  flat(ringStrip(RING_RADIUS - 2.6, RING_RADIUS + 2.6, 96, 9), surface(TEX.lane, 0.88, 0.8), 0.03);
  flat(new THREE.CircleGeometry(14, 40), surface(tiled(TEX.paving, 5, 5), 0.85), 0.05);
  for (const lm of landmarks) {
    const [x, z] = lm.pos;
    const len = Math.hypot(x, z);
    if (len < 1) continue;
    const road = flat(new THREE.PlaneGeometry(5, len), surface(tiled(TEX.lane, 1, len / 9), 0.88, 0.8), 0.04);
    road.position.set(x / 2, 0.04, z / 2);
    road.rotation.z = Math.atan2(x, z);
    const pad = (lm.r + 5.5) / 3;
    flat(new THREE.CircleGeometry(lm.r + 5.5, 40), surface(tiled(TEX.paving, pad, pad), 0.85), 0.05).position.set(x, 0.05, z);
  }

  /* landmarks */
  const sites: Site[] = landmarks.map((lm) => {
    const [x, z] = lm.pos;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = lm.rot;
    const height = builders[lm.id](g, anim);
    scene.add(g);

    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85),
      new THREE.MeshStandardMaterial({ color: lm.color, emissive: lm.color, emissiveIntensity: 1.8, flatShading: true }),
    );
    marker.position.set(x, height + 1.2, z);
    scene.add(marker);
    const tag = makeLabel(lm.badge ? `${lm.name} · ${lm.badge}` : lm.name, 2.7, lm.color);
    tag.position.set(x, height + 3.1, z);
    tag.visible = false;
    overlay.add(tag);
    labels.push({ sprite: tag, aspect: tag.scale.x / tag.scale.y });
    anim.push((t) => {
      marker.rotation.y = t * 1.2;
      marker.position.y = height + 1.2 + Math.sin(t * 2 + x) * 0.3;
    });
    colliders.push({ x, z, r: lm.r });
    return { id: lm.id, x, z, r: lm.r, marker };
  });

  /* skill orbs: on the ring road, on each spoke, and a few hidden far out */
  const outer = landmarks.filter((l) => Math.hypot(...l.pos) > 40);
  const angles = outer.map((l) => Math.atan2(l.pos[0], l.pos[1])).sort((a, b) => a - b);
  const gaps = angles.map((a, i) => {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + Math.PI * 2;
    return (a + next) / 2;
  });
  const spots: [number, number][] = [
    ...gaps.map((a): [number, number] => [Math.sin(a) * RING_RADIUS, Math.cos(a) * RING_RADIUS]),
    ...angles.map((a): [number, number] => [Math.sin(a) * 27, Math.cos(a) * 27]),
    ...gaps.filter((_, i) => i % 2 === 0).map((a): [number, number] => [Math.sin(a) * 86, Math.cos(a) * 86]),
  ];
  const orbGeo = new THREE.OctahedronGeometry(0.75);
  const haloGeo = new THREE.TorusGeometry(1.15, 0.06, 5, 24);
  const beamGeo = new THREE.CylinderGeometry(0.1, 0.1, 9, 6, 1, true);
  const orbs: Orb[] = skills.slice(0, spots.length).map((skill, i) => {
    const [x, z] = spots[i];
    const color = new THREE.Color(skillGroups[skill.group].color);
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const gem = put(
      group,
      new THREE.Mesh(orbGeo, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2, flatShading: true })),
      0,
      1.9,
      0,
    );
    gem.castShadow = true;
    const halo = put(group, new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({ color })), 0, 1.9, 0);
    put(
      group,
      new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
      ),
      0,
      6,
      0,
    );
    scene.add(group);
    const orb: Orb = { id: skill.id, x, z, group, taken: false, gone: 0 };
    anim.push((t, dt) => {
      if (!group.visible) return;
      gem.rotation.y = t * 1.6 + i;
      gem.position.y = 1.9 + Math.sin(t * 2.2 + i) * 0.25;
      halo.position.y = gem.position.y;
      halo.rotation.set(Math.PI / 2 + Math.sin(t + i) * 0.5, t * 0.8, 0);
      if (orb.taken) {
        orb.gone += dt;
        const k = orb.gone / 0.45;
        group.scale.setScalar(Math.max(0, 1 + Math.sin(k * Math.PI) * 0.8 - k));
        group.position.y = k * 3;
        if (k >= 1) group.visible = false;
      }
    });
    return orb;
  });

  /* trees, rocks, flowers */
  const blocked = (x: number, z: number, pad: number) => {
    const d = Math.hypot(x, z);
    if (d < 16 + pad || Math.abs(d - RING_RADIUS) < 3.4 + pad) return true;
    for (const lm of landmarks) {
      const [lx, lz] = lm.pos;
      if (Math.hypot(x - lx, z - lz) < lm.r + 6.5 + pad) return true;
      if (distToSegment(x, z, 0, 0, lx, lz) < 3.3 + pad) return true;
    }
    for (const o of orbs) if (Math.hypot(x - o.x, z - o.z) < 3 + pad) return true;
    return false;
  };

  const TREES = 340;
  const trunkGeo = new THREE.CylinderGeometry(0.15, 0.3, 2.8, 8);
  trunkGeo.translate(0, 1.4, 0);
  const pineGeo = crown(
    [pineTier(1.75, 2.4, 1.5, 1), pineTier(1.4, 2.2, 2.8, 2), pineTier(1.0, 2, 4.1, 3), pineTier(0.6, 1.7, 5.3, 4)],
    1.5,
    7,
  );
  const roundGeo = crown(
    [leafBlob(1.55, 0, 3.4, 0, 1), leafBlob(1.05, 1, 2.8, 0.3, 5), leafBlob(1.1, -0.9, 3, -0.5, 9), leafBlob(1, 0.1, 4.4, -0.2, 13)],
    1.8,
    5.4,
  );
  const leaf = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const trunks = new THREE.InstancedMesh(trunkGeo, M(0x3a2a1f), TREES);
  const pines = new THREE.InstancedMesh(pineGeo, leaf(), TREES);
  const rounds = new THREE.InstancedMesh(roundGeo, leaf(), TREES);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const pineColors = [0x1f4a2c, 0x285634, 0x1a3f2a];
  const roundColors = [0x3a6e2a, 0x4d8030, 0xa8324f, 0xbb4d6a, 0x3a6e2a, 0x5a7d28];
  let nPine = 0;
  let nRound = 0;
  let placed = 0;
  for (let tries = 0; placed < TREES && tries < 5000; tries++) {
    const a = rand() * Math.PI * 2;
    const d = 18 + Math.sqrt(rand()) * 150;
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    if (blocked(x, z, 0.6)) continue;
    const s = 0.85 + rand() * 0.9;
    dummy.position.set(x, terrainHeight(x, z) - 0.1, z);
    dummy.rotation.y = rand() * 6.28;
    dummy.scale.set(s, s * (0.9 + rand() * 0.35), s);
    dummy.updateMatrix();
    trunks.setMatrixAt(placed++, dummy.matrix);
    if (rand() < 0.6) {
      pines.setMatrixAt(nPine, dummy.matrix);
      pines.setColorAt(nPine++, tint.setHex(pineColors[Math.floor(rand() * 3)]));
    } else {
      rounds.setMatrixAt(nRound, dummy.matrix);
      rounds.setColorAt(nRound++, tint.setHex(roundColors[Math.floor(rand() * roundColors.length)]));
    }
    if (d < PLAY_RADIUS + 2) colliders.push({ x, z, r: 0.5 * s });
  }
  trunks.count = placed;
  pines.count = nPine;
  rounds.count = nRound;
  for (const m of [trunks, pines, rounds]) {
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  }

  /* grass: tufts of blades that sway in the wind */
  const TUFTS = lowPower ? 14000 : 70000;
  const wind = { value: 0 };
  const grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = 'uniform float uWind;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 root = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float gust = sin(uWind * 1.7 + root.x * 0.31 + root.z * 0.23) + 0.4 * sin(uWind * 3.3 + root.x * 0.9);
        transformed.x += gust * position.y * position.y * 0.22;
        transformed.z += gust * position.y * position.y * 0.12;
      #endif`,
    );
  };
  const grass = new THREE.InstancedMesh(grassTuft(), grassMat, TUFTS);
  grass.receiveShadow = true;
  let nGrass = 0;
  for (let tries = 0; nGrass < TUFTS && tries < TUFTS * 2; tries++) {
    const a = rand() * Math.PI * 2;
    const d = 14 + Math.sqrt(rand()) * 108;
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    if (blocked(x, z, -1.4)) continue;
    const s = 0.55 + rand() * 0.75;
    dummy.position.set(x, terrainHeight(x, z), z);
    dummy.rotation.set(0, rand() * 6.28, 0);
    dummy.scale.set(s, s * (0.7 + rand() * 0.7), s);
    dummy.updateMatrix();
    grass.setMatrixAt(nGrass, dummy.matrix);
    const dry = fbm(x * 0.05 + 40, z * 0.05 + 9, 3);
    grass.setColorAt(nGrass++, tint.setRGB(0.8 + dry * 0.7, 0.85 + rand() * 0.25, 0.7 + rand() * 0.3));
  }
  grass.count = nGrass;
  scene.add(grass);
  anim.push((t) => {
    wind.value = t;
  });
  dummy.scale.setScalar(1);

  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 1), M(0x5c595e, 0, true), 70);
  rocks.castShadow = rocks.receiveShadow = true;
  for (let i = 0, n = 0; n < 70 && i < 900; i++) {
    const a = rand() * Math.PI * 2;
    const d = 20 + rand() * 105;
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    if (blocked(x, z, 0.4)) continue;
    const s = 0.35 + rand() * 0.9;
    dummy.position.set(x, terrainHeight(x, z) + s * 0.25, z);
    dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    dummy.scale.set(s, s * 0.7, s);
    dummy.updateMatrix();
    rocks.setMatrixAt(n++, dummy.matrix);
    if (s > 0.8 && d < PLAY_RADIUS) colliders.push({ x, z, r: s * 0.8 });
  }
  scene.add(rocks);

  const flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 520);
  const petal = [0xc9831a, 0xc9831a, 0xbdb8ae, 0xc45a74, 0xc9a52a];
  for (let i = 0; i < 520; i++) {
    let x = 0;
    let z = 0;
    do {
      const a = rand() * Math.PI * 2;
      const d = 15 + rand() * 95;
      x = Math.sin(a) * d;
      z = Math.cos(a) * d;
    } while (blocked(x, z, -1.2));
    dummy.position.set(x, 0.55, z);
    dummy.rotation.set(0, rand() * 3, 0);
    dummy.scale.setScalar(0.7 + rand() * 0.8);
    dummy.updateMatrix();
    flowers.setMatrixAt(i, dummy.matrix);
    flowers.setColorAt(i, tint.setHex(petal[Math.floor(rand() * petal.length)]));
  }
  scene.add(flowers);

  /* street lamps round the ring road */
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.2;
    const x = Math.sin(a) * (RING_RADIUS + 3.4);
    const z = Math.cos(a) * (RING_RADIUS + 3.4);
    if (landmarks.some((l) => distToSegment(x, z, 0, 0, l.pos[0], l.pos[1]) < 3.6)) continue;
    cyl(scene, 0.09, 0.13, 3.6, 0x2a2740, x, 0, z, 5);
    ball(scene, 0.3, 0xffd98a, x, 3.8, z, 2.6, 0);
  }

  /* clouds */
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe6d6, emissiveIntensity: 0.35, roughness: 1, fog: false });
  const puffGeo = new THREE.SphereGeometry(1, 16, 12);
  const clouds = Array.from({ length: 12 }, () => {
    const c = new THREE.Group();
    for (let k = 0; k < 9; k++) {
      const puff = new THREE.Mesh(puffGeo, cloudMat);
      const r = 7 + rand() * 9;
      puff.position.set((k - 4) * 6 + rand() * 5, rand() * 5, (rand() - 0.5) * 12);
      puff.scale.set(r, r * 0.6, r);
      c.add(puff);
    }
    c.position.set((rand() - 0.5) * 900, 150 + rand() * 90, -80 - rand() * 380);
    scene.add(c);
    return { c, v: 1.5 + rand() * 2 };
  });
  anim.push((_, dt) => {
    for (const { c, v } of clouds) {
      c.position.x += v * dt;
      if (c.position.x > 500) c.position.x = -500;
    }
  });

  return {
    scene,
    overlay,
    sun,
    sites,
    orbs,
    colliders,
    labels,
    update: (t, dt) => {
      for (const fn of anim) fn(t, dt);
    },
  };
}
