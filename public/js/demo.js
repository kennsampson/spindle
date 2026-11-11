// demo.js — an invented crate of records, so the shelf can be explored before importing.
// Every artist, title and label here is fictional.
import { rng } from './covers.js';

const ARTISTS = [
  ['Halden Vey', 'Electronic', ['Ambient', 'Downtempo']],
  ['The Salt Antennas', 'Rock', ['Indie Rock', 'Shoegaze']],
  ['Mira Okonjo Quartet', 'Jazz', ['Post Bop', 'Modal']],
  ['Glasshouse Weather', 'Electronic', ['IDM', 'Glitch']],
  ['Tomás Brandl', 'Classical', ['Contemporary', 'Minimal']],
  ['Paper Satellites', 'Pop', ['Synth-pop', 'Dream Pop']],
  ['Ondine Marrow', 'Folk, World, & Country', ['Folk', 'Singer/Songwriter']],
  ['Kestrel & The Low Suns', 'Rock', ['Psychedelic Rock', 'Krautrock']],
  ['Nachtvogel', 'Electronic', ['Techno', 'Dub Techno']],
  ['Yuki Aramaki', 'Jazz', ['Fusion', 'City Pop']],
  ['Brother Ledger', 'Hip Hop', ['Boom Bap', 'Instrumental']],
  ['Las Mareas Lentas', 'Latin', ['Bolero', 'Cumbia']],
  ['Cold Harbour Choir', 'Rock', ['Post-Punk', 'New Wave']],
  ['Ives Lantern', 'Funk / Soul', ['Soul', 'Neo Soul']],
  ['Vessel Nine', 'Electronic', ['Drum n Bass', 'Jungle']],
  ['Soft Cartography', 'Pop', ['Indie Pop', 'Chamber Pop']],
  ['Dunmore Static', 'Rock', ['Noise Rock', 'Math Rock']],
  ['Aurelie Voss', 'Stage & Screen', ['Soundtrack', 'Score']],
];
const A = ['Low', 'Glass', 'Slow', 'Northern', 'Paper', 'Electric', 'Quiet', 'Salt', 'Night', 'Second', 'Distant', 'Velvet', 'Hollow', 'Bright', 'Borrowed', 'Winter', 'Static', 'Blue', 'Last', 'Small'];
const N = ['Tides', 'Rooms', 'Signals', 'Gardens', 'Weather', 'Machines', 'Hours', 'Maps', 'Windows', 'Engines', 'Rivers', 'Stations', 'Lanterns', 'Animals', 'Mirrors', 'Orchards', 'Circuits', 'Harbours', 'Letters', 'Fields'];
const T = ['Arrival', 'Half Light', 'Motorway Hymn', 'Kiln', 'Undertow', 'A Year of Sundays', 'Copper', 'Open Circuit', 'Ferry', 'The Long Room', 'Sleepwalk', 'Parallax', 'Tin Roof', 'Aerial', 'Lowlands', 'Echo Lake', 'Nine Bells', 'Soft Reset', 'Greenhouse', 'Departure', 'Marrow', 'Tessellate', 'Overpass', 'Halcyon', 'Driftwood', 'Signal Fire', 'Ghost Note', 'Vellum', 'Meridian', 'Afterimage'];
const LABELS = [['Tidewater', 'TDW'], ['Parallel Press', 'PP'], ['Kiln Editions', 'KILN'], ['Ostinato', 'OST'], ['Low Sun Recordings', 'LSR'], ['Nachtwerk', 'NW'], ['Foxglove & Wire', 'FGW'], ['Meridian Disc', 'MD']];
const FORMATS = ['CD, Album', 'CD, Album', 'CD, Album', 'CD, Album', 'CD, EP', '2×CD, Album', 'CD, Album, Reissue', 'CD, Compilation', 'CD, Album, Digipak', 'CD, Single'];
const COUNTRIES = ['UK', 'US', 'Germany', 'Japan', 'France', 'Europe', 'Canada', 'Mexico'];

export function demoCrate() {
  const r = rng(20240519), pick = (a) => a[Math.floor(r() * a.length)];
  const items = [], used = new Set(), discography = {};
  const mkTitle = () => { let t; do { t = r() < 0.3 ? pick(T) : `${pick(A)} ${pick(N)}`; } while (used.has(t)); used.add(t); return t; };
  const now = Date.now();
  ARTISTS.forEach(([artist, genre, styles], ai) => {
    const total = 3 + Math.floor(r() * 6), owned = Math.min(total, 2 + Math.floor(r() * 4)), wants = r() < 0.55 ? 1 : 0;
    const start = 1984 + Math.floor(r() * 30);
    const [label, code] = LABELS[(ai + Math.floor(r() * 2)) % LABELS.length];
    discography[artist] = [];
    let year = start;
    for (let k = 0; k < total; k++) {
      const title = mkTitle();
      year += k ? 1 + Math.floor(r() * 4) : 0;
      discography[artist].push({ id: `demo-${ai}-${k}`, title, year, type: 'master' });
      const status = k < owned ? 'have' : k < owned + wants ? 'want' : null;
      if (!status) continue;
      const fmt = pick(FORMATS), n = /EP/.test(fmt) ? 4 + Math.floor(r() * 2) : /Single/.test(fmt) ? 3 : /2×/.test(fmt) ? 16 + Math.floor(r() * 6) : 8 + Math.floor(r() * 6);
      const tu = new Set(), tracks = [];
      while (tracks.length < n) {
        const t = r() < 0.55 ? pick(T) : `${pick(A)} ${pick(N)}`; if (tu.has(t)) continue; tu.add(t);
        const sec = 110 + Math.floor(r() * (genre === 'Jazz' || genre === 'Electronic' ? 420 : 230));
        tracks.push({ pos: String(tracks.length + 1), title: t, dur: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` });
      }
      const spun = status === 'have' && r() < 0.72;
      items.push({
        id: `demo-${ai}-${k}`, discogsId: null, status, artist, title, year, label,
        catno: `${code} ${String(100 + Math.floor(r() * 880)).padStart(3, '0')}CD`, format: fmt, country: pick(COUNTRIES),
        genres: [genre], styles: styles.slice(0, 1 + Math.floor(r() * 2)), cover: null, coverSource: 'generated',
        tracks, rating: status === 'have' && r() < 0.7 ? 2 + Math.floor(r() * 4) : 0,
        notes: r() < 0.12 ? 'Found in a dollar bin. Booklet has a coffee ring on page four.' : '',
        plays: spun ? 1 + Math.floor(r() * r() * 40) : 0,
        lastPlayed: spun ? new Date(now - r() * 200 * 864e5).toISOString() : null,
        added: new Date(now - Math.pow(r(), 1.6) * 760 * 864e5).toISOString(), palette: null,
      });
    }
  });
  const goals = [
    { id: 'g1', title: 'A hundred discs on the shelf', field: 'any', value: '', target: 100 },
    { id: 'g2', title: 'Twenty jazz records', field: 'genre', value: 'Jazz', target: 20 },
    { id: 'g3', title: 'Fill out the nineties', field: 'decade', value: '1990', target: 25 },
  ];
  return { items, goals, discography };
}
