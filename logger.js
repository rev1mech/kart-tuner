// Reads one session from an Alfano or AiM MyChron file, entirely in the browser.
// Returns lap times plus the best lap as speed against distance, in metric units.
const N = 200; // points kept for the best-lap trace

const kmh = u => /mph|mi\/h/i.test(u) ? 1.609344 : /m\/s/i.test(u) ? 3.6 : 1;
const toC = (v, u) => /f/i.test(u) ? (v - 32) / 1.8 : v;
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

function csv(text) {
  const head = text.slice(0, 2000), cut = (head.match(/;/g) || []).length > (head.match(/,/g) || []).length ? ';' : ',';
  return text.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => {
    if (!l.includes('"')) return l.split(cut);
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) { const c = l[i]; if (c === '"') { if (q && l[i + 1] === '"') { cur += c; i++; } else q = !q; } else if (c === cut && !q) { out.push(cur); cur = ''; } else cur += c; }
    out.push(cur); return out;
  });
}
// 1:02.300, 01:02.8, 62.3
const clock = s => { const m = /^\s*(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d+)?)\s*$/.exec(s || ''); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + parseFloat(m[3].replace(',', '.')) : NaN; };
// Alfano writes 4,120 for 4120 rpm, and some regions write 87,43 for 87.43
const num = s => { s = String(s ?? '').trim(); if (s === '') return NaN; return /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? +s.replace(/,/g, '') : +s.replace(',', '.'); };
const dec = s => +String(s ?? '').trim().replace(',', '.');

// Alfano stores positions as millionths of a degree, or as plain degrees in some exports
const deg = x => { const n = dec(x); return Math.abs(n) > 180 ? n / 1e6 : n; };
// laps: [{sec, a, b}] where a..b index the sample arrays; s: {t, v, rpm, water, egt}
// Track map and corner stats. The map is the best lap in metres from the start line; no coordinates are kept.
// Every clean lap is timed through the same gates across the track, so laps on different lines still compare.
// Pairs are [fastest pass through that corner, middle value of the clean laps].
function driveOf(s, laps, clean, best) {
  const { t, v, la, lo } = s; if (!la || !lo || !v || clean.length < 3) return null;
  const good = i => Math.abs(la[i]) > .01 && Math.abs(la[i]) <= 90 && Math.abs(lo[i]) > .01 && Math.abs(lo[i]) <= 180;
  let o = best.a; while (o < best.b && !good(o)) o++; if (o >= best.b) return null;
  const kx = 111320 * Math.cos(la[o] * Math.PI / 180), ky = 110574;
  const run = l => { const X = [], Y = [], T = [], V = [], D = []; for (let i = l.a; i < l.b; i++) { if (!good(i) || !Number.isFinite(v[i])) continue; const x = (lo[i] - lo[o]) * kx, y = (la[i] - la[o]) * ky, n = X.length; if (n) { const q = Math.hypot(x - X[n - 1], y - Y[n - 1]); if (q < .05) continue; if (q > 60) return null; D.push(D[n - 1] + q); } else D.push(0); X.push(x); Y.push(y); T.push(t[i]); V.push(v[i]); } return X.length > 100 ? { X, Y, T, V, D, L: D.at(-1) } : null; };
  const B = run(best); if (!B || B.L < 200 || B.L > 30000) return null;
  const gx = [], gy = [], bv = []; for (let k = 0, i = 0; k <= N; k++) { const d = B.L * k / N; while (i < B.D.length - 2 && B.D[i + 1] < d) i++; const f = Math.min(1, (d - B.D[i]) / (B.D[i + 1] - B.D[i])); gx.push(B.X[i] + (B.X[i + 1] - B.X[i]) * f); gy.push(B.Y[i] + (B.Y[i + 1] - B.Y[i]) * f); bv.push(B.V[i] + (B.V[i + 1] - B.V[i]) * f); }
  const rows = [];
  for (const l of clean) {
    const R = run(l); if (!R || Math.abs(R.L / B.L - 1) > .05) continue;
    const T = Array(N + 1).fill(null), V = Array(N + 1).fill(null), t0 = t[l.a], fit = l.sec / ((t[l.b - 1] - t0) * (l.b - l.a) / (l.b - l.a - 1) || 1);
    for (let k = 1, from = 0; k < N; k++) {
      const ux = gx[k + 1] - gx[k - 1], uy = gy[k + 1] - gy[k - 1], u = Math.hypot(ux, uy) || 1, w = k / N; let hit = null;
      while (from < R.D.length - 2 && R.D[from] / R.L < w - .05) from++;
      for (let i = from; i < R.D.length - 1 && R.D[i] / R.L < w + .05; i++) {
        const p = ((R.X[i] - gx[k]) * ux + (R.Y[i] - gy[k]) * uy) / u, q = ((R.X[i + 1] - gx[k]) * ux + (R.Y[i + 1] - gy[k]) * uy) / u; if (!(p <= 0 && q > 0)) continue;
        const f = p / (p - q), x = R.X[i] + (R.X[i + 1] - R.X[i]) * f, y = R.Y[i] + (R.Y[i + 1] - R.Y[i]) * f, side = Math.hypot(x - gx[k], y - gy[k]);
        if (side < 15 && (!hit || side < hit.side)) hit = { side, t: R.T[i] + (R.T[i + 1] - R.T[i]) * f - t0, v: R.V[i] + (R.V[i + 1] - R.V[i]) * f };
      }
      if (hit) { T[k] = hit.t * fit; V[k] = hit.v; }
    }
    T[0] = 0; V[0] = R.V[0]; T[N] = l.sec; V[N] = R.V.at(-1);
    let miss = 0, ok = true; for (let k = 1; k < N; k++) if (T[k] === null) { miss++; let e = k; while (T[e] === null) e++; T[k] = T[k - 1] + (T[e] - T[k - 1]) / (e - k + 1); V[k] = V[k - 1] + (V[e] - V[k - 1]) / (e - k + 1); }
    for (let k = 1; k <= N; k++) if (T[k] < T[k - 1]) ok = false;
    if (ok && miss < N * .1) rows.push({ n: laps.indexOf(l) + 1, T, V });
  }
  if (rows.length < 3) return null;
  const mv = bv.map((_, k) => +median(rows.map(q => q.V[k])).toFixed(1)), at = corners(mv); if ( !at.length || at.length > 40) return null;
  const cut = [0]; for (let c = 1; c < at.length; c++) { let m = at[c - 1]; for (let k = at[c - 1]; k <= at[c]; k++) if (mv[k] > mv[m]) m = k; cut.push(m); } cut.push(N);
  const step = B.L / N, r1 = x => +x.toFixed(1), cs = at.map((a, c) => {
    const g0 = cut[c], g1 = cut[c + 1], z = rows.map(({ n, T, V }) => {
      let m = g0; for (let k = g0; k <= g1; k++) if (V[k] < V[m]) m = k; let p = g0; for (let k = g0; k <= m; k++) if (V[k] > V[p]) p = k;
      const cross = (from, to, lim, d) => { for (let k = from; d > 0 ? k < to : k > to; k++) if (d > 0 ? (V[k + 1] - lim) * (V[k] - lim) <= 0 && V[k + 1] !== V[k] : false) return (k + (lim - V[k]) / (V[k + 1] - V[k])) * step; return null; };
      return { n, st: T[g1] - T[g0], mn: V[m], br: cross(p, m, V[p] - 3, 1), gs: cross(m, g1, V[m] + 3, 1), en: V[g0], ex: V[g1] };
    }), F = z.reduce((p, q) => q.st < p.st ? q : p), pair = k => { const w = z.map(q => q[k]).filter(q => q !== null); return F[k] === null || w.length < 3 ? null : [r1(F[k]), r1(median(w))]; };
    let turn = 0; for (let k = Math.max(g0 + 1, a - 8); k < Math.min(g1, a + 8); k++) { const h0 = Math.atan2(gy[k] - gy[k - 1], gx[k] - gx[k - 1]), h1 = Math.atan2(gy[k + 1] - gy[k], gx[k + 1] - gx[k]); turn += ((h1 - h0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; }
    return { i: a, d: turn >= 0 ? 'L' : 'R', st: +F.st.toFixed(2), lost: +Math.max(0, median(z.map(q => q.st)) - F.st).toFixed(2), lap: F.n, mn: pair('mn'), br: pair('br'), gs: pair('gs'), en: pair('en') };
  });
  return { len: Math.round(B.L), x: gx.map(r1), y: gy.map(r1), v: bv.map(r1), n: rows.length, cs };
}

// Centrifugal clutch: with it locked, rpm / speed is constant, so anything above that ratio is slip.
// hold: rpm the engine sits at while the clutch slips at low speed; lock: rpm above which slip stays under 5%;
// sec: seconds of slip per clean lap while speeding up; top: slip in the upper-middle speeds; k: locked rpm per km/h
function clutchOf(s, laps, clean) {
  const { t, v, rpm } = s; if (!rpm || !v || rpm.length !== v.length) return null;
  const ds = []; for (let i = 1; i < Math.min(t.length, 400); i++) if (t[i] > t[i - 1]) ds.push(t[i] - t[i - 1]);
  if (!ds.length) return null;
  const dt = median(ds), h = Math.max(1, Math.round(.3 / dt)), from = laps[0].a, to = laps.at(-1).b, vm = Math.max(...clean.map(l => { let m = 0; for (let i = l.a; i < l.b; i++) if (v[i] > m && v[i] < 300) m = v[i]; return m; }));
  if (!(vm > 40)) return null;
  const fast = []; for (const l of clean) for (let i = l.a; i < l.b; i++) if (v[i] > vm * .85 && rpm[i] > 1500 && rpm[i] < 25000) fast.push(rpm[i] / v[i]);
  if (fast.length * dt < 5) return null;
  const k = median(fast), off = median(fast.map(x => Math.abs(x / k - 1))); if (off > .03) return null; // gears, or speed and rpm do not line up
  const slip = i => rpm[i] / (k * v[i]) - 1, up = i => i >= h && i + h < v.length && v[i + h] > v[i - h] + .6, low = [], bins = {}, mid = [];
  for (let i = from; i < to; i++) { if (!(v[i] > 12 && rpm[i] > 1500 && rpm[i] < 25000)) continue; const x = slip(i);
    if (v[i] < Math.min(43, vm * .5) && x > .2) low.push(rpm[i]);
    if (up(i)) { (bins[Math.floor(rpm[i] / 200) * 200] ||= []).push(x); if (v[i] > vm * .6 && v[i] < vm * .82) mid.push(x); } }
  const q = Object.keys(bins).map(Number).filter(x => bins[x].length * dt >= 1).sort((a, b) => b - a); let lock = null; for (const x of q) { if (median(bins[x]) >= .05) break; lock = x; }
  const sec = c => c.length ? c.reduce((z, l) => { let n = 0; for (let i = l.a; i < l.b; i++) if (v[i] > 16 && rpm[i] > 1500 && up(i) && slip(i) > .08) n++; return z + n * dt; }, 0) / c.length : null, half = Math.ceil(clean.length / 2), r2 = x => x === null ? null : +x.toFixed(2);
  const hist = Array(20).fill(0); let n = 0; for (const l of clean) for (let i = l.a; i < l.b; i++) if (up(i) && Math.abs(slip(i)) < .06) { const j = Math.floor((rpm[i] - 2600) / 200); if (j >= 0 && j < 20) { hist[j]++; n++; } }
  return { k: +k.toFixed(3), hold: low.length * dt >= 2 ? Math.round(median(low) / 10) * 10 : null, lock, sec: r2(sec(clean)), a: clean.length >= 6 ? r2(sec(clean.slice(0, half))) : null, b: clean.length >= 6 ? r2(sec(clean.slice(half))) : null, top: mid.length * dt >= 3 ? +median(mid).toFixed(3) : null, hist: n * dt >= 10 ? hist.map(x => Math.round(x / n * 1000)) : null };
}

function finish(meta, laps, s, notes = []) {
  laps = laps.filter(l => l.sec > 5 && l.sec < 1200);
  if (!laps.length) throw new Error('No complete laps in this file. The logger needs a beacon or a GPS start line set.');
  const mid = median(laps.map(l => l.sec)), ok = laps.filter(l => l.sec >= mid * .8), best = ok.reduce((p, l) => l.sec < p.sec ? l : p);
  const clean = ok.filter(l => l.sec <= best.sec * 1.07), out = { ...meta, laps: laps.map(l => +l.sec.toFixed(3)), best: +best.sec.toFixed(3), bestLap: laps.indexOf(best) + 1, clean: clean.map(l => laps.indexOf(l) + 1), notes };
  const top = (k, max) => { const a = s[k]; if (!a) return null; let m = -Infinity; for (const l of clean) for (let i = l.a; i < l.b; i++) { const x = a[i]; if (x > m && x < max) m = x; } return m > 0 ? +m.toFixed(1) : null; };
  out.vmax = top('v', 300); out.rpm = top('rpm', 25000); out.water = top('water', 200); out.egt = top('egt', 1100);
  if (out.vmax > 20 && best.b - best.a > 20) {
    const { t, v } = s, d = [0], n = best.b - best.a;
    for (let i = 1; i < n; i++) { const j = best.a + i; d[i] = d[i - 1] + Math.max(0, (v[j] || 0) + (v[j - 1] || 0)) / 7.2 * Math.max(0, t[j] - t[j - 1]); }
    const L = d[n - 1], k = best.sec / ((t[best.b - 1] - t[best.a]) || 1), tv = [], tt = [];
    for (let p = 0, i = 0; p <= N; p++) { const x = L * p / N; while (i < n - 2 && d[i + 1] < x) i++; const f = d[i + 1] > d[i] ? Math.min(1, (x - d[i]) / (d[i + 1] - d[i])) : 0, j = best.a + i; tv.push(+(v[j] + (v[j + 1] - v[j]) * f).toFixed(1)); tt.push(+((t[j] + (t[j + 1] - t[j]) * f - t[best.a]) * k).toFixed(2)); }
    // Only trust the trace if time runs forward, spans the lap, and speed never goes missing
    const forward = tt.every((x, i) => Number.isFinite(x) && (!i || x >= tt[i - 1])), spans = Math.abs(t[best.b - 1] - t[best.a] - best.sec) < best.sec * .03 + .3;
    if (L > 100 && forward && spans && tv.every(Number.isFinite)) out.trace = { len: Math.round(L), v: tv, t: tt };
  }
  // middle temperature in the first and second half of the clean laps
  const hot = k => { if (!s[k] || clean.length < 4) return null; const m = L => median(L.flatMap(l => s[k].slice(l.a, l.b)).filter(x => x > 5 && x < 1100)), h = clean.length >> 1, a = m(clean.slice(0, h)), b = m(clean.slice(-h)); return a && b ? [Math.round(a), Math.round(b)] : null; };
  const he = hot('egt'), hw = hot('water'); if (he || hw) out.heat = { egt: he, water: hw };
  if (s.al) { const a = median(s.al.slice(best.a, best.b).filter(Number.isFinite)); if (a && a > -430 && a < 4500) out.alt = Math.round(a); } // metres
  if (out.trace) { try { out.drive = driveOf(s, laps, clean, best); } catch { out.drive = null; } }
  if (out.trace) { try { out.clutch = clutchOf(s, laps, clean); } catch { out.clutch = null; } }
  if (!out.trace) { out.vmax = null; out.notes.push('The speed data in this file was missing or did not add up, so only lap times and engine figures were kept.'); }
  return out;
}
const find = (t, x) => { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < x) a = m + 1; else b = m; } return a; };
const date = (d, t) => { const x = Date.parse(`${d} ${t || ''}`); return Number.isFinite(x) ? x : null; };

function aimCsv(rows) {
  const h = {}; let i = 0;
  for (; i < rows.length && !/^time$/i.test((rows[i][0] || '').trim()) || (rows[i] && /\d/.test(rows[i][1] || '') && !/speed|rpm|temp|gps|acc/i.test(rows[i].join())); i++) h[(rows[i][0] || '').trim().toLowerCase()] = rows[i].slice(1).map(x => x.trim());
  if (i >= rows.length) throw new Error('This Race Studio CSV has no data table. Export it again with all channels.');
  const names = rows[i].map(x => x.trim().replace(/_/g, ' ')), units = (rows[i + 1] || []).map(x => x.trim()), col = r => names.findIndex(n => r.test(n));
  let vi = col(/^gps speed$/i); if (vi < 0) vi = col(/speed/i);
  const ix = { v: vi, rpm: col(/rpm/i), water: col(/water|h2o|coolant|^cht|head temp/i), egt: col(/exhaust|egt/i), la: col(/^(gps )?latitude$/i), lo: col(/^(gps )?longitude$/i) }, s = { t: [] };
  for (const k in ix) if (ix[k] >= 0) s[k] = [];
  for (const r of rows.slice(i + 2)) { const t = parseFloat(r[0]); if (!Number.isFinite(t)) continue; s.t.push(t); for (const k in ix) if (ix[k] >= 0) { const x = parseFloat(r[ix[k]]), u = units[ix[k]] || ''; s[k].push(k === 'v' ? x * kmh(u) : k === 'rpm' || k === 'la' || k === 'lo' ? x : toC(x, u.replace(/[^a-z]/gi, ''))); } }
  const marks = (h['beacon markers'] || []).map(parseFloat).filter(Number.isFinite), end = parseFloat(h.duration?.[0]) || s.t.at(-1), cuts = [0, ...marks];
  if (!marks.length || marks.at(-1) < end - .05) cuts.push(end);
  let laps = cuts.slice(1).map((e, n) => ({ sec: e - cuts[n], a: find(s.t, cuts[n]), b: Math.min(s.t.length, find(s.t, e)) }));
  if (laps.length > 2) laps = laps.slice(1, -1); // drop the out lap and the unfinished last one
  return finish({ src: 'AiM MyChron', track: h.venue?.[0] || h.session?.[0] || '', driver: h.racer?.[0] || h.user?.[0] || '', when: date(h.date?.[0], h.time?.[0]) }, laps, s);
}

async function aimXrk(bytes) {
  const { parseXrk } = await import('./vendor/aim-xrk/index.js'); let log;
  try { log = parseXrk(bytes); } catch (e) { throw new Error('This MyChron file could not be read. Open it in Race Studio 3, export CSV, and import that.'); }
  const all = Object.values(log.channels), ch = r => all.find(c => r.test(c.name.replace(/_/g, ' ')) && c.values.length > 1);
  const sp = ch(/^gps speed$/i) || ch(/speed/i), base = sp || ch(/rpm/i), s = { t: [] };
  if (base) {
    s.t = Array.from(base.timecodes, x => x / 1000);
    const put = (k, c, f) => { if (!c) return; let j = 0; const T = c.timecodes; s[k] = s.t.map(t => { while (j < T.length - 1 && T[j + 1] <= t * 1000) j++; return f(c.values[j]); }); };
    put('v', sp, x => x * kmh(sp.units)); put('rpm', ch(/rpm/i), x => x); put('la', ch(/^gps latitude$/i), x => x); put('lo', ch(/^gps longitude$/i), x => x);
    const w = ch(/water|h2o|coolant|^cht|head temp/i), e = ch(/exhaust|egt/i); put('water', w, x => toC(x, (w.units || '').replace(/[^a-z]/gi, ''))); put('egt', e, x => toC(x, (e.units || '').replace(/[^a-z]/gi, '')));
  }
  let laps = log.laps.map(l => ({ sec: (l.endTime - l.startTime) / 1000, a: find(s.t, l.startTime / 1000), b: find(s.t, l.endTime / 1000) }));
  if (laps.length > 2) laps = laps.slice(1, -1);
  const m = log.metadata;
  return finish({ src: 'AiM MyChron', track: String(m.Venue || ''), driver: String(m.Driver || ''), when: date(m['Log Date'], m['Log Time']) }, laps, s);
}

// "Classic Excel" CSV shared from the Alfano ADA app: one table, lap number and time on each lap's first row
function alfanoCsv(rows) {
  const H = rows[0].map(x => x.trim().toLowerCase()), c = n => H.indexOf(n), s = { t: [], v: [], rpm: [], T1: [], T2: [], la: [], lo: [] }, laps = [];
  const cl = n => H.findIndex(h => h.startsWith(n)), I = { lap: c('lap'), sec: c('time lap'), t: c('absolute time'), v: c('speed gps'), v2: c('speed rear'), rpm: c('rpm'), T1: c('t1'), T2: c('t2') };
  for (const r of rows.slice(1)) {
    if (r.length < 5) continue; const n = s.t.length;
    if ((r[I.lap] || '').trim()) { if (laps.length) laps.at(-1).b = n; const x = r[I.sec]; laps.push({ sec: /:/.test(x) ? clock(x) : dec(x), a: n, b: n }); }
    s.t.push(I.t >= 0 ? dec(r[I.t]) : n / 100); s.v.push(dec(r[I.v]) || dec(r[I.v2]) || 0); s.rpm.push(num(r[I.rpm])); s.la.push(deg(r[cl('lat')])); s.lo.push(deg(r[cl('lon')])); s.T1.push(num(r[I.T1])); s.T2.push(num(r[I.T2]));
  }
  if (laps.length) laps.at(-1).b = s.t.length;
  temps(s); return finish({ src: 'Alfano', track: '', driver: '', when: null }, laps, s);
}
// Alfano does not say what T1 and T2 are plugged into, so judge by how hot they get
function temps(s) { for (const k of ['T1', 'T2']) { const a = s[k]; let m = 0; for (const x of a) if (x > m && x < 1100) m = x; if (m > 200) s.egt = s.egt || a; else if (m > 5) s.water = s.water || a; } }

// Raw ZIP from the ADA app: LAP_n CSVs with whole-number values, plus an SN summary with the lap times
function alfanoZip(files) {
  const names = Object.keys(files), base = n => n.split('/').pop(), sn = names.filter(n => /^SN.*\.csv$/i.test(base(n)));
  if (sn.length > 1) throw new Error('This ZIP holds several Alfano sessions. Import one session at a time.');
  const lapf = names.map(n => [+(/^LAP_(\d+)_/i.exec(base(n)) || [])[1], n]).filter(x => x[0]).sort((a, b) => a[0] - b[0]);
  if (!lapf.length) throw new Error('No LAP files in this ZIP. Share the session from the Alfano ADA app as CSV and try again.');
  const S = sn.length ? csv(files[sn[0]]) : [], m = S[0] || [], hz = +m[18] >= 1 && +m[18] <= 100 ? +m[18] : 10, times = new Map();
  for (const r of S.slice(2)) if (+r[0] && +r[1]) times.set(+r[0], +r[1] / 1000);
  const s = { t: [], v: [], rpm: [], T1: [], T2: [], la: [], lo: [], al: [] }, laps = [];
  for (const [n, f] of lapf) {
    const R = csv(files[f]), H = R[0].map(x => x.trim().toLowerCase()), c = k => H.indexOf(k), a = s.t.length;
    for (const r of R.slice(1)) { if (r.length < 5) continue; s.t.push(s.t.length / hz); s.v.push((+r[c('speed gps')] || +r[c('speed rear')] || 0) / 10); s.rpm.push(+r[c('rpm')]); s.la.push(deg(r[c('lat.')])); s.lo.push(deg(r[c('lon.')])); s.al.push(+r[c('altitude')] / 10); s.T1.push(+r[c('t1')] / 10); s.T2.push(+r[c('t2')] / 10); }
    if (!sn.length || times.has(n)) laps.push({ sec: times.get(n) ?? (s.t.length - a) / hz, a, b: s.t.length });
  }
  if (!sn.length && laps.length > 1) laps.pop();
  const D = /^(\d\d)-(\d\d)-(\d{4})$/.exec(m[0] || ''), T = /^(\d\d):(\d\d)/.exec(m[1] || '');
  temps(s); return finish({ src: 'Alfano', track: (m[4] || '').trim(), driver: (m[5] || '').trim(), when: D ? +new Date(+D[3], D[2] - 1, +D[1], T ? +T[1] : 12, T ? +T[2] : 0) : null }, laps, s, sn.length ? [] : ['Lap times were estimated to 0.1 s because the summary file is missing.']);
}

async function unzip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This ZIP is damaged or incomplete.');
  const out = {}; let p = dv.getUint32(e + 16, true), total = 0;
  for (let n = dv.getUint16(e + 10, true); n--;) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('This ZIP is damaged or incomplete.');
    const how = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), at = dv.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)), flag = dv.getUint16(p + 8, true);
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    if (!/\.(csv|xrk|xrz)$/i.test(name) || /__MACOSX/.test(name)) continue;
    if (flag & 1) throw new Error('This ZIP has a password. Export it without one.');
    const from = at + 30 + dv.getUint16(at + 26, true) + dv.getUint16(at + 28, true), raw = u8.subarray(from, from + size);
    const body = how === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    total += body.length; if (total > 3e8) throw new Error('This ZIP is too large to open here.');
    out[name] = body;
  }
  return out;
}
const text = u8 => { try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('windows-1252').decode(u8); } };

export async function readLogger(name, u8) {
  if (u8[0] === 0x50 && u8[1] === 0x4b) {
    const z = await unzip(u8), n = Object.keys(z);
    if (n.some(x => /(^|\/)LAP_\d+_/i.test(x))) return alfanoZip(Object.fromEntries(n.filter(x => /\.csv$/i.test(x)).map(x => [x, text(z[x])])));
    if (n.length === 1) return readLogger(n[0], z[n[0]]);
    throw new Error(n.length ? 'This ZIP holds several files. Import them one at a time.' : 'No Alfano or MyChron session in this ZIP.');
  }
  if (/\.(xrk|xrz)$/i.test(name) || (u8[0] === 0x3c && u8[1] === 0x68)) return aimXrk(u8);
  if (/\.drk$/i.test(name)) throw new Error('.drk is an older AiM format. Open it in Race Studio, export CSV, and import that.');
  const t = text(u8), rows = csv(t), top = t.slice(0, 1500);
  if (/aim csv file/i.test(top)) return aimCsv(rows);
  if (/time lap/i.test(rows[0]?.join() || '') && /speed gps/i.test(rows[0].join())) return alfanoCsv(rows);
  if (/^LAP_\d+_/i.test(name) || /^partiel,/i.test(top)) throw new Error('That is one lap of an Alfano session. Import the whole ZIP from the ADA app.');
  throw new Error('Not a file this app knows. Use an Alfano ZIP or CSV, a MyChron .xrk or .xrz, or a Race Studio CSV.');
}
// Speed low points on a trace: one per corner
export function corners(v) { const o = []; for (let i = 4; i < v.length - 4; i++) { const w = v.slice(i - 4, i + 5); if (v[i] === Math.min(...w) && !(o.length && i - o.at(-1) < 5)) { const l = Math.max(...v.slice(Math.max(0, i - 25), i)), r = Math.max(...v.slice(i, i + 26)); if (Math.min(l, r) - v[i] > 4) o.push(i); } } return o; }
