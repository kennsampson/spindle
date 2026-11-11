// store.js — one data API, two backends.
//  • remote: the Express server (Discogs import/search, cover cache, db.json)
//  • local:  browser-only preview (localStorage + IndexedDB), used when no server answers
import { demoCrate } from './demo.js';
import { setCoverResolver } from './covers.js';

const LS_KEY = 'spindle.v1';
export const state = { mode: 'local', items: [], goals: [], settings: { username: '', hasToken: false }, discography: {} };
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = (what = 'items') => listeners.forEach((fn) => fn(what));

async function api(path, opts = {}) {
  const res = await fetch('api/' + path, {
    ...opts,
    headers: opts.body && !(opts.body instanceof Blob) ? { 'Content-Type': 'application/json' } : opts.headers,
    body: opts.body && !(opts.body instanceof Blob) ? JSON.stringify(opts.body) : opts.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || `Request failed (${res.status})`); Object.assign(e, data, { status: res.status }); throw e; }
  return data;
}

/* ───────── local persistence ───────── */
const mem = new Map(); // id -> objectURL (local uploads)
let idb = null;
function openIdb() {
  return new Promise((res) => {
    try {
      const rq = indexedDB.open('spindle', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('covers');
      rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null);
    } catch { res(null); }
  });
}
const idbReq = (mode, fn) => new Promise((res) => {
  if (!idb) return res(null);
  try { const rq = fn(idb.transaction('covers', mode).objectStore('covers')); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); } catch { res(null); }
});
function persistLocal() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ items: state.items, goals: state.goals })); } catch { /* preview keeps working in memory */ }
}

/* ───────── boot ───────── */
export async function init() {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
    const h = await fetch('api/health', { signal: ctl.signal }).then((r) => r.json()); clearTimeout(t);
    if (h?.app === 'spindle') state.mode = 'remote';
  } catch { state.mode = 'local'; }

  if (state.mode === 'remote') {
    Object.assign(state, await api('state'));
    setCoverResolver(async (item) => item.cover, async (item, slot) => item.art?.[slot]?.url || null);
  } else {
    idb = await openIdb();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_KEY)); } catch {}
    const demo = demoCrate();
    state.discography = demo.discography;
    if (saved?.items?.length) { state.items = saved.items; state.goals = saved.goals || []; }
    else { state.items = demo.items; state.goals = demo.goals; }
    setCoverResolver(async (item) => {
      if (!item.cover) return null;
      if (!item.cover.startsWith('idb:')) return item.cover;
      if (mem.has(item.id)) return mem.get(item.id);
      const blob = await idbReq('readonly', (s) => s.get(item.id));
      if (!blob) return null;
      const url = URL.createObjectURL(blob); mem.set(item.id, url); return url;
    }, async (item, slot) => {
      const a = item.art?.[slot]; if (!a) return null;
      const key = item.id + ':' + slot;
      if (mem.has(key)) return mem.get(key);
      const blob = await idbReq('readonly', (s) => s.get(key));
      if (!blob) return null;
      const url = URL.createObjectURL(blob); mem.set(key, url); return url;
    });
  }
  return state;
}

const replace = (item) => {
  const i = state.items.findIndex((x) => x.id === item.id);
  if (i >= 0) state.items[i] = item; else state.items.push(item);
  return item;
};
export const byId = (id) => state.items.find((i) => i.id === id);

/* ───────── items ───────── */
export async function addItem(data) {
  let item, duplicate = false;
  if (state.mode === 'remote') ({ item, duplicate } = await api('items', { method: 'POST', body: data }));
  else {
    item = {
      id: 'l' + Math.random().toString(36).slice(2, 10), discogsId: null, status: 'have', artist: 'Unknown Artist', title: 'Untitled', year: null,
      label: '', catno: '', format: 'CD', country: '', genres: [], styles: [], cover: null, coverSource: 'generated', tracks: null,
      rating: 0, notes: '', plays: 0, lastPlayed: null, added: new Date().toISOString(), palette: null, ...data,
    };
  }
  replace(item); if (state.mode === 'local') persistLocal();
  emit(); return { item, duplicate };
}

export async function updateItem(id, patch, { silent = false } = {}) {
  const cur = byId(id); if (!cur) return null;
  Object.assign(cur, patch); // optimistic
  if (state.mode === 'remote') api(`items/${id}`, { method: 'PATCH', body: patch }).catch(() => {});
  else persistLocal();
  if (!silent) emit();
  return cur;
}

export async function removeItem(id) {
  state.items = state.items.filter((i) => i.id !== id);
  if (state.mode === 'remote') await api(`items/${id}`, { method: 'DELETE' });
  else { await idbReq('readwrite', (s) => s.delete(id)); persistLocal(); }
  emit();
}

/** Upload a scan for one printed part: cover, inner, tray, trayInside, disc, disc2 or jcard. */
export async function uploadArt(id, slot, blob, dims) {
  if (slot === 'cover') return uploadCover(id, blob, dims);
  if (state.mode === 'remote') {
    const { item } = await api(`items/${id}/art/${slot}`, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'image/jpeg' } });
    replace(item); emit('cover'); return item;
  }
  const key = id + ':' + slot;
  await idbReq('readwrite', (s) => s.put(blob, key));
  if (mem.has(key)) URL.revokeObjectURL(mem.get(key));
  mem.set(key, URL.createObjectURL(blob));
  const item = byId(id);
  item.art = { ...(item.art || {}), [slot]: { url: 'idb:' + key + '#' + Date.now(), w: dims.w, h: dims.h } };
  persistLocal(); emit('cover'); return item;
}
export async function removeArt(id, slot) {
  if (state.mode === 'remote') { const { item } = await api(`items/${id}/art/${slot}`, { method: 'DELETE' }); replace(item); emit('cover'); return item; }
  const key = id + ':' + slot, item = byId(id);
  await idbReq('readwrite', (s) => s.delete(key));
  if (mem.has(key)) { URL.revokeObjectURL(mem.get(key)); mem.delete(key); }
  if (item.art) { delete item.art[slot]; }
  persistLocal(); emit('cover'); return item;
}

export async function uploadCover(id, blob, dims, force = false) {
  if (state.mode === 'remote') {
    const { item } = await api(`items/${id}/cover${force ? '?force=1' : ''}`, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'image/jpeg' } });
    replace(item); emit('cover'); return item;
  }
  await idbReq('readwrite', (s) => s.put(blob, id));
  if (mem.has(id)) URL.revokeObjectURL(mem.get(id));
  mem.set(id, URL.createObjectURL(blob));
  const item = byId(id);
  Object.assign(item, { cover: 'idb:' + id + '#' + Date.now(), coverSource: 'upload', coverW: dims.w, coverH: dims.h, palette: null });
  persistLocal(); emit('cover'); return item;
}

export async function loadDetails(id) {
  const cur = byId(id);
  if (state.mode !== 'remote' || !cur?.discogsId || cur.tracks) return cur;
  const { item } = await api(`items/${id}/details`);
  const coverChanged = item.cover !== cur.cover;
  Object.assign(cur, item);
  emit(coverChanged ? 'cover' : 'details');
  return cur;
}

/* ───────── goals ───────── */
export async function saveGoals(goals) {
  state.goals = goals;
  if (state.mode === 'remote') await api('goals', { method: 'PUT', body: goals }); else persistLocal();
  emit('goals');
}

/* ───────── discogs ───────── */
export const discogs = {
  get available() { return state.mode === 'remote'; },
  search: (q) => api('discogs/search?q=' + encodeURIComponent(q)).then((d) => d.results),
  saveSettings: (s) => api('settings', { method: 'PUT', body: s }).then((r) => (state.settings = r)),
  async importCollection({ username, token, wants }, onProgress) {
    await api('discogs/import', { method: 'POST', body: { username, token, wants } });
    for (;;) {
      await new Promise((r) => setTimeout(r, 700));
      const s = await api('discogs/import/status');
      onProgress(s);
      if (!s.running) {
        Object.assign(state, await api('state')); emit();
        if (s.error) throw new Error(s.error);
        return s;
      }
    }
  },
  async artistReleases(item) {
    if (state.mode === 'remote') {
      if (!item.artistId) await loadDetails(item.id);
      if (!byId(item.id)?.artistId) return state.discography[item.artist] || null;
      return (await api(`discogs/artist/${byId(item.id).artistId}/releases`)).releases;
    }
    return state.discography[item.artist] || null;
  },
};

export async function resetToDemo() {
  const d = demoCrate();
  state.discography = d.discography;
  if (state.mode === 'remote') {
    for (const it of d.items) { const { id, cover, ...rest } = it; const { item } = await api('items', { method: 'POST', body: rest }); replace(item); }
    state.goals = await api('goals', { method: 'PUT', body: d.goals });
  } else { state.items = d.items; state.goals = d.goals; persistLocal(); }
  emit();
}
