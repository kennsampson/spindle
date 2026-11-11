// main.js — wires the stage, the data store and the DOM interface together.
import gsap from 'gsap';
import { Stage } from './stage.js';
import * as store from './store.js';
import { state } from './store.js';
import { paletteOf, thumbEl, MIN_COVER, luminance } from './covers.js';
import { renderStats } from './stats.js';
import { CASE_TYPES, TRAYS, ART_SLOTS } from './jewelcase.js';
import { $, $$, esc, icon, toast, applyView, blankFilter, activeCount, SORTS, tally, decadeOf, formatKey, runtimeOf, fmtRuntime, needsArt, ago, caseTypeOf, trayOf } from './util.js';

const ui = { view: 'shelf', f: blankFilter(), list: [], detailId: null, playing: -1, palette: null };
let stage = null;

/* ═════════ boot ═════════ */
async function boot() {
  $('#filterIcon').innerHTML = icon.sliders; $('#addIcon').innerHTML = icon.plus;
  // Canvas-drawn sleeves use these faces; don't wait forever for them.
  const fonts = ['italic 40px "Instrument Serif"', '500 20px "JetBrains Mono"', '40px Anton', '500 16px "Hanken Grotesk"'];
  await Promise.race([Promise.all(fonts.map((f) => document.fonts.load(f))).catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
  await store.init();
  try {
    stage = new Stage($('#stage'), {
      onPick: (item, slot) => openDetail(item.id, slot),
      onHover: showHover,
      onMeasured: (item, palette, w, h) => store.updateItem(item.id, { ...(palette && !item.palette ? { palette } : {}), coverW: w, coverH: h }, { silent: true }),
      onCaseTap: (where) => {
        if (where === 'outside') return closeDetail();
        if (where === 'disc') stage.jewel.eject(); else stage.jewel.toggle();
        syncCaseButtons();
      },
    });
  } catch (err) {
    console.error(err);
    $('#boot').innerHTML = `<p class="lede">Spindle needs WebGL to draw the shelf, and this browser wouldn’t start it.<br><small class="mono">${esc(err.message)}</small></p>`;
    return;
  }
  store.onChange(onStoreChange);
  bindChrome();
  if (/[?&]debug\b/.test(location.search)) window.spindle = { gsap, stage, store, ui }; // handy in the console
  const start = location.hash.slice(1);
  setView(['wants', 'stats'].includes(start) ? start : 'shelf', false);
  gsap.to('#boot', { opacity: 0, duration: 0.6, delay: 0.2, onComplete: () => $('#boot').remove() });
  if (state.mode === 'local') toast('Preview mode — a demo crate, saved in this browser only.');
}

let changeTimer;
function onStoreChange(what) {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => {
    refresh(what === 'items');
    if (ui.view === 'stats') renderStats($('#stats'), statsCtx);
    if (ui.detailId) { if (store.byId(ui.detailId)) renderDetail(); else closeDetail(); }
  }, 60);
}

/* ═════════ views ═════════ */
function refresh(animate = true) {
  const status = ui.view === 'wants' ? 'want' : 'have';
  ui.list = applyView(state.items, status, ui.f);
  stage.setItems(ui.list, animate);
  const total = state.items.filter((i) => i.status === status).length, n = ui.list.length;
  $('#count').textContent = n === total ? `${total} ${status === 'want' ? 'wanted' : total === 1 ? 'disc' : 'discs'}` : `${n} of ${total}`;
  const sortLabel = SORTS.find((s) => s[0] === ui.f.sort)[1], ac = activeCount(ui.f);
  $('#obi').textContent = `${status === 'want' ? 'Wantlist' : 'The shelf'}  ·  ${sortLabel}${ac ? `  ·  ${ac} filter${ac > 1 ? 's' : ''}` : ''}  ·  ${n} disc${n === 1 ? '' : 's'}  ·  drag to browse`;
  const badge = $('#filterBadge'); badge.hidden = !ac; badge.textContent = ac;
  renderEmpty(total, n);
  if (!$('#filters').hidden) renderFilters();
}

function renderEmpty(total, n) {
  const el = $('#empty');
  if (ui.view === 'stats' || n > 0) { el.hidden = true; return; }
  el.hidden = false;
  if (total > 0) {
    el.innerHTML = `<p class="eyebrow">No matches</p><h2 class="display">Nothing on the shelf fits that.</h2><button class="btn" data-act="clear">Clear filters</button>`;
  } else if (ui.view === 'wants') {
    el.innerHTML = `<p class="eyebrow">Wantlist</p><h2 class="display">Nothing wanted. <em>Suspicious.</em></h2><p class="lede">Search Discogs and mark records you’re hunting for.</p><button class="btn accent" data-act="add">Find something to want</button>`;
  } else {
    el.innerHTML = `<p class="eyebrow">Welcome to Spindle</p><h2 class="display">An empty shelf is just <em>potential.</em></h2><p class="lede">Bring in your Discogs collection, search for a single record, or look around with an invented crate first.</p>
      <div class="row"><button class="btn accent" data-act="add">Import from Discogs</button><button class="btn" data-act="demo">Load the demo crate</button></div>`;
  }
}

function setView(view, animate = true) {
  if (ui.detailId) closeDetail();
  ui.view = view; document.body.dataset.view = view;
  $$('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  try { history.replaceState(null, '', view === 'shelf' ? location.pathname + location.search : '#' + view); } catch { /* sandboxed */ }
  const s = $('#stats');
  if (view === 'stats') {
    closeFilters(); s.hidden = false; delete s.dataset.seen; s.scrollTop = 0;
    renderStats(s, statsCtx); stage.setMode('idle'); $('#empty').hidden = true;
    gsap.fromTo(s, { opacity: 0 }, { opacity: 1, duration: 0.4 });
  } else {
    s.hidden = true; stage.setMode('gallery'); refresh(animate);
  }
}

const statsCtx = {
  filter(patch) { ui.f = { ...blankFilter(), sort: ui.f.sort, desc: ui.f.desc, ...patch }; setView('shelf'); toast('Filtered — clear it from Sort.'); },
  open(id) { const it = store.byId(id); if (!it) return; const want = it.status === 'want'; ui.f = blankFilter(); setView(want ? 'wants' : 'shelf', false); openDetail(id); },
  goto: (v) => setView(v),
};

/* ═════════ hover label ═════════ */
const hov = $('#hoverLabel');
function showHover(item) {
  if (!item) { hov.classList.remove('on'); return; }
  hov.innerHTML = `<b>${esc(item.title)}</b><span>${esc(item.artist)}${item.year ? ' · ' + item.year : ''}</span>`;
  hov.classList.add('on');
}
addEventListener('pointermove', (e) => { hov.style.transform = `translate(${e.clientX + 18}px, ${e.clientY + 22}px)`; }, { passive: true });

/* ═════════ detail ═════════ */
async function openDetail(id, slot = null) {
  const item = store.byId(id); if (!item) return;
  closeFilters(); showHover(null);
  ui.detailId = id; ui.playing = -1; ui.palette = paletteOf(item);
  const el = $('#detail'); el.hidden = false; renderDetail();
  gsap.fromTo(el, { opacity: 0, x: innerWidth > 760 ? 40 : 0, y: innerWidth > 760 ? 0 : 60 }, { opacity: 1, x: 0, y: 0, duration: 0.7, delay: 0.25, ease: 'power3.out' });
  document.body.classList.add('in-detail');
  stage.openCase(item, slot).then((p) => { if (p && ui.detailId === id && !ui.palette) { ui.palette = p; renderDetail(); } });
  fetchDetails(id);
}
async function fetchDetails(id) {
  const before = store.byId(id)?.cover;
  try {
    const it = await store.loadDetails(id);
    if (it && it.cover !== before) stage.refreshItem(it);
  } catch (err) { if (ui.detailId === id) toast(err.message, 'bad'); }
}
function closeDetail() {
  if (!ui.detailId) return;
  ui.detailId = null; document.body.classList.remove('in-detail');
  const el = $('#detail');
  gsap.to(el, { opacity: 0, duration: 0.3, onComplete: () => { if (!ui.detailId) el.hidden = true; } });
  stage.closeCase();
}
function stepDetail(dir) {
  const i = ui.list.findIndex((x) => x.id === ui.detailId); if (i < 0 || ui.list.length < 2) return;
  const next = ui.list[(i + dir + ui.list.length) % ui.list.length];
  ui.detailId = next.id; ui.playing = -1; ui.palette = paletteOf(next); renderDetail();
  stage.swapCase(next, dir).then((p) => { if (p && ui.detailId === next.id && !ui.palette) { ui.palette = p; renderDetail(); } });
  fetchDetails(next.id);
}

function renderDetail() {
  const it = store.byId(ui.detailId), el = $('#detail'); if (!it) return;
  const keep = el.querySelector('.detail-scroll')?.scrollTop || 0, notesFocus = document.activeElement?.id === 'notes';
  if (notesFocus) return; // don't yank the textarea away mid-sentence
  const rt = runtimeOf(it), pal = ui.palette || paletteOf(it) || [];
  const others = state.items.filter((x) => x.id !== it.id && x.artist === it.artist).slice(0, 6);
  const sameYear = it.year ? state.items.filter((x) => x.id !== it.id && x.year === it.year && x.artist !== it.artist).slice(0, 6 - Math.min(others.length, 3)) : [];
  const lowres = needsArt(it);
  const loading = state.mode === 'remote' && it.discogsId && !it.tracks;
  const ctype = caseTypeOf(it), ctray = trayOf(it);
  const coverState = !it.cover ? 'House sleeve — nothing on file' : lowres ? `Low-res scan (${it.coverW}×${it.coverH})` : it.coverW ? `${it.coverSource === 'upload' ? 'Your upload' : 'Discogs scan'} · ${it.coverW}×${it.coverH}` : 'On file';
  el.style.setProperty('--tint', pal.find((c) => luminance(c) > 0.3) || 'var(--accent)');
  el.innerHTML = `
  <div class="detail-top">
    <span class="mono cat">${esc(it.catno || 'no cat. number')}</span>
    <span class="tag ${it.status}">${it.status === 'want' ? 'Wanted' : 'On the shelf'}</span>
    <span class="grow"></span>
    <button class="ib" data-act="prev" aria-label="Previous disc">${icon.prev}</button>
    <button class="ib" data-act="next" aria-label="Next disc">${icon.next}</button>
    <button class="ib" data-act="close" aria-label="Close">${icon.close}</button>
  </div>
  <div class="detail-scroll">
    <h1 class="d-title">${esc(it.title)}</h1>
    <button class="d-artist" data-act="artist">${esc(it.artist)}</button>

    <div class="case-ctl" role="group" aria-label="Jewel case">
      <button data-act="open">${icon.open}<span></span></button>
      <button data-act="eject">${icon.disc}<span></span></button>
      <button data-act="spin">${icon.play}<span></span></button>
      ${ctype === 'fatbox' ? `<button data-act="tray2">${icon.next}<span></span></button>` : ''}
      <button data-act="flip">${icon.flip}<span>Flip</span></button>
    </div>
    <p class="hint">Drag the case to turn it. Tap it to open; tap the disc to lift it out.${ctype === 'fatbox' ? ' Disc 2 sits on the back of the centre tray.' : ''}</p>

    <div class="d-meta">
      <div class="year"><b>${it.year || '—'}</b><span>${esc(it.released && it.released !== String(it.year) ? it.released : 'released')}</span></div>
      <dl>
        <div><dt>Label</dt><dd>${it.label ? `<button class="lk" data-act="label">${esc(it.label)}</button>` : '—'}</dd></div>
        <div><dt>Format</dt><dd>${esc(it.format || '—')}</dd></div>
        <div><dt>Country</dt><dd>${esc(it.country || '—')}</dd></div>
        <div><dt>Runtime</dt><dd>${fmtRuntime(rt)}${it.tracks?.length ? ` · ${it.tracks.length} tracks` : ''}</dd></div>
      </dl>
    </div>

    <div class="chips sm">${[...(it.genres || []), ...(it.styles || [])].map((g, i) => `<button class="chip" data-act="genre" data-v="${esc(g)}" ${i >= (it.genres || []).length ? 'data-style' : ''}>${esc(g)}</button>`).join('')}</div>

    <div class="d-row">
      <div class="stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map((n) => `<button class="${n <= (it.rating || 0) ? 'on' : ''}" data-act="rate" data-v="${n}" role="radio" aria-checked="${n === it.rating}" aria-label="${n} star${n > 1 ? 's' : ''}">${icon.star}</button>`).join('')}</div>
      <div class="spinlog"><button class="btn sm" data-act="log">${icon.disc} Log a spin</button><span class="mono">${it.plays || 0}× · last ${ago(it.lastPlayed)}</span></div>
    </div>

    ${pal.length ? `<div class="swatches" aria-label="Cover palette">${pal.map((c) => `<button style="background:${c}" data-act="copy" data-v="${c}" aria-label="Copy ${c}"><span class="mono">${c}</span></button>`).join('')}</div>` : ''}

    <h2 class="sec">Tracklist</h2>
    ${it.tracks?.length ? `<ol class="tracks">${it.tracks.map((t, i) => `<li class="${i === ui.playing ? 'playing' : ''}"><button data-act="track" data-v="${i}"><span class="pos mono">${esc(t.pos || i + 1)}</span><span class="tt">${esc(t.title)}</span><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="dur mono">${esc(t.dur || '')}</span></button></li>`).join('')}</ol>`
      : `<p class="muted">${loading ? 'Fetching the tracklist from Discogs…' : 'No tracklist on file for this one.'}</p>`}

    <h2 class="sec">Notes</h2>
    <textarea id="notes" rows="3" placeholder="Where you found it, what it’s for, who it reminds you of…">${esc(it.notes || '')}</textarea>

    ${others.length || sameYear.length ? `<h2 class="sec">${others.length ? `More by ${esc(it.artist)}` : `Also from ${it.year}`}</h2><div class="also" id="also"></div>` : ''}

    <h2 class="sec">Case</h2>
    <div class="opt"><span>Type</span><div class="segc" role="radiogroup" aria-label="Case type">${Object.entries(CASE_TYPES).map(([k, t]) => `<button class="${k === ctype ? 'on' : ''}" data-act="casetype" data-v="${k}" role="radio" aria-checked="${k === ctype}"><b>${t.label}</b><small>${t.hint}</small></button>`).join('')}</div></div>
    <div class="opt"><span>Tray</span><div class="segc" role="radiogroup" aria-label="Tray colour">${Object.entries(TRAYS).map(([k, l]) => `<button class="${k === ctray ? 'on' : ''}" data-act="tray" data-v="${k}" role="radio" aria-checked="${k === ctray}"><i class="sw ${k}"></i><b>${l}</b></button>`).join('')}</div></div>
    <p class="hint">${it.caseType || it.tray ? 'Set by you.' : 'Guessed from the format and year — change either to match your copy.'}</p>

    <h2 class="sec">Artwork</h2>
    <div class="slots">${ART_SLOTS[ctype].map(([k, l]) => { const a = k === 'cover' ? null : it.art?.[k]; const has = k === 'cover' ? !!it.cover : !!a; return `<div class="slot${k === 'cover' && lowres ? ' warn' : ''}" data-slot="${k}"><span class="slot-th${has || k === 'cover' ? '' : ' auto'}"></span><div class="slot-t"><b>${l}</b><small>${k === 'cover' ? coverState : a ? `Your scan · ${a.w}×${a.h}` : 'Printed by Spindle'}</small></div>${a ? `<button class="ib" data-act="unart" data-v="${k}" aria-label="Remove ${l} scan">${icon.close}</button>` : ''}<button class="btn sm" data-act="upload" data-v="${k}">${icon.upload} ${has ? 'Replace' : 'Upload'}</button></div>`; }).join('')}</div>
    <p class="hint">JPEG, PNG or WebP, at least ${MIN_COVER}px on the short side. ${ctype === 'slim' ? 'A full J-card scan (flap, spine, front, inside in one strip) replaces the front and inside panels.' : 'A tray-card scan can be the back panel alone or the whole sheet with both spines.'}</p>

    <div class="d-actions">
      ${it.status === 'want' ? `<button class="btn accent" data-act="got">${icon.check} Got it — move to shelf</button>` : ''}
      ${it.discogsId ? `<a class="btn" href="https://www.discogs.com/release/${it.discogsId}" target="_blank" rel="noopener">${icon.link} Discogs page</a>` : ''}
      <button class="btn danger" data-act="remove">${icon.trash} Remove</button>
    </div>
    ${it.community ? `<p class="hint mono">Discogs: ${it.community.have} have · ${it.community.want} want · rated ${Number(it.community.rating).toFixed(2)}</p>` : ''}
  </div>`;
  const also = $('#also', el);
  if (also) for (const x of others.length ? others : sameYear) {
    const b = document.createElement('button'); b.dataset.act = 'jump'; b.dataset.v = x.id; b.title = `${x.artist} — ${x.title}`;
    b.append(thumbEl(x, 72)); if (x.status === 'want') b.classList.add('want'); also.append(b);
  }
  for (const sl of $$('.slot', el)) { const k = sl.dataset.slot, th = $('.slot-th', sl); if (!th.classList.contains('auto')) th.append(thumbEl(it, 44, k)); }
  el.querySelector('.detail-scroll').scrollTop = keep;
  syncCaseButtons();
}

function syncCaseButtons() {
  const j = stage?.jewel, el = $('#detail'); if (!j || el.hidden) return;
  const set = (act, on, a, b, ic) => { const btn = $(`.case-ctl [data-act="${act}"]`, el); if (!btn) return; btn.classList.toggle('on', on); btn.querySelector('span').textContent = on ? b : a; if (ic) btn.querySelector('svg').outerHTML = ic; };
  set('open', j.open, 'Open', 'Close'); set('eject', j.ejected, 'Lift disc', 'Return disc'); set('spin', j.spinning, 'Spin', 'Stop', j.spinning ? icon.stop : icon.play); set('tray2', j.trayFlipped, 'Disc 2', 'Disc 1');
}

$('#detail').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const it = store.byId(ui.detailId), j = stage.jewel, v = b.dataset.v; if (!it) return;
  switch (b.dataset.act) {
    case 'close': closeDetail(); break;
    case 'prev': stepDetail(-1); break;
    case 'next': stepDetail(1); break;
    case 'open': j.toggle(); break;
    case 'eject': j.eject(); break;
    case 'spin': j.spin(); if (!j.spinning) { ui.playing = -1; $$('.tracks li', $('#detail')).forEach((li) => li.classList.remove('playing')); } break;
    case 'flip': j.flip(); break;
    case 'tray2': j.flipTray(); ui.playing = -1; break;
    case 'casetype': if (v !== caseTypeOf(it)) { await store.updateItem(it.id, { caseType: v }, { silent: true }); renderDetail(); await stage.refreshItem(it); } break;
    case 'tray': await store.updateItem(it.id, { tray: v }, { silent: true }); j.setTray(v); renderDetail(); break;
    case 'unart': { const u = await store.removeArt(it.id, v); await stage.refreshItem(u); toast('Scan removed — back to the printed version.'); break; }
    case 'track': {
      const i = +v, same = ui.playing === i; ui.playing = same ? -1 : i;
      if (!same && !j.open) j.setOpen(true);
      j.spin(!same);
      $$('.tracks li', $('#detail')).forEach((li, k) => li.classList.toggle('playing', k === ui.playing));
      break;
    }
    case 'rate': store.updateItem(it.id, { rating: it.rating === +v ? 0 : +v }); break;
    case 'log':
      store.updateItem(it.id, { plays: (it.plays || 0) + 1, lastPlayed: new Date().toISOString() });
      if (!j.open) j.setOpen(true); j.spin(true); toast('Spin logged.'); break;
    case 'copy': try { await navigator.clipboard.writeText(v); toast(`${v} copied.`); } catch { toast(v); } break;
    case 'artist': statsCtx.filter({ artist: it.artist }); break;
    case 'label': statsCtx.filter({ label: it.label }); break;
    case 'genre': statsCtx.filter(b.hasAttribute('data-style') ? { q: v } : { genres: [v] }); break;
    case 'jump': { const n = store.byId(v); if (n) { ui.detailId = n.id; ui.playing = -1; ui.palette = paletteOf(n); renderDetail(); stage.swapCase(n, 1).then((p) => { if (p && ui.detailId === n.id && !ui.palette) { ui.palette = p; renderDetail(); } }); fetchDetails(n.id); } break; }
    case 'upload': ui.slot = v || 'cover'; $('#coverFile').click(); break;
    case 'got': await store.updateItem(it.id, { status: 'have', added: new Date().toISOString() }); toast('Moved to the shelf.'); break;
    case 'remove':
      if (b.dataset.sure) { closeDetail(); await store.removeItem(it.id); toast('Removed.'); }
      else { b.dataset.sure = '1'; b.lastChild.textContent = ' Tap again to remove'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.lastChild.textContent = ' Remove'; } }, 3000); }
      break;
  }
  syncCaseButtons();
});
$('#detail').addEventListener('focusout', (e) => {
  if (e.target.id === 'notes') { const it = store.byId(ui.detailId); if (it && it.notes !== e.target.value) store.updateItem(it.id, { notes: e.target.value }, { silent: true }); }
});

/* cover upload (button or drop) */
async function handleCoverFile(file, id = ui.detailId, slot = 'cover') {
  const it = store.byId(id); if (!it || !file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return toast('Use a JPEG, PNG or WebP image.', 'bad');
  let w = 0, h = 0;
  try { const bmp = await createImageBitmap(file); w = bmp.width; h = bmp.height; bmp.close?.(); } catch { return toast('That file wouldn’t open as an image.', 'bad'); }
  if (Math.min(w, h) < MIN_COVER) return toast(`That image is ${w}×${h}. Spindle keeps covers at ${MIN_COVER}px or larger.`, 'bad');
  try {
    const updated = await store.uploadArt(id, slot, file, { w, h });
    if (slot === 'cover') ui.palette = null;
    if (ui.detailId === id) renderDetail();
    await stage.refreshItem(updated); syncCaseButtons();
    toast(`${slot === 'cover' ? 'New cover' : 'Scan'} in place — ${w}×${h}.`);
  } catch (err) { toast(err.message, 'bad'); }
}
$('#coverFile').addEventListener('change', (e) => { handleCoverFile(e.target.files[0], ui.detailId, ui.slot || 'cover'); e.target.value = ''; });
addEventListener('dragover', (e) => { if (ui.detailId) { e.preventDefault(); document.body.classList.add('dropping'); } });
addEventListener('dragleave', () => document.body.classList.remove('dropping'));
addEventListener('drop', (e) => { document.body.classList.remove('dropping'); if (!ui.detailId) return; e.preventDefault(); handleCoverFile(e.dataTransfer.files[0], ui.detailId, e.target.closest?.('.slot')?.dataset.slot || 'cover'); });

/* ═════════ sort & filter drawer ═════════ */
function closeFilters() { const d = $('#filters'); if (!d.hidden) gsap.to(d, { opacity: 0, duration: 0.2, onComplete: () => (d.hidden = true) }); }
function openFilters() {
  if (ui.view === 'stats') setView('shelf');
  if (ui.detailId) closeDetail();
  const d = $('#filters'); d.hidden = false; renderFilters();
  gsap.fromTo(d, { opacity: 0, x: innerWidth > 760 ? 30 : 0, y: innerWidth > 760 ? 0 : 40 }, { opacity: 1, x: 0, y: 0, duration: 0.45, ease: 'power3.out' });
}
function renderFilters() {
  const d = $('#filters'), f = ui.f, status = ui.view === 'wants' ? 'want' : 'have';
  const pool = state.items.filter((i) => i.status === status);
  const cases = tally(pool, caseTypeOf), genres = tally(pool, (i) => i.genres).slice(0, 14), decades = tally(pool, (i) => decadeOf(i.year)).sort((a, b) => a[0] - b[0]), formats = tally(pool, (i) => formatKey(i.format)).slice(0, 8);
  const chips = (rows, key, lab = (v) => v) => rows.map(([v, n]) => `<button class="chip${f[key].includes(v) ? ' on' : ''}" data-k="${key}" data-v="${esc(v)}">${esc(lab(v))} <span class="mono">${n}</span></button>`).join('');
  const focused = document.activeElement?.id === 'q';
  const pinned = [f.year && ['year', f.year], f.artist && ['artist', f.artist], f.label && ['label', f.label], f.needsArt && ['needsArt', 'Needs artwork']].filter(Boolean);
  if (focused) { $('#fcount', d).textContent = `${ui.list.length} showing`; return; }
  d.innerHTML = `
    <div class="drawer-top"><h2>Sort &amp; filter</h2><span class="mono" id="fcount">${ui.list.length} showing</span><button class="ib" data-x aria-label="Close">${icon.close}</button></div>
    <div class="drawer-scroll">
      <label class="search">${icon.search}<input id="q" type="search" placeholder="Artist, title, label, cat. no." value="${esc(f.q)}" autocomplete="off"></label>
      ${pinned.length ? `<div class="chips">${pinned.map(([k, v]) => `<button class="chip on" data-unpin="${k}">${esc(v)} ×</button>`).join('')}</div>` : ''}
      <h3>Sort by</h3>
      <div class="chips">${SORTS.map(([k, l]) => `<button class="chip${f.sort === k ? ' on' : ''}" data-sort="${k}">${l}</button>`).join('')}</div>
      <label class="check"><input type="checkbox" id="rev" ${f.desc ? '' : 'checked'} ${f.sort === 'shuffle' ? 'disabled' : ''}> Reverse the order</label>
      <h3>Genre</h3><div class="chips">${chips(genres, 'genres')}</div>
      <h3>Decade</h3><div class="chips">${chips(decades, 'decades', (v) => v + 's')}</div>
      <h3>Format</h3><div class="chips">${chips(formats, 'formats')}</div>
      <h3>Case</h3><div class="chips">${chips(cases, 'cases', (v) => CASE_TYPES[v]?.label || v)}</div>
      <h3>Rated at least</h3>
      <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button class="${n <= f.minRating ? 'on' : ''}" data-min="${n}" aria-label="${n} stars or more">${icon.star}</button>`).join('')}</div>
      <label class="check"><input type="checkbox" id="na" ${f.needsArt ? 'checked' : ''}> Only discs that need better artwork</label>
    </div>
    <div class="drawer-foot"><button class="btn" data-clear ${activeCount(f) ? '' : 'disabled'}>Clear filters</button><button class="btn accent" data-x>Show ${ui.list.length}</button></div>`;
}
$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const f = ui.f;
  if ('x' in b.dataset) return closeFilters();
  if ('clear' in b.dataset) ui.f = { ...blankFilter(), sort: f.sort, desc: f.desc };
  else if (b.dataset.sort) { f.sort = b.dataset.sort; if (f.sort === 'shuffle') f.seed = (f.seed % 9973) + 1 + Math.floor(Math.random() * 50); }
  else if (b.dataset.k) { const k = b.dataset.k, v = k === 'decades' ? +b.dataset.v : b.dataset.v; f[k] = f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]; }
  else if (b.dataset.min) f.minRating = f.minRating === +b.dataset.min ? 0 : +b.dataset.min;
  else if (b.dataset.unpin) f[b.dataset.unpin] = b.dataset.unpin === 'year' ? null : b.dataset.unpin === 'needsArt' ? false : '';
  else return;
  refresh();
});
let qTimer;
$('#filters').addEventListener('input', (e) => {
  if (e.target.id === 'q') { clearTimeout(qTimer); qTimer = setTimeout(() => { ui.f.q = e.target.value; refresh(); }, 220); }
  else if (e.target.id === 'rev') { ui.f.desc = !e.target.checked; refresh(); }
  else if (e.target.id === 'na') { ui.f.needsArt = e.target.checked; refresh(); }
});

/* ═════════ add / import modal ═════════ */
function closeModal() { const m = $('#modal'); gsap.to(m, { opacity: 0, duration: 0.2, onComplete: () => { m.hidden = true; m.innerHTML = ''; } }); }
function openModal(tab = state.mode === 'remote' ? 'import' : 'hand') {
  const m = $('#modal'), remote = state.mode === 'remote';
  m.hidden = false;
  const offline = `<div class="notice"><b>Preview mode.</b> This page is running without the Spindle server, so it can’t talk to Discogs. Run the project (<span class="mono">npm install &amp;&amp; npm start</span>) to import your collection and search the database. Adding by hand works here.</div>`;
  m.innerHTML = `
  <div class="sheet" role="dialog" aria-modal="true" aria-label="Add music">
    <div class="sheet-top"><h2>Add music</h2><button class="ib" data-x aria-label="Close">${icon.close}</button></div>
    <div class="tabs"><button data-tab="import">Import collection</button><button data-tab="search">Search Discogs</button><button data-tab="hand">By hand</button></div>
    <div class="pane" data-pane="import">
      ${remote ? `
      <form id="importForm" class="form">
        <label>Discogs username<input name="username" required value="${esc(state.settings.username || '')}" autocomplete="off" spellcheck="false"></label>
        <label>Personal access token <small>needed for private collections and for search</small><input name="token" type="password" placeholder="${state.settings.hasToken ? 'saved — leave blank to keep' : 'paste token'}" autocomplete="off"></label>
        <p class="hint">Create a token at discogs.com → Settings → Developers. It’s stored only in this server’s <span class="mono">data/db.json</span>.</p>
        <label class="check"><input type="checkbox" name="wants" checked> Bring the wantlist too</label>
        <button class="btn accent" type="submit">Import</button>
        <div class="progress" hidden><i></i></div><p class="hint" id="importMsg"></p>
      </form>` : offline + `<button class="btn" data-demo>Reset to the demo crate</button>`}
    </div>
    <div class="pane" data-pane="search">
      ${remote ? `<form id="searchForm" class="search"><span>${icon.search}</span><input name="q" type="search" placeholder="Artist, album, barcode or cat. no." autocomplete="off"></form><div id="results" class="results"><p class="muted">Results show the release’s full-size scan once added. Nothing below ${MIN_COVER}px is kept without a warning.</p></div>` : offline}
    </div>
    <div class="pane" data-pane="hand">
      <form id="handForm" class="form two">
        <label>Artist<input name="artist" required></label><label>Title<input name="title" required></label>
        <label>Year<input name="year" type="number" min="1900" max="2100"></label><label>Label<input name="label"></label>
        <label>Genre<input name="genre" placeholder="Jazz"></label><label>Format<input name="format" value="CD, Album"></label>
        <label>Case<select name="caseType"><option value="">Work it out from the format</option>${Object.entries(CASE_TYPES).map(([k, t]) => `<option value="${k}">${t.label} — ${t.hint}</option>`).join('')}</select></label>
        <label>Tray<select name="tray"><option value="">Guess from the year</option>${Object.entries(TRAYS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label class="span">Cover art <small>optional — ${MIN_COVER}px or larger. Without one, Spindle prints a house sleeve.</small><input name="cover" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <div class="span row"><label class="check"><input type="radio" name="status" value="have" checked> On the shelf</label><label class="check"><input type="radio" name="status" value="want"> Wantlist</label><span class="grow"></span><button class="btn accent" type="submit">Add disc</button></div>
      </form>
    </div>
  </div>`;
  const show = (t) => { $$('.tabs button', m).forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); $$('.pane', m).forEach((p) => (p.hidden = p.dataset.pane !== t)); };
  show(tab);
  gsap.fromTo(m, { opacity: 0 }, { opacity: 1, duration: 0.25 });
  gsap.fromTo($('.sheet', m), { y: 30 }, { y: 0, duration: 0.45, ease: 'power3.out' });

  m.onclick = async (e) => {
    if (e.target === m) return closeModal();
    const b = e.target.closest('button'); if (!b) return;
    if ('x' in b.dataset) closeModal();
    else if (b.dataset.tab) show(b.dataset.tab);
    else if ('demo' in b.dataset) { await store.resetToDemo(); closeModal(); toast('Demo crate restored.'); }
    else if (b.dataset.add) {
      const r = m._results?.[+b.dataset.i]; if (!r) return;
      b.disabled = true;
      try {
        const { duplicate } = await store.addItem({ ...r, status: b.dataset.add });
        b.closest('.res').classList.add('added'); toast(duplicate ? 'Already in your collection.' : b.dataset.add === 'want' ? 'Added to the wantlist.' : 'Added to the shelf.');
      } catch (err) { toast(err.message, 'bad'); b.disabled = false; }
    }
  };

  $('#importForm', m)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fm = e.target, bar = $('.progress', fm), msg = $('#importMsg', fm), btn = $('button[type=submit]', fm);
    btn.disabled = true; bar.hidden = false; msg.textContent = 'Asking Discogs…';
    try {
      const s = await store.discogs.importCollection({ username: fm.username.value.trim(), token: fm.token.value.trim(), wants: fm.wants.checked }, (st) => {
        bar.firstChild.style.width = (st.total ? (st.done / st.total) * 100 : 5) + '%';
        msg.textContent = `${st.phase === 'wantlist' ? 'Wantlist' : 'Collection'} — ${st.done} of ${st.total || '…'}`;
      });
      toast(`Imported ${s.added} release${s.added === 1 ? '' : 's'}.`); closeModal(); setView('shelf');
    } catch (err) { msg.textContent = err.message; btn.disabled = false; bar.hidden = true; }
  });

  $('#searchForm', m)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim(), box = $('#results', m); if (!q) return;
    box.innerHTML = '<p class="muted">Searching…</p>';
    try {
      const res = (m._results = await store.discogs.search(q));
      box.innerHTML = res.length ? res.map((r, i) => `<div class="res${r.owned ? ' added' : ''}"><img src="${esc(r.thumb || '')}" alt="" loading="lazy" referrerpolicy="no-referrer"><div class="t"><b>${esc(r.title)}</b><span>${esc(r.artist)}</span><small class="mono">${[r.year, r.label, r.format, r.country].filter(Boolean).map(esc).join(' · ')}</small></div><div class="acts"><button class="btn sm accent" data-add="have" data-i="${i}">${icon.plus} Shelf</button><button class="btn sm" data-add="want" data-i="${i}">Want</button></div></div>`).join('') : '<p class="muted">Nothing found. Try the catalogue number.</p>';
    } catch (err) { box.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  });

  $('#handForm', m).addEventListener('submit', async (e) => {
    e.preventDefault();
    const fm = e.target, file = fm.cover.files[0];
    try {
      const { item } = await store.addItem({ artist: fm.artist.value.trim(), title: fm.title.value.trim(), year: +fm.year.value || null, label: fm.label.value.trim(), genres: fm.genre.value.trim() ? [fm.genre.value.trim()] : [], format: fm.format.value.trim() || 'CD', status: fm.status.value, ...(fm.caseType.value ? { caseType: fm.caseType.value } : {}), ...(fm.tray.value ? { tray: fm.tray.value } : {}) });
      if (file) await handleCoverFile(file, item.id);
      closeModal(); toast('Added.'); setView(item.status === 'want' ? 'wants' : 'shelf');
    } catch (err) { toast(err.message, 'bad'); }
  });
}

/* ═════════ chrome ═════════ */
function bindChrome() {
  $$('.seg button').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
  $('#home').onclick = () => { ui.f = blankFilter(); setView('shelf'); };
  $('#btnFilter').onclick = () => ($('#filters').hidden ? openFilters() : closeFilters());
  $('#btnAdd').onclick = () => openModal();
  $('#empty').onclick = async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'clear') { ui.f = { ...blankFilter(), sort: ui.f.sort, desc: ui.f.desc }; refresh(); }
    else if (a === 'add') openModal(state.mode === 'remote' ? (ui.view === 'wants' ? 'search' : 'import') : 'hand');
    else if (a === 'demo') { toast('Loading the demo crate…'); await store.resetToDemo(); }
  };
  addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (e.key === 'Escape') {
      if (!$('#modal').hidden) closeModal(); else if (ui.detailId) closeDetail(); else if (!$('#filters').hidden) closeFilters(); else if (ui.view === 'stats') setView('shelf');
      document.activeElement?.blur?.(); return;
    }
    if (typing || !$('#modal').hidden) return;
    if (ui.detailId) {
      if (e.key === 'ArrowRight') stepDetail(1); else if (e.key === 'ArrowLeft') stepDetail(-1);
      else if (e.key === ' ' || e.key === 'Enter') { if (document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); stage.jewel.toggle(); syncCaseButtons(); } }
      else if (e.key.toLowerCase() === 'f') stage.jewel.flip();
    } else if (ui.view !== 'stats') {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d) { e.preventDefault(); stage.nudge(d[0], d[1]); }
      else if (e.key === '/') { e.preventDefault(); openFilters(); setTimeout(() => $('#q')?.focus(), 80); }
    }
  });
  addEventListener('error', (e) => { if (e.message) console.error('Spindle:', e.message); });
}

boot();
