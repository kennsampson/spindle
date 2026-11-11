// stats.js — the Stats room: numbers, timeline, genre disc, colour strip, leaderboards,
// catalogue health, artist completeness, goals and the wantlist.
import gsap from 'gsap';
import { state, saveGoals, addItem, updateItem, discogs } from './store.js';
import { paletteOf, hueOf, thumbEl } from './covers.js';
import { esc, $, $$, tally, decadeOf, formatKey, runtimeOf, fmtRuntime, needsArt, toast, icon, ago } from './util.js';

const CAT = ['#ff4d2e', '#ffb347', '#f2e36b', '#7bdcb5', '#5ac8fa', '#8e7dff', '#ff7eb6', '#c9c2b0', '#6b665c'];
const norm = (s) => s.toLowerCase().replace(/\(.*?\)|[^a-z0-9]+/g, '');
const ring = (pct, size = 64, sw = 6) => {
  const r = (size - sw) / 2, c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${sw}"/><circle class="ring-v" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--accent)" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${c}" data-off="${c * (1 - Math.min(1, pct))}" stroke-dashoffset="${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
};

export function goalProgress(goal, have) {
  const v = goal.value;
  const n = have.filter((it) => goal.field === 'any' ? true : goal.field === 'genre' ? (it.genres || []).includes(v)
    : goal.field === 'decade' ? decadeOf(it.year) === Number(v) : goal.field === 'format' ? formatKey(it.format) === v : it[goal.field] === v).length;
  return { n, pct: goal.target ? n / goal.target : 0 };
}

let completenessArtist = null;

export function renderStats(root, ctx) {
  const all = state.items, have = all.filter((i) => i.status === 'have'), wants = all.filter((i) => i.status === 'want');
  const scroll = root.scrollTop;
  if (!have.length) {
    root.innerHTML = `<div class="stats-inner"><p class="eyebrow">Stats</p><h2 class="display">Nothing to count yet.</h2><p class="lede">Add a few discs and this room fills up with timelines, colours and goals.</p></div>`;
    return;
  }
  const years = have.map((i) => i.year).filter(Boolean), minY = Math.min(...years), maxY = Math.max(...years);
  const runtime = have.reduce((a, i) => a + runtimeOf(i), 0), withTracks = have.filter((i) => i.tracks?.length).length;
  const estRuntime = withTracks ? (runtime / withTracks) * have.length : 0;
  const artists = tally(have, (i) => i.artist), labels = tally(have, (i) => i.label), genres = tally(have, (i) => i.genres);
  const byYear = new Map(tally(have, (i) => i.year));
  const maxYear = Math.max(...byYear.values());
  const spun = have.filter((i) => i.plays > 0).sort((a, b) => b.plays - a.plays), unspun = have.filter((i) => !i.plays);
  const totalSpins = have.reduce((a, i) => a + (i.plays || 0), 0);
  const avgYear = years.length ? Math.round(years.reduce((a, b) => a + b, 0) / years.length) : null;

  /* genre disc geometry */
  const top = genres.slice(0, 8), restN = genres.slice(8).reduce((a, g) => a + g[1], 0);
  const slices = restN ? [...top, ['Everything else', restN]] : top;
  const gTotal = slices.reduce((a, g) => a + g[1], 0), R = 78, C = 2 * Math.PI * R;
  let acc = 0;
  const arcs = slices.map(([g, n], i) => { const len = (n / gTotal) * C, o = acc; acc += len; return `<circle class="arc" data-g="${esc(g)}" data-n="${n}" cx="110" cy="110" r="${R}" fill="none" stroke="${CAT[i]}" stroke-width="46" stroke-dasharray="${Math.max(0, len - 2)} ${C}" stroke-dashoffset="${-o}" transform="rotate(-90 110 110)"/>`; }).join('');

  /* health */
  const health = [
    ['Proper artwork', have.filter((i) => !needsArt(i)).length, 'needsArt'],
    ['Tracklists', withTracks], ['Rated', have.filter((i) => i.rating).length], ['Spun at least once', spun.length],
  ];

  /* acquisition rhythm — last 24 months */
  const months = []; const now = new Date();
  for (let k = 23; k >= 0; k--) { const d = new Date(now.getFullYear(), now.getMonth() - k, 1); months.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en', { month: 'short', year: '2-digit' }), n: 0 }); }
  const mi = new Map(months.map((m) => [m.key, m]));
  for (const it of have) { const d = new Date(it.added), m = mi.get(`${d.getFullYear()}-${d.getMonth()}`); if (m) m.n++; }
  const maxM = Math.max(1, ...months.map((m) => m.n));

  const colours = [...have].sort((a, b) => hueOf(a) - hueOf(b));
  const compArtists = artists.filter((a) => a[0] !== 'Various').slice(0, 10);
  if (!completenessArtist || !compArtists.some((a) => a[0] === completenessArtist)) completenessArtist = compArtists[0]?.[0] || null;
  const bars = (rows, field) => { const mx = rows[0]?.[1] || 1; return rows.slice(0, 7).map(([k, n]) => `<button class="bar-row" data-filter="${field}" data-v="${esc(k)}"><span class="bar-label">${esc(k || '—')}</span><span class="bar-track"><i style="width:${(n / mx) * 100}%"></i></span><span class="bar-n mono">${n}</span></button>`).join(''); };

  root.innerHTML = `
  <div class="stats-inner">
    <p class="eyebrow">Stats · ${state.mode === 'remote' ? 'live from your shelf' : 'demo crate'}</p>
    <h2 class="display"><span class="count" data-to="${have.length}">0</span> discs, <span class="count" data-to="${artists.length}">0</span> artists, <em>${minY === maxY ? minY : `${minY}–${maxY}`}</em>.</h2>

    <div class="facts">
      <div><b class="count" data-to="${Math.round(estRuntime / 3600)}">0</b><span>hours of music${withTracks < have.length ? ' (est.)' : ''}</span><small>${(estRuntime / 86400).toFixed(1)} days back to back</small></div>
      <div><b>${(have.length * 0.0104).toFixed(2)} m</b><span>of shelf, spine to spine</span><small>${(have.length * 0.095).toFixed(1)} kg of polycarbonate</small></div>
      <div><b class="count" data-to="${labels.length}">0</b><span>labels</span><small>${esc(labels[0]?.[0] || '—')} leads with ${labels[0]?.[1] || 0}</small></div>
      <div><b>${avgYear || '—'}</b><span>is your average year</span><small>${totalSpins} spins logged</small></div>
    </div>

    <section class="card wide">
      <header><h3>The timeline</h3><p>Every year on the shelf. Tap a spine to pull that year.</p></header>
      <div class="timeline" style="--n:${maxY - minY + 1}">
        ${Array.from({ length: maxY - minY + 1 }, (_, k) => { const y = minY + k, n = byYear.get(y) || 0; return `<button class="yr${n ? '' : ' nil'}" data-filter="year" data-v="${y}" style="--h:${n / maxYear}" data-tip="${y} · ${n} disc${n === 1 ? '' : 's'}"><i></i>${y % 10 === 0 || k === 0 ? `<span>${y}</span>` : ''}</button>`; }).join('')}
      </div>
    </section>

    <section class="card">
      <header><h3>Genre disc</h3><p>Hover a band, tap to filter.</p></header>
      <div class="gdisc">
        <svg viewBox="0 0 220 220" width="220" height="220"><circle cx="110" cy="110" r="104" fill="none" stroke="var(--line)"/>${arcs}<circle cx="110" cy="110" r="52" fill="var(--ink)" stroke="var(--line)"/><circle cx="110" cy="110" r="9" fill="none" stroke="var(--line)"/></svg>
        <div class="gdisc-c"><b id="gN">${have.length}</b><span id="gL">discs</span></div>
        <ul class="legend">${slices.map(([g, n], i) => `<li><button data-filter="genre" data-v="${esc(g)}" ${g === 'Everything else' ? 'disabled' : ''}><i style="background:${CAT[i]}"></i>${esc(g)}<span class="mono">${n}</span></button></li>`).join('')}</ul>
      </div>
    </section>

    <section class="card">
      <header><h3>Most collected</h3><p>Artists and labels you keep coming back to.</p></header>
      <div class="tabs" role="tablist"><button class="on" data-tab="artists">Artists</button><button data-tab="labels">Labels</button></div>
      <div class="bars" data-pane="artists">${bars(artists, 'artist')}</div>
      <div class="bars" data-pane="labels" hidden>${bars(labels, 'label')}</div>
    </section>

    <section class="card wide">
      <header><h3>The colour of your shelf</h3><p>Each disc reduced to its loudest colour, sorted around the wheel.</p></header>
      <div class="colours">${colours.map((it) => `<button data-open="${it.id}" style="background:${(paletteOf(it) || ['#2a2824'])[0]}" data-tip="${esc(it.artist)} — ${esc(it.title)}"></button>`).join('')}</div>
    </section>

    <section class="card">
      <header><h3>On rotation</h3><p>${unspun.length} of ${have.length} have never been logged as played.</p></header>
      <ol class="spins">${spun.slice(0, 5).map((it) => `<li><button data-open="${it.id}"><span class="t">${esc(it.title)}<small>${esc(it.artist)}</small></span><span class="mono">${it.plays}×</span></button></li>`).join('') || '<li class="muted">Log a spin from any disc to start a chart.</li>'}</ol>
      ${unspun.length ? `<button class="btn" id="dust">${icon.disc} Dust one off</button><p class="hint" id="dustHint">Picks something you own and haven’t played.</p>` : ''}
    </section>

    <section class="card">
      <header><h3>Catalogue health</h3><p>How complete your records about your records are.</p></header>
      <div class="health">${health.map(([l, n, f]) => `<${f ? 'button data-filter="needsArt" data-v="1"' : 'div'} class="h-item">${ring(n / have.length)}<b>${Math.round((n / have.length) * 100)}%</b><span>${l}</span><small>${f && n < have.length ? `${have.length - n} need a better cover →` : `${n} of ${have.length}`}</small></${f ? 'button' : 'div'}>`).join('')}</div>
    </section>

    <section class="card wide">
      <header><h3>Collection completeness</h3><p>Pick an artist to see their discography against your shelf.</p></header>
      <div class="chips">${compArtists.map(([a, n]) => `<button class="chip${a === completenessArtist ? ' on' : ''}" data-comp="${esc(a)}">${esc(a)} <span class="mono">${n}</span></button>`).join('')}</div>
      <div id="comp" class="comp"><p class="muted">Loading discography…</p></div>
    </section>

    <section class="card wide">
      <header><h3>Goals</h3><p>Targets that fill themselves in as the shelf grows.</p></header>
      <div class="goals">
        ${state.goals.map((g) => { const p = goalProgress(g, have); return `<div class="goal${p.pct >= 1 ? ' done' : ''}">${ring(p.pct, 76, 7)}<div><b>${esc(g.title)}</b><span class="mono">${p.n} / ${g.target}${p.pct >= 1 ? ' · done' : ''}</span></div><button class="x" data-delgoal="${g.id}" aria-label="Remove goal">${icon.close}</button></div>`; }).join('')}
        <form class="goal new" id="goalForm">
          <b>New goal</b>
          <div class="row"><span>Own</span><input name="target" type="number" min="1" max="99999" value="10" required aria-label="Target">
            <select name="field" aria-label="Kind"><option value="any">discs in total</option><option value="genre">in genre</option><option value="decade">from decade</option><option value="artist">by artist</option><option value="label">on label</option></select>
            <input name="value" list="goalValues" placeholder="…" hidden aria-label="Value"><datalist id="goalValues"></datalist></div>
          <button class="btn sm" type="submit">${icon.plus} Add goal</button>
        </form>
      </div>
    </section>

    <section class="card">
      <header><h3>Buying rhythm</h3><p>Discs added per month, last two years.</p></header>
      <div class="rhythm">${months.map((m) => `<i style="--a:${m.n / maxM}" data-tip="${m.label} · ${m.n} added"></i>`).join('')}</div>
      <div class="rhythm-x mono"><span>${months[0].label}</span><span>${months[23].label}</span></div>
    </section>

    <section class="card">
      <header><h3>Wantlist</h3><p>${wants.length ? `${wants.length} still out there.` : 'Empty. Either very disciplined or very finished.'}</p></header>
      <ul class="wants">${wants.slice(0, 8).map((it) => `<li data-id="${it.id}"><span class="th"></span><button class="t" data-open="${it.id}">${esc(it.title)}<small>${esc(it.artist)}${it.year ? ' · ' + it.year : ''}</small></button><button class="btn sm" data-got="${it.id}">${icon.check} Got it</button></li>`).join('')}</ul>
      ${wants.length > 8 ? `<button class="btn" data-goto="wants">See all ${wants.length} on the wall</button>` : ''}
    </section>
    <div id="tip" class="tip mono" hidden></div>
  </div>`;
  root.scrollTop = scroll;

  /* thumbnails */
  $$('.wants li', root).forEach((li) => { const it = wants.find((w) => w.id === li.dataset.id); if (it) $('.th', li).append(thumbEl(it, 44)); });

  /* entrance motion */
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !root.dataset.seen) {
    gsap.fromTo($$('.card, .facts > div', root), { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, stagger: 0.05, ease: 'power3.out', clearProps: 'transform' });
    gsap.fromTo($$('.yr i', root), { scaleY: 0 }, { scaleY: 1, duration: 0.8, stagger: 0.012, ease: 'power3.out', delay: 0.25 });
    gsap.fromTo($$('.bar-track i', root), { scaleX: 0 }, { scaleX: 1, duration: 0.8, stagger: 0.04, ease: 'power3.out', delay: 0.3 });
    $$('.count', root).forEach((el) => { const o = { v: 0 }; gsap.to(o, { v: +el.dataset.to, duration: 1.4, ease: 'power2.out', onUpdate: () => (el.textContent = Math.round(o.v)) }); });
    root.dataset.seen = '1';
  } else $$('.count', root).forEach((el) => (el.textContent = el.dataset.to));
  $$('.ring-v', root).forEach((el) => gsap.to(el, { attr: { 'stroke-dashoffset': el.dataset.off }, duration: 1.1, ease: 'power3.out', delay: 0.2 }));

  /* tooltips */
  const tip = $('#tip', root);
  root.onpointermove = (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (!t) { tip.hidden = true; return; }
    tip.hidden = false; tip.textContent = t.dataset.tip;
    tip.style.left = Math.min(innerWidth - 20, Math.max(20, e.clientX)) + 'px'; tip.style.top = e.clientY - 14 + 'px';
  };
  root.onpointerleave = () => (tip.hidden = true);

  /* genre disc hover */
  const gN = $('#gN', root), gL = $('#gL', root);
  $$('.arc', root).forEach((a) => {
    a.onpointerenter = () => { gN.textContent = a.dataset.n; gL.textContent = a.dataset.g; a.classList.add('hot'); };
    a.onpointerleave = () => { gN.textContent = have.length; gL.textContent = 'discs'; a.classList.remove('hot'); };
    a.onclick = () => a.dataset.g !== 'Everything else' && ctx.filter({ genres: [a.dataset.g] });
  });

  /* clicks */
  root.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.filter) {
      const v = b.dataset.v, f = b.dataset.filter;
      ctx.filter(f === 'year' ? { year: +v } : f === 'genre' ? { genres: [v] } : f === 'needsArt' ? { needsArt: true } : { [f]: v });
    } else if (b.dataset.open) ctx.open(b.dataset.open);
    else if (b.dataset.goto) ctx.goto(b.dataset.goto);
    else if (b.dataset.tab) {
      $$('.tabs button', b.parentNode).forEach((x) => x.classList.toggle('on', x === b));
      $$('[data-pane]', b.closest('.card')).forEach((p) => (p.hidden = p.dataset.pane !== b.dataset.tab));
    } else if (b.id === 'dust') {
      const pickFrom = have.filter((i) => !i.plays), it = pickFrom[Math.floor(Math.random() * pickFrom.length)];
      if (it) ctx.open(it.id);
    } else if (b.dataset.got) {
      await updateItem(b.dataset.got, { status: 'have', added: new Date().toISOString() });
      toast('Moved to the shelf.');
    } else if (b.dataset.delgoal) saveGoals(state.goals.filter((g) => g.id !== b.dataset.delgoal));
    else if (b.dataset.comp) { completenessArtist = b.dataset.comp; $$('[data-comp]', root).forEach((x) => x.classList.toggle('on', x === b)); loadComp(); }
    else if (b.dataset.want) {
      const [title, year] = JSON.parse(b.dataset.want);
      const src = have.find((i) => i.artist === completenessArtist);
      await addItem({ status: 'want', artist: completenessArtist, title, year, genres: src?.genres || [], styles: src?.styles || [], label: '' });
      toast(`“${title}” added to the wantlist.`);
    }
  };

  /* goal form */
  const form = $('#goalForm', root), val = form.elements.value, dl = $('#goalValues', root);
  form.elements.field.onchange = () => {
    const f = form.elements.field.value; val.hidden = f === 'any'; val.value = '';
    const opts = f === 'genre' ? genres.map((g) => g[0]) : f === 'decade' ? [...new Set(years.map(decadeOf))].sort() : f === 'artist' ? artists.map((a) => a[0]) : f === 'label' ? labels.map((l) => l[0]) : [];
    val.placeholder = f === 'decade' ? '1990' : f; dl.innerHTML = opts.map((o) => `<option value="${esc(o)}">`).join('');
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const f = form.elements.field.value, v = val.value.trim(), target = Math.max(1, +form.elements.target.value || 1);
    if (f !== 'any' && !v) { val.focus(); return; }
    const title = f === 'any' ? `${target} discs on the shelf` : f === 'genre' ? `${target} ${v} records` : f === 'decade' ? `${target} from the ${v}s` : f === 'artist' ? `${target} by ${v}` : `${target} on ${v}`;
    saveGoals([...state.goals, { id: 'g' + Date.now().toString(36), title, field: f, value: f === 'decade' ? String(decadeOf(+v) || v) : v, target }]);
  };

  /* completeness */
  async function loadComp() {
    const box = $('#comp', root), artist = completenessArtist;
    if (!artist) { box.innerHTML = '<p class="muted">Add a few records by the same artist to compare against their discography.</p>'; return; }
    box.innerHTML = '<p class="muted">Loading discography…</p>';
    let list = null;
    try { list = await discogs.artistReleases(have.find((i) => i.artist === artist)); } catch (err) { box.innerHTML = `<p class="muted">${esc(err.message)}</p>`; return; }
    if (artist !== completenessArtist || !box.isConnected) return;
    if (!list?.length) { box.innerHTML = `<p class="muted">No discography on file for ${esc(artist)}${state.mode === 'remote' ? ' — records added by hand have no Discogs artist to look up.' : '.'}</p>`; return; }
    const mine = new Map(all.filter((i) => i.artist === artist).map((i) => [norm(i.title), i]));
    const rows = list.map((r) => ({ ...r, own: mine.get(norm(r.title)) }));
    const owned = rows.filter((r) => r.own?.status === 'have').length;
    box.innerHTML = `<div class="comp-head">${ring(owned / rows.length, 84, 8)}<div><b>${owned} of ${rows.length}</b><span>${esc(artist)} releases on your shelf</span></div></div>
      <ol class="comp-list">${rows.map((r) => `<li class="${r.own ? r.own.status : 'miss'}"><i></i><span class="mono">${r.year || '—'}</span>${r.own ? `<button class="t" data-open="${r.own.id}">${esc(r.title)}</button><em>${r.own.status === 'have' ? 'on the shelf' : 'wanted'}</em>` : `<span class="t">${esc(r.title)}</span><button class="btn sm" data-want='${esc(JSON.stringify([r.title, r.year]))}'>${icon.plus} Want</button>`}</li>`).join('')}</ol>`;
    const rv = $('.ring-v', box); if (rv) gsap.to(rv, { attr: { 'stroke-dashoffset': rv.dataset.off }, duration: 1, ease: 'power3.out' });
  }
  loadComp();
  void ago;
}
