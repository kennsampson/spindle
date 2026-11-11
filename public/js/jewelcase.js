// jewelcase.js — the case in the detail view, built from the three GLB models in /models:
//   standard  10 mm jewel case        booklet · tray card (spine | back | spine) · tray · disc
//   fatbox    24 mm double case       as above, plus a hinged centre tray carrying two discs
//   slim      CD-5 maxi-single case   one J-card sheet (flap | spine | front | inside) · tray · disc
// Every printed surface is a canvas: either the owner's uploaded scan or artwork generated
// from the release data. Plastic and tray materials are swapped in here by material name.
import * as THREE from 'three';
import gsap from 'gsap';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeCanvas, hashStr, luminance } from './covers.js';

export const CASE = { W: 14.2, H: 12.5 };
export const CASE_TYPES = {
  standard: { label: 'Standard', hint: '10 mm jewel case', file: 'jewel_case_standard.glb', open: 2.32 },
  fatbox: { label: 'Double', hint: '24 mm fatbox · two discs', file: 'jewel_case_fatbox.glb', open: 2.32 },
  slim: { label: 'Slim CD-5', hint: 'maxi-single · J-card', file: 'jewel_case_cd5_slim.glb', open: 2.5 },
};
export const TRAYS = { clear: 'Clear', black: 'Black', white: 'White' };
/** Artwork slots a case type can show, in display order. */
export const ART_SLOTS = {
  standard: [['cover', 'Front cover'], ['inner', 'Inside booklet'], ['tray', 'Tray card'], ['trayInside', 'Tray card, inside'], ['disc', 'Disc']],
  fatbox: [['cover', 'Front cover'], ['inner', 'Inside booklet'], ['tray', 'Tray card'], ['trayInside', 'Tray card, inside'], ['disc', 'Disc 1'], ['disc2', 'Disc 2']],
  slim: [['cover', 'Front'], ['inner', 'Inside panel'], ['jcard', 'Full J-card scan'], ['disc', 'Disc']],
};

const PX = 8; // canvas pixels per millimetre of print
const SERIF = '"Instrument Serif", Georgia, serif', MONO = '"JetBrains Mono", ui-monospace, monospace';
const PAPER = '#efe8da';

const ellipsis = (g, s, max) => {
  if (g.measureText(s).width <= max) return s;
  while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
};
/** Draw an image into a box, cropping to fill. */
function fill(g, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, s = Math.max(w / iw, h / ih);
  const sw = w / s, sh = h / s;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
}

/* ───────── generated print ───────── */
function drawBack(g, x, y, w, h, item, c) {
  const tracks = item.tracks || [], IW = 1136, IH = 1000;
  g.save(); g.translate(x, y); g.scale(w / IW, h / IH);
  g.fillStyle = c.ink; g.fillRect(0, 0, IW, IH);
  g.fillStyle = c.accent; g.fillRect(56, 56, 12, 150);
  g.fillStyle = PAPER; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.font = `italic 84px ${SERIF}`; g.fillText(ellipsis(g, item.title || '', IW - 180), 96, 128);
  g.font = `500 24px ${MONO}`; g.globalAlpha = 0.75; g.fillText(ellipsis(g, (item.artist || '').toUpperCase(), IW - 180), 98, 180); g.globalAlpha = 1;
  const cols = tracks.length > 11 ? 2 : 1, per = Math.ceil(tracks.length / cols) || 1, colW = (IW - 180) / cols, lh = Math.min(46, 600 / per);
  g.font = `${Math.min(26, lh * 0.6)}px ${MONO}`;
  tracks.slice(0, 44).forEach((t, i) => {
    const tx = 96 + Math.floor(i / per) * colW, ty = 290 + (i % per) * lh;
    g.globalAlpha = 0.5; g.fillText(String(t.pos || i + 1).padStart(2, '0'), tx, ty);
    g.globalAlpha = 1; g.fillText(ellipsis(g, t.title, colW - 170), tx + 52, ty);
    g.globalAlpha = 0.5; g.textAlign = 'right'; g.fillText(t.dur || '', tx + colW - 36, ty); g.textAlign = 'left';
  });
  g.globalAlpha = 1;
  if (!tracks.length) { g.font = `italic 40px ${SERIF}`; g.globalAlpha = 0.5; g.fillText('Tracklist not on file.', 96, 320); g.globalAlpha = 1; }
  g.font = `18px ${MONO}`; g.globalAlpha = 0.6;
  g.fillText(`${item.label || 'Private press'}  ·  ${item.catno || '—'}`, 96, IH - 96);
  g.fillText(`℗ ${item.year || '—'}  ${item.country || ''}  ${item.format || ''}`.trim(), 96, IH - 66);
  g.globalAlpha = 1;
  g.fillStyle = PAPER; g.fillRect(IW - 300, IH - 150, 220, 94);
  g.fillStyle = '#111'; let bx = IW - 288; const hs = hashStr((item.artist || '') + (item.title || ''));
  for (let i = 0; i < 44 && bx < IW - 96; i++) { const bw = 1 + ((hs >> (i % 28)) & 3); g.fillRect(bx, IH - 142, bw, 66); bx += bw + 1 + ((hs >> ((i + 5) % 28)) & 1) * 2; }
  g.font = `12px ${MONO}`; g.fillText(String(hs).padStart(12, '0').slice(0, 12), IW - 286, IH - 62);
  g.restore();
}
/** A spine strip: text runs top-to-bottom, glyph tops toward +x of the sheet. */
function drawSpine(g, x, y, w, h, item, c) {
  g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(Math.PI / 2);
  g.fillStyle = c.ink; g.fillRect(-h / 2, -w / 2 - 1, h, w + 2);
  const fs = Math.max(13, Math.min(w * 0.46, 40));
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = PAPER; g.font = `500 ${fs}px ${MONO}`;
  g.fillText(ellipsis(g, `${(item.artist || '').toUpperCase()}  —  ${item.title || ''}`, h * 0.74), -h / 2 + 28, 1);
  g.textAlign = 'right'; g.fillStyle = c.accent; g.fillText((item.catno || '').slice(0, 14), h / 2 - 28, 1);
  g.restore();
}
function drawLiner(g, x, y, w, h, item, c) {
  const tracks = item.tracks || [];
  g.save(); g.translate(x, y); g.scale(w / 1024, h / 1024);
  g.fillStyle = PAPER; g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = c.accent; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.font = `italic 330px ${SERIF}`; g.fillText(String(item.year || '—'), 60, 330);
  g.fillStyle = '#1a1714'; g.font = `22px ${MONO}`;
  [`${item.artist || ''}`, `“${item.title || ''}”`, '', `Label      ${item.label || '—'}`, `Cat. no.   ${item.catno || '—'}`, `Format     ${item.format || '—'}`,
    `Pressed    ${item.country || '—'}`, `Styles     ${(item.styles || []).join(', ') || (item.genres || []).join(', ') || '—'}`, '', `${tracks.length || '—'} tracks`]
    .forEach((l, i) => g.fillText(ellipsis(g, l, 900), 68, 430 + i * 40));
  if (item.notes) { g.font = `italic 34px ${SERIF}`; g.fillText(ellipsis(g, item.notes, 880), 68, 900); }
  g.fillRect(68, 950, 888, 2);
  g.restore();
}
function drawTrayInside(g, w, h, item, c) {
  g.fillStyle = c.field; g.fillRect(0, 0, w, h);
  g.save(); g.globalAlpha = 0.16; g.strokeStyle = c.onField; g.lineWidth = 2;
  for (let r = 60; r < w; r += 46) { g.beginPath(); g.arc(w * 0.52, h / 2, r, 0, 7); g.stroke(); }
  g.globalAlpha = 0.5; g.fillStyle = c.onField; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.font = `italic 120px ${SERIF}`; g.fillText(ellipsis(g, item.title || '', w * 0.8), w - 110, h - 90);
  g.font = `500 22px ${MONO}`; g.fillText((item.artist || '').toUpperCase().slice(0, 40), w - 112, h - 54);
  g.restore();
}
function drawLabel(g, item, c, coverCanvas, discNo) {
  const R = 512;
  g.save(); g.filter = 'none'; g.globalAlpha = 1;
  g.fillStyle = c.p0; g.fillRect(0, 0, 1024, 1024);
  g.globalAlpha = 0.5; g.filter = 'blur(24px) saturate(1.3)';
  if (discNo === 2) { g.translate(1024, 0); g.scale(-1, 1); }
  g.drawImage(coverCanvas, -80, -80, 1184, 1184); g.restore();
  const lc = luminance(c.p0) < 0.55 ? '#f3eee2' : '#141210';
  g.save(); g.strokeStyle = lc; g.globalAlpha = 0.28; g.lineWidth = 1.5;
  for (let r = 190; r < 500; r += 14) { g.beginPath(); g.arc(R, R, r, 0, 7); g.stroke(); }
  g.restore();
  const arc = (text, radius, at, font, dir = 1) => {
    g.font = font; g.fillStyle = lc; g.textAlign = 'center'; g.textBaseline = 'middle';
    let a = at - (dir * g.measureText(text).width) / radius / 2;
    for (const ch of text) {
      const cw = g.measureText(ch).width; a += (dir * cw) / radius / 2;
      g.save(); g.translate(R + Math.cos(a) * radius, R + Math.sin(a) * radius); g.rotate(a + (dir * Math.PI) / 2); g.fillText(ch, 0, 0); g.restore();
      a += (dir * cw) / radius / 2;
    }
  };
  g.font = `italic 70px ${SERIF}`;
  arc(ellipsis(g, item.title || '', 900), 392, -Math.PI / 2, `italic 70px ${SERIF}`);
  arc((item.artist || '').toUpperCase().slice(0, 40), 400, Math.PI / 2, `500 26px ${MONO}`, -1);
  arc(`${item.catno || 'SPN'} · ${item.year || ''} · ${discNo ? 'DISC ' + discNo : 'STEREO'}`, 300, Math.PI / 2, `20px ${MONO}`, -1);
  g.fillStyle = 'rgba(214,220,226,0.92)'; g.beginPath(); g.arc(R, R, 172, 0, 7); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2; g.beginPath(); g.arc(R, R, 172, 0, 7); g.stroke(); g.beginPath(); g.arc(R, R, 128, 0, 7); g.stroke();
}
function drawData(c) {
  const g = c.getContext('2d'), S = c.width, n = 240;
  g.fillStyle = '#c9ced4'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < n; i++) {
    const band = Math.pow(Math.max(0, Math.cos((i / n) * Math.PI * 6)), 3);
    g.fillStyle = `hsla(${((i / n) * 1080) % 360}, 90%, ${62 + band * 10}%, ${0.15 + band * 0.75})`;
    g.beginPath(); g.moveTo(S / 2, S / 2); g.arc(S / 2, S / 2, S / 2, (i / n) * Math.PI * 2, ((i + 1.5) / n) * Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1;
  for (const r of [0.2, 0.33, 0.96]) { g.beginPath(); g.arc(S / 2, S / 2, (S / 2) * r, 0, 7); g.stroke(); }
  g.fillStyle = 'rgba(230,234,238,0.9)'; g.beginPath(); g.arc(S / 2, S / 2, (S / 2) * 0.3, 0, 7); g.fill();
}

export class JewelCase {
  constructor(renderer) {
    this.renderer = renderer;
    this.root = new THREE.Group(); this.rig = new THREE.Group(); this.body = new THREE.Group();
    this.root.add(this.rig); this.rig.add(this.body); this.root.visible = false;
    this.rigs = {}; this.loading = {}; this.type = null; this.loader = new GLTFLoader();
    this.open = false; this.ejected = false; this.spinning = false; this.trayFlipped = false; this.trayKind = 'clear';
    this.yaw = 0; this.pitch = 0; this.yawT = 0; this.pitchT = 0; this.vel = 0; this.dragging = false; this.t = 0;

    this.mClear = new THREE.MeshPhysicalMaterial({ color: 0xa9b1ba, transparent: true, opacity: 0.17, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 5, depthWrite: false });
    this.mTray = {
      clear: new THREE.MeshPhysicalMaterial({ color: 0xb4bcc4, transparent: true, opacity: 0.2, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 3.6, depthWrite: false }),
      black: new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.38, metalness: 0.08 }),
      white: new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.42, metalness: 0 }),
    };
    this.mEdge = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false });
    const data = makeCanvas(512); drawData(data);
    this.mData = new THREE.MeshPhysicalMaterial({ map: this.#tex(data), metalness: 1, roughness: 0.18, iridescence: 1, iridescenceIOR: 1.9, envMapIntensity: 1.6 });
  }

  #tex(canvas) {
    const t = new THREE.CanvasTexture(canvas);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return t;
  }

  /* ───────── model loading ───────── */
  get now() { return this.rigs[this.type]; }
  get pickables() { return this.now?.pick || []; }
  get activeDisc() { const r = this.now; return r ? r.discs[this.trayFlipped && r.discs[1] ? 1 : 0] : null; }
  get discMeshes() { return this.activeDisc?.meshes || []; }
  get hasFlipTray() { return !!this.now?.asm; }

  load(type) {
    if (!CASE_TYPES[type]) type = 'standard';
    return (this.loading[type] ||= this.#fetch(CASE_TYPES[type].file).then((g) => this.#prepare(type, g.scene)));
  }
  async #fetch(file) {
    if (!globalThis.SPINDLE_EMBED_MODELS) return this.loader.loadAsync('models/' + file);
    // static builds for hosts that can't serve .glb ship each model as a base64 module instead
    const { default: b64 } = await import(`../models/${file}.js`);
    return this.loader.parseAsync(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer, '');
  }

  #prepare(type, scene) {
    const node = scene.children[0], mm = node.userData.size_mm || [142, 125, 10];
    const sheetW = type === 'slim' ? 0 : Math.round((node.userData.print_mm.traycard.spine * 2 + node.userData.print_mm.traycard.back) * PX);
    const cv = { label: makeCanvas(1024) }, basic = (map) => new THREE.MeshBasicMaterial({ map, toneMapped: false });
    if (type === 'slim') cv.jcard = makeCanvas(Math.round(271.95 * PX), 120 * PX);
    else Object.assign(cv, { cover: makeCanvas(1024), inner: makeCanvas(1024), tray: makeCanvas(sheetW, Math.round(118.5 * PX)), trayIn: makeCanvas(sheetW, Math.round(118.5 * PX)) });
    if (type === 'fatbox') cv.label2 = makeCanvas(1024);
    const tx = Object.fromEntries(Object.entries(cv).map(([k, c]) => [k, this.#tex(c)]));
    const rig = { type, cv, tx, pick: [], trayMeshes: [], discs: [], spineFrac: type === 'slim' ? 0 : (node.userData.print_mm.traycard.spine * PX) / sheetW };

    scene.updateMatrixWorld(true);
    rig.lid = scene.getObjectByName('Lid');
    const inDisc = (o) => { for (let p = o; p; p = p.parent) if (/^Disc/.test(p.name)) return /^Disc2/.test(p.name) ? 'Disc2' : 'Disc'; return null; };
    scene.traverse((m) => {
      if (!m.isMesh) return;
      const name = m.material.name, disc = inDisc(m);
      if (name === 'Plastic_Clear') { m.material = this.mClear; m.renderOrder = 3; m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 38), this.mEdge)); }
      else if (name === 'Plastic_Tray') { rig.trayMeshes.push(m); m.renderOrder = 2; }
      else if (name === 'Paper_Booklet') m.material = basic(tx.cover);
      else if (name === 'Paper_BookletInside') m.material = basic(tx.inner);
      else if (name === 'Paper_TrayCard') m.material = basic(tx.tray);
      else if (name === 'Paper_TrayCardInside') m.material = basic(tx.trayIn);
      else if (name === 'Paper_JCard') m.material = basic(tx.jcard);
      else if (name === 'Disc_Label') m.material = new THREE.MeshStandardMaterial({ map: disc === 'Disc2' ? tx.label2 : tx.label, roughness: 0.45, metalness: 0, envMapIntensity: 0.45 });
      else if (name === 'Disc_Data') m.material = this.mData;
      if (!disc) rig.pick.push(m);
    });
    // the hub's teeth reach the booklet plane in these models; sit the booklet just under the lid instead
    const booklet = scene.getObjectByName('Booklet'); if (booklet) booklet.position.z += 0.0012;
    // each disc gets a pivot at its own centre so it can spin and lift
    const box = new THREE.Box3(), ctr = new THREE.Vector3();
    for (const n of ['Disc', 'Disc1', 'Disc2']) {
      const d = scene.getObjectByName(n); if (!d) continue;
      box.setFromObject(d).getCenter(ctr);
      const pivot = new THREE.Group(); pivot.position.copy(ctr); node.add(pivot); pivot.updateMatrixWorld(true); pivot.attach(d);
      const meshes = []; d.traverse((m) => m.isMesh && meshes.push(m));
      rig.discs.push({ pivot, meshes, dir: n === 'Disc2' ? -1 : 1, home: null, spin: 0, out: false });
    }
    // fatbox: the centre tray and both discs swing on the lid's hinge line
    if (type === 'fatbox') {
      rig.asm = new THREE.Group(); rig.asm.position.set(rig.lid.position.x, 0, 0.0128); node.add(rig.asm); rig.asm.updateMatrixWorld(true);
      for (const o of [scene.getObjectByName('Tray'), scene.getObjectByName('TrayBack'), ...rig.discs.map((d) => d.pivot)]) if (o) rig.asm.attach(o);
    }
    for (const d of rig.discs) d.home = d.pivot.position.clone();
    rig.holder = new THREE.Group(); rig.holder.scale.setScalar(100); // metres → the scene's centimetre scale
    scene.position.z = -mm[2] / 2000; rig.holder.add(scene);
    this.rigs[type] = rig;
    this.#applyTray(rig);
    return rig;
  }

  /** Switch model. Resolves once the model is in place. */
  async setType(type) {
    if (!CASE_TYPES[type]) type = 'standard';
    const rig = await this.load(type);
    if (this.type === type) return rig;
    if (this.now) { this.hardReset(); this.body.remove(this.now.holder); }
    const swapped = !!this.type;
    this.type = type; this.body.add(rig.holder); this.hardReset();
    if (swapped) { this.yawT = -0.38; this.pitchT = 0.1; this.vel = 0; } // face front again after a change of case
    return rig;
  }

  setTray(kind) { this.trayKind = TRAYS[kind] ? kind : 'clear'; for (const r of Object.values(this.rigs)) this.#applyTray(r); }
  #applyTray(rig) { for (const m of rig.trayMeshes) m.material = this.mTray[this.trayKind]; }

  /** Paint an image straight onto the front cover (used for the tile → case hand-off). */
  previewCover(img) {
    const r = this.now; if (!r || !img) return;
    if (r.type === 'slim') this.#slimFront(r.cv.jcard.getContext('2d'), img, '#121110'), (r.tx.jcard.needsUpdate = true);
    else { fill(r.cv.cover.getContext('2d'), img, 0, 0, 1024, 1024); r.tx.cover.needsUpdate = true; }
  }
  #slimFront(g, img, ink) { // front panel is 135 mm wide; the 120 mm square sits against the opening edge
    const H = 120 * PX, x0 = (10.5 + 5.95) * PX, w = 135 * PX;
    g.fillStyle = ink; g.fillRect(x0 - 1, 0, w - H + 2, H);
    fill(g, img, x0 + w - H, 0, H, H);
  }

  /* ───────── printed surfaces ───────── */
  setItem(item, coverCanvas, palette, arts = {}) {
    const r = this.now; if (!r) return;
    this.item = item;
    const sorted = [...palette].sort((a, b) => luminance(a) - luminance(b));
    const c = {
      p0: palette[0], ink: luminance(sorted[0]) < 0.22 ? sorted[0] : '#121110',
      accent: palette.slice(0, 3).find((k) => luminance(k) > 0.18 && luminance(k) < 0.8) || '#ff4d2e',
    };
    c.field = c.accent; c.onField = luminance(c.field) > 0.5 ? '#141210' : '#f3eee2';
    let g;
    if (r.type === 'slim') {
      const cvs = r.cv.jcard, W = cvs.width, H = cvs.height; g = cvs.getContext('2d');
      if (arts.jcard) fill(g, arts.jcard, 0, 0, W, H);
      else {
        const flap = 10.5 * PX, spine = 5.95 * PX, front = 135 * PX, inside = W - flap - spine - front;
        g.fillStyle = c.ink; g.fillRect(0, 0, flap + 1, H);
        g.save(); g.translate(flap / 2, H / 2); g.rotate(Math.PI / 2); g.fillStyle = PAPER; g.globalAlpha = 0.7; g.font = `500 22px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(`${item.catno || ''}   ${item.label || ''}`.trim().slice(0, 60), 0, 0); g.restore();
        drawSpine(g, flap, 0, spine, H, item, c);
        this.#slimFront(g, coverCanvas, c.ink);
        if (arts.inner) fill(g, arts.inner, W - inside, 0, inside, H); else drawLiner(g, W - inside, 0, inside, H, item, c);
      }
      r.tx.jcard.needsUpdate = true;
    } else {
      fill(r.cv.cover.getContext('2d'), coverCanvas, 0, 0, 1024, 1024);
      g = r.cv.inner.getContext('2d');
      if (arts.inner) fill(g, arts.inner, 0, 0, 1024, 1024); else drawLiner(g, 0, 0, 1024, 1024, item, c);
      const W = r.cv.tray.width, H = r.cv.tray.height, sp = r.spineFrac * W; g = r.cv.tray.getContext('2d');
      const a = arts.tray && (arts.tray.naturalWidth || arts.tray.width) / (arts.tray.naturalHeight || arts.tray.height);
      if (arts.tray && Math.abs(a - W / H) <= Math.abs(a - (W - 2 * sp) / H)) fill(g, arts.tray, 0, 0, W, H); // a scan of the whole sheet, spines included
      else {
        if (arts.tray) fill(g, arts.tray, sp, 0, W - 2 * sp, H); else drawBack(g, sp, 0, W - 2 * sp, H, item, c);
        drawSpine(g, 0, 0, sp, H, item, c); drawSpine(g, W - sp, 0, sp, H, item, c);
      }
      g = r.cv.trayIn.getContext('2d');
      if (arts.trayInside) fill(g, arts.trayInside, 0, 0, W, H); else drawTrayInside(g, W, H, item, c);
      for (const k of ['cover', 'inner', 'tray', 'trayIn']) r.tx[k].needsUpdate = true;
    }
    g = r.cv.label.getContext('2d');
    if (arts.disc) fill(g, arts.disc, 0, 0, 1024, 1024); else drawLabel(g, item, c, coverCanvas, r.type === 'fatbox' ? 1 : 0);
    r.tx.label.needsUpdate = true;
    if (r.cv.label2) {
      g = r.cv.label2.getContext('2d');
      if (arts.disc2) fill(g, arts.disc2, 0, 0, 1024, 1024); else drawLabel(g, item, c, coverCanvas, 2);
      r.tx.label2.needsUpdate = true;
    }
  }

  /* ───────── interactions ───────── */
  #pose() { // resting orientation for the current state
    return this.trayFlipped ? [0.42, 0.14] : this.open ? [0.12, 0.16] : [-0.38, 0.1];
  }
  #lidAngle() { return !this.open ? 0 : this.trayFlipped ? -2.78 : -CASE_TYPES[this.type].open; }

  setOpen(open) {
    const r = this.now; if (!r || open === this.open) return;
    let wait = 0;
    if (!open) {
      if (this.ejected) { this.eject(false, true); wait = 0.45; }
      if (this.trayFlipped) { this.trayFlipped = false; gsap.to(r.asm.rotation, { y: 0, duration: 0.6, delay: wait, ease: 'power2.inOut' }); wait += 0.45; }
    }
    this.open = open;
    gsap.killTweensOf(r.lid.rotation); gsap.killTweensOf(this.body.position); gsap.killTweensOf(this.body.scale);
    gsap.to(r.lid.rotation, { y: this.#lidAngle(), duration: open ? 1.15 : 0.8, delay: wait, ease: open ? 'back.out(1.15)' : 'bounce.out' });
    gsap.to(this.body.position, { x: open ? 3.05 : 0, duration: 1, delay: wait * 0.5, ease: 'power3.inOut' });
    gsap.to(this.body.scale, { x: open ? 0.58 : 1, y: open ? 0.58 : 1, z: open ? 0.58 : 1, duration: 1, delay: wait * 0.5, ease: 'power3.inOut' });
    const [y, p] = this.#pose(); gsap.to(this, { yawT: y, pitchT: p, duration: 1, ease: 'power2.inOut' });
  }
  toggle() { this.setOpen(!this.open); }

  /** Fatbox only: swing the centre tray over to show the second disc. */
  flipTray(on = !this.trayFlipped) {
    const r = this.now; if (!r?.asm || on === this.trayFlipped) return;
    let wait = 0;
    if (this.ejected) { this.eject(false, true); wait = 0.4; }
    if (on && !this.open) { this.setOpen(true); wait = 0.7; }
    this.spinning = false; this.trayFlipped = on;
    gsap.killTweensOf(r.asm.rotation);
    gsap.to(r.asm.rotation, { y: on ? -2.42 : 0, duration: 1, delay: wait, ease: 'power3.inOut' });
    gsap.to(r.lid.rotation, { y: this.#lidAngle(), duration: 0.8, delay: on ? wait * 0.6 : wait + 0.3, ease: 'power2.inOut' });
    const [y, p] = this.#pose(); gsap.to(this, { yawT: y, pitchT: p, duration: 1, delay: wait, ease: 'power2.inOut' });
  }

  eject(on = !this.ejected, quick = false) {
    const d = this.activeDisc; if (!d || on === this.ejected) return;
    let wait = 0;
    if (on && !this.open) { this.setOpen(true); wait = 0.7; }
    this.ejected = on; d.out = on;
    gsap.killTweensOf(d.pivot.position); gsap.killTweensOf(d.pivot.rotation);
    if (on) {
      this.spinning = false;
      gsap.to(d.pivot.position, { z: d.home.z + d.dir * 0.05, y: d.home.y + 0.006, x: d.home.x + 0.004 * d.dir, duration: 1.1, delay: wait, ease: 'power3.out' });
    } else {
      gsap.to(d.pivot.rotation, { y: Math.round(d.pivot.rotation.y / (Math.PI * 2)) * Math.PI * 2, x: 0, duration: quick ? 0.4 : 0.7, ease: 'power2.inOut' });
      gsap.to(d.pivot.position, { x: d.home.x, y: d.home.y, z: d.home.z, duration: quick ? 0.45 : 0.9, ease: 'power3.inOut' });
    }
  }

  spin(on = !this.spinning) { if (on && this.ejected) this.eject(false); this.spinning = on; }
  flip() { gsap.to(this, { yawT: this.yawT + Math.PI, duration: 1.1, ease: 'power3.inOut' }); }

  /** Everything back in place with the lid shut, no animation. */
  hardReset() {
    const r = this.now;
    this.open = this.ejected = this.spinning = this.trayFlipped = false;
    gsap.killTweensOf([this.body.position, this.body.scale, this]);
    this.body.position.x = 0; this.body.scale.setScalar(1);
    if (!r) return;
    gsap.killTweensOf(r.lid.rotation); r.lid.rotation.y = 0;
    if (r.asm) { gsap.killTweensOf(r.asm.rotation); r.asm.rotation.y = 0; }
    for (const d of r.discs) { gsap.killTweensOf(d.pivot.position); gsap.killTweensOf(d.pivot.rotation); d.pivot.position.copy(d.home); d.pivot.rotation.set(0, 0, 0); d.spin = 0; d.out = false; }
  }

  drag(dx, dy) {
    this.dragging = true; gsap.killTweensOf(this);
    this.yawT += dx * 0.009; this.pitchT = Math.max(-1.1, Math.min(1.1, this.pitchT + dy * 0.007)); this.vel = dx * 0.009;
  }
  release() { this.dragging = false; }

  update(dt) {
    this.t += dt;
    if (!this.dragging && Math.abs(this.vel) > 0.0004) { this.yawT += this.vel; this.vel *= Math.pow(0.94, dt * 60); }
    const k = 1 - Math.pow(0.0015, dt);
    this.yaw += (this.yawT - this.yaw) * k; this.pitch += (this.pitchT - this.pitch) * k;
    this.rig.rotation.set(this.pitch + Math.sin(this.t * 0.9) * 0.015, this.yaw + Math.sin(this.t * 0.6) * 0.02, 0);
    this.rig.position.y = Math.sin(this.t * 1.1) * 0.12;
    const r = this.now, act = this.activeDisc; if (!r) return;
    for (const d of r.discs) {
      d.spin += ((this.spinning && d === act ? 16 : 0) - d.spin) * (1 - Math.pow(0.12, dt));
      if (d.spin > 0.01) d.pivot.rotation.z -= d.spin * dt * d.dir;
      if (d.out) { d.pivot.rotation.y += dt * 0.85; d.pivot.rotation.x = Math.sin(this.t * 0.8) * 0.12; }
    }
  }
}
