// stage.js — the WebGL stage: an endless, draggable wall of covers (tilted on X and Y,
// rotated 45°) plus the jewel case that flies out of it.
import * as THREE from 'three';
import gsap from 'gsap';
import { coverCanvas, extractPalette, paletteOf, makeCanvas, loadArts } from './covers.js';
import { caseTypeOf, trayOf } from './util.js';
import { JewelCase, CASE } from './jewelcase.js';

const TILE = 3, GAP = 0.36, PITCH = TILE + GAP;
const TILT_X = -0.5, TILT_Y = 0.4, ROT_Z = Math.PI / 4;
const CAM_Z = 30, FOV = 35;
const mod = (n, m) => ((n % m) + m) % m;

export class Stage {
  constructor(canvas, hooks = {}) {
    this.canvas = canvas; this.hooks = hooks;
    this.items = []; this.mode = 'gallery';
    this.offset = new THREE.Vector2(); this.vel = new THREE.Vector2();
    this.dim = 1; this.idle = 0; this.slots = []; this.P = 0;
    this.cache = new Map(); this.queue = []; this.loading = 0;
    this.pointer = { x: 0, y: 0, nx: 0, ny: 0, inside: false, down: false, moved: 0 };
    this.hover = null; this.hp = null; this.current = null; this.sourceSlot = null;

    const mobile = matchMedia('(max-width: 760px)').matches;
    this.TEX = !mobile && devicePixelRatio >= 1.5 ? 384 : 256;

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x0b0a09);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200); this.camera.position.z = CAM_Z;

    // gallery rig: tilt (x,y) → spin (z 45°) → tiles
    this.tilt = new THREE.Group(); this.tilt.rotation.set(TILT_X, TILT_Y, 0);
    this.spin = new THREE.Group(); this.spin.rotation.z = ROT_Z;
    this.tilt.add(this.spin); this.scene.add(this.tilt);
    this.tileGeo = new THREE.BoxGeometry(TILE, TILE, 0.12);
    this.sideMat = new THREE.MeshBasicMaterial({ color: 0x1b1a18 });
    this.placeholder = this.#placeholder();

    this.#lights();
    this.jewel = new JewelCase(r);
    this.scene.add(this.jewel.root);
    // fetch the standard case now, the other two once the wall has settled
    this.jewel.load('standard').then(() => setTimeout(() => { this.jewel.load('fatbox'); this.jewel.load('slim'); }, 2500)).catch((e) => console.error('case model failed to load', e));
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), new THREE.MeshBasicMaterial({
      map: this.#glowTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    this.scene.add(this.glow);

    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2();
    this.plane = new THREE.Plane(); this._n = new THREE.Vector3(); this._o = new THREE.Vector3(); this._hit = new THREE.Vector3();
    this.fly = { t: 1, p0: new THREE.Vector3(), q0: new THREE.Quaternion(), s0: 1, p1: new THREE.Vector3(), q1: new THREE.Quaternion(), s1: 1 };

    this.#bind();
    this.resize();
    gsap.ticker.add((time, delta) => this.#frame(Math.min(delta, 50) / 1000));
  }

  /* ───────── setup helpers ───────── */
  #placeholder() {
    const c = makeCanvas(64), g = c.getContext('2d');
    g.fillStyle = '#171614'; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#26241f'; g.lineWidth = 1;
    for (const rr of [8, 18, 28]) { g.beginPath(); g.arc(32, 32, rr, 0, 7); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  #glowTex() {
    const c = makeCanvas(256), g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  #lights() {
    // A tiny studio rendered into an environment map: one overhead softbox and three strips.
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(44, 44, 44), new THREE.MeshBasicMaterial({ color: 0x08080a, side: THREE.BackSide })));
    const panel = (x, y, z, w, h, d, i, tint = 0xffffff) => {
      const m = new THREE.MeshBasicMaterial({ color: tint }); m.color.multiplyScalar(i);
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); env.add(b);
    };
    panel(0, 20, 4, 22, 0.5, 18, 7);
    panel(-20, 3, 6, 0.5, 18, 4, 11);
    panel(20, -3, -4, 0.5, 14, 3, 6, 0xffe2c4);
    panel(0, -8, 21, 16, 2.5, 0.5, 3, 0xc9dcff);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(env, 0.035).texture;
    pm.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(6, 10, 16); this.scene.add(key);
    this.rim = new THREE.PointLight(0xff4d2e, 500, 80); this.rim.position.set(-12, -5, 10); this.scene.add(this.rim);
  }

  get view() { // visible size of the z = 0 plane
    const h = 2 * Math.tan((FOV * Math.PI) / 360) * CAM_Z; return { w: h * this.camera.aspect, h };
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.W = w; this.H = h;
    const v = this.view;
    let P = Math.ceil((((v.w + v.h) / Math.SQRT2) * 1.42) / PITCH) + 2; if (P % 2 === 0) P++;
    P = Math.max(9, Math.min(21, P));
    if (P !== this.P) this.#buildPool(P);
    this.#anchor();
  }

  #anchor() {
    const v = this.view, wide = this.camera.aspect > 1.05, f = (CAM_Z - 4) / CAM_Z; // case sits at z = 4
    this.anchor = wide
      ? { x: -v.w * 0.235 * f, y: 0, s: Math.min((v.h * 0.5 * f) / CASE.H, (v.w * 0.36 * f) / CASE.W) }
      : { x: 0, y: v.h * 0.255 * f, s: Math.min((v.w * 0.68 * f) / CASE.W, (v.h * 0.33 * f) / CASE.H) };
    if (this.mode === 'detail' && this.fly.t === 1) { this.jewel.root.position.set(this.anchor.x, this.anchor.y, 4); this.jewel.root.scale.setScalar(this.anchor.s); }
    this.glow.position.set(this.anchor.x, this.anchor.y, 1);
  }

  #buildPool(P) {
    for (const s of this.slots) { this.spin.remove(s.mesh); s.mat.dispose(); }
    this.P = P; this.slots = []; const half = (P - 1) / 2;
    for (let a = 0; a < P; a++) for (let b = 0; b < P; b++) {
      const mat = new THREE.MeshBasicMaterial({ map: this.placeholder, toneMapped: false });
      const mesh = new THREE.Mesh(this.tileGeo, [this.sideMat, this.sideMat, this.sideMat, this.sideMat, mat, this.sideMat]);
      const slot = { a: a - half, b: b - half, mesh, mat, i: NaN, j: NaN, item: null, key: null, fade: 0, lift: 0, pop: 1 };
      mesh.userData.slot = slot; this.spin.add(mesh); this.slots.push(slot);
    }
    this.meshes = this.slots.map((s) => s.mesh);
  }

  /* ───────── layout ───────── */
  #itemAt(i, j) {
    const n = this.items.length; if (!n) return null;
    const Wd = Math.ceil(Math.sqrt(n)), Hd = Math.ceil(n / Wd);
    return this.items[(mod(-j, Hd) * Wd + mod(i, Wd)) % n];
  }
  #key(item) { return item.id + '|' + (item.cover || `${item.artist}|${item.title}|${item.year}`); }

  #assign(slot, force = false) {
    const item = this.#itemAt(slot.i, slot.j);
    const key = item ? this.#key(item) : null;
    if (!force && key === slot.key) return;
    slot.item = item; slot.key = key; slot.mesh.visible = !!item && slot !== this.sourceSlot;
    if (!item) return;
    const e = this.cache.get(key);
    if (e?.tex) { slot.mat.map = e.tex; slot.fade = Math.max(slot.fade, 0.6); gsap.to(slot, { fade: 1, duration: 0.4 }); }
    else {
      slot.mat.map = this.placeholder; slot.fade = 0.35;
      if (!e) { this.cache.set(key, { tex: null }); this.queue.push({ item, key, d: Math.hypot(slot.x || 0, slot.y || 0) }); }
    }
  }

  #pump() {
    while (this.loading < 4 && this.queue.length) {
      this.queue.sort((a, b) => b.d - a.d);
      const job = this.queue.pop(); this.loading++;
      coverCanvas(job.item, this.TEX).then(({ canvas, real, w, h }) => {
        const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
        const e = this.cache.get(job.key); if (!e) { t.dispose(); return; }
        e.tex = t;
        for (const s of this.slots) if (s.key === job.key) { s.mat.map = t; s.fade = 0; gsap.to(s, { fade: 1, duration: 0.6, ease: 'power2.out' }); }
        if (real && (!job.item.palette || !job.item.coverW)) this.hooks.onMeasured?.(job.item, extractPalette(canvas), w, h);
      }).catch(() => {}).finally(() => { this.loading--; });
    }
    if (this.cache.size > 420) {
      const live = new Set(this.slots.map((s) => s.key));
      for (const [k, e] of this.cache) if (!live.has(k) && e.tex) { e.tex.dispose(); this.cache.delete(k); if (this.cache.size < 320) break; }
    }
  }

  /** Swap the collection shown on the wall. Tiles duck out and back in a ripple from the centre. */
  setItems(items, animate = true) {
    this.items = items;
    if (!animate) { for (const s of this.slots) this.#assign(s, true); return; }
    for (const s of this.slots) {
      const d = Math.hypot(s.x || 0, s.y || 0);
      gsap.killTweensOf(s, 'pop');
      gsap.to(s, { pop: 0.001, duration: 0.28, delay: d * 0.018, ease: 'power2.in', onComplete: () => {
        this.#assign(s, true);
        gsap.to(s, { pop: 1, duration: 0.55, ease: 'back.out(1.6)' });
      } });
    }
  }

  /** A cover changed (upload / better scan found): drop cached textures for it. */
  refreshItem(item) {
    for (const [k, e] of this.cache) if (k.startsWith(item.id + '|')) { e.tex?.dispose(); this.cache.delete(k); }
    for (const s of this.slots) if (s.item?.id === item.id) { s.key = null; this.#assign(s, true); }
    if (this.current?.id === item.id) { this.current = item; return this.#dressCase(item); }
  }

  /* ───────── pointer ───────── */
  #planeHit(cx, cy, out) {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    this.spin.updateWorldMatrix(true, false);
    this._n.set(0, 0, 1).transformDirection(this.spin.matrixWorld);
    this._o.setFromMatrixPosition(this.spin.matrixWorld);
    this.plane.setFromNormalAndCoplanarPoint(this._n, this._o);
    if (!this.ray.ray.intersectPlane(this.plane, this._hit)) return null;
    return this.spin.worldToLocal(out.copy(this._hit));
  }
  #pickTile() {
    const hit = this.ray.intersectObjects(this.meshes, false)[0];
    return hit ? hit.object.userData.slot : null;
  }

  #bind() {
    const el = this.canvas, p = this.pointer;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), start = new THREE.Vector2();
    let lastT = 0, lx = 0, ly = 0;
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      el.setPointerCapture?.(e.pointerId);
      p.down = true; p.moved = 0; lx = e.clientX; ly = e.clientY; lastT = performance.now(); this.idle = 0;
      if (this.mode === 'gallery') {
        this.vel.set(0, 0); start.copy(this.offset);
        p.grab = this.#planeHit(e.clientX, e.clientY, a) ? a.clone() : null;
        el.classList.add('grabbing');
      }
    });
    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      p.x = e.clientX; p.y = e.clientY; p.inside = true; p.touch = e.pointerType === 'touch';
      p.nx = ((e.clientX - rect.left) / rect.width) * 2 - 1; p.ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
      if (p.down) p.moved += Math.abs(dx) + Math.abs(dy);
      if (this.mode === 'gallery') {
        const hit = this.#planeHit(e.clientX, e.clientY, b);
        if (p.down && p.grab && hit) {
          const now = performance.now(), dt = Math.max(8, now - lastT); lastT = now;
          const nx = start.x - (b.x - p.grab.x), ny = start.y - (b.y - p.grab.y);
          this.vel.set(((nx - this.offset.x) / dt) * 16.7, ((ny - this.offset.y) / dt) * 16.7).clampLength(0, 2.2);
          this.offset.set(nx, ny); this.idle = 0;
        }
        this.hp = hit && !p.touch ? { x: b.x, y: b.y } : null;
        if (!p.down && !p.touch) {
          const s = this.#pickTile();
          if ((s?.item || null) !== this.hover) { this.hover = s?.item || null; this.hooks.onHover?.(this.hover); }
          el.classList.toggle('pointing', !!this.hover);
        }
      } else if (this.mode === 'detail' && p.down) {
        this.jewel.drag(dx, dy);
      }
    });
    const up = (e) => {
      if (!p.down) return; p.down = false; el.classList.remove('grabbing'); this.jewel.release();
      if (p.moved > 7 || e.type === 'pointercancel') return;
      const rect = el.getBoundingClientRect();
      this.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      this.ray.setFromCamera(this.ndc, this.camera);
      if (this.mode === 'gallery') {
        const s = this.#pickTile();
        if (s?.item) { this.vel.set(0, 0); this.hooks.onPick?.(s.item, s); }
      } else if (this.mode === 'detail') {
        const onDisc = this.ray.intersectObjects(this.jewel.discMeshes, false)[0];
        const onCase = this.ray.intersectObjects(this.jewel.pickables, false)[0];
        if (onDisc && this.jewel.open && (!onCase || onDisc.distance <= onCase.distance + 0.3)) this.hooks.onCaseTap?.('disc');
        else if (onCase || onDisc) this.hooks.onCaseTap?.('case');
        else this.hooks.onCaseTap?.('outside');
      }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { p.inside = false; this.hp = null; if (this.hover) { this.hover = null; this.hooks.onHover?.(null); } });
    el.addEventListener('wheel', (e) => {
      if (this.mode !== 'gallery') return;
      e.preventDefault();
      const k = e.deltaMode === 1 ? 30 : 1, cx = this.W / 2, cy = this.H / 2;
      const rect = el.getBoundingClientRect();
      if (this.#planeHit(rect.left + cx, rect.top + cy, a) && this.#planeHit(rect.left + cx + e.deltaX * k * 0.6, rect.top + cy + e.deltaY * k * 0.6, b)) {
        this.vel.x += (b.x - a.x) * 0.18; this.vel.y += (b.y - a.y) * 0.18; this.vel.clampLength(0, 2.4); this.idle = 0;
      }
    }, { passive: false });
    addEventListener('resize', () => this.resize());
  }

  /** Nudge the wall with the keyboard (screen-space direction). */
  nudge(dx, dy) {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), rect = this.canvas.getBoundingClientRect();
    const cx = rect.left + this.W / 2, cy = rect.top + this.H / 2;
    if (this.#planeHit(cx, cy, a) && this.#planeHit(cx + dx * 60, cy + dy * 60, b)) { this.vel.x += (b.x - a.x) * 0.3; this.vel.y += (b.y - a.y) * 0.3; this.idle = 0; }
  }

  /* ───────── modes ───────── */
  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode; this.hp = null; this.hover = null; this.hooks.onHover?.(null);
    this.canvas.classList.remove('pointing');
    this.canvas.dataset.mode = mode;
    gsap.to(this, { dim: mode === 'gallery' ? 1 : mode === 'detail' ? 0.13 : 0.3, duration: 0.9, ease: 'power2.out' });
    gsap.to(this.tilt.position, { z: mode === 'gallery' ? 0 : mode === 'detail' ? -9 : -4, duration: 1.1, ease: 'power3.inOut' });
  }

  async #dressCase(item) {
    const type = caseTypeOf(item);
    const [{ canvas, real }, arts] = await Promise.all([coverCanvas(item, 1024), loadArts(item), this.jewel.load(type)]);
    if (this.current?.id !== item.id) return;
    await this.jewel.setType(type);
    const palette = paletteOf(item) || (real && extractPalette(canvas)) || ['#ff4d2e', '#2b2a28', '#efe8da', '#555', '#111'];
    this.jewel.setTray(trayOf(item));
    this.jewel.setItem(item, canvas, palette, arts);
    const tint = new THREE.Color(palette.find((c) => { const k = new THREE.Color(c); return k.r + k.g + k.b > 0.5; }) || '#ff4d2e');
    gsap.to(this.rim.color, { r: tint.r, g: tint.g, b: tint.b, duration: 0.8 });
    gsap.to(this.glow.material.color, { r: tint.r, g: tint.g, b: tint.b, duration: 0.8 });
    return palette;
  }

  /** Fly the case out of a tile (or grow it in place when opened from elsewhere). */
  async openCase(item, slot = null) {
    const j = this.jewel, f = this.fly;
    this.current = item; this.setMode('detail');
    if (this.sourceSlot) this.sourceSlot.mesh.visible = true;
    await j.setType(caseTypeOf(item));
    if (this.current?.id !== item.id) return;
    j.hardReset(); j.setTray(trayOf(item)); j.yaw = j.pitch = j.yawT = j.pitchT = 0;
    const dressed = this.#dressCase(item);
    if (slot) {
      slot.mesh.updateWorldMatrix(true, false);
      slot.mesh.getWorldPosition(f.p0); slot.mesh.getWorldQuaternion(f.q0); f.s0 = (TILE / 12.1) * 1.0;
      // show the tile's own texture immediately so the hand-off is seamless
      j.previewCover(slot.mat.map?.image);
    } else { f.p0.set(this.anchor.x, this.anchor.y, 4); f.q0.identity(); f.s0 = 0.001; await dressed; }
    f.p1.set(this.anchor.x, this.anchor.y, 4); f.q1.identity(); f.s1 = this.anchor.s; f.t = 0;
    this.#applyFly(); j.root.visible = true;
    if (slot) { slot.mesh.visible = false; this.sourceSlot = slot; }
    gsap.killTweensOf(f);
    gsap.to(f, { t: 1, duration: 1.15, ease: 'power3.inOut', onUpdate: () => this.#applyFly() });
    gsap.to(j, { yawT: -0.38, pitchT: 0.1, duration: 1.1, delay: 0.15, ease: 'power2.out' });
    gsap.to(this.glow.material, { opacity: 0.3, duration: 1.2, delay: 0.3 });
    return dressed;
  }

  #applyFly() {
    const f = this.fly, r = this.jewel.root;
    r.position.lerpVectors(f.p0, f.p1, f.t); r.quaternion.slerpQuaternions(f.q0, f.q1, f.t);
    r.scale.setScalar(f.s0 + (f.s1 - f.s0) * f.t);
  }

  /** Change the record in the case with a quick turn. */
  async swapCase(item, dir = 1) {
    const j = this.jewel; this.current = item;
    if (this.sourceSlot) { this.sourceSlot.mesh.visible = true; this.sourceSlot = null; }
    j.setOpen(false); j.spin(false);
    gsap.killTweensOf(j);
    const base = -0.38;
    gsap.to(j, { yawT: j.yawT + dir * Math.PI, pitchT: 0.1, duration: 0.42, ease: 'power2.in' });
    await Promise.all([coverCanvas(item, 1024), this.jewel.load(caseTypeOf(item)), new Promise((r) => setTimeout(r, 380))]);
    if (this.current?.id !== item.id) return;
    j.hardReset();
    const palette = await this.#dressCase(item);
    j.yaw = j.yawT = base - dir * Math.PI * 0.6;
    gsap.to(j, { yawT: base, duration: 0.7, ease: 'power3.out' });
    return palette;
  }

  closeCase() {
    const j = this.jewel, f = this.fly, item = this.current;
    if (!item) return;
    this.current = null; j.setOpen(false); j.spin(false);
    // find the tile showing this record nearest the centre of the screen
    let best = null;
    for (const s of this.slots) if (s.item?.id === item.id && Math.abs(s.x) + Math.abs(s.y) < PITCH * 4.5) if (!best || Math.hypot(s.x, s.y) < Math.hypot(best.x, best.y)) best = s;
    if (this.sourceSlot && this.sourceSlot.item?.id === item.id) best = this.sourceSlot;
    this.setMode('gallery');
    if (this.sourceSlot && this.sourceSlot !== best) this.sourceSlot.mesh.visible = !!this.sourceSlot.item;
    this.sourceSlot = best; if (best) best.mesh.visible = false;
    f.p1.copy(j.root.position); f.q1.copy(j.root.quaternion); f.s1 = j.root.scale.x;
    gsap.killTweensOf(f); gsap.killTweensOf(j);
    gsap.to(j, { yawT: Math.round(j.yawT / (Math.PI * 2)) * Math.PI * 2, pitchT: 0, duration: 0.5, ease: 'power2.out' });
    gsap.to(this.glow.material, { opacity: 0, duration: 0.5 });
    const done = () => { j.root.visible = false; if (this.sourceSlot) { this.sourceSlot.mesh.visible = !!this.sourceSlot.item; this.sourceSlot = null; } f.t = 1; };
    f.t = 1;
    gsap.to(f, { t: 0, duration: 0.85, delay: 0.12, ease: 'power3.inOut', onUpdate: () => {
      if (best) {
        // chase the tile where it will be once the wall has slid forward again
        const z = this.tilt.position.z; this.tilt.position.z = 0; best.mesh.updateWorldMatrix(true, false);
        best.mesh.getWorldPosition(f.p0); best.mesh.getWorldQuaternion(f.q0); this.tilt.position.z = z; this.tilt.updateMatrixWorld(true);
        f.s0 = TILE / 12.1;
      } else { f.p0.copy(f.p1); f.q0.copy(f.q1); f.s0 = 0.001; }
      this.#applyFly();
    }, onComplete: done });
  }

  /* ───────── frame ───────── */
  #frame(dt) {
    const p = this.pointer; this.clock = (this.clock || 0) + dt;
    // inertia + idle drift
    if (!(p.down && this.mode === 'gallery')) {
      this.offset.x += this.vel.x * dt * 60; this.offset.y += this.vel.y * dt * 60;
      this.vel.multiplyScalar(Math.pow(0.93, dt * 60));
      this.idle += dt;
      const drift = this.mode === 'gallery' ? Math.min(1, Math.max(0, (this.idle - 3) / 3)) : 0.5;
      this.offset.x += drift * 0.22 * dt; this.offset.y -= drift * 0.34 * dt;
    }
    // parallax tilt
    const px = p.inside && !p.down && this.mode === 'gallery' ? p.nx : 0, py = p.inside && !p.down && this.mode === 'gallery' ? p.ny : 0;
    if (!p.down) {
      this.tilt.rotation.x += (TILT_X + py * 0.045 - this.tilt.rotation.x) * 0.06;
      this.tilt.rotation.y += (TILT_Y + px * 0.07 - this.tilt.rotation.y) * 0.06;
    }
    // tiles
    const ox = this.offset.x / PITCH, oy = this.offset.y / PITCH, P = this.P, reach = ((P - 1) / 2) * PITCH;
    const speed = Math.min(1, this.vel.length() / 1.6), hp = this.mode === 'gallery' ? this.hp : null;
    for (const s of this.slots) {
      const i = s.a + P * Math.round((ox - s.a) / P), j = s.b + P * Math.round((oy - s.b) / P);
      if (i !== s.i || j !== s.j) { s.i = i; s.j = j; s.x = i * PITCH - this.offset.x; s.y = j * PITCH - this.offset.y; this.#assign(s); }
      s.x = i * PITCH - this.offset.x; s.y = j * PITCH - this.offset.y;
      const d = Math.hypot(s.x, s.y);
      let lift = 0;
      if (hp) { const dd = (s.x - hp.x) ** 2 + (s.y - hp.y) ** 2; lift = Math.exp(-dd / 7) * 1.25; }
      s.lift += (lift - s.lift) * 0.16;
      const wave = speed * Math.sin(d * 0.55 - this.clock * 6) * 0.12;
      s.mesh.position.set(s.x, s.y, s.lift + wave);
      const sc = s.pop * (1 + s.lift * 0.075); s.mesh.scale.set(sc, sc, 1);
      const fall = Math.max(0, 1 - Math.pow(d / reach, 3.2));
      const c = this.dim * s.fade * fall * (hp ? 0.78 + Math.min(0.5, s.lift * 0.5) : 1);
      s.mat.color.setScalar(Math.min(1.15, c));
    }
    this.#pump();
    if (this.jewel.root.visible) this.jewel.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
