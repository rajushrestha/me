import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { buildWorld, PLAY_RADIUS, SUN_DIR, terrainHeight, type Site, type World } from './world';

export interface Tick {
  x: number;
  z: number;
  yaw: number;
}

export interface GameCallbacks {
  /** The landmark the rider is close enough to enter, or null. */
  onNear(id: string | null): void;
  onCollect(id: string): void;
  /** The rider reached a landmark that was clicked or tapped. */
  onArrive(id: string): void;
  onTick(state: Tick): void;
}

export interface GameOptions {
  collected: string[];
  visited: string[];
  lowPower: boolean;
}

const CAM_OFFSET = new THREE.Vector3(0, 21, 43);
const CAM_DIST = CAM_OFFSET.length();
/** Camera height angle above the ground, in radians. Below zero it looks up at the sky. */
const PITCH_DEFAULT = Math.atan2(CAM_OFFSET.y, CAM_OFFSET.z);
// Tilt stops short of both extremes: low enough to see the mountains and some
// sky, high enough for a map-like view, never so far that you lose your bearings.
const PITCH_MIN = 0.17;
const PITCH_MAX = 1.0;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.6;
const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

function buildRider() {
  const g = new THREE.Group();
  const part = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, glow = 0) => {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
    if (glow) {
      mat.emissive.setHex(color);
      mat.emissiveIntensity = glow;
    }
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  const RED = 0xe4472b;
  const wheels = [0.98, -0.98].map((z) => {
    const w = part(new THREE.CylinderGeometry(0.44, 0.44, 0.26, 24), 0x1a1830, 0, 0.44, z);
    w.rotation.z = Math.PI / 2;
    return w;
  });
  part(new THREE.BoxGeometry(0.52, 0.18, 1.5), RED, 0, 0.52, 0);
  part(new THREE.BoxGeometry(0.62, 0.6, 0.9), RED, 0, 0.86, -0.62);
  part(new THREE.BoxGeometry(0.5, 0.14, 0.9), 0x1a1830, 0, 1.22, -0.5);
  part(new THREE.BoxGeometry(0.58, 1, 0.14), RED, 0, 1.0, 0.74).rotation.x = -0.18;
  part(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 5), 0x8c8fb5, 0, 1.6, 0.66);
  part(new THREE.BoxGeometry(1, 0.08, 0.08), 0x1a1830, 0, 1.84, 0.66);
  part(new THREE.IcosahedronGeometry(0.15, 1), 0xfff1c9, 0, 1.36, 0.86, 3);
  part(new THREE.BoxGeometry(0.16, 0.1, 0.06), 0xff3b30, 0, 0.98, -1.08, 2.5);
  // Rider: marigold jacket and a dhaka topi.
  part(new THREE.BoxGeometry(0.42, 0.34, 0.66), 0x23264f, 0, 1.44, -0.2);
  part(new THREE.BoxGeometry(0.54, 0.8, 0.38), 0xf5a623, 0, 1.92, -0.42).rotation.x = 0.12;
  for (const x of [-0.31, 0.31]) {
    part(new THREE.BoxGeometry(0.13, 0.13, 0.86), 0xf5a623, x * 1.2, 1.98, 0.08).rotation.x = 0.3;
  }
  part(new THREE.IcosahedronGeometry(0.27, 1), 0xc98f6b, 0, 2.56, -0.34);
  part(new THREE.CylinderGeometry(0.19, 0.27, 0.24, 8), 0xb3202a, 0, 2.84, -0.34);
  g.scale.setScalar(1.25);
  return { group: g, wheels };
}

export class Game {
  readonly world: World;
  private renderer: THREE.WebGLRenderer;
  private composer?: EffectComposer;
  private camera = new THREE.PerspectiveCamera(38, 1, 0.5, 3200);
  private last = performance.now();
  private time = 0;
  private raf = 0;
  private rider = buildRider();
  private body = new THREE.Group();
  private pos = new THREE.Vector3(0, 0, 13);
  private yaw = Math.PI;
  private speed = 0;
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private started = false;
  private paused = false;
  private focusId: string | null = null;
  private near: string | null = null;
  private zoom = 1;
  private look = new THREE.Vector3(0, 6, -10);
  private frame = 0;
  private dust: { m: THREE.Mesh; life: number }[] = [];
  private dustTimer = 0;
  private dustIndex = 0;

  // Map interaction: drag to pan, pinch or scroll to zoom, twist or right-drag
  // to turn, click or tap to send the scooter somewhere.
  private camYaw = 0;
  private pitch = PITCH_DEFAULT;
  private pan = new THREE.Vector3();
  private homing = false;
  private squaring = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { id: number; grab: THREE.Vector3 | null; rotate: boolean; tilt: boolean; lastX: number; lastY: number } | null = null;
  private tap: { x: number; y: number; t: number } | null = null;
  private pinch: { dist: number; angle: number; midY: number } | null = null;
  private auto: { x: number; z: number; site?: Site; best: number; stall: number; dodge: number } | null = null;
  private ring: THREE.Mesh;
  private ray = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hit = new THREE.Vector3();
  private ball = new THREE.Sphere();

  constructor(
    private canvas: HTMLCanvasElement,
    private cb: GameCallbacks,
    private opts: GameOptions,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.world = buildWorld(this.renderer, opts.lowPower);
    this.world.sun.shadow.mapSize.setScalar(opts.lowPower ? 1024 : 2048);

    this.body.add(this.rider.group);
    this.world.scene.add(this.body);
    for (const o of this.world.orbs) {
      if (opts.collected.includes(o.id)) {
        o.taken = true;
        o.group.visible = false;
      }
    }
    opts.visited.forEach((id) => this.markVisited(id));

    const dustGeo = new THREE.IcosahedronGeometry(0.28, 0);
    const dustMat = new THREE.MeshStandardMaterial({ color: 0xe9d6b4, flatShading: true });
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(dustGeo, dustMat);
      m.visible = false;
      this.world.scene.add(m);
      this.dust.push({ m, life: 0 });
    }

    // Marks the spot the scooter is riding to after a click or tap.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.25, 28),
      new THREE.MeshBasicMaterial({ color: 0xfff1c9, transparent: true, depthWrite: false, fog: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.12;
    this.ring.visible = false;
    this.world.scene.add(this.ring);

    if (!opts.lowPower) {
      const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.world.scene, this.camera));
      // Ambient occlusion: soft contact shadows where things meet.
      const ao = new GTAOPass(this.world.scene, this.camera, 2, 2);
      ao.updateGtaoMaterial({ radius: 1.8, scale: 1.25, samples: 12 });
      this.composer.addPass(ao);
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.55, 1.8));
      this.composer.addPass(new OutputPass());
    }

    this.camera.position.set(0, 60, 130);
    this.resize();
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Leave the fly-over and hand the scooter to the visitor. */
  start() {
    this.started = true;
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (p) {
      this.auto = null;
      this.drag = null;
    }
  }

  /** Bring the camera back to the scooter after the map has been dragged away. */
  recenter() {
    this.homing = true;
    this.squaring = true;
    this.camYaw = Math.atan2(Math.sin(this.camYaw), Math.cos(this.camYaw));
  }

  /** Ride to a landmark on autopilot, then report arrival. */
  rideTo(id: string) {
    const site = this.world.sites.find((s) => s.id === id);
    if (site) this.setAuto(site.x, site.z, site);
  }

  setStick(x: number, y: number) {
    this.stick.x = x;
    this.stick.y = y;
  }

  /** Point the camera at a landmark (while its panel is open), or back at the rider. */
  focus(id: string | null) {
    this.focusId = id;
  }

  markVisited(id: string) {
    const site = this.world.sites.find((s) => s.id === id);
    if (!site) return;
    site.marker.material.color.setHex(0xfff1c9);
    site.marker.material.emissive.setHex(0xfff1c9);
    site.marker.material.emissiveIntensity = 0.7;
    site.marker.scale.setScalar(0.6);
  }

  teleport(id: string) {
    const site = this.world.sites.find((s) => s.id === id);
    if (!site) return;
    const d = Math.hypot(site.x, site.z);
    const [dx, dz] = d > 1 ? [-site.x / d, -site.z / d] : [0, 1];
    this.pos.set(site.x + dx * (site.r + 4), 0, site.z + dz * (site.r + 4));
    this.yaw = Math.atan2(-dx, -dz);
    this.speed = 0;
    this.auto = null;
    this.pan.set(0, 0, 0);
    this.camera.position.copy(this.pos).add(this.offset(this.zoom));
    this.look.copy(this.pos);
  }

  get orbPositions() {
    return this.world.orbs.map((o) => ({ id: o.id, x: o.x, z: o.z }));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.renderer.dispose();
  }

  /* ---------- pointer: drag, pinch, twist, tap ---------- */

  private get free() {
    return this.started && !this.paused && !this.focusId;
  }

  /** Camera offset from the point it looks at, turned by the current view angle. */
  private offset(scale: number) {
    const flat = Math.cos(this.pitch) * CAM_DIST * scale;
    return this.tmp.set(Math.sin(this.camYaw) * flat, Math.sin(this.pitch) * CAM_DIST * scale, Math.cos(this.camYaw) * flat);
  }
  private tmp = new THREE.Vector3();

  private aimRay(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1),
      this.camera,
    );
    return this.ray.ray;
  }

  /** Where a screen point lands on the ground, or null near the horizon. */
  private groundAt(x: number, y: number) {
    const ray = this.aimRay(x, y);
    const p = ray.intersectPlane(this.ground, this.hit);
    return p && p.distanceTo(ray.origin) < 230 ? p : null;
  }

  /** The landmark or skill gem under a screen point. */
  private pick(x: number, y: number): { site?: Site; orb?: { x: number; z: number } } | null {
    const ray = this.aimRay(x, y);
    let best = Infinity;
    let found: { site?: Site; orb?: { x: number; z: number } } | null = null;
    const test = (cx: number, cy: number, cz: number, r: number, value: typeof found) => {
      this.ball.center.set(cx, cy, cz);
      this.ball.radius = r;
      const p = ray.intersectSphere(this.ball, this.tmp);
      if (!p) return;
      const d = p.distanceToSquared(ray.origin);
      if (d < best) {
        best = d;
        found = value;
      }
    };
    this.world.sites.forEach((site, i) => {
      test(site.x, 4, site.z, site.r * 0.85 + 1, { site });
      const tag = this.world.labels[i]?.sprite;
      if (tag?.visible) test(tag.position.x, tag.position.y, tag.position.z, tag.scale.x * 0.45, { site });
    });
    for (const o of this.world.orbs) if (!o.taken) test(o.x, 1.9, o.z, 1.8, { orb: o });
    return found;
  }

  private setAuto(x: number, z: number, site?: Site) {
    const d = Math.hypot(x, z);
    const k = !site && d > PLAY_RADIUS - 1 ? (PLAY_RADIUS - 1) / d : 1;
    this.auto = { x: x * k, z: z * k, site, best: Infinity, stall: 0, dodge: 0 };
    this.homing = true;
    this.ring.visible = !site;
    this.ring.position.set(x * k, 0.12, z * k);
  }

  private startPinch() {
    const [a, b] = [...this.pointers.values()];
    this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, angle: Math.atan2(b.y - a.y, b.x - a.x), midY: (a.y + b.y) / 2 };
    this.drag = null;
    this.tap = null;
  }

  private onPointerDown = (e: PointerEvent) => {
    if (!this.free) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) return this.startPinch();
    if (this.pointers.size > 2) return;
    const tilt = e.button === 2 || e.shiftKey;
    const g = tilt ? null : this.groundAt(e.clientX, e.clientY);
    this.drag = { id: e.pointerId, grab: g ? g.clone() : null, rotate: !g, tilt, lastX: e.clientX, lastY: e.clientY };
    this.tap = e.button === 0 && !e.shiftKey ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    this.canvas.style.cursor = 'grabbing';
  };

  private onPointerMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      // Plain mouse hover: show what can be clicked.
      if (e.pointerType === 'mouse') {
        this.canvas.style.cursor = this.free ? (this.pick(e.clientX, e.clientY) ? 'pointer' : 'grab') : '';
      }
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      this.zoom = THREE.MathUtils.clamp((this.zoom * this.pinch.dist) / dist, ZOOM_MIN, ZOOM_MAX);
      this.camYaw += Math.atan2(Math.sin(angle - this.pinch.angle), Math.cos(angle - this.pinch.angle));
      // Two fingers moving up or down together tilt the view.
      const midY = (a.y + b.y) / 2;
      this.tilt((midY - this.pinch.midY) * 0.0035);
      this.pinch = { dist, angle, midY };
      return;
    }
    if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > 7) {
      this.tap = null;
      this.homing = false;
    }
    if (this.drag?.id === e.pointerId && this.drag.rotate) {
      this.camYaw -= (e.clientX - this.drag.lastX) * 0.006;
      // Only a deliberate right-drag or Shift+drag tilts. A drag that began on the sky just turns.
      if (this.drag.tilt) this.tilt((e.clientY - this.drag.lastY) * 0.003);
      this.drag.lastX = e.clientX;
      this.drag.lastY = e.clientY;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    this.pinch = null;
    if (this.drag?.id === e.pointerId) this.drag = null;
    this.canvas.style.cursor = e.pointerType === 'mouse' ? 'grab' : '';
    const tap = this.tap;
    this.tap = null;
    if (!tap || e.type === 'pointercancel' || performance.now() - tap.t > 450 || !this.free) return;

    const target = this.pick(e.clientX, e.clientY);
    if (target?.site) return this.setAuto(target.site.x, target.site.z, target.site);
    if (target?.orb) return this.setAuto(target.orb.x, target.orb.z);
    const g = this.groundAt(e.clientX, e.clientY);
    if (!g) return;
    // A tap on the paving round a building means the building.
    const site = this.world.sites.find((s) => Math.hypot(g.x - s.x, g.z - s.z) < s.r + 1.5);
    this.setAuto(site ? site.x : g.x, site ? site.z : g.z, site);
  };

  /** Dragging down pulls the horizon down into view; dragging up looks at the ground. */
  private tilt(amount: number) {
    this.pitch = THREE.MathUtils.clamp(this.pitch - amount, PITCH_MIN, PITCH_MAX);
    this.squaring = false;
  }

  private onContextMenu = (e: Event) => e.preventDefault();

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code in MOVE_KEYS || e.code.startsWith('Shift')) {
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') && this.started && !this.paused) e.preventDefault();
    }
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onBlur = () => this.keys.clear();
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!this.free) return;
    this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(e.deltaY * 0.0012), ZOOM_MIN, ZOOM_MAX);
  };

  private resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio, this.opts.lowPower ? 1.5 : 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    // Pull back on tall screens so the same amount of ground stays in view.
    this.camera.fov = w < h ? 54 : 40;
    this.camera.updateProjectionMatrix();
  };

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    const t = (this.time += dt);
    this.drive(dt);
    this.world.update(t, dt);
    this.moveCamera(t, dt);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.world.scene, this.camera);
    // Name tags go on last, untouched by bloom and ambient occlusion.
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.world.overlay, this.camera);
    this.renderer.autoClear = true;
    if (this.frame++ % 3 === 0) this.cb.onTick({ x: this.pos.x, z: this.pos.z, yaw: this.yaw });
  };

  private drive(dt: number) {
    let ix = this.stick.x;
    let iz = this.stick.y;
    for (const k of this.keys) {
      const v = MOVE_KEYS[k];
      if (v) {
        ix += v[0];
        iz += v[1];
      }
    }
    if (!this.started || this.paused) ix = iz = 0;
    let len = Math.min(1, Math.hypot(ix, iz));
    let boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    if (len > 0.08) {
      // Steering is relative to the screen, so turn it by the view angle.
      this.auto = null;
      this.homing = true;
      const s = Math.sin(this.camYaw);
      const c = Math.cos(this.camYaw);
      [ix, iz] = [ix * c + iz * s, iz * c - ix * s];
    } else if (this.auto) {
      const a = this.auto;
      const dx = a.x - this.pos.x;
      const dz = a.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      a.stall += dt;
      if (dist < a.best - 0.4) {
        a.best = dist;
        a.stall = 0;
        a.dodge = 0;
      }
      if (dist < (a.site ? a.site.r + 4.5 : 1.5)) {
        this.auto = null;
        if (a.site) this.cb.onArrive(a.site.id);
      } else if (a.stall > 3 || (a.stall > 0.7 && dist < 5 && !a.site)) {
        this.auto = null; // something solid is in the way
      } else {
        // Blocked by a tree or a wall: veer to one side until the way clears.
        if (a.stall > 0.3 && !a.dodge) a.dodge = Math.random() < 0.5 ? -1.2 : 1.2;
        const s = Math.sin(a.dodge);
        const c = Math.cos(a.dodge);
        len = Math.min(1, 0.4 + dist / 10);
        ix = ((dx * c + dz * s) / dist) * len;
        iz = ((dz * c - dx * s) / dist) * len;
        boost = dist > 40;
      }
    }
    this.ring.visible = !!this.auto && !this.auto.site;
    let turn = 0;
    if (len > 0.08) {
      const want = Math.atan2(ix, iz);
      const diff = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      turn = THREE.MathUtils.clamp(diff, -1, 1);
      this.yaw += diff * Math.min(1, dt * 9);
    }
    const target = len > 0.08 ? len * (boost ? 25 : 15) : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * (target > this.speed ? 3.2 : 6));

    const p = this.pos;
    p.x += Math.sin(this.yaw) * this.speed * dt;
    p.z += Math.cos(this.yaw) * this.speed * dt;
    const d = Math.hypot(p.x, p.z);
    if (d > PLAY_RADIUS) p.multiplyScalar(PLAY_RADIUS / d);
    for (const c of this.world.colliders) {
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const min = c.r + 1.1;
      const dist = Math.hypot(dx, dz);
      if (dist < min && dist > 0.0001) {
        p.x = c.x + (dx / dist) * min;
        p.z = c.z + (dz / dist) * min;
      }
    }

    this.body.position.copy(p);
    this.body.rotation.y = this.yaw;
    const r = this.rider.group.rotation;
    r.z += (-turn * Math.min(1, this.speed / 12) * 0.4 - r.z) * Math.min(1, dt * 8);
    r.x = -Math.min(0.08, Math.max(0, target - this.speed) * 0.01);
    for (const w of this.rider.wheels) w.rotation.x += (this.speed * dt) / 0.55;

    // Dust behind the back wheel.
    this.dustTimer -= dt;
    if (this.speed > 7 && this.dustTimer <= 0) {
      this.dustTimer = 0.07;
      const puff = this.dust[this.dustIndex++ % this.dust.length];
      puff.life = 0.6;
      puff.m.visible = true;
      puff.m.position.set(
        p.x - Math.sin(this.yaw) * 1.5 + (Math.random() - 0.5) * 0.6,
        0.3,
        p.z - Math.cos(this.yaw) * 1.5 + (Math.random() - 0.5) * 0.6,
      );
    }
    for (const puff of this.dust) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      puff.m.position.y += dt * 1.4;
      puff.m.scale.setScalar(Math.max(0.001, puff.life / 0.6) * 1.3);
      if (puff.life <= 0) puff.m.visible = false;
    }

    if (!this.started) return;
    let near: string | null = null;
    let best = Infinity;
    for (const s of this.world.sites) {
      const dist = Math.hypot(p.x - s.x, p.z - s.z) - s.r;
      if (dist < 7.5 && dist < best) {
        best = dist;
        near = s.id;
      }
    }
    if (near !== this.near) {
      this.near = near;
      this.cb.onNear(near);
    }
    for (const o of this.world.orbs) {
      if (!o.taken && Math.hypot(p.x - o.x, p.z - o.z) < 3.5) {
        o.taken = true;
        this.cb.onCollect(o.id);
      }
    }
  }

  private want = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private shift = { x: 0, y: 0 };

  private moveCamera(t: number, dt: number) {
    const sun = this.world.sun;
    if (!this.started) {
      // Slow fly-over behind the title screen.
      const a = t * 0.07 + 0.5;
      this.want.set(Math.sin(a) * 118, 36, Math.cos(a) * 118 + 20);
      this.aim.set(0, 20, -14);
      sun.target.position.set(0, 0, 0);
    } else {
      const site = this.focusId ? this.world.sites.find((s) => s.id === this.focusId) : undefined;
      const wide = window.innerWidth > 900;
      if (site) {
        this.aim.set(site.x, 5, site.z);
        this.want.copy(this.aim).add(this.offset(wide ? 1.05 : 1.2));
        sun.target.position.copy(this.pos);
      } else {
        // Dragging: move the view so the grabbed bit of ground stays under the pointer.
        const d = this.drag;
        const at = d && this.pointers.get(d.id);
        if (d?.grab && at && !this.tap) {
          const g = this.groundAt(at.x, at.y);
          // Cap the step so grabbing ground near the horizon cannot fling the view.
          if (g) this.pan.add(this.tmp.subVectors(d.grab, g).setY(0).clampLength(0, 9));
        } else if (this.homing) {
          this.pan.multiplyScalar(Math.exp(-dt * 4));
          if (this.pan.lengthSq() < 0.05) {
            this.pan.set(0, 0, 0);
            this.homing = false;
          }
        }
        if (this.squaring) {
          // Turn the view back to north-up after the minimap is pressed.
          this.camYaw *= Math.exp(-dt * 5);
          this.pitch += (PITCH_DEFAULT - this.pitch) * (1 - Math.exp(-dt * 5));
          if (Math.abs(this.camYaw) + Math.abs(this.pitch - PITCH_DEFAULT) < 0.004 || this.pinch || d?.rotate) this.squaring = false;
        }
        // Keep the view over the valley.
        this.aim.copy(this.pos).add(this.pan).setY(0);
        if (this.aim.length() > 128) this.pan.copy(this.aim.setLength(128)).sub(this.pos).setY(0);
        const follow = this.aim.copy(this.pos).add(this.pan);
        sun.target.position.set(follow.x, 0, follow.z);
        const ahead = 7;
        this.aim.set(follow.x - Math.sin(this.camYaw) * ahead, 2, follow.z - Math.cos(this.camYaw) * ahead);
        this.want.copy(this.aim).add(this.offset(this.zoom));
        // Never let the camera sink into the ground: lift the whole view instead,
        // which is also what lets a low tilt look up at the sky.
        const lift = terrainHeight(this.want.x, this.want.z) + 1.6 - this.want.y;
        if (lift > 0) {
          this.want.y += lift;
          this.aim.y += lift;
        }
      }
    }
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 130);
    const held = this.started && !this.focusId && (!!this.pinch || (!!this.drag && !this.tap));
    const k = held ? 1 : 1 - Math.exp(-dt * (this.started ? 3.6 : 1.2));
    this.ring.scale.setScalar(1 + Math.sin(t * 6) * 0.15);
    this.camera.position.lerp(this.want, k);
    this.look.lerp(this.aim, k);
    this.camera.lookAt(this.look);

    // While a panel is open, slide the picture out from under it: left on wide
    // screens (panel on the right), up on phones (panel is a bottom sheet).
    const w = window.innerWidth;
    const h = window.innerHeight;
    const open = this.started && !!this.focusId;
    const sx = open && w > 640 ? Math.min(228, w * 0.2) : 0;
    const sy = open && w <= 640 ? h * 0.3 : 0;
    this.shift.x += (sx - this.shift.x) * k;
    this.shift.y += (sy - this.shift.y) * k;
    if (Math.abs(this.shift.x) + Math.abs(this.shift.y) < 0.5) {
      if (this.camera.view) this.camera.clearViewOffset();
    } else {
      this.camera.setViewOffset(w, h, this.shift.x, this.shift.y, w, h);
    }

    // Keep name tags a steady size on screen, and out of the way of the title and panels.
    const show = this.started && !this.focusId;
    for (const { sprite, aspect } of this.world.labels) {
      sprite.visible = show;
      const h = THREE.MathUtils.clamp(this.camera.position.distanceTo(sprite.position) * 0.036, 1.6, 6);
      sprite.scale.set(h * aspect, h, 1);
    }
  }
}
