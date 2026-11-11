// covers.js — cover loading, "house sleeve" generative artwork, palette extraction.
// Any release without real artwork gets a deterministic, resolution-independent
// house sleeve drawn from its metadata, so the shelf never shows a grey box.

export const MIN_COVER = 600;

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// [paper, ink, a, b, c]
const PALETTES = [
  ['#efe6d2', '#16130f', '#e8472b', '#1f4e79', '#f2b632'],
  ['#101418', '#f1ede4', '#ff5a36', '#3ad0c1', '#8a5cf6'],
  ['#f4d9c6', '#2a1b2e', '#d7263d', '#02182b', '#f49d37'],
  ['#0d2b2a', '#f6f0df', '#f25f4c', '#e5c15c', '#7fb7a4'],
  ['#e9e4f0', '#1a1423', '#3d2c8d', '#c84b8b', '#f7b267'],
  ['#1b1b1b', '#e8e2d5', '#c9a227', '#7d1d1d', '#4b6858'],
  ['#dfe9e4', '#10231c', '#1f7a5c', '#f06543', '#22333b'],
  ['#f7efe1', '#231f20', '#2456a6', '#ee4035', '#7bc043'],
  ['#231942', '#f5ebe0', '#e07a5f', '#81b29a', '#f2cc8f'],
  ['#fbe9d0', '#3a1c14', '#b5412a', '#e89f3c', '#465c3c'],
  ['#0b132b', '#eef4ed', '#5bc0be', '#ff9f1c', '#e71d36'],
  ['#d8d2c4', '#1c1c1c', '#55524b', '#b3261e', '#8c8472'],
  ['#fce4ec', '#1d1128', '#ff4f79', '#3b28cc', '#ffd166'],
  ['#162521', '#eae6da', '#4f7cac', '#c0e0de', '#d1603d'],
];

export function sleeveSpec(item) {
  const h = hashStr(`${item.artist}|${item.title}|${item.year || ''}`);
  return { seed: h, palette: PALETTES[h % PALETTES.length], style: (h >>> 8) % 8 };
}

let grain;
function grainTile() {
  if (grain) return grain;
  grain = document.createElement('canvas'); grain.width = grain.height = 256;
  const g = grain.getContext('2d'), d = g.createImageData(256, 256), r = rng(7);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = 128 + (r() - 0.5) * 120;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  return grain;
}

const F_SERIF = '"Instrument Serif", "Iowan Old Style", Georgia, serif';
const F_MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace';
const F_TALL = 'Anton, "Arial Narrow", Impact, sans-serif';

function fitText(ctx, text, maxW, size, font, min = 0.35) {
  let s = size;
  ctx.font = font(s);
  const w = ctx.measureText(text).width;
  if (w > maxW) { s = Math.max(size * min, (s * maxW) / w); ctx.font = font(s); }
  return s;
}
function wrapLines(ctx, text, maxW) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Draw a house sleeve at any pixel size S. Everything is expressed in units of S. */
export function drawSleeve(ctx, S, item) {
  const { seed, palette, style } = sleeveSpec(item);
  const [paper, ink, a, b, c] = palette;
  const r = rng(seed);
  const u = S / 100;
  const artist = (item.artist || '').toUpperCase(), title = item.title || '';
  ctx.save();
  ctx.fillStyle = paper; ctx.fillRect(0, 0, S, S);
  ctx.lineCap = 'round';

  const label = (x, y, color = ink, align = 'left') => {
    ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.font = `500 ${2.3 * u}px ${F_MONO}`;
    ctx.fillText(artist.slice(0, 34), x, y);
    ctx.globalAlpha = 0.65;
    ctx.fillText(`${item.catno || 'SPN-' + (seed % 9000 + 1000)}${item.year ? '  ·  ' + item.year : ''}`, x, y + 3.4 * u);
    ctx.globalAlpha = 1;
  };
  const serifTitle = (x, y, maxW, size, color = ink, align = 'left', italic = true) => {
    ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    const font = (s) => `${italic ? 'italic ' : ''}${s}px ${F_SERIF}`;
    ctx.font = font(size * u);
    let lines = wrapLines(ctx, title, maxW);
    let s = size * u;
    if (lines.length > 3) { s *= 0.7; ctx.font = font(s); lines = wrapLines(ctx, title, maxW).slice(0, 4); }
    lines.forEach((l, i) => { fitText(ctx, l, maxW, s, font, 0.5); ctx.fillText(l, x, y + i * s * 1.02); });
    return lines.length * s * 1.02;
  };

  switch (style) {
    case 0: { // eclipse
      const cx = (30 + r() * 40) * u, cy = (34 + r() * 20) * u, R = (22 + r() * 12) * u;
      const g = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
      g.addColorStop(0, c); g.addColorStop(1, a);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
      ctx.fillStyle = b; ctx.beginPath(); ctx.arc(cx + R * (0.5 + r() * 0.4), cy + R * 0.35, R * 0.82, 0, 7); ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 0.25 * u;
      for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(cx, cy, R + (3 + i * 2.6) * u, 0, 7); ctx.globalAlpha = 0.5 - i * 0.05; ctx.stroke(); }
      ctx.globalAlpha = 1;
      serifTitle(7 * u, 80 * u, 86 * u, 11);
      label(7 * u, 9 * u);
      break;
    }
    case 1: { // horizon bands
      ctx.fillStyle = ink; ctx.fillRect(0, 0, S, S);
      const n = 14 + Math.floor(r() * 10), cols = [a, b, c, paper];
      let y = 30 * u;
      for (let i = 0; i < n; i++) {
        const hgt = (0.6 + (i / n) * 4.2) * u;
        ctx.fillStyle = cols[Math.floor(r() * cols.length)];
        ctx.globalAlpha = 0.35 + (i / n) * 0.65;
        ctx.fillRect(0, y, S, hgt); y += hgt + (0.5 + r() * 1.4) * u;
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc((25 + r() * 50) * u, 30 * u, (9 + r() * 6) * u, Math.PI, 0); ctx.fill();
      serifTitle(7 * u, 16 * u, 86 * u, 9.5, paper);
      label(7 * u, 92 * u, paper);
      break;
    }
    case 2: { // bauhaus blocks
      const cell = S / 4, shapes = [a, b, c, ink];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const x = i * cell, y = j * cell, k = Math.floor(r() * 5);
        ctx.fillStyle = shapes[Math.floor(r() * 4)];
        ctx.beginPath();
        if (k === 0) ctx.arc(x, y, cell, 0, Math.PI / 2);
        else if (k === 1) ctx.arc(x + cell, y + cell, cell, Math.PI, Math.PI * 1.5);
        else if (k === 2) ctx.arc(x + cell / 2, y + cell / 2, cell * 0.42, 0, 7);
        else if (k === 3) { ctx.moveTo(x, y); ctx.lineTo(x + cell, y); ctx.lineTo(x, y + cell); }
        else ctx.rect(x + cell * 0.12, y + cell * 0.12, cell * 0.76, cell * 0.76);
        if (k < 2) ctx.lineTo(k ? x + cell : x, k ? y + cell : y);
        ctx.fill();
      }
      ctx.fillStyle = paper; ctx.fillRect(0, 75 * u, S, 25 * u);
      ctx.fillStyle = ink; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      fitText(ctx, title.toUpperCase(), 88 * u, 9 * u, (s) => `${s}px ${F_TALL}`);
      ctx.fillText(title.toUpperCase(), 6 * u, 87 * u);
      label(6 * u, 92 * u);
      break;
    }
    case 3: { // contour lines
      ctx.fillStyle = b; ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = paper; ctx.lineWidth = 0.35 * u;
      const ph = r() * 6, f1 = 0.04 + r() * 0.05, f2 = 0.09 + r() * 0.08;
      for (let i = 0; i < 46; i++) {
        ctx.beginPath(); ctx.globalAlpha = 0.25 + 0.75 * Math.abs(Math.sin(i * 0.21 + ph));
        for (let x = -2; x <= 102; x += 2) {
          const env = Math.exp(-Math.pow((x - 50) / 26, 2));
          const y = 14 + i * 1.7 + env * (Math.sin(x * f1 * 6 + ph + i * 0.16) * 6 + Math.sin(x * f2 * 5 + i * 0.4) * 3) * (0.4 + i / 40);
          x === -2 ? ctx.moveTo(x * u, y * u) : ctx.lineTo(x * u, y * u);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = a; ctx.beginPath(); ctx.arc(84 * u, 16 * u, 6 * u, 0, 7); ctx.fill();
      label(7 * u, 9 * u, paper);
      ctx.fillStyle = paper; ctx.textAlign = 'right';
      fitText(ctx, title, 86 * u, 8 * u, (s) => `italic ${s}px ${F_SERIF}`);
      ctx.fillText(title, 93 * u, 93 * u);
      break;
    }
    case 4: { // type poster
      ctx.fillStyle = a; ctx.fillRect(0, 0, S, S);
      ctx.fillStyle = ink; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const words = title.toUpperCase().split(/\s+/).slice(0, 5);
      let y = 8 * u; const lh = Math.min(30, 84 / words.length);
      words.forEach((w, i) => {
        ctx.font = `${lh * u}px ${F_TALL}`;
        const wd = ctx.measureText(w).width, sx = Math.min(1.9, (88 * u) / wd);
        ctx.save(); ctx.translate(6 * u, y + lh * u * 0.9); ctx.scale(sx, 1);
        ctx.fillStyle = i % 2 ? paper : ink; ctx.fillText(w, 0, 0); ctx.restore();
        y += lh * u * 0.98;
      });
      ctx.fillStyle = ink; ctx.fillRect(6 * u, 92.2 * u, 88 * u, 0.4 * u);
      ctx.font = `500 ${2.3 * u}px ${F_MONO}`; ctx.fillStyle = ink;
      ctx.fillText(artist.slice(0, 40), 6 * u, 96.5 * u);
      ctx.textAlign = 'right'; ctx.fillText(String(item.year || ''), 94 * u, 96.5 * u);
      break;
    }
    case 5: { // dot lattice
      ctx.fillStyle = ink; ctx.fillRect(0, 0, S, S);
      const n = 22, cx = (20 + r() * 60), cy = (20 + r() * 45), cols = [a, c, paper];
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = 6 + (i * 88) / (n - 1), y = 6 + (j * 88) / (n - 1);
        const d = Math.hypot(x - cx, y - cy), s = Math.max(0.12, 1.75 * Math.pow(Math.cos(d * 0.085 + r() * 0.2), 2));
        ctx.fillStyle = cols[Math.floor(d / 17) % 3];
        ctx.beginPath(); ctx.arc(x * u, y * u, s * u, 0, 7); ctx.fill();
      }
      ctx.fillStyle = ink; ctx.fillRect(0, 70 * u, 64 * u, 30 * u);
      serifTitle(7 * u, 81 * u, 54 * u, 8, paper);
      label(7 * u, 94.5 * u, paper);
      break;
    }
    case 6: { // torn stripes
      const w = S / 9;
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = [a, paper, b, paper, c, ink][Math.floor(r() * 6)];
        const top = r() * 30 * u;
        ctx.fillRect(i * w, top, w + 1, S - top - r() * 24 * u);
      }
      ctx.save(); ctx.translate(50 * u, 50 * u); ctx.rotate(-Math.PI / 2 * (r() > 0.5 ? 1 : 0));
      ctx.fillStyle = ink; ctx.fillRect(-46 * u, -9 * u, 92 * u, 18 * u);
      ctx.fillStyle = paper; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      fitText(ctx, title, 84 * u, 10 * u, (s) => `italic ${s}px ${F_SERIF}`);
      ctx.fillText(title, 0, -1.6 * u);
      ctx.font = `500 ${2.1 * u}px ${F_MONO}`; ctx.fillText(artist.slice(0, 44), 0, 5.6 * u);
      ctx.restore();
      break;
    }
    default: { // orbit
      ctx.fillStyle = paper; ctx.fillRect(0, 0, S, S);
      ctx.fillStyle = b; ctx.fillRect(0, 0, S, 62 * u);
      const cx = 50 * u, cy = 62 * u;
      for (let i = 9; i > 0; i--) {
        ctx.fillStyle = i % 2 ? a : i % 3 ? c : paper;
        ctx.beginPath(); ctx.ellipse(cx, cy, i * 5 * u, i * (1.6 + r() * 0.5) * u, 0, 0, 7); ctx.fill();
      }
      ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(cx + (r() - 0.5) * 50 * u, (16 + r() * 22) * u, (2 + r() * 3) * u, 0, 7); ctx.fill();
      serifTitle(50 * u, 84 * u, 86 * u, 9, ink, 'center');
      ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.font = `500 ${2.3 * u}px ${F_MONO}`;
      ctx.fillText(artist.slice(0, 40), 50 * u, 8.5 * u);
    }
  }
  // paper grain + soft edge wear
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.22;
  ctx.fillStyle = ctx.createPattern(grainTile(), 'repeat'); ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  const v = ctx.createRadialGradient(S / 2, S / 2, S * 0.45, S / 2, S / 2, S * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, S, S);
  ctx.restore();
}

export function makeCanvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

/* ───────── image loading ───────── */
const imgCache = new Map(); // src -> Promise<HTMLImageElement>
export function loadImage(src) {
  if (!imgCache.has(src)) {
    imgCache.set(src, new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = 'anonymous'; im.decoding = 'async';
      im.onload = () => res(im); im.onerror = () => { imgCache.delete(src); rej(new Error('image failed')); };
      im.src = src;
    }));
    if (imgCache.size > 60) imgCache.delete(imgCache.keys().next().value);
  }
  return imgCache.get(src);
}

let resolveSrc = async (item) => item.cover;
let resolveArt = async (item, slot) => item.art?.[slot]?.url || null;
export function setCoverResolver(fn, artFn) { resolveSrc = fn; if (artFn) resolveArt = artFn; }
export const artSrc = (item, slot) => (slot === 'cover' ? resolveSrc(item) : resolveArt(item, slot));

/** Load every extra scan a release has (inside booklet, tray card, disc…). */
export async function loadArts(item) {
  const out = {};
  await Promise.all(Object.keys(item.art || {}).map(async (slot) => {
    try { const src = await resolveArt(item, slot); if (src) out[slot] = await loadImage(src); } catch { /* fall back to generated print */ }
  }));
  return out;
}

/** Square canvas of the cover at `size` px (centre-cropped). Falls back to the house sleeve. */
export async function coverCanvas(item, size) {
  const c = makeCanvas(size), ctx = c.getContext('2d');
  let real = false, nw = 0, nh = 0;
  try {
    const src = await resolveSrc(item);
    if (src) {
      const im = await loadImage(src);
      nw = im.naturalWidth; nh = im.naturalHeight;
      const m = Math.min(nw, nh);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(im, (nw - m) / 2, (nh - m) / 2, m, m, 0, 0, size, size);
      real = true;
    }
  } catch { /* fall through to sleeve */ }
  if (!real) drawSleeve(ctx, size, item);
  return { canvas: c, real, w: nw, h: nh };
}

/* ───────── palette ───────── */
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
export function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
  }
  return [h, s, l];
}
export const luminance = (h) => { const [r, g, b] = hexToRgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };

/** Five representative colours, most characterful first. */
export function extractPalette(canvas) {
  const n = 28, t = makeCanvas(n), g = t.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, n, n);
  let data;
  try { data = g.getImageData(0, 0, n, n).data; } catch { return null; }
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const k = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5);
    let e = buckets.get(k); if (!e) buckets.set(k, (e = [0, 0, 0, 0]));
    e[0] += data[i]; e[1] += data[i + 1]; e[2] += data[i + 2]; e[3]++;
  }
  const cols = [...buckets.values()].map((e) => {
    const rgb = [e[0] / e[3], e[1] / e[3], e[2] / e[3]], [, s, l] = rgbToHsl(...rgb);
    return { rgb, score: e[3] * (0.35 + s * 1.6) * (l > 0.08 && l < 0.94 ? 1 : 0.4) };
  }).sort((x, y) => y.score - x.score);
  const out = [];
  for (const c of cols) {
    if (out.every((o) => Math.hypot(o[0] - c.rgb[0], o[1] - c.rgb[1], o[2] - c.rgb[2]) > 58)) out.push(c.rgb);
    if (out.length === 5) break;
  }
  while (out.length < 5) out.push(out[out.length - 1] || [40, 40, 40]);
  return out.map((c) => hex(...c));
}

export function paletteOf(item) {
  if (item.palette?.length) return item.palette;
  if (!item.cover) { const [p, i, a, b, c] = sleeveSpec(item).palette; return [a, b, c, p, i]; }
  return null;
}
export function hueOf(item) {
  const p = paletteOf(item); if (!p) return 2;
  const [h, s, l] = rgbToHsl(...hexToRgb(p[0]));
  return s < 0.12 ? 1 + l : h; // greys sort after the rainbow, dark → light
}

/** A small <canvas> thumbnail for DOM lists; fills in asynchronously. */
export function thumbEl(item, px = 56, slot = 'cover') {
  const d = Math.min(2, window.devicePixelRatio || 1), c = makeCanvas(Math.round(px * d));
  c.className = 'thumb'; c.style.width = c.style.height = px + 'px';
  if (slot === 'cover') coverCanvas(item, c.width).then(({ canvas }) => c.getContext('2d').drawImage(canvas, 0, 0));
  else resolveArt(item, slot).then((src) => src && loadImage(src)).then((im) => {
    if (!im) return; const s = Math.max(c.width / im.naturalWidth, c.height / im.naturalHeight), w = im.naturalWidth * s, h = im.naturalHeight * s;
    c.getContext('2d').drawImage(im, (c.width - w) / 2, (c.height - h) / 2, w, h);
  }).catch(() => {});
  return c;
}
