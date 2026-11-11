// util.js — small shared helpers and the sort/filter engine.
import { hueOf } from './covers.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const parseDur = (d) => {
  if (!d) return 0;
  const p = String(d).split(':').map(Number); if (p.some(isNaN)) return 0;
  return p.reduce((a, v) => a * 60 + v, 0);
};
export const runtimeOf = (item) => (item.tracks || []).reduce((a, t) => a + parseDur(t.dur), 0);
export const fmtRuntime = (sec) => {
  if (!sec) return '—';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
};
export const decadeOf = (y) => (y ? Math.floor(y / 10) * 10 : null);
export const formatKey = (f = '') => (f.split(/[,+]/)[0] || 'Other').trim() || 'Other';
export const ago = (iso) => {
  if (!iso) return 'never';
  const d = Math.floor((Date.now() - new Date(iso)) / 864e5);
  return d < 1 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : d < 365 ? `${Math.round(d / 30)} months ago` : `${(d / 365).toFixed(1)} years ago`;
};
export const tally = (items, fn) => {
  const m = new Map();
  for (const it of items) for (const k of [].concat(fn(it) ?? [])) if (k !== null && k !== '') m.set(k, (m.get(k) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

/** Which case a release most likely lives in, unless the owner has said otherwise. */
export function caseTypeOf(it) {
  if (it.caseType) return it.caseType;
  const f = it.format || '';
  if (/(^|[^\d])[2-4]\s*[×x]\s*CD/i.test(f)) return 'fatbox';
  if (/\b(maxi|single)\b/i.test(f)) return 'slim';
  return 'standard';
}
/** Solid black trays were the norm until the mid-nineties; clear ones after. */
export const trayOf = (it) => it.tray || (it.year && it.year < 1995 ? 'black' : 'clear');

export const SORTS = [
  ['added', 'Recently added'], ['artist', 'Artist A–Z'], ['title', 'Title A–Z'], ['year', 'Year'],
  ['rating', 'Rating'], ['plays', 'Most spun'], ['colour', 'Colour'], ['shuffle', 'Shuffle'],
];
export const blankFilter = () => ({ q: '', sort: 'added', desc: true, genres: [], decades: [], formats: [], cases: [], minRating: 0, year: null, artist: '', label: '', needsArt: false, seed: 1 });
export const activeCount = (f) => (f.q ? 1 : 0) + f.genres.length + f.decades.length + f.formats.length + f.cases.length + (f.minRating ? 1 : 0) + (f.year ? 1 : 0) + (f.artist ? 1 : 0) + (f.label ? 1 : 0) + (f.needsArt ? 1 : 0);

const sortName = (s) => s.toLowerCase().replace(/^(the|a|an)\s+/, '');
export function needsArt(it) { return !it.cover || (it.coverW && Math.min(it.coverW, it.coverH || it.coverW) < 600); }

export function applyView(items, status, f) {
  const q = f.q.trim().toLowerCase();
  let out = items.filter((it) => {
    if (status !== 'all' && it.status !== status) return false;
    if (q && !`${it.artist} ${it.title} ${it.label} ${it.catno} ${it.year} ${(it.genres || []).join(' ')} ${(it.styles || []).join(' ')}`.toLowerCase().includes(q)) return false;
    if (f.genres.length && !f.genres.some((g) => (it.genres || []).includes(g))) return false;
    if (f.decades.length && !f.decades.includes(decadeOf(it.year))) return false;
    if (f.formats.length && !f.formats.includes(formatKey(it.format))) return false;
    if (f.cases.length && !f.cases.includes(caseTypeOf(it))) return false;
    if (f.minRating && (it.rating || 0) < f.minRating) return false;
    if (f.year && it.year !== f.year) return false;
    if (f.artist && it.artist !== f.artist) return false;
    if (f.label && it.label !== f.label) return false;
    if (f.needsArt && !needsArt(it)) return false;
    return true;
  });
  const cmp = {
    added: (a, b) => new Date(a.added) - new Date(b.added),
    artist: (a, b) => sortName(b.artist).localeCompare(sortName(a.artist)) || (b.year || 0) - (a.year || 0),
    title: (a, b) => sortName(b.title).localeCompare(sortName(a.title)),
    year: (a, b) => (a.year || 0) - (b.year || 0),
    rating: (a, b) => (a.rating || 0) - (b.rating || 0),
    plays: (a, b) => (a.plays || 0) - (b.plays || 0),
    colour: (a, b) => hueOf(b) - hueOf(a),
  }[f.sort];
  if (cmp) { out.sort(cmp); if (f.desc) out.reverse(); }
  else { // shuffle, stable for a given seed
    let s = f.seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    out = out.map((v) => [rnd(), v]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
  }
  return out;
}

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 3600); setTimeout(() => el.remove(), 4200);
}

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const icon = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  prev: svg('<path d="M15 5l-7 7 7 7"/>'), next: svg('<path d="M9 5l7 7-7 7"/>'),
  sliders: svg('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  open: svg('<path d="M4 6h9v12H4zM13 6l7-2v12l-7 2"/>'),
  disc: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/>'),
  flip: svg('<path d="M4 9a8 8 0 0114-3l2 2M20 15a8 8 0 01-14 3l-2-2M20 4v4h-4M4 20v-4h4"/>'),
  play: svg('<path d="M8 5l11 7-11 7z"/>'), stop: svg('<rect x="7" y="7" width="10" height="10" rx="1"/>'),
  upload: svg('<path d="M12 16V5M7 9l5-5 5 5M5 19h14"/>'),
  link: svg('<path d="M14 5h5v5M19 5l-8 8M11 7H6v11h11v-5"/>'),
  trash: svg('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>'),
  check: svg('<path d="M5 12l5 5 9-10"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>'),
  star: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z" fill="currentColor"/></svg>',
};
