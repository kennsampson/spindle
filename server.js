/* Spindle — Express server
 * - JSON-file database (data/db.json), atomic writes, no native deps
 * - Discogs proxy: collection import, wantlist import, search, release details, artist discographies
 * - Cover cache: every cover is downloaded once and served same-origin (WebGL needs that)
 * - Cover uploads with a minimum-resolution gate
 */
const express = require('express');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 4173;
const ROOT = __dirname;
const DATA = process.env.SPINDLE_DATA || path.join(ROOT, 'data');
const COVERS = path.join(DATA, 'covers');
const DB_FILE = path.join(DATA, 'db.json');
const MIN_COVER = 600; // px, shortest side. Below this an upload is refused unless forced.
const UA = 'Spindle/1.0 (+https://github.com/; personal collection viewer)';

fs.mkdirSync(COVERS, { recursive: true });

/* ───────────── database ───────────── */
let db = { items: [], goals: [], settings: { username: '', token: '' } };
try {
  db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
} catch { /* first run */ }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const tmp = DB_FILE + '.tmp';
    try {
      await fsp.writeFile(tmp, JSON.stringify(db));
      await fsp.rename(tmp, DB_FILE);
    } catch (e) { console.error('db save failed', e); }
  }, 120);
}
const uid = () => crypto.randomBytes(6).toString('hex');
const findItem = (id) => db.items.find((i) => i.id === id);

/** Shape sent to the browser: hides file paths and remote URLs behind /api/cover. */
function pub(item) {
  const { coverFile, coverRemote, art, ...rest } = item;
  rest.cover = coverFile || coverRemote ? `api/cover/${item.id}?v=${item.coverV || 0}` : null;
  rest.art = Object.fromEntries(Object.entries(art || {}).map(([slot, a]) => [slot, { url: `api/art/${item.id}/${slot}?v=${a.v}`, w: a.w, h: a.h }]));
  return rest;
}
// Extra scans beyond the front cover: inside booklet, tray card (outside / inside), discs, CD-5 J-card.
const ART_SLOTS = ['inner', 'tray', 'trayInside', 'disc', 'disc2', 'jcard'];
const pubState = () => ({
  items: db.items.map(pub),
  goals: db.goals,
  settings: { username: db.settings.username || '', hasToken: !!db.settings.token },
});

/* ───────────── discogs client ───────────── */
let lastCall = 0;
async function discogs(pathname, params = {}) {
  // Stay under 60 req/min (authenticated) — one call per ~1.05 s, serialised.
  const wait = Math.max(0, lastCall + 1050 - Date.now());
  lastCall = Date.now() + wait;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  const url = new URL('https://api.discogs.com' + pathname);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, v);
  const headers = { 'User-Agent': UA, Accept: 'application/vnd.discogs.v2.discogs+json' };
  if (db.settings.token) headers.Authorization = `Discogs token=${db.settings.token}`;
  let res;
  try { res = await fetch(url, { headers }); } catch { throw new Error('Could not reach Discogs — check the connection and try again.'); }
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 5000));
    return discogs(pathname, params);
  }
  if (!res.ok) {
    let msg = `Discogs answered ${res.status}`;
    try { msg = (await res.json()).message || msg; } catch {}
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

const cleanName = (n = '') => n.replace(/\s\(\d+\)$/, '').replace(/\*$/, '');
const artistsOf = (arr = []) => arr.map((a) => cleanName(a.anv || a.name) + (a.join && a.join !== ',' ? ` ${a.join} ` : a.join === ',' ? ', ' : '')).join('').trim().replace(/[,&]\s*$/, '') || 'Unknown Artist';
const formatOf = (arr = []) => arr.map((f) => [f.qty > 1 ? `${f.qty}×${f.name}` : f.name, ...(f.descriptions || [])].join(', ')).join(' + ');

function fromBasic(b, extra = {}) {
  return {
    id: uid(), discogsId: b.id, masterId: b.master_id || null, status: 'have',
    artist: artistsOf(b.artists), artistId: b.artists?.[0]?.id || null,
    title: b.title || 'Untitled', year: b.year || null,
    label: cleanName(b.labels?.[0]?.name || ''), catno: b.labels?.[0]?.catno || '',
    format: formatOf(b.formats), country: '',
    genres: b.genres || [], styles: b.styles || [],
    coverRemote: b.cover_image && !/spacer\.gif/.test(b.cover_image) ? b.cover_image : null,
    coverSource: 'discogs', coverV: 0, tracks: null, rating: 0, notes: '', plays: 0, lastPlayed: null,
    added: new Date().toISOString(), palette: null, ...extra,
  };
}
function fromSearch(r) {
  const [artist, ...rest] = (r.title || '').split(' - ');
  return {
    discogsId: r.id, masterId: r.master_id || null,
    artist: cleanName(rest.length ? artist : 'Unknown Artist'), title: rest.length ? rest.join(' - ') : r.title,
    year: r.year ? parseInt(r.year, 10) || null : null, label: r.label?.[0] || '', catno: r.catno || '',
    format: (r.format || []).join(', '), country: r.country || '', genres: r.genre || [], styles: r.style || [],
    coverRemote: r.cover_image && !/spacer\.gif/.test(r.cover_image) ? r.cover_image : null, thumb: r.thumb || null,
  };
}
function applyRelease(item, rel) {
  item.tracks = (rel.tracklist || []).filter((t) => t.type_ !== 'heading').map((t) => ({ pos: t.position || '', title: t.title, dur: t.duration || '' }));
  item.country = rel.country || item.country || '';
  item.year = item.year || rel.year || null;
  item.genres = rel.genres?.length ? rel.genres : item.genres;
  item.styles = rel.styles?.length ? rel.styles : item.styles;
  item.artistId = item.artistId || rel.artists?.[0]?.id || null;
  item.masterId = item.masterId || rel.master_id || null;
  if (!item.label && rel.labels?.[0]) { item.label = cleanName(rel.labels[0].name); item.catno = rel.labels[0].catno || ''; }
  item.released = rel.released_formatted || rel.released || '';
  item.community = rel.community ? { have: rel.community.have, want: rel.community.want, rating: rel.community.rating?.average || 0 } : null;
  // Upgrade artwork to the largest primary image Discogs has, unless the user uploaded their own.
  const imgs = (rel.images || []).slice().sort((a, b) => (a.type === 'primary' ? -1 : 0) - (b.type === 'primary' ? -1 : 0));
  const best = imgs[0];
  if (best && item.coverSource !== 'upload' && best.uri && best.uri !== item.coverRemote) {
    item.coverRemote = best.uri; item.coverFile = null; item.coverV = (item.coverV || 0) + 1;
  }
}

/* ───────────── image helpers ───────────── */
function imageSize(buf) {
  try {
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), ext: 'png' };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let o = 2;
      while (o < buf.length - 9) {
        if (buf[o] !== 0xff) { o++; continue; }
        const m = buf[o + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(o + 7), h: buf.readUInt16BE(o + 5), ext: 'jpg' };
        o += 2 + buf.readUInt16BE(o + 2);
      }
      return { w: 0, h: 0, ext: 'jpg' };
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const t = buf.toString('ascii', 12, 16);
      if (t === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3), ext: 'webp' };
      if (t === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff, ext: 'webp' };
      if (t === 'VP8L') { const b = buf.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1, ext: 'webp' }; }
    }
  } catch {}
  return null;
}
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function ensureCover(item) {
  if (item.coverFile && fs.existsSync(path.join(COVERS, item.coverFile))) return item.coverFile;
  if (!item.coverRemote) return null;
  const res = await fetch(item.coverRemote, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error('cover fetch ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  const info = imageSize(buf) || { ext: 'jpg', w: 0, h: 0 };
  const name = `${item.id}-${item.coverV || 0}.${info.ext}`;
  await fsp.writeFile(path.join(COVERS, name), buf);
  item.coverFile = name; item.coverW = info.w; item.coverH = info.h;
  save();
  return name;
}

/* ───────────── import job ───────────── */
const job = { running: false, phase: 'idle', done: 0, total: 0, added: 0, updated: 0, error: null };

async function runImport({ username, wants }) {
  Object.assign(job, { running: true, phase: 'collection', done: 0, total: 0, added: 0, updated: 0, error: null });
  try {
    const byKey = new Map(db.items.filter((i) => i.discogsId).map((i) => [i.discogsId, i]));
    const pull = async (phase, pathname, listKey, status) => {
      job.phase = phase; job.done = 0; job.total = 0;
      for (let page = 1, pages = 1; page <= pages; page++) {
        const data = await discogs(pathname, { per_page: 100, page, sort: 'added', sort_order: 'desc' });
        pages = data.pagination?.pages || 1;
        job.total = data.pagination?.items || 0;
        for (const r of data[listKey] || []) {
          const b = r.basic_information; if (!b) continue;
          const existing = byKey.get(b.id);
          if (existing) {
            if (existing.status === 'want' && status === 'have') { existing.status = 'have'; existing.added = r.date_added || existing.added; job.updated++; }
          } else {
            const item = fromBasic(b, { status, added: r.date_added || new Date().toISOString(), rating: r.rating || 0, notes: status === 'want' ? r.notes || '' : '' });
            db.items.push(item); byKey.set(b.id, item); job.added++;
          }
          job.done++;
        }
        save();
      }
    };
    await pull('collection', `/users/${encodeURIComponent(username)}/collection/folders/0/releases`, 'releases', 'have');
    if (wants) await pull('wantlist', `/users/${encodeURIComponent(username)}/wants`, 'wants', 'want');
    job.phase = 'done';
  } catch (e) {
    job.error = e.status === 404 ? `No Discogs user called “${username}”.` : e.status === 401 || e.status === 403 ? 'That collection is private — add a personal access token.' : e.message;
    job.phase = 'error';
  } finally { job.running = false; save(); }
}

/* ───────────── app ───────────── */
const app = express();
app.use(express.json({ limit: '2mb' }));
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e.message);
  res.status(e.status && e.status >= 400 ? e.status : 500).json({ error: e.message || 'Something went wrong' });
});

app.get('/api/health', (req, res) => res.json({ ok: true, app: 'spindle' }));
app.get('/api/state', (req, res) => res.json(pubState()));

app.put('/api/settings', (req, res) => {
  const { username, token } = req.body || {};
  if (typeof username === 'string') db.settings.username = username.trim();
  if (typeof token === 'string') db.settings.token = token.trim();
  save(); res.json(pubState().settings);
});

const EDITABLE = ['caseType', 'tray', 'status', 'artist', 'title', 'year', 'label', 'catno', 'format', 'country', 'genres', 'styles', 'tracks', 'rating', 'notes', 'plays', 'lastPlayed', 'palette', 'added', 'coverW', 'coverH'];
const pick = (src) => Object.fromEntries(Object.entries(src || {}).filter(([k]) => EDITABLE.includes(k)));

app.post('/api/items', (req, res) => {
  const b = req.body || {};
  if (b.discogsId) {
    const dupe = db.items.find((i) => i.discogsId === b.discogsId);
    if (dupe) {
      if (dupe.status === 'want' && b.status === 'have') { dupe.status = 'have'; dupe.added = new Date().toISOString(); save(); }
      return res.json({ item: pub(dupe), duplicate: true });
    }
  }
  const item = {
    id: uid(), discogsId: b.discogsId || null, masterId: b.masterId || null, artistId: b.artistId || null, status: 'have',
    artist: 'Unknown Artist', title: 'Untitled', year: null, label: '', catno: '', format: 'CD', country: '', genres: [], styles: [],
    coverRemote: typeof b.coverRemote === 'string' && /^https:\/\/[^/]*discogs\.com\//.test(b.coverRemote) ? b.coverRemote : null,
    coverSource: b.coverRemote ? 'discogs' : 'generated', coverV: 0, tracks: null, rating: 0, notes: '', plays: 0, lastPlayed: null,
    added: new Date().toISOString(), palette: null, ...pick(b),
  };
  db.items.push(item); save();
  res.json({ item: pub(item) });
});

app.patch('/api/items/:id', (req, res) => {
  const item = findItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  Object.assign(item, pick(req.body)); save();
  res.json({ item: pub(item) });
});

app.delete('/api/items/:id', (req, res) => {
  const item = findItem(req.params.id);
  if (item?.coverFile) fsp.unlink(path.join(COVERS, item.coverFile)).catch(() => {});
  for (const a of Object.values(item?.art || {})) fsp.unlink(path.join(COVERS, a.file)).catch(() => {});
  db.items = db.items.filter((i) => i.id !== req.params.id); save();
  res.json({ ok: true });
});

app.put('/api/goals', (req, res) => {
  db.goals = Array.isArray(req.body) ? req.body.slice(0, 200) : []; save();
  res.json(db.goals);
});

app.get('/api/cover/:id', wrap(async (req, res) => {
  const item = findItem(req.params.id);
  if (!item) return res.status(404).end();
  const file = await ensureCover(item);
  if (!file) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(COVERS, file));
}));

app.post('/api/items/:id/cover', express.raw({ type: 'image/*', limit: '40mb' }), wrap(async (req, res) => {
  const item = findItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  const buf = req.body;
  const info = Buffer.isBuffer(buf) && imageSize(buf);
  if (!info) return res.status(415).json({ error: 'Use a JPEG, PNG or WebP image.' });
  if (Math.min(info.w, info.h) < MIN_COVER && req.query.force !== '1') {
    return res.status(422).json({ error: `That image is ${info.w}×${info.h}. Spindle keeps covers at ${MIN_COVER}px or larger.`, tooSmall: true, w: info.w, h: info.h });
  }
  if (item.coverFile) fsp.unlink(path.join(COVERS, item.coverFile)).catch(() => {});
  item.coverV = (item.coverV || 0) + 1;
  item.coverFile = `${item.id}-${item.coverV}.${info.ext}`;
  await fsp.writeFile(path.join(COVERS, item.coverFile), buf);
  Object.assign(item, { coverSource: 'upload', coverW: info.w, coverH: info.h, palette: null });
  save();
  res.json({ item: pub(item) });
}));

app.get('/api/art/:id/:slot', (req, res) => {
  const a = findItem(req.params.id)?.art?.[req.params.slot];
  if (!a || !fs.existsSync(path.join(COVERS, a.file))) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(COVERS, a.file));
});

app.post('/api/items/:id/art/:slot', express.raw({ type: 'image/*', limit: '40mb' }), wrap(async (req, res) => {
  const item = findItem(req.params.id), slot = req.params.slot;
  if (!item) return res.status(404).json({ error: 'Not found' });
  if (!ART_SLOTS.includes(slot)) return res.status(400).json({ error: 'Unknown artwork slot.' });
  const buf = req.body, info = Buffer.isBuffer(buf) && imageSize(buf);
  if (!info) return res.status(415).json({ error: 'Use a JPEG, PNG or WebP image.' });
  if (Math.min(info.w, info.h) < MIN_COVER) return res.status(422).json({ error: `That image is ${info.w}×${info.h}. Spindle keeps artwork at ${MIN_COVER}px or larger.`, tooSmall: true });
  item.art = item.art || {};
  const prev = item.art[slot], v = (prev?.v || 0) + 1, file = `${item.id}-${slot}-${v}.${info.ext}`;
  if (prev) fsp.unlink(path.join(COVERS, prev.file)).catch(() => {});
  await fsp.writeFile(path.join(COVERS, file), buf);
  item.art[slot] = { file, v, w: info.w, h: info.h };
  save();
  res.json({ item: pub(item) });
}));

app.delete('/api/items/:id/art/:slot', (req, res) => {
  const item = findItem(req.params.id), a = item?.art?.[req.params.slot];
  if (!item) return res.status(404).json({ error: 'Not found' });
  if (a) { fsp.unlink(path.join(COVERS, a.file)).catch(() => {}); delete item.art[req.params.slot]; save(); }
  res.json({ item: pub(item) });
});

app.get('/api/items/:id/details', wrap(async (req, res) => {
  const item = findItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  if (item.discogsId && (!item.tracks || req.query.refresh === '1')) {
    applyRelease(item, await discogs(`/releases/${item.discogsId}`));
    save();
  }
  res.json({ item: pub(item) });
}));

app.get('/api/discogs/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });
  if (!db.settings.token) return res.status(401).json({ error: 'Discogs search needs a personal access token. Add one under Import.' });
  const data = await discogs('/database/search', { q, type: 'release', per_page: 36, format: req.query.format || undefined });
  const have = new Map(db.items.filter((i) => i.discogsId).map((i) => [i.discogsId, i.status]));
  res.json({ results: (data.results || []).map((r) => ({ ...fromSearch(r), owned: have.get(r.id) || null })) });
}));

app.get('/api/discogs/artist/:id/releases', wrap(async (req, res) => {
  const data = await discogs(`/artists/${encodeURIComponent(req.params.id)}/releases`, { sort: 'year', sort_order: 'asc', per_page: 200 });
  const seen = new Set();
  const list = (data.releases || []).filter((r) => r.role === 'Main').filter((r) => {
    const k = r.title.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true;
  }).map((r) => ({ id: r.id, type: r.type, title: r.title, year: r.year || null }));
  res.json({ releases: list });
}));

app.post('/api/discogs/import', (req, res) => {
  const { username, token, wants } = req.body || {};
  if (job.running) return res.status(409).json({ error: 'An import is already running.' });
  if (!username || !String(username).trim()) return res.status(400).json({ error: 'Enter a Discogs username.' });
  db.settings.username = String(username).trim();
  if (typeof token === 'string' && token.trim()) db.settings.token = token.trim();
  save();
  runImport({ username: db.settings.username, wants: wants !== false });
  res.json({ started: true });
});
app.get('/api/discogs/import/status', (req, res) => res.json({ ...job, items: job.running ? undefined : undefined }));

/* ───────────── static ───────────── */
const nm = (p) => path.join(ROOT, 'node_modules', p);
app.use('/vendor/three-addons', express.static(nm('three/examples/jsm'), { maxAge: '30d' }));
app.use('/vendor/three', express.static(nm('three/build'), { maxAge: '30d' }));
app.use('/vendor/gsap', express.static(nm('gsap'), { maxAge: '30d' }));
app.use(express.static(path.join(ROOT, 'public')));

if (require.main === module) {
  app.listen(PORT, () => console.log(`\n  Spindle is spinning →  http://localhost:${PORT}\n`));
}
module.exports = { app, imageSize };
