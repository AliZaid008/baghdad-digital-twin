import { City, sunFor } from './city.js?v=20261225e';
import { gate, entrance, clearing, REPLACED } from './entrance.js?v=20261225e';

(() => {
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion:reduce)').matches;
const fmt = (v, d = 1) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hh = h => String(h).padStart(2, '0') + ':00';

// Iraq's 2025 summer peak demand (~55 GW, Ministry of Electricity / press) over ~46.1 million people (2024 census)
const IRAQ_PEAK_KW_PER_PERSON = 55e6 / 46.1e6;

const SCEN = [
  { id: 'mild', name: 'Mild day', tag: 'No heat', w: 'april', desc: 'The average April 2025 day, measured' },
  { id: 'normal', name: 'Normal summer day', tag: 'Baseline', w: 'july', desc: 'The average July 2025 day, measured' },
  { id: 'busy', name: 'Busy day', w: 'july', traffic: 1.35, desc: '35% more cars all day' },
  { id: 'rush', name: 'Rush hour', w: 'july', traffic: 1.6, desc: '60% more cars on the roads' },
  { id: 'weekend', name: 'Friday', w: 'july', weekend: true, desc: 'Weekend: 30% fewer cars' },
  { id: 'heatwave', name: 'Heatwave', w: 'hottest', desc: 'Real hottest day of 2025: 28 July' },
  { id: 'jam', name: 'Heat + traffic jam', w: 'hottest', traffic: 1.8, desc: 'Hottest day and 80% more cars' },
  { id: 'carfree', name: 'Car-free day', w: 'july', traffic: 0.5, desc: 'Half the usual traffic' },
  { id: 'winter', name: 'Winter day', w: 'january', desc: 'The average January 2025 day (heating not modelled)' },
];
const WNAME = { july: 'July 2025 average', april: 'April 2025 average', january: 'January 2025 average', hottest: '28 July 2025, the hottest day' };
const st = { scen: 'normal', trees: false, roofs: false, tr: 1, ht: 0, gr: 0, rf: 0, hour: 15, layer: 'temp', view: 'both' };
const MOBILE = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
let M, CAL = 1, R, BASE, playing = null, RUN_MS = 0, RAW_PP = 0;

// ---------------------------------------------------------------- loading
const lbar = $('#lbar'), lstat = $('#lstat');
async function load(url, share, label) {
  const r = await fetch(url);
  const total = +r.headers.get('Content-Length') || 0;
  const rd = r.body && r.body.getReader ? r.body.getReader() : null;
  if (!rd) return r.json();
  const parts = []; let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length;
    lstat.textContent = `${label}: ${(got / 1e6).toFixed(1)} MB${total && got <= total ? ' of ' + (total / 1e6).toFixed(1) + ' MB' : ''}`;
    lbar.style.width = (share[0] + (total && got <= total ? got / total : .9) * (share[1] - share[0])) + '%';
  }
  const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(all));
}

// ---------------------------------------------------------------- model helpers
function params(s, extra = {}, S0 = st) {
  return { traffic: (s.traffic || 1) * S0.tr, heat: (s.heat || 0) + S0.ht, weekend: !!s.weekend,
    green: (S0.trees ? 0.15 : 0) + S0.gr, roofs: Math.max(S0.roofs ? 0.6 : 0, S0.rf), calib: CAL, ...extra };
}
const CO2_T_PER_MWH = 0.518; // Iraq grid, 2020 (Ember/Statista)
const scenById = id => SCEN.find(s => s.id === id);
function runScen(s, over) { return TwinModel.run(M, M.weather[s.w].temp, over || params(s)); }
function combine(r, view) {
  const ds = view === 'karrada' || view === 'jadriyah' ? [view] : ['jadriyah', 'karrada'];
  const D = ds.map(d => r.dist[d]), pop = D.reduce((a, x) => a + x.pop, 0);
  const zn = ds.map(d => r.zones.filter(z => z.d === d).length), zt = zn.reduce((a, b) => a + b, 0);
  const wz = k => D.reduce((a, x, i) => a + x[k] * zn[i], 0) / zt;
  const wp = k => D.reduce((a, x) => a + x[k] * x.pop, 0) / pop;
  const mwH = Array.from({ length: 24 }, (_, h) => D.reduce((a, x) => a + x.hourly.mw[h], 0));
  const hz = k => Array.from({ length: 24 }, (_, h) => D.reduce((a, x, i) => a + x.hourly[k][h] * zn[i], 0) / zt);
  const tempH = hz('temp'), mwh = D.reduce((a, x) => a + x.mwh_day, 0);
  let hot = D[0], hd = ds[0]; D.forEach((x, i) => { if (x.hot_zone_t > hot.hot_zone_t) { hot = x; hd = ds[i]; } });
  return { peak_temp: Math.max(...D.map(x => x.peak_temp)), mean_temp: wz('mean_temp'), heat_hours: wp('heat_hours'), hours50: wp('hours50'),
    night_min: Math.min(...tempH), peak_hour: tempH.indexOf(Math.max(...tempH)),
    mean_traffic: wz('mean_traffic'), peak_mw: Math.max(...mwH), mwh_day: mwh, ac_share: D.reduce((a, x) => a + x.ac_share * x.mwh_day, 0) / mwh, co2_t: mwh * CO2_T_PER_MWH,
    mean_no2: wz('mean_no2'), over_who: wp('over_who'), pop, hot: { zone: hot.hot_zone, t: hot.hot_zone_t, d: hd },
    H: { temp: tempH, mw: mwH, traffic: hz('traffic'), no2: hz('no2') } };
}
const KPI = [
  { g: 'Heat' }, { k: 'peak_temp', l: 'Hottest air', u: '°C', d: 1 }, { k: 'night_min', l: 'Coolest hour (night relief)', u: '°C', d: 1 },
  { k: 'heat_hours', l: 'Hours above 45 °C', u: 'h/day', d: 1 }, { k: 'hours50', l: 'Hours above 50 °C', u: 'h/day', d: 1 },
  { g: 'Energy' }, { k: 'peak_mw', l: 'Peak power demand', u: 'MW', d: 0 }, { k: 'mwh_day', l: 'Electricity per day', u: 'MWh', d: 0 },
  { k: 'ac_share', l: 'Share used by air conditioning', u: '%', d: 0, pct: true }, { k: 'co2_t', l: 'CO₂ from that electricity', u: 't/day', d: 0 },
  { g: 'Traffic and air' }, { k: 'mean_traffic', l: 'Traffic (avg index)', u: '', d: 2 }, { k: 'mean_no2', l: 'NO₂ air pollution', u: 'µg/m³', d: 1 },
  { k: 'over_who', l: 'Residents above WHO NO₂ guideline', u: '%', d: 0, pct: true },
];
const KV = (c, q) => q.pct ? c[q.k] * 100 : c[q.k];

// ---------------------------------------------------------------- 3D city (drawn by city.js)
const canvas = $('#gl');
let R3 = null;
function initGL() {
  let c; try { c = new City(canvas, { mobile: MOBILE, still: RM }); } catch (e) { console.error(e); return null; }
  // phones can drop the 3D context when they run out of memory
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); document.body.classList.add('gl-lost'); });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  // a phone's address bar showing or hiding changes the height a little; resizing the canvas on every change makes it blink
  let lastW = innerWidth, lastH = innerHeight, rt = 0;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (innerWidth === lastW && MOBILE && Math.abs(innerHeight - lastH) < 140) return; lastW = innerWidth; lastH = innerHeight; c.resize(innerWidth, innerHeight); }, 150); });
  return c;
}
// picture quality steps down until the computer keeps up, and never below what stays readable
const QUALITY = [{ r: 1, sh: 1, leaf: 1, mir: 1 }, { r: .8, sh: 1, leaf: .7, mir: 1 }, { r: .7, sh: 1, leaf: .5, mir: 0 }, { r: .62, sh: 0, leaf: .35, mir: 0 }, { r: .5, sh: 0, leaf: .2, mir: 0 }];
let qual = 0;
function setQuality(i) { qual = Math.max(0, Math.min(QUALITY.length - 1, i)); const q = QUALITY[qual]; R3.leaf = q.leaf; R3.mirror = !!q.mir && !MOBILE; R3.U.uShOn.value = q.sh && !MOBILE ? 1 : 0; R3.shadowDirty = true; R3.setRatio(Math.max(.6, R3.maxRatio * q.r)); }

// colour ramps
const RAMPS = {
  temp: { lo: 25, hi: 54, t: 'Air temperature', u: '°C', stops: [[25, '#3c6d8f'], [33, '#8db5a8'], [40, '#f0e2c2'], [45, '#eb9a3e'], [49, '#d14e22'], [54, '#6b0f1c']] },
  traffic: { lo: 0, hi: 1.3, t: 'Traffic index', u: '', stops: [[0, '#4c5a63'], [.25, '#efe1c4'], [.6, '#eb9a3e'], [1, '#d14e22'], [1.3, '#6b0f1c']] },
  power: { lo: 0, hi: 1, t: 'Electricity use (share of the busiest zone)', u: '', stops: [[0, '#3a4a52'], [.25, '#6f9c8c'], [.55, '#f0e2c2'], [.8, '#eb9a3e'], [1, '#d14e22']] },
  no2: { lo: 10, hi: 80, t: 'NO₂ air pollution', u: 'µg/m³', stops: [[10, '#6f9c8c'], [25, '#f0e2c2'], [40, '#eb9a3e'], [60, '#d14e22'], [80, '#6b0f1c']] },
};
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
function ramp(L, v) { const s = L.stops; if (v <= s[0][0]) return hex(s[0][1]); for (let i = 1; i < s.length; i++) if (v <= s[i][0]) { const t = (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]), a = hex(s[i - 1][1]), b = hex(s[i][1]); return a.map((x, j) => x + (b[j] - x) * t); } return hex(s[s.length - 1][1]); }
function zoneValue(zr, layer, h, maxPow) {
  if (layer === 'temp') return zr.temp[h]; if (layer === 'traffic') return zr.traffic[h]; if (layer === 'no2') return zr.no2[h];
  return (zr.kwh[h] / zr.z.fa) / maxPow;
}
function recolor(src, hour, layer) {
  src = src || R; hour = hour == null ? st.hour : hour; layer = layer || st.layer;
  if (!R3 || !src) return; const real = layer === 'none', L = RAMPS[real ? 'temp' : layer], h = hour;
  let maxPow = 0; for (const zr of BASE.zones) for (let k = 0; k < 24; k++) maxPow = Math.max(maxPow, zr.kwh[k] / zr.z.fa);
  R3.paint(src.zones.map(zr => ramp(L, zoneValue(zr, real ? 'temp' : layer, h, maxPow))));
  $('.legend').hidden = real; if (real) return;
  $('#lg-bar').style.background = `linear-gradient(90deg,${L.stops.map(([v, c]) => `${c} ${((v - L.lo) / (L.hi - L.lo) * 100).toFixed(0)}%`).join(',')})`;
  $('#lg-t').textContent = `${L.t} at ${hh(h)}`;
  $('#lg-a').textContent = layer === 'power' ? 'low' : L.lo + (L.u ? ' ' + L.u : ''); $('#lg-b').textContent = layer === 'power' ? 'highest' : L.hi + (L.u ? ' ' + L.u : '');
}

// camera rig
const CAMS = {
  both: { t: [-150, 120], d: 4300, p: 56, a: 20 }, karrada: { t: [1330, 860], d: 1500, p: 66, a: 40 },
  jadriyah: { t: [-1450, -350], d: 2100, p: 64, a: 62 }, campusv: { t: [-2150, -1650], d: 1450, p: 66, a: 60 },
  compare: { t: [900, 800], d: 1100, p: 70, a: 120 }, bench: { t: [-500, 0], d: 6400, p: 42, a: 300 },
  campus: { t: [-2391, -1706], d: 340, p: 72, a: 225, h: 36 }, gate: { t: [-1634.4, -1023.4], d: 98, p: 81.5, a: 52, h: 14 }, faculties: { t: [-2050, -1950], d: 620, p: 68, a: 150, h: 10 }, data: { t: [-300, 150], d: 5600, p: 44, a: 200 },
};
const PINS = [
  { p: [1590, 874, 40], en: 'Al-Karrada', ar: 'الكرادة', on: ['both', 'karrada'] }, { p: [-1095, -208, 40], en: 'Al-Jadriyah', ar: 'الجادرية', on: ['both', 'jadriyah'] },
  { p: [-2390, -1706, 86], en: 'Presidency Tower', ar: 'برج رئاسة الجامعة', on: ['campusv', 'campus'] }, { p: [-2000, -1850, 40], en: 'University of Baghdad', ar: 'جامعة بغداد', on: ['jadriyah'] },
  { p: [-2458, -1754, 15], en: 'Central Library', ar: 'المكتبة المركزية', on: ['campus'] },
  { p: [-1639.7, -1019.3, 26], en: 'The Open Mind', ar: 'قوس جامعة بغداد', on: ['campusv', 'faculties'] },
];
let camKey = 'both';
const cs = { tx: -300, ty: 200, d: 9000, p: 60, a: -20, h: 0 }; let from = { ...cs }, to = { ...cs }, t0 = 0, dur = 1, drift = 0;
function flyTo(key) { const c = CAMS[key]; if (!c) return; camKey = key; cs.a += drift; drift = 0; from = { ...cs }; const a = c.a + 360 * Math.round((cs.a - c.a) / 360); // the short way round
  to = { tx: c.t[0], ty: c.t[1], d: c.d, p: c.p, a, h: c.h || 0 }; t0 = performance.now(); dur = RM ? 1 : 2600; }
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
let page = 'home', HOME_R = null, lastHomeH = -1, filmOn = false;
// the day as a line: demand hour by hour from the twin, and where we stand on it
let DAY = null;
function dayLine(x) {
  if (!DAY) { const mw = Array.from({ length: 24 }, (_, h) => HOME_R.dist.jadriyah.hourly.mw[h] + HOME_R.dist.karrada.hourly.mw[h]), lo = Math.min(...mw), hi = Math.max(...mw); DAY = mw.map((v, h) => [h * 10, 36 - (v - lo) / (hi - lo) * 32]); $('#day-all').setAttribute('d', 'M' + DAY.map(p => p.join(' ')).join('L')); }
  const h = Math.min(22.99, x % 24), i = Math.floor(h), t = h - i, e = [h * 10, DAY[i][1] + (DAY[i + 1][1] - DAY[i][1]) * t]; $('#day-past').setAttribute('d', 'M' + [...DAY.slice(0, i + 1), e].map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'));
}
function homeTick(dt) {
  if (!filmOn && ready) flyT += RM ? 0 : dt; let f = FLIGHTS[flight]; if (flyT > f.end) { flight = (flight + 1) % FLIGHTS.length; flyT = 0; cutIn = false; f = FLIGHTS[flight]; R3.shadowDirty = true; }
  homeHour = f.from + (f.to - f.from) * flyT / f.end;
  const h = Math.floor(homeHour) % 24; if (h !== lastHomeH) { lastHomeH = h; recolor(HOME_R, h, 'temp');
    $('#tl-temp').textContent = fmt(Math.max(...HOME_R.zones.map(z => z.temp[h])), 1) + ' °C'; $('#tl-mw').textContent = fmt(HOME_R.dist.jadriyah.hourly.mw[h] + HOME_R.dist.karrada.hourly.mw[h], 0) + ' MW'; }
  const q = Math.floor((homeHour % 1) * 6) * 10; $('#tl-clock').textContent = String(h).padStart(2, '0') + ':' + String(q).padStart(2, '0');
  const p = f.names.reduce((a, n) => flyT >= n[0] ? n : a, f.names[0]); if ($('#tl-place').textContent !== p[1]) { $('#tl-place').textContent = p[1]; $('#tl-ar').textContent = p[2]; }
  dayLine(homeHour);
}
// the sweep that carries new colours, new trees and white roofs across the city, starting under the camera
const DIR = [-.75, .66], sweep = { heat: { v: 1e6, on: false }, roof: { v: -1e6, on: false }, tree: { v: -1e6, on: false } };
function launch(k) { const s = sweep[k], p = R3.cam.position; s.v = p.x * DIR[0] + p.z * DIR[1] - Math.max(200, p.y * 1.4); s.t = 0; s.on = true; if (RM) { s.v = 1e6; s.on = false; } }
function runSweeps(dt) { for (const k in sweep) { const s = sweep[k]; if (!s.on) continue; s.t += dt; s.v += (500 + 5200 * Math.min(1, s.t)) * dt; if (s.t > 4) { s.on = false; s.v = 1e6; } }
  const U = R3.U; U.uSweep.value = sweep.heat.v; U.uRoofSweep.value = sweep.roof.v; U.uGrow.value = sweep.tree.v; if (sweep.tree.on) R3.shadowDirty = true; }
let hourNow = 14, mixNow = 0, solOn = { trees: false, roofs: 0 };
function solutions() { // the city wears the solutions that are switched on
  const lab = page === 'lab' || page === 'explore' || page === 'compare', tr = lab && (st.trees || st.gr > .02), rf = lab ? Math.max(st.roofs ? .6 : 0, st.rf) : 0;
  if (tr !== solOn.trees) { solOn.trees = tr; R3.setFresh(tr); if (tr) launch('tree'); }
  if (rf !== solOn.roofs) { const up = rf > solOn.roofs; solOn.roofs = rf; R3.U.uRoofs.value = rf; if (up) launch('roof'); }
}
const slow = { n: 0, t: 0, good: 0 };
function frame(now) {
  if (!R3) return; requestAnimationFrame(frame); if (R3.paused) { frame.last = now; return; }
  const cam = R3.cam, raw = (now - (frame.last || now)) / 1000, dt = Math.min(.05, raw); frame.last = now;
  const inner = { compare: .55, benchmarks: .55, ai: .55, data: .55, home: .98, campus: .98 }[page]; if (inner && scrollY > innerHeight * inner) return; // hidden behind the page
  if (filmOn && page === 'home') { if (clipDone()) endClip(); else if (warm++ > 1) return; }
  const k = Math.max(0, Math.min(1, (now - t0) / dur)), e = ease(k); if (HOME_R && page === 'home') homeTick(dt);
  if (page === 'home') homeCamera(dt); else {
    for (const key in to) cs[key] = from[key] + (to[key] - from[key]) * e;
    const arc = 1 + .22 * Math.sin(Math.PI * e) * (k < 1 ? 1 : 0); if (!RM && page !== 'explore') drift += dt * .8;
    if (page === 'explore') keyMove(dt);
    const p = cs.p * Math.PI / 180, a = (cs.a + drift) * Math.PI / 180, dd = cs.d * arc;
    cam.position.set(cs.tx + dd * Math.sin(p) * Math.sin(a), Math.max(6, cs.h + dd * Math.cos(p)), -(cs.ty + dd * Math.sin(p) * Math.cos(a))); cam.up.set(0, 1, 0); cam.lookAt(cs.tx, cs.h, -cs.ty); cam.fov = innerWidth < innerHeight ? 48 : 34;
  }
  cam.near = Math.max(1, cam.position.y * .06); cam.far = 45000; cam.updateProjectionMatrix();
  // the clock moves in steps on the page and glides in the picture
  const hour = page === 'lab' ? st.hour : page === 'home' ? homeHour : page === 'explore' ? exHour : { compare: 17.5, benchmarks: 14, ai: 7.4, campus: CAMPUS ? CAMPUS.hour : 18.9, data: 16.6 }[page];
  if (page === 'home') hourNow = hour; else { let d = hour - hourNow; if (d > 12) d -= 24; if (d < -12) d += 24; hourNow = Math.abs(d) < .01 ? hour : (hourNow + d * Math.min(1, dt * 4) + 24) % 24; }
  R3.setHour(hourNow);
  const src = page === 'home' ? HOME_R : R, hr = Math.floor(hourNow) % 24, lay = page === 'lab' ? st.layer : page === 'explore' ? exLayer : 'none';
  const want = page === 'home' ? homeHeat() : lay === 'none' ? 0 : 1; mixNow += (want - mixNow) * Math.min(1, dt * 3); R3.U.uMix.value = mixNow;
  solutions(); runSweeps(dt);
  const traf = src ? (st.view === 'jadriyah' && page === 'lab' ? src.dist.jadriyah : src.dist.karrada).hourly.traffic[hr] : .3;
  R3.drive(dt, traf / .9, Math.max(.25, 1.25 - traf * .8)); R3.render(dt);
  // three slow seconds in a row and the picture steps down one level
  if (raw < .5 && !document.hidden && ready) { slow.n++; slow.t += raw; if (slow.t > 2.5) { const fps = slow.n / slow.t; window.__fps = fps; if (fps < 27) setQuality(qual + (fps < 12 ? 2 : 1)); slow.n = slow.t = 0; } }
  for (const pn of PINS) { V.x = pn.p[0]; V.y = pn.p[2]; V.z = -pn.p[1]; const q = R3.project(V), on = page !== 'home' && pn.on.includes(camKey) && k > .85 && q.z < 1; pn.el.classList.toggle('on', on); pn.el.style.left = ((q.x + 1) / 2 * innerWidth) + 'px'; pn.el.style.top = ((1 - q.y) / 2 * innerHeight) + 'px'; }
}
const V = { x: 0, y: 0, z: 0 }; let ready = false;
// ?check opens the picture to the test script: jump to any flight, hour or view without waiting for it
if (location.search.includes('check')) window.twin = { get city() { return R3; }, get ready() { return ready; }, get quality() { return qual; }, fly(i, t) { filmOn = false; flight = i; flyT = t; }, set cam(v) { Object.assign(to, v); }, settle(h) { if (h != null) hourNow = h; Object.assign(cs, to); from = { ...to }; t0 = 0; for (const k in sweep) { sweep[k].v = 1e6; sweep[k].on = false; } mixNow = (page === 'lab' && st.layer !== 'none') || (page === 'explore' && exLayer !== 'none') ? 1 : 0; ready = false; }, setQuality };

// ---------------------------------------------------------------- home: the film's own flights, flown live
// each key: seconds, place x y z, look at x y z, lens in mm, as in the film
const FLIGHTS = [
  { from: 13.4, to: 19.6, names: [[0, 'The Tigris', 'دجلة'], [22, 'Jadriyah', 'الجادرية'], [44, 'University of Baghdad', 'جامعة بغداد']], keys: [[0, 860, 960, 58, 250, 800, 14, 24], [7, 330, 795, 40, -380, 750, 16, 23], [13, -120, 770, 58, -900, 560, 14, 23], [20, -760, 690, 62, -1500, 240, 8, 24], [27, -1430, 500, 52, -2150, -120, 8, 24], [34, -1880, 205, 56, -2480, -640, 6, 24], [41, -2260, -150, 74, -2520, -1250, 6, 25], [48, -2560, -760, 104, -2420, -1640, 26, 27], [54, -2700, -1230, 96, -2391, -1706, 46, 31]] },
  { from: 18.2, to: 23.2, heat: [18.4, 21], names: [[0, 'Karrada', 'الكرادة']], keys: [[0, 2150, 2050, 110, 1640, 1240, 4, 24], [8, 1880, 1520, 78, 1420, 900, 4, 24], [16, 1560, 1030, 62, 960, 640, 6, 24], [24, 1190, 740, 66, 560, 520, 4, 24], [32, 700, 560, 74, -60, 640, 8, 24], [38, 330, 560, 80, -290, 780, 14, 26]] },
  { from: 4.6, to: 13.0, heat: [10.5, 13], names: [[0, 'The Tigris', 'دجلة'], [14, 'Karrada', 'الكرادة']], keys: [[0, -1250, 1750, 260, -330, 780, 10, 26], [9, -640, 1420, 170, 200, 760, 8, 25], [18, 60, 1120, 130, 1050, 900, 4, 24], [27, 760, 1080, 150, 1700, 1300, 4, 24], [35, 1300, 1450, 230, 1900, 2050, 4, 25]] },
];
let flight = 0, flyT = 0, homeHour = 13.4;
FLIGHTS.forEach(f => { f.end = f.keys[f.keys.length - 1][0]; f.s = spline(f.keys); });
function spline(K) { // natural cubic through the keys
  const n = K.length, t = K.map(k => k[0]), m = K[0].length - 1, M2 = [];
  for (let c = 0; c < m; c++) { const y = K.map(k => k[c + 1]), a = [0], z = [0], d2 = new Array(n).fill(0); for (let i = 1; i < n - 1; i++) { const h0 = t[i] - t[i - 1], h1 = t[i + 1] - t[i], l = 2 * (h0 + h1) - h0 * a[i - 1]; a[i] = h1 / l; z[i] = (6 * ((y[i + 1] - y[i]) / h1 - (y[i] - y[i - 1]) / h0) - h0 * z[i - 1]) / l; } for (let i = n - 2; i > 0; i--) d2[i] = z[i] - a[i] * d2[i + 1]; M2.push([y, d2]); }
  return x => { let i = 0; while (i < n - 2 && x > t[i + 1]) i++; const h = t[i + 1] - t[i], A = (t[i + 1] - x) / h, B = 1 - A; return M2.map(([y, d]) => A * y[i] + B * y[i + 1] + ((A ** 3 - A) * d[i] + (B ** 3 - B) * d[i + 1]) * h * h / 6); };
}
function homeHeat() { const h = FLIGHTS[flight].heat; return h && homeHour > h[0] && homeHour < h[1] ? .92 : 0; }
let heatWas = 0;
function homeCamera(dt) {
  const f = FLIGHTS[flight], w = homeHeat(); if (w && !heatWas) launch('heat'); heatWas = w;
  const v = f.s(Math.min(flyT, f.end)), cam = R3.cam; cam.position.set(v[0], v[2], -v[1]); cam.up.set(0, 1, 0); cam.lookAt(v[3], v[5], -v[4]); const asp = innerWidth / innerHeight; cam.fov = asp < 1 ? 58 : 2 * Math.atan(18 / v[6] / Math.max(1.9, asp)) * 180 / Math.PI;
  document.body.classList.toggle('dip', !RM && ((flyT < .9 && !cutIn) || flyT > f.end - 1.1));
}
// the opening: the film's own shot of the river plays while the city is being built, then the live camera carries on from its last frame
const clip = $('#open'); let cutIn = false, warm = 0;
function startClip() {
  if (RM || (location.hash && location.hash !== '#home') || (navigator.connection && navigator.connection.saveData)) return;
  clip.src = 'film/open.mp4'; clip.play().then(() => { if (page !== 'home') return clip.pause(); if (ready) return; filmOn = true; cutIn = true; $('#p-home').classList.add('show'); clip.classList.add('on'); $('#loader').classList.add('clip'); }).catch(() => { });
}
const clipDone = () => clip.ended || clip.error || clip.currentTime > clip.duration - 1.25;
function endClip() { filmOn = false; clip.classList.remove('on'); setTimeout(() => clip.pause(), 1400); }
// the whole film, over the page
function setupHome() {
  const box = $('#cinema'), v = $('#cinema-v'), open = $('#play-film');
  const close = () => { if (!box.classList.contains('on')) return; box.classList.remove('on'); box.setAttribute('aria-hidden', 'true'); box.inert = true; v.pause(); if (R3) R3.paused = false; if (filmOn) clip.play(); open.focus(); };
  box.inert = true;
  open.onclick = () => { box.inert = false; box.classList.add('on'); box.setAttribute('aria-hidden', 'false'); if (!v.src) v.src = 'film/the-day-we-ran-twice-720.mp4'; v.currentTime = 0; v.play().catch(() => { }); if (R3) R3.paused = true; clip.pause(); $('#cinema-x').focus(); };
  $('#cinema-x').onclick = close; v.onended = () => setTimeout(close, 900); addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  // chapters: the picture follows the row
  const L = $$('#rows li'), names = ['lab', 'explore', 'compare', 'benchmarks', 'ai', 'campus', 'data'], view = $('#view'); let cur = -1, held = false;
  const im = names.map(n => { const e = new Image(); e.alt = ''; e.loading = 'lazy'; e.decoding = 'async'; e.src = `assets/pages/${n}.webp`; view.append(e); return e; });
  const show = i => { if (i === cur) return; cur = i; L.forEach((l, k) => l.classList.toggle('on', k === i)); im.forEach((e, k) => e.classList.toggle('on', k === i)); };
  L.forEach((l, i) => { l.onpointerenter = () => { held = true; show(i); }; l.querySelector('a').onfocus = () => show(i); }); $('#rows').onpointerleave = () => { held = false; }; show(0);
  if (!RM) setInterval(() => { if (page === 'home' && !held && scrollY > innerHeight * .4 && !document.hidden) show((cur + 1) % 7); }, 3600);
}

// ---------------------------------------------------------------- explore: free camera + building info
let SCENE = null, exHour = 15, exLayer = 'temp', selB = -1; const keys = new Set();
function camInstant() { cs.a += drift; drift = 0; from = { ...cs }; to = { ...cs }; t0 = 0; dur = 1; }
function keyMove(dt) { if (!keys.size) return; const sp = cs.d * .8 * dt, a = (cs.a) * Math.PI / 180; let mx = 0, my = 0;
  if (keys.has('w') || keys.has('arrowup')) my -= 1; if (keys.has('s') || keys.has('arrowdown')) my += 1; if (keys.has('a') || keys.has('arrowleft')) mx -= 1; if (keys.has('d') || keys.has('arrowright')) mx += 1;
  // forward = towards where the camera looks
  const fw = -my; cs.tx += (-mx * Math.cos(a) - fw * Math.sin(a)) * sp; cs.ty += (mx * Math.sin(a) - fw * Math.cos(a)) * sp;
  if (keys.has('q')) cs.a -= 60 * dt; if (keys.has('e')) cs.a += 60 * dt; if (keys.has('r')) cs.d = Math.max(38, cs.d * (1 - dt)); if (keys.has('f')) cs.d = Math.min(9000, cs.d * (1 + dt));
  from = { ...cs }; to = { ...cs }; }
function setupExplore() {
  let drag = null, moved = 0, pinch = null;
  canvas.addEventListener('contextmenu', e => { if (page === 'explore') e.preventDefault(); });
  canvas.addEventListener('pointerdown', e => { if (page !== 'explore') return; camInstant(); drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; moved = 0; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag || page !== 'explore' || pinch) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (drag.pan) { const a = cs.a * Math.PI / 180, s = cs.d / innerHeight * 1.1; cs.tx += (dx * Math.cos(a) - dy * Math.sin(a)) * s; cs.ty += (-dx * Math.sin(a) - dy * Math.cos(a)) * s; }
    else { cs.a -= dx * .3; cs.p = Math.max(8, Math.min(84, cs.p + dy * .25)); }
    from = { ...cs }; to = { ...cs }; });
  canvas.addEventListener('pointerup', e => { if (page !== 'explore') return; if (drag && moved < 5) pick(e.clientX, e.clientY); drag = null; });
  canvas.addEventListener('wheel', e => { if (page !== 'explore') return; e.preventDefault(); camInstant(); cs.d = Math.max(38, Math.min(9000, cs.d * Math.pow(1.0015, e.deltaY))); from = { ...cs }; to = { ...cs }; }, { passive: false });
  canvas.addEventListener('touchstart', e => { if (page !== 'explore' || e.touches.length !== 2) return; const [a, b] = e.touches; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), cd: cs.d }; }, { passive: true });
  canvas.addEventListener('touchmove', e => { if (!pinch || e.touches.length !== 2) return; const [a, b] = e.touches; cs.d = Math.max(38, Math.min(9000, pinch.cd * pinch.d / Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))); from = { ...cs }; to = { ...cs }; }, { passive: true });
  canvas.addEventListener('touchend', () => { pinch = null; });
  addEventListener('keydown', e => { if (page !== 'explore' || /input|select|textarea/i.test(e.target.tagName)) return; const k = e.key.toLowerCase(); if (['w', 'a', 's', 'd', 'q', 'e', 'r', 'f', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { e.preventDefault(); camInstant(); keys.add(k); } });
  addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  $$('#exgo button').forEach(b => b.onclick = () => { if (b.dataset.g === 'gate' && exLayer !== 'none') $('#exlayers [data-l=none]').click(); flyTo(b.dataset.g); }); // the gate is there to be looked at, so the heat colours step aside
  $$('#exlayers button').forEach(b => b.onclick = () => { exLayer = b.dataset.l; $$('#exlayers button').forEach(x => x.classList.toggle('on', x === b)); recolor(R, exHour, exLayer); launch('heat'); });
  $('#ex-hr').oninput = () => { exHour = +$('#ex-hr').value; $('#ex-hro').textContent = hh(exHour); recolor(R, exHour, exLayer); if (typeof selB === 'number' && selB >= 0) info(selB); };
}
function pick(x, y) {
  if (!R3) return; selB = R3.pick(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); R3.select(selB);
  if (selB < 0) { $('#exinfo').hidden = true; return; } info(selB);
}
function polyArea(b) { let A = 0; const n = (b.length - 3) / 2; for (let i = 0; i < n; i++) { const x1 = b[3 + i * 2], y1 = b[4 + i * 2], x2 = b[3 + ((i + 1) % n) * 2], y2 = b[4 + ((i + 1) % n) * 2]; A += x1 * y2 - x2 * y1; } return Math.abs(A) / 2; }
const PLACE = {
  arch: ['The Open Mind', 'قوس جامعة بغداد', 'The arch over the Jadriyah entrance, designed by Walter Gropius and The Architects Collaborative with the campus.', [['Place', 'University of Baghdad'], ['Position', 'from OpenStreetMap'], ['Model', 'our own, as on the Campus page']]],
  women: ['Women’s checkpoint', 'تفتيش النساء', 'The far road ends here. No cars use it.', [['Place', 'Jadriyah entrance'], ['Layout', 'from our team, who study here'], ['Building', 'our own design']]],
  men: ['Men’s checkpoint', 'تفتيش الرجال', 'The road beside the pool ends here. No cars use it.', [['Place', 'Jadriyah entrance'], ['Layout', 'from our team, who study here'], ['Building', 'our own design']]],
  canopy: ['Jadriyah entrance', 'بوابة الجادرية', 'The roof over the gate. Cars drive out on the middle road; the roads on each side of it end at the checkpoints.', [['Place', 'University of Baghdad'], ['Position', 'from OpenStreetMap'], ['Model', 'our own, simplified']]],
};
function info(gi) {
  if (PLACE[gi]) { const [en, ar, t, rows] = PLACE[gi]; $('#exinfo').innerHTML = `<button class="x" aria-label="Close">×</button><h4>${en}</h4><div class="ar">${ar}</div><p>${t}</p><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${gi === 'arch' ? '<a class="more" href="#campus">See it up close →</a>' : ''}`; $('#exinfo').hidden = false; $('#exinfo .x').onclick = () => { $('#exinfo').hidden = true; selB = -1; }; return; }
  const b = SCENE.b[gi], zi = SCENE.bz[gi], cat = b[2], area = polyArea(b), h = b[0] - b[1], floors = Math.max(1, Math.round(h / 3.2)), nm = SCENE.bn && SCENE.bn[gi];
  const DN = ['Al-Karrada', 'Al-Jadriyah', 'University of Baghdad campus', 'University of Baghdad', 'Surrounding city', 'University of Baghdad campus'];
  const HS = { sourced: 'from a source', floors: 'from floor count', guess: 'estimated' };
  let rows = [['Height', `${fmt(h, 1)} m${nm ? ' (' + (HS[nm[2]] || nm[2]) + ')' : ''}`], ['Footprint', `${fmt(area, 0)} m²`], ['Floors (about)', floors]];
  if (cat === 5) rows.push(['Outline', 'Microsoft satellite data']);
  if (zi >= 0 && R) { const z = R.zones[zi], fa = area * Math.max(1, h / 3);
    rows = rows.concat([['Air temperature', `${fmt(z.temp[exHour], 1)} °C`], ['Hottest today', `${fmt(Math.max(...z.temp), 1)} °C`], ['Traffic nearby', fmt(z.traffic[exHour], 2)], ['NO₂ nearby', `${fmt(z.no2[exHour], 1)} µg/m³`],
      ['This building now', `${fmt(z.kwh[exHour] * fa / z.z.fa, 0)} kW`], ['Surface (Landsat)', z.z.lst == null ? '–' : `${fmt(z.z.lst, 1)} °C`], ['Vegetation (NDVI)', z.z.ndvi == null ? '–' : fmt(z.z.ndvi, 3)], ['Residents in its block', fmt(z.z.pop, 0)]]); }
  else if (cat !== 4) rows.push(['Simulation', 'not in the two simulated districts']);
  const title = nm && nm[0] ? esc(nm[0]) : DN[cat], ar = nm && nm[1] ? `<div class="ar">${esc(nm[1])}</div>` : '';
  $('#exinfo').innerHTML = `<button class="x" aria-label="Close">×</button><h4>${title}</h4>${ar}<div style="font-size:13px;color:#968c7c;margin-top:4px">${DN[cat]} · ${hh(exHour)} · ${esc(scenById(st.scen).name)}</div><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  $('#exinfo').hidden = false; $('#exinfo .x').onclick = () => { $('#exinfo').hidden = true; selB = -1; R3.select(-1); };
}
function goZone(zid) { if (!SCENE) return; const zi = M.zones.findIndex(z => z.id === zid); if (zi < 0) return; const q = SCENE.zq[zi];
  CAMS.zone = { t: [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2], d: 520, p: 62, a: cs.a + drift + 30 }; flyTo('zone');
  const gi = SCENE.bz.findIndex(x => x === zi); if (gi >= 0) setTimeout(() => { selB = gi; R3.select(gi); info(gi); }, 900); }

// ---------------------------------------------------------------- AI forecast
let AI = null, aiCharts = {};
function forward(f) { let x = f; AI.W.forEach((W, l) => { const b = AI.b[l], y = new Array(b.length).fill(0);
  for (let i = 0; i < x.length; i++) { const xi = x[i]; if (!xi) continue; const row = W[i]; for (let k = 0; k < b.length; k++) y[k] += xi * row[k]; }
  x = y.map((v, k) => l < AI.W.length - 1 ? Math.tanh(v + b[k]) : v + b[k]); }); return x; }
function aiFeat(T1, T2, T3, RH1, WS1, SR1, doy) { return [...T1.map(v => (v - 25) / 15), ...T2.map(v => (v - 25) / 15), (T3.reduce((a, b) => a + b, 0) / 24 - 25) / 15, ...RH1.map(v => (v - 40) / 30), ...WS1.map(v => (v - 10) / 10), ...SR1.map(v => v / 800), Math.sin(2 * Math.PI * doy / 365), Math.cos(2 * Math.PI * doy / 365)]; }
function aiPredict(T1, T2, T3, RH1, WS1, SR1, doy) { const o = forward(aiFeat(T1, T2, T3, RH1, WS1, SR1, doy)); return T1.map((v, h) => v + o[h] * 5); }
const dayName = d => new Date(Date.UTC(2025, 0, 1 + d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
function useForecast(temps, label) { M.weather.ai = { temp: temps }; let s = scenById('ai'); if (!s) { s = { id: 'ai', name: 'AI forecast day', w: 'ai', desc: '' }; SCEN.push(s); WNAME.ai = 'AI forecast'; }
  s.desc = label; buildScenUI(); st.scen = 'ai'; update(); location.hash = 'lab'; }
async function initAI() {
  if (AI) return; AI = await (await fetch('ai.json')).json();
  const nP = AI.W.reduce((a, W, l) => a + W.length * W[0].length + AI.b[l].length, 0);
  const dk = { color: '#b9b3a3' }, grid = { color: 'rgba(255,255,255,.07)' }, opt = { maintainAspectRatio: false, animation: { duration: RM ? 0 : 500 }, interaction: { mode: 'index', intersect: false }, elements: { point: { radius: 0 } }, plugins: { legend: { position: 'bottom', labels: { color: '#d6cfbf', boxWidth: 10 } } }, scales: { x: { ticks: dk, grid: { display: false } }, y: { ticks: dk, grid } } };
  const better = (1 - AI.mae / AI.mae_persist) * 100;
  $('#ai-cards').innerHTML = [['AI error', `${fmt(AI.mae, 2)} °C`, `Average hourly error on ${AI.test_days.length} unseen days of 2025.`], ['Baseline error', `${fmt(AI.mae_persist, 2)} °C`, '"Tomorrow will be like today": the standard yardstick for forecasts.'], ['AI is better by', `${fmt(better, 0)}%`, `${nP.toLocaleString('en-US')} learned numbers, trained on ${AI.train_days} days, runs in your browser.`]]
    .map(([t, n, p]) => `<div class="bc"><div class="top"><h4>${t}</h4></div><div class="num">${n}</div><p>${p}</p></div>`).join('');
  // held-out test days
  const tds = [...AI.test_days].sort((a, b) => a - b), def = tds.reduce((a, d) => Math.max(...AI.T[d]) > Math.max(...AI.T[a]) ? d : a, tds[0]);
  $('#ai-day').innerHTML = tds.map(d => `<option value="${d}" ${d === def ? 'selected' : ''}>${dayName(d)} 2025</option>`).join('');
  const show = () => { const d = +$('#ai-day').value, p = aiPredict(AI.T[d - 1], AI.T[d - 2], AI.T[d - 3], AI.RH[d - 1], AI.WS[d - 1], AI.SR[d - 1], d), real = AI.T[d], per = AI.T[d - 1];
    const ma = real.reduce((s, v, h) => s + Math.abs(v - p[h]), 0) / 24, mp = real.reduce((s, v, h) => s + Math.abs(v - per[h]), 0) / 24;
    const data = { labels: H, datasets: [{ label: 'Real (measured)', data: real, borderColor: '#f4f1ea', borderWidth: 3 }, { label: 'AI forecast', data: p, borderColor: '#d9652f', borderWidth: 3 }, { label: 'Same as yesterday', data: per, borderColor: '#8a8d93', borderDash: [5, 4], borderWidth: 2 }] };
    if (aiCharts.t) { aiCharts.t.data = data; aiCharts.t.update(); } else aiCharts.t = new Chart($('#c-ai-test'), { type: 'line', data, options: opt });
    $('#ai-test-p').innerHTML = `On ${dayName(d)} the AI was off by <b>${fmt(ma, 2)} °C</b> per hour on average; "same as yesterday" was off by <b>${fmt(mp, 2)} °C</b>.`;
    $('#ai-test-run').onclick = () => useForecast(p, `AI forecast for ${dayName(d)} 2025`); };
  $('#ai-day').onchange = show; show();
  // live: last three days from Open-Meteo, then the AI predicts tomorrow
  try {
    const u = 'https://api.open-meteo.com/v1/forecast?latitude=33.29&longitude=44.405&timezone=Asia%2FBaghdad&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,shortwave_radiation&past_days=3&forecast_days=2';
    const j = await (await fetch(u)).json(), hv = j.hourly, day = (k, i) => hv[k].slice(i * 24, i * 24 + 24);
    const T = [0, 1, 2, 3, 4].map(i => day('temperature_2m', i)), tm = new Date(hv.time[96]), doy = Math.floor((tm - new Date(tm.getFullYear(), 0, 1)) / 864e5);
    const p = aiPredict(T[3], T[2], T[1], day('relative_humidity_2m', 3), day('wind_speed_10m', 3), day('shortwave_radiation', 3), doy);
    const label = tm.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    aiCharts.l = new Chart($('#c-ai-live'), { type: 'line', data: { labels: H, datasets: [{ label: 'AI forecast', data: p, borderColor: '#d9652f', borderWidth: 3 }, { label: 'Open-Meteo forecast', data: T[4], borderColor: '#7fa79b', borderWidth: 2, borderDash: [5, 4] }, { label: 'Today', data: T[3], borderColor: '#8a8d93', borderWidth: 1.5 }] }, options: opt });
    $('#ai-live-chip').textContent = 'Live'; $('#ai-live-num').innerHTML = `${fmt(Math.max(...p), 1)} °C <small>AI's hottest hour, ${label}</small>`;
    $('#ai-live-p').innerHTML = `The AI read the last three days of real Baghdad weather and predicts tomorrow. Open-Meteo's professional forecast is shown for comparison: they differ by ${fmt(p.reduce((s, v, h) => s + Math.abs(v - T[4][h]), 0) / 24, 1)} °C per hour on average.`;
    $('#ai-live-run').disabled = false; $('#ai-live-run').onclick = () => useForecast(p, `AI forecast for ${label}`);
  } catch (e) { $('#ai-live-chip').textContent = 'Offline'; $('#ai-live-p').textContent = 'Live weather could not be reached from here, so the live forecast is off. The test on 2025 days below works offline.'; }
}

// ---------------------------------------------------------------- lab UI
function buildScenUI() {
  $('#scen').innerHTML = SCEN.map(s => `<button class="sc" data-s="${s.id}" aria-pressed="${s.id === st.scen}"><b>${esc(s.name)}</b><span>${esc(s.desc)}</span></button>`).join('');
  $$('#scen .sc').forEach(b => b.onclick = () => { st.scen = b.dataset.s; update(); });
  $$('.sol').forEach(b => b.onclick = () => { st[b.dataset.sol] = !st[b.dataset.sol]; update(); });
  const bind = (id, key, out, f) => { const el = $(id); el.oninput = () => { st[key] = +el.value; $(out).textContent = f(+el.value); update(); }; };
  bind('#r-tr', 'tr', '#o-tr', v => '×' + v.toFixed(2)); bind('#r-ht', 'ht', '#o-ht', v => (v >= 0 ? '+' : '') + v.toFixed(1) + ' °C');
  bind('#r-gr', 'gr', '#o-gr', v => '+' + v.toFixed(2)); bind('#r-rf', 'rf', '#o-rf', v => Math.round(v * 100) + '%');
  $('#hr').oninput = () => { st.hour = +$('#hr').value; hourChanged(); };
  $('#play').onclick = () => { if (playing) { clearInterval(playing); playing = null; $('#play').textContent = '▶'; return; }
    $('#play').textContent = '❚❚'; playing = setInterval(() => { st.hour = (st.hour + 1) % 24; $('#hr').value = st.hour; hourChanged(); }, 700); };
  $('#sv-btn').onclick = saveCurrent; $('#sv-name').onkeydown = e => { if (e.key === 'Enter') saveCurrent(); };
  $$('#my-metric button').forEach(b => b.onclick = () => { myMetric = b.dataset.m; $$('#my-metric button').forEach(x => x.classList.toggle('on', x === b)); renderMine(); });
  $('#reset').onclick = () => { Object.assign(st, { trees: false, roofs: false, tr: 1, ht: 0, gr: 0, rf: 0 }); [['#r-tr', 1, '#o-tr', '×1.00'], ['#r-ht', 0, '#o-ht', '+0.0 °C'], ['#r-gr', 0, '#o-gr', '+0.00'], ['#r-rf', 0, '#o-rf', '0%']].forEach(([i, v, o, t]) => { $(i).value = v; $(o).textContent = t; }); update(); };
  $$('#layers button').forEach(b => b.onclick = () => { st.layer = b.dataset.l; $$('#layers button').forEach(x => x.classList.toggle('on', x === b)); recolor(); launch('heat'); });
  $$('#views button').forEach(b => b.onclick = () => { st.view = b.dataset.v; $$('#views button').forEach(x => x.classList.toggle('on', x === b)); flyTo(st.view === 'campus' ? 'campusv' : st.view); renderResults(); renderCharts(); });
}
function hourChanged() { $('#hro').textContent = hh(st.hour); $('#ck-h').textContent = hh(st.hour); recolor(); renderHourLine(); }

function update() {
  const s = scenById(st.scen);
  R = runScen(s);
  $$('#scen .sc').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === st.scen));
  $$('.sol').forEach(b => b.setAttribute('aria-pressed', st[b.dataset.sol]));
  $('#ck-s').textContent = WNAME[s.w];
  recolor(); if (R3 && ready) launch('heat'); renderResults(); renderCharts(); markLeague();
}
function delta(v, b, d, u, pp) { const df = v - b, pct = b ? df / b * 100 : 0; if (Math.abs(df) < Math.max(Math.pow(10, -d) / 2, .05) && (pp || Math.abs(pct) < .5)) return ['flat', 'same as a normal day'];
  if (pp) return [df > 0 ? 'up' : 'down', `${df > 0 ? '+' : '−'}${fmt(Math.abs(df), d)} points`];
  return [df > 0 ? 'up' : 'down', `${df > 0 ? '+' : '−'}${fmt(Math.abs(df), d)}${u ? ' ' + u : ''}${b ? ` (${df > 0 ? '+' : '−'}${fmt(Math.abs(pct), 0)}%)` : ''}`]; }
function meaning(k, v) {
  switch (k) {
    case 'peak_temp': return v >= 50 ? 'Dangerous heat: risk of heatstroke outdoors.' : v >= 45 ? 'Extreme heat in the afternoon.' : v >= 38 ? 'Hot, but below the heat-stress line.' : 'Comfortable to warm.';
    case 'heat_hours': return v < .05 ? 'No hour reaches 45 °C.' : `The average resident spends ${fmt(v, 1)} h a day above 45 °C.`;
    case 'peak_mw': return 'Highest hourly demand; the grid must supply this.';
    case 'mwh_day': return `About ${fmt(v * 1000 / Math.max(1, R ? combine(R, st.view).pop : 1), 0)} kWh per resident per day.`;
    case 'mean_traffic': return v > .35 ? 'Heavy traffic: slow roads, more fumes.' : v > .2 ? 'Normal busy traffic.' : 'Light traffic.';
    case 'night_min': return v >= 32 ? 'Even the night stays hot: little relief for the body.' : v >= 26 ? 'Warm night, air conditioning keeps running.' : 'The night cools down.';
    case 'hours50': return v < .05 ? 'No hour reaches 50 °C.' : 'Dangerous heat: outdoor work should stop.';
    case 'ac_share': return `${fmt(v, 0)}% of the electricity goes to cooling.`;
    case 'co2_t': return `Iraq's grid emits about ${CO2_T_PER_MWH * 1000} kg CO₂ per MWh.`;
    case 'over_who': return v > 50 ? 'Most residents breathe air above the WHO guideline.' : 'Most residents are below the WHO guideline.';
    case 'mean_no2': return v > M.who_no2 ? `${fmt(v / M.who_no2, 1)}× the WHO daily guideline (${M.who_no2}).` : `Below the WHO daily guideline (${M.who_no2}).`;
  }
}
function renderResults() {
  if (!R) return; const s = scenById(st.scen), c = combine(R, st.view), b = combine(BASE, st.view);
  const where = st.view === 'karrada' ? 'Karrada' : st.view === 'jadriyah' ? 'Jadriyah' : 'Karrada + Jadriyah';
  const sols = [st.trees && 'trees', st.roofs && 'cool roofs'].filter(Boolean);
  $('#res-s').textContent = `${s.name}${sols.length ? ' + ' + sols.join(' + ') : ''} · ${where}`;
  // headline: the biggest changes against a normal summer day, in words
  const ch = [];
  const dT = c.peak_temp - b.peak_temp, dH = c.heat_hours - b.heat_hours, dP = (c.peak_mw - b.peak_mw) / b.peak_mw * 100, dN = (c.mean_no2 - b.mean_no2) / b.mean_no2 * 100, dTr = (c.mean_traffic - b.mean_traffic) / b.mean_traffic * 100;
  if (Math.abs(dT) >= .1) ch.push(`the hottest air is <b>${dT > 0 ? '+' : '−'}${fmt(Math.abs(dT), 1)} °C</b> (${fmt(c.peak_temp, 1)} °C)`);
  if (Math.abs(dH) >= .1) ch.push(`<b>${dH > 0 ? '+' : '−'}${fmt(Math.abs(dH), 1)} h</b> of heat stress a day`);
  if (Math.abs(dP) >= 1) ch.push(`power demand <b>${dP > 0 ? '+' : '−'}${fmt(Math.abs(dP), 0)}%</b>`);
  if (Math.abs(dTr) >= 1) ch.push(`traffic <b>${dTr > 0 ? '+' : '−'}${fmt(Math.abs(dTr), 0)}%</b>`);
  if (Math.abs(dN) >= 1) ch.push(`NO₂ <b>${dN > 0 ? '+' : '−'}${fmt(Math.abs(dN), 0)}%</b>`);
  $('#verdict').innerHTML = st.scen === 'normal' && !sols.length && st.tr === 1 && !st.ht && !st.gr && !st.rf
    ? `This is the <b>baseline</b>: an average July 2025 day. Hottest air <b>${fmt(c.peak_temp, 1)} °C</b>, <b>${fmt(c.heat_hours, 1)} h</b> a day above 45 °C, peak demand <b>${fmt(c.peak_mw, 0)} MW</b>. Pick another day to see what changes.`
    : ch.length ? `Compared with a normal summer day, ${ch.slice(0, 4).join(', ')}.` : 'Almost no change compared with a normal summer day.';
  const prevK = $('#kpis').dataset.sig, sig = st.scen + st.trees + st.roofs + st.view + st.tr + st.ht + st.gr + st.rf;
  $('#kpis').innerHTML = KPI.map(q => { if (q.g) return `<div class="kgrp">${q.g}</div>`; const v = KV(c, q), [cls, txt] = delta(v, KV(b, q), q.d, q.u, q.pct);
    return `<div class="kpi"><div class="l">${q.l}</div><div class="v">${fmt(v, q.d)}<small>${q.u}</small></div><div class="d ${cls}">${cls === 'flat' ? '= ' : (cls === 'up' ? '▲ ' : '▼ ')}${txt}</div><div class="m">${meaning(q.k, v)}</div></div>`; }).join('');
  $('#hot').innerHTML = `<b>Hottest spot:</b> a ${c.hot.d === 'karrada' ? 'Karrada' : 'Jadriyah'} block at <b>${fmt(c.hot.t, 1)} °C</b>, hottest hour of the area ${hh(c.peak_hour)}.<br><button id="hot-go">Show it on the map</button>`;
  $('#hot-go').onclick = () => { location.hash = 'explore'; setTimeout(() => goZone(c.hot.zone), 300); };
  if (prevK && prevK !== sig && !RM) $$('#kpis .kpi').forEach((k, i) => { k.style.animationDelay = i * 60 + 'ms'; k.classList.add('flash'); });
  $('#kpis').dataset.sig = sig;
  // district bars
  const J = R.dist.jadriyah, K = R.dist.karrada;
  const row = (l, a, bb, d, u, col) => { const mx = Math.max(a, bb) || 1; return `<div class="drow"><span>${l}</span><div><div class="bar"><i style="width:${a / mx * 100}%;background:#d9652f"></i></div><div class="bar" style="margin-top:2px"><i style="width:${bb / mx * 100}%;background:#7fa79b"></i></div></div><span class="val">${fmt(a, d)}<br>${fmt(bb, d)}</span></div>`; };
  $('#dd').innerHTML = `<h4>Karrada <span style="color:#d9652f">■</span> vs Jadriyah <span style="color:#7fa79b">■</span></h4>` +
    row('Hottest °C', K.peak_temp, J.peak_temp, 1) + row('Heat h/day', K.heat_hours, J.heat_hours, 1) + row('Peak MW', K.peak_mw, J.peak_mw, 0) + row('NO₂', K.mean_no2, J.mean_no2, 1);
  renderHelp(s, c);
}
function renderHelp(s, c) { // what would help: the two solutions tested live on this exact day
  const base = params(s), both = runScen(s, { ...base, green: Math.max(base.green, .15), roofs: Math.max(base.roofs, .6) });
  const x = combine(both, st.view);
  if (st.trees && st.roofs) { $('#help').innerHTML = `<h4>Solutions on</h4>Trees and cool roofs are both active. Turn them off to see how much they are saving on this day.`; return; }
  const dT = c.peak_temp - x.peak_temp, dH = c.heat_hours - x.heat_hours, dP = c.peak_mw - x.peak_mw;
  $('#help').innerHTML = `<h4>What would help</h4>With trees <b>and</b> cool roofs on this day: hottest air <b>−${fmt(dT, 1)} °C</b>, <b>−${fmt(dH, 1)} h</b> of heat stress, and <b>−${fmt(dP, 0)} MW</b> at peak (${fmt(dP / c.peak_mw * 100, 0)}% of demand).`;
}

// ---------------------------------------------------------------- saved scenarios
const PALETTE = ['#d9652f', '#3d6a60', '#f28c28', '#2f6db5', '#7a0c2e', '#8a8d93'];
let SAVED = [], SEL = new Set(), myMetric = 'temp';
const DEFAULT_SAVED = [{ name: 'Normal summer day', scen: 'normal' }, { name: 'Heatwave', scen: 'heatwave' }, { name: 'Heatwave + trees + cool roofs', scen: 'heatwave', trees: true, roofs: true }, { name: 'Car-free day', scen: 'carfree' }];
const stateOf = o => ({ scen: o.scen, trees: !!o.trees, roofs: !!o.roofs, tr: o.tr ?? 1, ht: o.ht ?? 0, gr: o.gr ?? 0, rf: o.rf ?? 0 });
function loadSaved() { try { SAVED = JSON.parse(localStorage.getItem('twin-saved') || 'null'); } catch (e) { SAVED = null; }
  if (!Array.isArray(SAVED) || !SAVED.length) SAVED = DEFAULT_SAVED.map((o, i) => ({ id: 'd' + i, name: o.name, ...stateOf(o) }));
  SAVED.forEach((s, i) => s.color = PALETTE[i % PALETTE.length]); SEL = new Set(SAVED.slice(0, 3).map(s => s.id)); }
function persist() { try { localStorage.setItem('twin-saved', JSON.stringify(SAVED.map(({ color, ...s }) => s))); } catch (e) {} }
function autoName() { const s = scenById(st.scen), x = [s.name]; if (st.trees) x.push('trees'); if (st.roofs) x.push('cool roofs'); if (st.tr !== 1) x.push(`traffic ×${st.tr.toFixed(2)}`); if (st.ht) x.push(`${st.ht > 0 ? '+' : ''}${st.ht} °C`); if (st.gr) x.push(`+${st.gr.toFixed(2)} green`); if (st.rf) x.push(`${Math.round(st.rf * 100)}% roofs`); return x.join(' + '); }
function saveCurrent() { const name = ($('#sv-name').value || '').trim() || autoName(); const o = { id: 'u' + Date.now(), name, ...stateOf(st) };
  SAVED.push(o); SAVED.forEach((s, i) => s.color = PALETTE[i % PALETTE.length]); if (SEL.size >= 4) SEL.delete([...SEL][0]); SEL.add(o.id); persist(); $('#sv-name').value = '';
  $('#sv-note').innerHTML = `Saved “${esc(name)}”. <a href="#compare">Compare it →</a>`; renderMine(); }
function runSaved(o) { const S0 = stateOf(o), s = scenById(S0.scen) || scenById('normal'); return combine(TwinModel.run(M, M.weather[s.w].temp, params(s, {}, S0)), 'both'); }
function renderMine() {
  $('#mylist').innerHTML = SAVED.map(o => `<label class="my" style="--c:${o.color}"><input type="checkbox" data-id="${o.id}" ${SEL.has(o.id) ? 'checked' : ''}><span><b>${esc(o.name)}</b><small>${esc(scenById(o.scen)?.name || '')}${o.trees ? ' · trees' : ''}${o.roofs ? ' · roofs' : ''}</small></span><button class="del" data-id="${o.id}" aria-label="Delete ${esc(o.name)}">×</button></label>`).join('');
  $$('#mylist input').forEach(i => i.onchange = () => { if (i.checked) { if (SEL.size >= 4) { i.checked = false; return; } SEL.add(i.dataset.id); } else SEL.delete(i.dataset.id); renderMine(); });
  $$('#mylist .del').forEach(b => b.onclick = e => { e.preventDefault(); SAVED = SAVED.filter(s => s.id !== b.dataset.id); SEL.delete(b.dataset.id); persist(); renderMine(); });
  const sel = SAVED.filter(o => SEL.has(o.id)), res = sel.map(o => ({ o, c: runSaved(o) }));
  const MN = { temp: ['Air temperature through the day', '°C', 1], mw: ['Power demand through the day', 'MW', 0], traffic: ['Traffic through the day', 'index', 2], no2: ['NO₂ through the day', 'µg/m³', 1] }[myMetric];
  $('#my-cap').innerHTML = `${MN[0]} <i>${MN[1]}</i>`;
  const data = { labels: H, datasets: res.map(({ o, c }) => ({ label: o.name, data: c.H[myMetric], borderColor: o.color, backgroundColor: o.color, borderWidth: 3, tension: .3 })) };
  if (!charts.mine) charts.mine = new Chart($('#c-mine'), { type: 'line', data, options: { maintainAspectRatio: false, animation: { duration: RM ? 0 : 500 }, interaction: { mode: 'index', intersect: false }, elements: { point: { radius: 0 } }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, usePointStyle: true } }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmt(c.parsed.y, MN[2])}` } } }, scales: { x: { grid: { display: false } }, y: { grid: { color: '#e3ded2' } } } } });
  else { charts.mine.data = data; charts.mine.options.plugins.tooltip.callbacks.label = c => `${c.dataset.label}: ${fmt(c.parsed.y, MN[2])}`; charts.mine.update(); }
  const rows = KPI.filter(q => q.k);
  $('#mytab').innerHTML = !res.length ? '<tbody><tr><td>Tick a scenario to compare.</td></tr></tbody>' : `<thead><tr><th>Result</th>${res.map(({ o }) => `<th style="border-top:4px solid ${o.color}">${esc(o.name)}</th>`).join('')}</tr></thead><tbody>${rows.map(q => { const vals = res.map(({ c }) => KV(c, q)), lo = Math.min(...vals), hi = Math.max(...vals);
    return `<tr><td>${q.l}${q.u ? ` <small>${q.u}</small>` : ''}</td>${vals.map(v => `<td class="${res.length > 1 && hi - lo > 1e-9 ? (v === lo ? 'best' : v === hi ? 'worst' : '') : ''}">${fmt(v, q.d)}</td>`).join('')}</tr>`; }).join('')}</tbody>`;
}

// ---------------------------------------------------------------- charts
Chart.defaults.font.family = 'Archivo, sans-serif'; Chart.defaults.font.size = 12; Chart.defaults.color = '#555';
const H = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const charts = {};
function lineChart(id, unit) {
  return new Chart($(id), { type: 'line', data: { labels: H, datasets: [] }, options: { animation: { duration: RM ? 0 : 500 }, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
    plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, usePointStyle: true } }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmt(c.parsed.y, unit === 'MW' ? 0 : unit === 'idx' ? 2 : 1)}` } }, hourLine: {} },
    elements: { point: { radius: 0 } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } }, y: { grid: { color: '#dccfb9' } } } }, plugins: [hourLinePlugin] });
}
const hourLinePlugin = { id: 'hourLine', afterDatasetsDraw(ch) { const x = ch.scales.x.getPixelForValue(st.hour), { top, bottom } = ch.chartArea, g = ch.ctx; g.save(); g.strokeStyle = '#d9652f'; g.lineWidth = 2; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.restore(); } };
function renderHourLine() { for (const k of ['temp', 'traffic', 'mw', 'no2']) charts[k] && charts[k].draw(); }
function renderCharts() {
  if (!charts.temp) { charts.temp = lineChart('#c-temp', '°C'); charts.traffic = lineChart('#c-traffic', 'idx'); charts.mw = lineChart('#c-mw', 'MW'); charts.no2 = lineChart('#c-no2', 'µg'); }
  const ds = st.view === 'karrada' || st.view === 'jadriyah' ? [st.view] : ['karrada', 'jadriyah'];
  const COL = { karrada: '#d9652f', jadriyah: '#3d6a60' }, N = { karrada: 'Karrada', jadriyah: 'Jadriyah' };
  for (const k of ['temp', 'traffic', 'mw', 'no2']) {
    charts[k].data.datasets = ds.flatMap(d => [
      { label: N[d], data: R.dist[d].hourly[k], borderColor: COL[d], backgroundColor: COL[d], borderWidth: 3, tension: .3 },
      { label: `${N[d]} · normal day`, data: BASE.dist[d].hourly[k], borderColor: COL[d], backgroundColor: COL[d], borderWidth: 1.5, borderDash: [5, 4], tension: .3 }]);
    charts[k].update(); }
  $('#cmp-sub').textContent = `${scenById(st.scen).name}${st.trees || st.roofs ? ' with solutions' : ''} (solid) against a normal summer day (dashed), hour by hour. The orange line is the hour you picked.`;
  // district comparison, Karrada = 100%
  const K = R.dist.karrada, J = R.dist.jadriyah, items = [['Heat hours', 'heat_hours'], ['Traffic', 'mean_traffic'], ['Peak power', 'peak_mw'], ['Electricity/day', 'mwh_day'], ['NO₂', 'mean_no2'], ['Residents', 'pop']];
  const data = { labels: items.map(i => i[0]), datasets: [{ label: 'Karrada', data: items.map(() => 100), backgroundColor: '#d9652f' }, { label: 'Jadriyah', data: items.map(i => J[i[1]] / K[i[1]] * 100), backgroundColor: '#3d6a60' }] };
  if (!charts.dist) charts.dist = new Chart($('#c-dist'), { type: 'bar', data, options: { indexAxis: 'y', maintainAspectRatio: false, animation: { duration: RM ? 0 : 500 }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmt(c.parsed.x, 0)}% of Karrada` } } }, scales: { x: { grid: { color: '#dccfb9' }, ticks: { callback: v => v + '%' } }, y: { grid: { display: false } } } } });
  else { charts.dist.data = data; charts.dist.update(); }
  const zs = d => R.zones.filter(z => z.d === d).map(z => z.z), avg = (a, k) => a.reduce((s, z) => s + (z[k] ?? 0), 0) / a.length;
  const zk = zs('karrada'), zj = zs('jadriyah');
  $('#why').innerHTML = `<h4>Why Karrada is hotter</h4><div class="big">+${fmt(K.mean_temp - J.mean_temp, 1)} °C</div><p>Karrada's air is warmer on average on this day, with ${fmt(K.heat_hours, 1)} h above 45 °C against ${fmt(J.heat_hours, 1)} h in Jadriyah.</p>
    <p><b>Built-up:</b> buildings cover ${fmt(avg(zk, 'den') * 100, 0)}% of a Karrada zone against ${fmt(avg(zj, 'den') * 100, 0)}% in Jadriyah.<br><b>Green:</b> vegetation index ${fmt(avg(zk, 'ndvi'), 3)} against ${fmt(avg(zj, 'ndvi'), 3)} (satellite).<br><b>Cars:</b> traffic ${fmt(K.mean_traffic / J.mean_traffic, 1)}× Jadriyah's.<br><b>Ground heat:</b> surface ${fmt(avg(zk, 'lst'), 1)} °C against ${fmt(avg(zj, 'lst'), 1)} °C (Landsat, July 2025).</p>`;
}

// league table of all scenarios
let LEAGUE = [], sortKey = null, sortDir = -1;
const LCOL = [['peak_temp', 'Hottest °C', 1], ['heat_hours', 'Heat h/day', 1], ['mean_traffic', 'Traffic', 2], ['peak_mw', 'Peak MW', 0], ['mwh_day', 'MWh/day', 0], ['mean_no2', 'NO₂ µg/m³', 1], ['over_who', 'Residents over WHO NO₂', 0]];
function buildLeague() {
  LEAGUE = SCEN.map(s => { const r = TwinModel.run(M, M.weather[s.w].temp, { traffic: s.traffic || 1, weekend: !!s.weekend, calib: CAL }); return { s, c: combine(r, 'both') }; });
  renderLeague();
}
function renderLeague() {
  const rows = [...LEAGUE]; if (sortKey) rows.sort((a, b) => (a.c[sortKey] - b.c[sortKey]) * sortDir);
  const mx = {}; for (const [k] of LCOL) mx[k] = Math.max(...LEAGUE.map(r => r.c[k])) || 1;
  $('#league').innerHTML = `<thead><tr><th>Scenario</th>${LCOL.map(([k, l]) => `<th data-k="${k}" class="${k === sortKey ? 'sorted' : ''}">${l}${k === sortKey ? (sortDir < 0 ? ' ▼' : ' ▲') : ''}</th>`).join('')}</tr></thead><tbody>` +
    rows.map(r => `<tr data-s="${r.s.id}" class="${r.s.id === st.scen ? 'cur' : ''}"><td>${esc(r.s.name)}</td>${LCOL.map(([k, , d]) => `<td>${k === 'over_who' ? fmt(r.c[k] * 100, 0) + '%' : fmt(r.c[k], d)}<span class="hb" style="width:${r.c[k] / mx[k] * 100}%"></span></td>`).join('')}</tr>`).join('') + '</tbody>';
  $$('#league th[data-k]').forEach(th => th.onclick = () => { const k = th.dataset.k; sortDir = sortKey === k ? -sortDir : -1; sortKey = k; renderLeague(); });
  $$('#league tbody tr').forEach(tr => tr.onclick = () => { st.scen = tr.dataset.s; update(); location.hash = 'lab'; });
}
function markLeague() { $$('#league tbody tr').forEach(tr => tr.classList.toggle('cur', tr.dataset.s === st.scen)); }
function buildSolutions() {
  const s = scenById('heatwave'), p0 = { traffic: 1, calib: CAL }, b = combine(TwinModel.run(M, M.weather.hottest.temp, p0), 'both');
  const opts = [['Plant trees and grass', { green: .15 }], ['Cool white roofs', { roofs: .6 }], ['Both together', { green: .15, roofs: .6 }]];
  $('#sol-sub').textContent = `Tested on the real hottest day of 2025 (${M.weather.hottest.date}, ${fmt(Math.max(...M.weather.hottest.temp), 1)} °C measured), both districts together.`;
  $('#solcards').innerHTML = opts.map(([name, o]) => { const c = combine(TwinModel.run(M, M.weather.hottest.temp, { ...p0, ...o }), 'both');
    const r = (l, v, u, d) => `<div class="row"><span>${l}</span><b class="${v > 0 ? 'bad' : ''}">${v > 0 ? '+' : '−'}${fmt(Math.abs(v), d)} ${u}</b></div>`;
    return `<div class="solc"><h4>${name}</h4>${r('Hottest air', c.peak_temp - b.peak_temp, '°C', 1)}${r('Heat stress per resident', c.heat_hours - b.heat_hours, 'h/day', 1)}${r('Peak power demand', c.peak_mw - b.peak_mw, 'MW', 0)}${r('Electricity', c.mwh_day - b.mwh_day, 'MWh/day', 0)}${r('NO₂', c.mean_no2 - b.mean_no2, 'µg/m³', 1)}</div>`; }).join('');
}

// ---------------------------------------------------------------- benchmarks
function buildBench(rawPeak, runMs) {
  const B = M.bench, perPerson = rawPeak / (BASE.dist.jadriyah.pop + BASE.dist.karrada.pop);
  const cards = [
    { id: 'b1', cls: 'fair', chip: 'Fair', t: 'Weather curve vs measured July', num: `${fmt(B.rmse_c, 1)} °C`, small: 'average error (RMSE)',
      p: `The model's smooth "typical July" day against the measured July 2025 average. It runs ${fmt(Math.abs(B.bias_c), 1)} °C too cool, so the site always uses the measured weather instead.` },
    { id: 'b2', cls: '', chip: 'Pass', t: 'Zone heat vs satellite', num: `r = ${fmt(B.zone_corr, 2)}`, small: 'correlation, 176 zones',
      p: 'Do the zones the model makes hottest match the zones Landsat measured hottest? Strong agreement: the urban-heat pattern is right.' },
    { id: 'b3', cls: 'fair', chip: 'Level pass, timing fails', t: 'NO₂ vs real air-quality model', num: `${fmt(B.no2_sim_mean, 1)} vs ${fmt(B.no2_cams_mean, 1)}`, small: 'µg/m³, July average',
      p: `The average level matches CAMS almost exactly, but the daily shape does not (r = ${fmt(B.no2_corr, 2)}): real NO₂ peaks at night when the air is still, the model follows traffic. Next step: add night-time air trapping.` },
    { id: 'b4', cls: 'fix', chip: 'Calibrated', t: 'Electricity vs Iraq\'s real demand', num: `${fmt(perPerson, 1)} → ${fmt(IRAQ_PEAK_KW_PER_PERSON, 1)}`, small: 'kW per resident at peak',
      p: `Uncalibrated, the model asked for ${fmt(perPerson, 1)} kW per resident at the peak hour. Iraq's 2025 summer peak (about 55 GW for about 46 million people) is ${fmt(IRAQ_PEAK_KW_PER_PERSON, 2)} kW. All electricity numbers on this site are scaled by ×${fmt(CAL, 3)} to match.` },
    { id: 'b5', cls: '', chip: 'Pass', t: 'Speed', num: `${fmt(runMs, 1)} ms`, small: 'per full scenario in your browser',
      p: `176 zones × 24 hours × 4 indicators. The whole league table (9 scenarios) and every result card recompute instantly; Python took ${fmt(B.python_month_s, 2)} s for a 30-day month.` },
    { id: 'b6', cls: '', chip: 'Pass', t: 'Web model = Python model', num: '< 0.1%', small: 'largest difference, 4 test scenarios',
      p: 'This site runs a port of the team\'s simulate.py. Checked on normal day, rush hour, heat +5 °C and trees + roofs: every district result matches the Python numbers.' },
  ];
  $('#benchcards').innerHTML = cards.map(c => `<div class="bc ${c.cls}"><div class="top"><h4>${c.t}</h4><span class="chip">${c.chip}</span></div><div class="num">${c.num}<small>${c.small}</small></div>${['b1', 'b2', 'b3', 'b4'].includes(c.id) ? `<div class="ch"><canvas id="${c.id}"></canvas></div>` : ''}<p>${c.p}</p></div>`).join('');
  const dk = { color: '#b9b3a3' }, grid = { color: 'rgba(255,255,255,.07)' }, small = { animation: false, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { color: '#d6cfbf', boxWidth: 10 } } }, elements: { point: { radius: 0 } }, scales: { x: { ticks: dk, grid: { display: false } }, y: { ticks: dk, grid } } };
  new Chart($('#b1'), { type: 'line', data: { labels: H, datasets: [{ label: 'Measured July 2025', data: B.diurnal.measured, borderColor: '#d9652f', borderWidth: 3 }, { label: 'Model typical July', data: B.diurnal.typical, borderColor: '#9cc2b6', borderDash: [5, 4], borderWidth: 2 }] }, options: small });
  new Chart($('#b2'), { type: 'scatter', data: { datasets: [{ label: 'Karrada zones', data: B.zone_pts.filter(p => p[2] === 'k').map(p => ({ x: p[1], y: p[0] })), backgroundColor: '#d9652f', pointRadius: 3.5 }, { label: 'Jadriyah zones', data: B.zone_pts.filter(p => p[2] === 'j').map(p => ({ x: p[1], y: p[0] })), backgroundColor: '#7fa79b', pointRadius: 3.5 }] },
    options: { ...small, elements: { point: { radius: 3.5 } }, scales: { x: { ticks: dk, grid, title: { display: true, text: 'Satellite surface °C', color: '#b9b3a3' } }, y: { ticks: dk, grid, title: { display: true, text: 'Model air °C', color: '#b9b3a3' } } } } });
  new Chart($('#b3'), { type: 'line', data: { labels: H, datasets: [{ label: 'CAMS (real model) July', data: B.no2_cams, borderColor: '#d9652f', borderWidth: 3 }, { label: 'Twin July', data: B.no2_sim, borderColor: '#9cc2b6', borderDash: [5, 4], borderWidth: 2 }] }, options: small });
  new Chart($('#b4'), { type: 'bar', data: { labels: ['Model, raw', 'Iraq 2025 real', 'Model, calibrated'], datasets: [{ data: [perPerson, IRAQ_PEAK_KW_PER_PERSON, IRAQ_PEAK_KW_PER_PERSON], backgroundColor: ['#c9572a', '#7fa79b', '#5d8f82'] }] }, options: { ...small, plugins: { legend: { display: false } }, scales: { x: { ticks: dk, grid: { display: false } }, y: { ticks: dk, grid, title: { display: true, text: 'kW per resident at peak', color: '#b9b3a3' } } } } });
  const C = M.climate, opt = { ...small, scales: { x: { ticks: dk, grid: { display: false } }, y: { ticks: dk, grid } } };
  new Chart($('#c-clim'), { type: 'line', data: { labels: C.month, datasets: [{ label: 'Hottest hour', data: C.max, borderColor: '#d9652f', borderWidth: 3 }, { label: 'Average', data: C.mean, borderColor: '#f3e2b3', borderWidth: 2 }, { label: 'Coldest hour', data: C.min, borderColor: '#6d93a8', borderWidth: 2 }] }, options: opt });
  new Chart($('#c-air'), { type: 'bar', data: { labels: C.month, datasets: [{ label: 'NO₂', data: C.no2, backgroundColor: '#d9652f' }, { label: 'PM2.5', data: C.pm25, backgroundColor: '#5d8f82' }, { label: 'PM10 (dust)', data: C.pm10, backgroundColor: '#e8b43a' }] }, options: opt });
}
function buildAssumptions() {
  const A = M.assumptions, rows = [['Commercial share of floor area', 'commercial_share'], ['Base traffic (0–1)', 'traffic_base'], ['Electricity, kWh per m² per day', 'kwh_per_m2_day'], ['Air warming from traffic, °C', 'traffic_heat_c'], ['Background NO₂, µg/m³', 'no2_base_ugm3'], ['Extra NO₂ at full traffic', 'no2_per_traffic']];
  const C = M.climate_params, crow = [['Heat island at full building cover, °C', 'uhi_density_c'], ['Cooling per unit of vegetation, °C', 'uhi_ndvi_c'], ['Air °C per satellite surface °C', 'lst_coupling'], ['Air conditioning starts at, °C', 'cooling_base_c'], ['Extra electricity per °C above that', 'cooling_per_c'], ['Heat-stress line, °C', 'heat_stress_c']];
  $('#asm').innerHTML = `<thead><tr><th>Assumption</th><th>Karrada</th><th>Jadriyah</th></tr></thead><tbody>${rows.map(([l, k]) => `<tr><td>${l}</td><td>${A.karrada[k]}</td><td>${A.jadriyah[k]}</td></tr>`).join('')}${crow.map(([l, k]) => `<tr><td>${l}</td><td>${C[k]}</td><td>${C[k]}</td></tr>`).join('')}<tr><td>Electricity calibration (benchmark)</td><td>×${fmt(CAL, 3)}</td><td>×${fmt(CAL, 3)}</td></tr></tbody>`;
}

// ---------------------------------------------------------------- scroll → camera
let CAMPUS = null; // the campus stage loads with its page
async function campusPage(on) {
  if (document.body.classList.contains('no-gl')) return;
  if (!CAMPUS && on) { const m = await import('./campus.js?v=20261225e'); CAMPUS = m.campus({ pause: v => { if (R3) R3.paused = v; }, flyTo, shadows: () => { if (R3) R3.shadowDirty = true; } }); if (page !== 'campus') return; }
  if (CAMPUS) on ? CAMPUS.enter() : CAMPUS.leave();
}
const PAGES = ['home', 'lab', 'explore', 'compare', 'benchmarks', 'ai', 'campus', 'data'];
let from0 = 'home';
// leaving the home flight: read the orbit rig's numbers off the camera, so the next page starts from where we are
function camFrom(p) { const dir = new (R3.cam.position.constructor)(); R3.cam.getWorldDirection(dir); const t = Math.min(1500, p.y / Math.max(.05, -dir.y)), tx = p.x + dir.x * t, ty = -(p.z + dir.z * t), dx = p.x - tx, dy = -p.z - ty, h = Math.hypot(dx, dy), D = Math.hypot(h, p.y); return { tx, ty, d: D, p: Math.atan2(h, p.y) * 180 / Math.PI, a: Math.atan2(dx, dy) * 180 / Math.PI, h: 0 }; }
function route() {
  const p = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  page = p; document.body.dataset.page = p;
  $$('.page').forEach(s => s.classList.toggle('show', s.id === 'p-' + p));
  $$('#links a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + p));
  { const on = $('#links a.on'), L = $('#links'); if (on && L.scrollWidth > L.clientWidth) L.scrollTo({ left: on.offsetLeft - (L.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' }); }
  window.scrollTo(0, 0);
  const cam = { home: 'both', lab: st.view === 'campus' ? 'campusv' : st.view, explore: 'both', compare: 'compare', benchmarks: 'bench', ai: 'bench', campus: 'campus', data: 'data' }[p];
  if (p !== 'home') { if (filmOn) endClip(); $('#loader').classList.remove('clip'); document.body.classList.remove('dip'); if (R3 && from0 === 'home') { const c = R3.cam.position; Object.assign(cs, camFrom(c)); } flyTo(cam); } from0 = p; $('#exinfo').hidden = true; selB = -1; if (R3) R3.select(-1);
  campusPage(p === 'campus');
  if (p === 'lab') recolor(); if (p === 'explore') { $('#ex-s').textContent = scenById(st.scen).name + (st.trees || st.roofs ? ' + solutions' : ''); recolor(R, exHour, exLayer); }
  if (p === 'compare') renderMine(); if (p === 'ai') initAI(); if (p === 'home') { lastHomeH = -1; counters(); }
  if (window.Chart) requestAnimationFrame(() => Object.values(Chart.instances).forEach(c => c.resize()));
}
function counters() { $$('[data-count]').forEach(el => { const n = +el.dataset.count, t0 = performance.now();
  const f = now => { const k = Math.min(1, (now - t0) / 1600), v = Math.round(n * (1 - Math.pow(1 - k, 3))); el.textContent = v.toLocaleString('en-US'); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }); }
addEventListener('scroll', () => document.body.classList.toggle('down', scrollY > innerHeight * (page === 'home' || page === 'campus' ? 1 : .52) - 90), { passive: true });
function watchSections() { addEventListener('hashchange', route); route(); }

// ---------------------------------------------------------------- boot
(async () => {
  startClip(); setupHome();
  try {
    M = await load('model.json', [0, 10], 'Model and real data');
    // calibrate electricity on the normal day (see the benchmark)
    const raw = TwinModel.run(M, M.weather.july.temp, { calib: 1 });
    const rawPeak = Math.max(...Array.from({ length: 24 }, (_, h) => raw.dist.jadriyah.hourly.mw[h] + raw.dist.karrada.hourly.mw[h])) * 1000;
    CAL = IRAQ_PEAK_KW_PER_PERSON * (raw.dist.jadriyah.pop + raw.dist.karrada.pop) / rawPeak;
    BASE = TwinModel.run(M, M.weather.july.temp, { calib: CAL }); HOME_R = TwinModel.run(M, M.weather.hottest.temp, { calib: CAL });
    const t = performance.now(); for (let i = 0; i < 20; i++) TwinModel.run(M, M.weather.july.temp, { calib: CAL }); const runMs = (performance.now() - t) / 20;
    if (filmOn) homeTick(0);
    $('#hs-ms').textContent = fmt(runMs, 1) + ' ms'; RUN_MS = runMs; RAW_PP = rawPeak / (BASE.dist.jadriyah.pop + BASE.dist.karrada.pop);
    loadSaved(); buildScenUI(); update(); buildLeague(); buildSolutions(); buildBench(rawPeak, runMs); buildAssumptions();
    R3 = initGL();
    if (!R3) { document.body.classList.add('no-gl'); $('.exh p').textContent = 'This browser has 3D drawing turned off, so this is a picture of the city. The results and charts on the other pages all work.'; if (CAMPUS) CAMPUS.leave(); $('#loader').classList.add('done'); watchSections(); return; }
    PINS.forEach(p => { const d = document.createElement('div'); d.className = 'pin'; const b = document.createElement('b'); b.textContent = p.en; const i = document.createElement('i'); i.textContent = p.ar; b.appendChild(i); d.appendChild(b); d.appendChild(document.createElement('s')); $('#pins').appendChild(d); p.el = d; });
    let bar = 10; const more = v => { bar = Math.min(99, bar + v); lbar.style.width = bar + '%'; }, breathe = () => new Promise(r => setTimeout(r));
    const [D, , G] = await Promise.all([load('scene.json', [10, 50], 'City model'), R3.textures('assets/city/', () => more(4)), gate('assets/city/')]); D.r = G.roads(D.r); SCENE = D; bar = 74; more(0);
    lstat.textContent = 'Building the city…';
    R3.sky(); R3.ground(); R3.setZones(D.zq); R3.roads(D.r); await breathe(); R3.bridges(); R3.tower(); R3.lamps(); await R3.cars(MOBILE ? 1200 : 4200, MOBILE ? '' : 'assets/city/cars.json'); more(4);
    const cells = new Map(); D.b.forEach((b, i) => { if (REPLACED(i)) return; let x = 0, y = 0; const n = (b.length - 3) / 2; for (let k = 3; k < b.length; k += 2) { x += b[k] / n; y += b[k + 1] / n; } const c = Math.floor(x / 600) + ',' + Math.floor(y / 600); (cells.get(c) || cells.set(c, []).get(c)).push([b, i, D.bz[i]]); });
    let n = 0; for (const l of cells.values()) { R3.chunk(l); if (++n % 24 === 0) { more(1.6); await breathe(); } }
    R3.clear = clearing; await entrance(R3, G); R3.trees(D.t); await R3.plants('assets/city/plants.bin'); R3.streetTrees(D.r.filter(r => r.length > 4).map(r => { const p = []; for (let i = 1; i < r.length - 1; i += 2) p.push([r[i], r[i + 1]]); return [r[0], p]; }).filter(([, p]) => D.zq.some(z => p[0][0] > z[0] && p[0][0] < z[2] && p[0][1] > z[1] && p[0][1] < z[3])));
    recolor(); setupExplore(); setQuality(0); watchSections(); lbar.style.width = '100%'; requestAnimationFrame(frame); setTimeout(() => { ready = true; $('#loader').classList.add('done'); }, 60);
  } catch (e) { lstat.textContent = 'Could not load: ' + e.message; console.error(e); }
})();
})();
