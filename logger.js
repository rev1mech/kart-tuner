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

// laps: [{sec, a, b}] where a..b index the sample arrays; s: {t, v, rpm, water, egt}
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
  const ix = { v: vi, rpm: col(/rpm/i), water: col(/water|h2o|coolant|^cht|head temp/i), egt: col(/exhaust|egt/i) }, s = { t: [] };
  for (const k in ix) if (ix[k] >= 0) s[k] = [];
  for (const r of rows.slice(i + 2)) { const t = parseFloat(r[0]); if (!Number.isFinite(t)) continue; s.t.push(t); for (const k in ix) if (ix[k] >= 0) { const x = parseFloat(r[ix[k]]), u = units[ix[k]] || ''; s[k].push(k === 'v' ? x * kmh(u) : k === 'rpm' ? x : toC(x, u.replace(/[^a-z]/gi, ''))); } }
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
    put('v', sp, x => x * kmh(sp.units)); put('rpm', ch(/rpm/i), x => x);
    const w = ch(/water|h2o|coolant|^cht|head temp/i), e = ch(/exhaust|egt/i); put('water', w, x => toC(x, (w.units || '').replace(/[^a-z]/gi, ''))); put('egt', e, x => toC(x, (e.units || '').replace(/[^a-z]/gi, '')));
  }
  let laps = log.laps.map(l => ({ sec: (l.endTime - l.startTime) / 1000, a: find(s.t, l.startTime / 1000), b: find(s.t, l.endTime / 1000) }));
  if (laps.length > 2) laps = laps.slice(1, -1);
  const m = log.metadata;
  return finish({ src: 'AiM MyChron', track: String(m.Venue || ''), driver: String(m.Driver || ''), when: date(m['Log Date'], m['Log Time']) }, laps, s);
}

// "Classic Excel" CSV shared from the Alfano ADA app: one table, lap number and time on each lap's first row
function alfanoCsv(rows) {
  const H = rows[0].map(x => x.trim().toLowerCase()), c = n => H.indexOf(n), s = { t: [], v: [], rpm: [], T1: [], T2: [] }, laps = [];
  const I = { lap: c('lap'), sec: c('time lap'), t: c('absolute time'), v: c('speed gps'), v2: c('speed rear'), rpm: c('rpm'), T1: c('t1'), T2: c('t2') };
  for (const r of rows.slice(1)) {
    if (r.length < 5) continue; const n = s.t.length;
    if ((r[I.lap] || '').trim()) { if (laps.length) laps.at(-1).b = n; const x = r[I.sec]; laps.push({ sec: /:/.test(x) ? clock(x) : dec(x), a: n, b: n }); }
    s.t.push(I.t >= 0 ? dec(r[I.t]) : n / 100); s.v.push(dec(r[I.v]) || dec(r[I.v2]) || 0); s.rpm.push(num(r[I.rpm])); s.T1.push(num(r[I.T1])); s.T2.push(num(r[I.T2]));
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
  const s = { t: [], v: [], rpm: [], T1: [], T2: [] }, laps = [];
  for (const [n, f] of lapf) {
    const R = csv(files[f]), H = R[0].map(x => x.trim().toLowerCase()), c = k => H.indexOf(k), a = s.t.length;
    for (const r of R.slice(1)) { if (r.length < 5) continue; s.t.push(s.t.length / hz); s.v.push((+r[c('speed gps')] || +r[c('speed rear')] || 0) / 10); s.rpm.push(+r[c('rpm')]); s.T1.push(+r[c('t1')] / 10); s.T2.push(+r[c('t2')] / 10); }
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
