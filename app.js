(() => {
'use strict';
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

// ---------------------------------------------------------------- 3D city
const canvas = $('#gl');
let R3 = null;
function initGL() {
  let ren;
  try { ren = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: MOBILE ? 'default' : 'high-performance' }); } catch (e) { return null; }
  ren.setPixelRatio(Math.min(devicePixelRatio || 1, MOBILE ? 1.25 : 1.6)); ren.setSize(innerWidth, innerHeight, false);
  // phones run out of GPU memory with shadows on and the browser drops the 3D context, which looks like flicker
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); document.body.classList.add('gl-lost'); });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  ren.shadowMap.enabled = !MOBILE; ren.shadowMap.type = THREE.PCFSoftShadowMap; ren.outputEncoding = THREE.sRGBEncoding;
  ren.toneMapping = THREE.ACESFilmicToneMapping; ren.toneMappingExposure = 1.05;
  const S = new THREE.Scene(); S.fog = new THREE.Fog(0xd9cfc0, 4000, 12000); S.background = new THREE.Color(0xd9cfc0);
  const cam = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 5, 40000);
  // a phone's address bar showing or hiding changes the height a little; resizing the canvas on every change makes it blink
  let lastW = innerWidth, lastH = innerHeight, rt = 0;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (innerWidth === lastW && Math.abs(innerHeight - lastH) < 140) return; lastW = innerWidth; lastH = innerHeight;
    ren.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }, 150); });
  const hemi = new THREE.HemisphereLight(0xcfe0ea, 0x8a6f4a, .55); S.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd9a8, 1.5); sun.castShadow = !MOBILE; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; S.add(sun); S.add(sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshLambertMaterial({ color: 0xbea98a })); ground.rotation.x = -Math.PI / 2; ground.position.y = -.1; ground.receiveShadow = true; S.add(ground);
  // facade texture: 2x2 windows per tile; the emissive copy lights 3 of 4 windows at night
  const tex = (lit) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.fillStyle = lit ? '#000' : '#fff'; g.fillRect(0, 0, 128, 128);
    [[14, 18, 1], [78, 18, 1], [14, 82, 0], [78, 82, 1]].forEach(([x, y, on]) => { g.fillStyle = lit ? (on ? '#ffcf86' : '#000') : '#8c9796'; g.fillRect(x, y, 36, 26); if (!lit) { g.fillStyle = '#b9c4c2'; g.fillRect(x, y, 36, 5); } });
    if (!lit) { g.fillStyle = '#e6e0d4'; g.fillRect(0, 56, 128, 8); g.fillRect(0, 120, 128, 8); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.encoding = THREE.sRGBEncoding; return t; };
  const bmat = new THREE.MeshLambertMaterial({ map: tex(false), emissiveMap: tex(true), emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, side: THREE.DoubleSide });
  return { ren, S, cam, hemi, sun, bmat, chunks: [], cars: null, roads: [] };
}
const BASECOL = [0xe2d6c2, 0xece4d6, 0xf4f1ea, 0xff5a4e, 0xcfc6b6, 0xe9e1cf].map(c => new THREE.Color(c));
function flat(arr, y, mat, shadow) {
  const pos = [];
  for (const r of arr) { const c = []; for (let i = 0; i < r.length; i += 2) c.push(new THREE.Vector2(r[i], r[i + 1])); if (c.length < 3) continue;
    let tri; try { tri = THREE.ShapeUtils.triangulateShape(c, []); } catch (e) { continue; } for (const t of tri) for (const k of t) pos.push(c[k].x, y, -c[k].y); }
  const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; ge.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  mat.side = THREE.DoubleSide; const me = new THREE.Mesh(ge, mat); me.receiveShadow = !!shadow; R3.S.add(me); return me;
}
function ribbons(lines, w, y, mat) {
  const pos = [];
  for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) { const x0 = l[i], y0 = l[i + 1], x1 = l[i + 2], y1 = l[i + 3], dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L * w / 2, ny = dx / L * w / 2;
    pos.push(x0 + nx, y, -(y0 + ny), x0 - nx, y, -(y0 - ny), x1 + nx, y, -(y1 + ny), x0 - nx, y, -(y0 - ny), x1 - nx, y, -(y1 - ny), x1 + nx, y, -(y1 + ny)); }
  const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; ge.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  mat.side = THREE.DoubleSide; const me = new THREE.Mesh(ge, mat); me.receiveShadow = true; R3.S.add(me); return me;
}
function buildChunk(list, zidx, g0) {
  const pos = [], uv = [], col = [], spans = [], all = [];
  list.forEach((b, j) => {
    const top = b[0], base = b[1], cat = b[2]; if (top <= base || cat === 3) return;
    let pts = []; for (let i = 3; i < b.length; i += 2) pts.push([b[i], b[i + 1]]);
    let A = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; } if (A < 0) pts.reverse();
    const shade = .86 + ((b[3] * 7 + b[4] * 13) % 17) / 100, c = BASECOL[cat].clone().multiplyScalar(shade);
    const start = pos.length / 3; let u = 0; const v0 = base / 6.6, v1 = top / 6.6;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), u1 = u + L / 8;
      const P = [[p[0], base, -p[1], u, v0], [q[0], base, -q[1], u1, v0], [q[0], top, -q[1], u1, v1], [p[0], top, -p[1], u, v1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(P[k][0], P[k][1], P[k][2]); uv.push(P[k][3], P[k][4]); col.push(c.r * .9, c.g * .9, c.b * .9); } u = u1; }
    const v2 = pts.map(p => new THREE.Vector2(p[0], p[1])); let tri = []; try { tri = THREE.ShapeUtils.triangulateShape(v2, []); } catch (e) {}
    for (const t of tri) for (const k of t) { pos.push(v2[k].x, top, -v2[k].y); uv.push(.02, .98); col.push(c.r * 1.04, c.g * 1.04, c.b * 1.04); }
    if (zidx[j] >= 0) spans.push([zidx[j], start, pos.length / 3 - start, shade, cat]);
    all.push([g0 + j, start, pos.length / 3 - start]);
  });
  const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  ge.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); ge.computeVertexNormals();
  const me = new THREE.Mesh(ge, R3.bmat); me.castShadow = me.receiveShadow = true; R3.S.add(me);
  R3.chunks.push({ ge, spans, all, me });
}
function trees(list) {
  if (MOBILE) list = list.filter((_, i) => i % 3 === 0);
  const n = list.length, crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x4f6d32 }), n),
    trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.18, .25, 1, 5), new THREE.MeshLambertMaterial({ color: 0x6b5338 }), n);
  const Mx = new THREE.Matrix4(), q = new THREE.Quaternion(), C2 = new THREE.Color();
  list.forEach((t, i) => { const h = Math.max(4, Math.min(14, (t[2] >= 30 ? 7 + (i % 5) : t[2]) || 8)), r = h * .36;
    crown.setColorAt(i, C2.setHSL(.24 + ((i * 37) % 11) / 150, .42, .22 + ((i * 53) % 9) / 100));
    Mx.compose(new THREE.Vector3(t[0], h - r * .9, -t[1]), q, new THREE.Vector3(r, r * .9, r)); crown.setMatrixAt(i, Mx);
    Mx.compose(new THREE.Vector3(t[0], (h - r) / 2, -t[1]), q, new THREE.Vector3(1, h - r, 1)); trunk.setMatrixAt(i, Mx); });
  crown.castShadow = trunk.castShadow = true; R3.S.add(crown); R3.S.add(trunk);
}
function tower() { // Presidency Tower from its 18 OSM parts
  const T = new THREE.Group(), x0 = -2405, x1 = -2378, y0 = -1718, y1 = -1694, W = x1 - x0, D = y1 - y0; T.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2); R3.S.add(T);
  const con = new THREE.MeshStandardMaterial({ color: 0xe8e0cf, roughness: .82 }), glass = new THREE.MeshStandardMaterial({ color: 0x22343c, roughness: .18, metalness: .6, emissive: 0xffb766, emissiveIntensity: 0 }), dark = new THREE.MeshStandardMaterial({ color: 0x3a3f3d, roughness: .9 });
  const box = (w, h, d, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; T.add(o); return o; };
  box(17, 10.8, 15, 0, 5.4, 0, glass);
  for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) { box(1, 10.8, 1, -W / 2 + .5 + i * (W - 1) / 6, 5.4, s * (D / 2 - .5), con); box(1, 10.8, 1, s * (W / 2 - .5), 5.4, -D / 2 + .5 + i * (D - 1) / 6, con); }
  box(W + 2, .6, D + 2, 0, 10.5, 0, con);
  const block = (b, t) => { const h = t - b; box(W - 1.2, h, D - 1.2, 0, b + h / 2, 0, glass); const fl = Math.round(h / 3.6);
    for (let i = 0; i <= 15; i++) for (const s of [-1, 1]) box(.32, h, .9, -W / 2 + i * W / 15, b + h / 2, s * D / 2, con);
    for (let i = 1; i < 13; i++) for (const s of [-1, 1]) box(.9, h, .32, s * W / 2, b + h / 2, -D / 2 + i * D / 13, con);
    for (let f = 0; f <= fl; f++) { const y = b + f * h / fl; box(W + .9, .38, 1.1, 0, y, D / 2, con); box(W + .9, .38, 1.1, 0, y, -D / 2, con); box(1.1, .38, D + .9, W / 2, y, 0, con); box(1.1, .38, D + .9, -W / 2, y, 0, con); } };
  block(10.8, 28.8); box(17, 3.6, 15, 0, 30.6, 0, dark); box(W + 1.6, .6, D + 1.6, 0, 32.1, 0, con); block(32.4, 75.6); box(W + 1.6, .8, D + 1.6, 0, 75.9, 0, con);
  const cr = new THREE.Shape(), r = 4; cr.moveTo(-W / 2 + r, -r); cr.lineTo(W / 2 - r, -r); cr.absarc(W / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2); cr.lineTo(-W / 2 + r, r); cr.absarc(-W / 2 + r, 0, r, Math.PI / 2, Math.PI * 1.5);
  const cg = new THREE.ExtrudeGeometry(cr, { depth: 6.3, bevelEnabled: false }); cg.rotateX(-Math.PI / 2); const cm = new THREE.Mesh(cg, con); cm.position.set(0, 76.3, 1); cm.castShadow = true; T.add(cm);
  R3.glass = glass;
}
function cars(lines) { // moving cars on the main roads, as many as the simulated traffic index says
  const roads = lines.filter(l => l.length >= 4).map(l => { const pts = []; for (let i = 0; i < l.length; i += 2) pts.push([l[i], l[i + 1]]); const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, cum, len: cum[cum.length - 1] }; }).filter(r => r.len > 80);
  const N = MOBILE ? 500 : 1400, mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(9, 3.2, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  const C = new THREE.Color(), list = [];
  for (let i = 0; i < N; i++) { const r = roads[(i * 7919) % roads.length]; list.push({ r, s: (i * 131.7) % r.len, v: 9 + (i % 7), dir: i % 2 ? 1 : -1, cx: (r.pts[0][0] + r.pts[r.pts.length - 1][0]) / 2 });
    mesh.setColorAt(i, C.set(i % 2 ? 0xfff3d6 : 0xff5a4e)); }
  R3.S.add(mesh); R3.cars = { mesh, list, N };
}
function moveCars(dt, frac, speed) {
  const c = R3.cars; if (!c) return; const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  const n = Math.round(c.N * Math.min(1, frac)); c.mesh.count = n;
  for (let i = 0; i < n; i++) { const o = c.list[i], r = o.r; o.s = (o.s + o.dir * o.v * speed * dt * 6 + r.len) % r.len;
    let k = 1; while (k < r.cum.length - 1 && r.cum[k] < o.s) k++; const a = r.pts[k - 1], b = r.pts[k], t = (o.s - r.cum[k - 1]) / ((r.cum[k] - r.cum[k - 1]) || 1);
    V.set(a[0] + (b[0] - a[0]) * t, 2, -(a[1] + (b[1] - a[1]) * t)); Q.setFromAxisAngle(Y, Math.atan2(b[1] - a[1], b[0] - a[0]));
    Mx.compose(V, Q, S1); c.mesh.setMatrixAt(i, Mx); }
  c.mesh.instanceMatrix.needsUpdate = true;
}

// colour ramps
const RAMPS = {
  temp: { lo: 25, hi: 54, t: 'Air temperature', u: '°C', stops: [[25, '#2f6db5'], [33, '#86c9c0'], [40, '#f4f1ea'], [45, '#f28c28'], [49, '#ff5a4e'], [54, '#7a0c2e']] },
  traffic: { lo: 0, hi: 1.3, t: 'Traffic index', u: '', stops: [[0, '#3a4258'], [.25, '#e8e1d2'], [.6, '#f28c28'], [1, '#ff5a4e'], [1.3, '#7a0c2e']] },
  power: { lo: 0, hi: 1, t: 'Electricity use (share of the busiest zone)', u: '', stops: [[0, '#26304a'], [.25, '#1f9a74'], [.55, '#f4f1ea'], [.8, '#f28c28'], [1, '#ff5a4e']] },
  no2: { lo: 10, hi: 80, t: 'NO₂ air pollution', u: 'µg/m³', stops: [[10, '#1f9a74'], [25, '#f4f1ea'], [40, '#f28c28'], [60, '#ff5a4e'], [80, '#7a0c2e']] },
};
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
function ramp(L, v) { const s = L.stops; if (v <= s[0][0]) return hex(s[0][1]); for (let i = 1; i < s.length; i++) if (v <= s[i][0]) { const t = (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]), a = hex(s[i - 1][1]), b = hex(s[i][1]); return a.map((x, j) => x + (b[j] - x) * t); } return hex(s[s.length - 1][1]); }
function zoneValue(zr, layer, h, maxPow) {
  if (layer === 'temp') return zr.temp[h]; if (layer === 'traffic') return zr.traffic[h]; if (layer === 'no2') return zr.no2[h];
  return (zr.kwh[h] / zr.z.fa) / maxPow;
}
function recolor(src, hour, layer) {
  src = src || R; hour = hour == null ? st.hour : hour; layer = layer || st.layer;
  if (!R3 || !src) return; const L = RAMPS[layer], h = hour;
  let maxPow = 0; for (const zr of BASE.zones) for (let k = 0; k < 24; k++) maxPow = Math.max(maxPow, zr.kwh[k] / zr.z.fa);
  paint(src.zones.map(zr => ramp(L, zoneValue(zr, layer, h, maxPow))));
  $('#lg-bar').style.background = `linear-gradient(90deg,${L.stops.map(([v, c]) => `${c} ${((v - L.lo) / (L.hi - L.lo) * 100).toFixed(0)}%`).join(',')})`;
  $('#lg-t').textContent = `${L.t} at ${hh(h)}`;
  $('#lg-a').textContent = layer === 'power' ? 'low' : L.lo + (L.u ? ' ' + L.u : ''); $('#lg-b').textContent = layer === 'power' ? 'highest' : L.hi + (L.u ? ' ' + L.u : '');
}
function paint(zc) {
  for (const ch of R3.chunks) { const a = ch.ge.attributes.color.array;
    for (const [zi, start, count, shade] of ch.spans) { const c = zc[zi]; for (let v = start; v < start + count; v++) { a[v * 3] = c[0] * shade; a[v * 3 + 1] = c[1] * shade; a[v * 3 + 2] = c[2] * shade; } }
    ch.ge.attributes.color.needsUpdate = true; }
}

// camera rig
const CAMS = {
  hero: { t: [-300, 200], d: 5200, p: 60, a: 20 }, both: { t: [-150, 150], d: 4400, p: 52, a: -10 }, karrada: { t: [1500, 950], d: 1900, p: 58, a: 30 },
  jadriyah: { t: [-1300, -600], d: 2500, p: 55, a: 200 }, campusv: { t: [-2050, -1750], d: 1500, p: 60, a: 210 },
  compare: { t: [900, 800], d: 1100, p: 70, a: 120 }, bench: { t: [-500, 0], d: 6400, p: 42, a: 300 },
  campus: { t: [-2391, -1706], d: 340, p: 72, a: 225, h: 36 }, data: { t: [0, 0], d: 7200, p: 55, a: 0 },
};
const PINS = [
  { p: [1590, 874, 40], en: 'Al-Karrada', ar: 'الكرادة', on: ['both', 'karrada'] }, { p: [-1095, -208, 40], en: 'Al-Jadriyah', ar: 'الجادرية', on: ['both', 'jadriyah'] },
  { p: [-2390, -1706, 86], en: 'Presidency Tower', ar: 'برج رئاسة الجامعة', on: ['campusv', 'campus'] }, { p: [-2000, -1850, 40], en: 'University of Baghdad', ar: 'جامعة بغداد', on: ['jadriyah'] },
  { p: [-2458, -1754, 15], en: 'Central Library', ar: 'المكتبة المركزية', on: ['campus'] },
];
let camKey = 'hero';
const cs = { tx: -300, ty: 200, d: 9000, p: 60, a: -20, h: 0 }; let from = { ...cs }, to = { ...cs }, t0 = 0, dur = 1, drift = 0;
function flyTo(key) { const c = CAMS[key]; if (!c) return; camKey = key; cs.a += drift; drift = 0; from = { ...cs }; let a = c.a; while (a - cs.a > 180) a -= 360; while (a - cs.a < -180) a += 360;
  to = { tx: c.t[0], ty: c.t[1], d: c.d, p: c.p, a, h: c.h || 0 }; t0 = performance.now(); dur = RM ? 1 : 2600; }
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
function sunFor(hour) { const el = Math.sin(Math.PI * (hour - 5.6) / 13.8) * 72; return { el, az: 90 + (hour - 6) * 15 }; }
let page = 'home', HOME_R = null, homeHour = 5, lastHomeH = -1, tourI = 0, tourT = 0;
const TOUR = ['hero', 'karrada', 'jadriyah', 'campusv', 'campus'];
const TOURCAP = { hero: '', karrada: '', jadriyah: '', campusv: '', campus: '' };
function homeTick(dt) {
  homeHour += dt * (RM ? 0 : 1.1); if (homeHour >= 24) homeHour -= 24;
  const h = Math.floor(homeHour); if (h !== lastHomeH) { lastHomeH = h; recolor(HOME_R, h, 'temp'); const c = combine(HOME_R, 'both');
    $('#tl-clock').textContent = hh(h); { const pc = $('#p-clock'); if (pc) pc.textContent = hh(h); } $('#tl-temp').textContent = fmt(Math.max(...HOME_R.zones.map(z => z.temp[h])), 1) + ' °C';
    $('#tl-mw').textContent = fmt(HOME_R.dist.jadriyah.hourly.mw[h] + HOME_R.dist.karrada.hourly.mw[h], 0) + ' MW'; $('#tl-tr').textContent = fmt((HOME_R.dist.karrada.hourly.traffic[h] + HOME_R.dist.jadriyah.hourly.traffic[h]) / 2, 2); }
  $('#tl-p').style.width = (homeHour / 24 * 100) + '%';
  if (page !== 'home') return;
  tourT += dt; if (tourT > 9 && !RM) { tourT = 0; tourI = (tourI + 1) % TOUR.length; flyTo(TOUR[tourI]); }
}
function frame(now) {
  if (!R3) return; const { ren, S, cam, sun, hemi } = R3; const dt = Math.min(.05, (now - (frame.last || now)) / 1000); frame.last = now;
  const k = Math.min(1, (now - t0) / dur), e = page === 'present' ? 1 - Math.pow(1 - k, 3) : ease(k); for (const key in to) cs[key] = from[key] + (to[key] - from[key]) * e;
  const arc = page === 'present' ? 1 : 1 + .3 * Math.sin(Math.PI * e) * (k < 1 ? 1 : 0); if (!RM && page !== 'explore') drift += dt * (page === 'present' ? .6 : 1.0);
  if (page === 'explore') keyMove(dt);
  const p = cs.p * Math.PI / 180, a = (cs.a + drift) * Math.PI / 180, dd = cs.d * arc;
  cam.position.set(cs.tx + dd * Math.sin(p) * Math.sin(a), cs.h + dd * Math.cos(p), -(cs.ty + dd * Math.sin(p) * Math.cos(a))); cam.lookAt(cs.tx, cs.h, -cs.ty);
  cam.near = Math.max(4, cs.d * .05); cam.far = cs.d * 8 + 5000; cam.updateProjectionMatrix(); S.fog.near = cs.d * 1.1; S.fog.far = cs.d * 4 + 3000;
  if (HOME_R && (page === 'home' || (page === 'present' && pLapse))) homeTick(dt);
  const hour = page === 'lab' ? st.hour + .5 : page === 'home' || (page === 'present' && pLapse) ? homeHour : page === 'present' ? 16 : page === 'explore' ? exHour + .5 : 17.2, sp = sunFor(hour), night = Math.max(0, Math.min(1, (6 - sp.el) / 14));
  const se = Math.max(sp.el, 4) * Math.PI / 180, sa = sp.az * Math.PI / 180, sd = 3000;
  sun.position.set(cs.tx + sd * Math.cos(se) * Math.sin(sa), sd * Math.sin(se), -(cs.ty + sd * Math.cos(se) * Math.cos(sa))); sun.target.position.set(cs.tx, 0, -cs.ty);
  const sz = Math.min(2600, cs.d * .9 + 200), sc = sun.shadow.camera; sc.left = sc.bottom = -sz; sc.right = sc.top = sz; sc.near = 10; sc.far = 8000; sc.updateProjectionMatrix();
  const warm = Math.max(0, (25 - sp.el) / 25); sun.color.setRGB(1, .94 - .2 * warm, .86 - .4 * warm); sun.intensity = (1.5 - .5 * warm) * (1 - night);
  hemi.intensity = .55 - .35 * night; const sky = new THREE.Color(0xd9cfc0).lerp(new THREE.Color(0x0e1322), night); S.background = sky; S.fog.color = sky;
  R3.bmat.emissiveIntensity = night * .9; if (R3.glass) R3.glass.emissiveIntensity = night * .9;
  const src = page === 'home' || page === 'present' ? HOME_R : R, hr = page === 'home' || page === 'present' ? Math.floor(homeHour) % 24 : page === 'explore' ? exHour : st.hour;
  const traf = src ? (st.view === 'jadriyah' && page === 'lab' ? src.dist.jadriyah : src.dist.karrada).hourly.traffic[hr] : .3;
  moveCars(dt, ['lab', 'home', 'explore', 'present'].includes(page) ? traf / .9 : .35, Math.max(.25, 1.25 - traf * .8));
  ren.render(S, cam);
  fc++; ft += dt; if (ft > 3 && !lowQ) { if (fc / ft < 24) { lowQ = true; ren.setPixelRatio(1); ren.setSize(innerWidth, innerHeight, false); sun.castShadow = false; } fc = 0; ft = 0; }
  if (page === 'present') pTick(now);
  const V = new THREE.Vector3();
  for (const pn of PINS) { V.set(pn.p[0], pn.p[2], -pn.p[1]).project(cam); const on = page !== 'present' && pn.on.includes(camKey) && k > .85 && V.z < 1; pn.el.classList.toggle('on', on); pn.el.style.left = ((V.x + 1) / 2 * innerWidth) + 'px'; pn.el.style.top = ((1 - V.y) / 2 * innerHeight) + 'px'; }
  requestAnimationFrame(frame);
}
let fc = 0, ft = 0, lowQ = false;

// ---------------------------------------------------------------- explore: free camera + building info
let SCENE = null, exHour = 15, exLayer = 'temp', selB = -1; const keys = new Set();
function camInstant() { cs.a += drift; drift = 0; from = { ...cs }; to = { ...cs }; t0 = 0; dur = 1; }
function keyMove(dt) { if (!keys.size) return; const sp = cs.d * .8 * dt, a = (cs.a) * Math.PI / 180; let mx = 0, my = 0;
  if (keys.has('w') || keys.has('arrowup')) my -= 1; if (keys.has('s') || keys.has('arrowdown')) my += 1; if (keys.has('a') || keys.has('arrowleft')) mx -= 1; if (keys.has('d') || keys.has('arrowright')) mx += 1;
  // forward = towards where the camera looks
  const fw = -my; cs.tx += (-mx * Math.cos(a) - fw * Math.sin(a)) * sp; cs.ty += (mx * Math.sin(a) - fw * Math.cos(a)) * sp;
  if (keys.has('q')) cs.a -= 60 * dt; if (keys.has('e')) cs.a += 60 * dt; if (keys.has('r')) cs.d = Math.max(60, cs.d * (1 - dt)); if (keys.has('f')) cs.d = Math.min(9000, cs.d * (1 + dt));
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
  canvas.addEventListener('wheel', e => { if (page !== 'explore') return; e.preventDefault(); camInstant(); cs.d = Math.max(60, Math.min(9000, cs.d * Math.pow(1.0015, e.deltaY))); from = { ...cs }; to = { ...cs }; }, { passive: false });
  canvas.addEventListener('touchstart', e => { if (page !== 'explore' || e.touches.length !== 2) return; const [a, b] = e.touches; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), cd: cs.d }; }, { passive: true });
  canvas.addEventListener('touchmove', e => { if (!pinch || e.touches.length !== 2) return; const [a, b] = e.touches; cs.d = Math.max(60, Math.min(9000, pinch.cd * pinch.d / Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))); from = { ...cs }; to = { ...cs }; }, { passive: true });
  canvas.addEventListener('touchend', () => { pinch = null; });
  addEventListener('keydown', e => { if (page !== 'explore' || /input|select|textarea/i.test(e.target.tagName)) return; const k = e.key.toLowerCase(); if (['w', 'a', 's', 'd', 'q', 'e', 'r', 'f', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { e.preventDefault(); camInstant(); keys.add(k); } });
  addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  $$('#exgo button').forEach(b => b.onclick = () => flyTo(b.dataset.g));
  $$('#exlayers button').forEach(b => b.onclick = () => { exLayer = b.dataset.l; $$('#exlayers button').forEach(x => x.classList.toggle('on', x === b)); recolor(R, exHour, exLayer); if (selB >= 0) highlight(selB); });
  $('#ex-hr').oninput = () => { exHour = +$('#ex-hr').value; $('#ex-hro').textContent = hh(exHour); recolor(R, exHour, exLayer); if (selB >= 0) { highlight(selB); info(selB); } };
}
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function pick(x, y) {
  if (!R3) return; mouse.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(mouse, R3.cam);
  const hits = ray.intersectObjects(R3.chunks.map(c => c.me), false); if (!hits.length) { $('#exinfo').hidden = true; selB = -1; recolor(R, exHour, exLayer); return; }
  const h = hits[0], ch = R3.chunks.find(c => c.me === h.object), v = h.faceIndex * 3; let lo = 0, hi = ch.all.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ch.all[m][1] <= v) lo = m; else hi = m - 1; }
  selB = ch.all[lo][0]; recolor(R, exHour, exLayer); highlight(selB); info(selB);
}
function highlight(gi) { for (const ch of R3.chunks) { const s = ch.all.find(a => a[0] === gi); if (!s) continue; const a = ch.ge.attributes.color.array;
  for (let v = s[1]; v < s[1] + s[2]; v++) { a[v * 3] = 1; a[v * 3 + 1] = .86; a[v * 3 + 2] = .2; } ch.ge.attributes.color.needsUpdate = true; } }
function polyArea(b) { let A = 0; const n = (b.length - 3) / 2; for (let i = 0; i < n; i++) { const x1 = b[3 + i * 2], y1 = b[4 + i * 2], x2 = b[3 + ((i + 1) % n) * 2], y2 = b[4 + ((i + 1) % n) * 2]; A += x1 * y2 - x2 * y1; } return Math.abs(A) / 2; }
function info(gi) {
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
  $('#exinfo').innerHTML = `<button class="x" aria-label="Close">×</button><h4>${title}</h4>${ar}<div style="font-size:13px;color:#bdb8ad;margin-top:4px">${DN[cat]} · ${hh(exHour)} · ${esc(scenById(st.scen).name)}</div><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  $('#exinfo').hidden = false; $('#exinfo .x').onclick = () => { $('#exinfo').hidden = true; selB = -1; recolor(R, exHour, exLayer); };
}
function goZone(zid) { if (!SCENE) return; const zi = M.zones.findIndex(z => z.id === zid); if (zi < 0) return; const q = SCENE.zq[zi];
  CAMS.zone = { t: [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2], d: 520, p: 62, a: cs.a + drift + 30 }; flyTo('zone');
  const gi = SCENE.bz.findIndex(x => x === zi); if (gi >= 0) setTimeout(() => { selB = gi; recolor(R, exHour, exLayer); highlight(gi); info(gi); }, 900); }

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
    const data = { labels: H, datasets: [{ label: 'Real (measured)', data: real, borderColor: '#f4f1ea', borderWidth: 3 }, { label: 'AI forecast', data: p, borderColor: '#ff5a4e', borderWidth: 3 }, { label: 'Same as yesterday', data: per, borderColor: '#8a8d93', borderDash: [5, 4], borderWidth: 2 }] };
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
    aiCharts.l = new Chart($('#c-ai-live'), { type: 'line', data: { labels: H, datasets: [{ label: 'AI forecast', data: p, borderColor: '#ff5a4e', borderWidth: 3 }, { label: 'Open-Meteo forecast', data: T[4], borderColor: '#2f9a74', borderWidth: 2, borderDash: [5, 4] }, { label: 'Today', data: T[3], borderColor: '#8a8d93', borderWidth: 1.5 }] }, options: opt });
    $('#ai-live-chip').textContent = 'Live'; $('#ai-live-num').innerHTML = `${fmt(Math.max(...p), 1)} °C <small>AI's hottest hour, ${label}</small>`;
    $('#ai-live-p').innerHTML = `The AI read the last three days of real Baghdad weather and predicts tomorrow. Open-Meteo's professional forecast is shown for comparison: they differ by ${fmt(p.reduce((s, v, h) => s + Math.abs(v - T[4][h]), 0) / 24, 1)} °C per hour on average.`;
    $('#ai-live-run').disabled = false; $('#ai-live-run').onclick = () => useForecast(p, `AI forecast for ${label}`);
  } catch (e) { $('#ai-live-chip').textContent = 'Offline'; $('#ai-live-p').textContent = 'Live weather could not be reached from here, so the live forecast is off. The test on 2025 days below works offline.'; }
}

// ---------------------------------------------------------------- presentation mode: the city is the slide
// Each slide is a camera shot plus objects placed on the real map: light pillars whose height is
// the number, and stakes that pin a fact to the place it is about. Slides cut through black like film.
let pcur = -1, pLapse = true, PX = [], pT0 = 0, pSplit = null, ZL = null, PSL = null, pRise = null, pSys = null, pTok = 0;
const PC = { coral: 0xff5a4e, tang: 0xf28c28, em: 0x1f9a74, pearl: 0xf4f1ea, smoke: 0x8a8d93, deep: 0xd6323a };
const PSTYLE = { coral: '#ff5a4e', tang: '#f28c28', em: '#2fbf8f', pearl: '#f4f1ea', smoke: '#b9bcc2', deep: '#ff7a70' };
function distC(d) { let x = 0, y = 0, n = 0; M.zones.forEach((z, i) => { if (z.d !== d[0]) return; const q = SCENE.zq[i]; x += (q[0] + q[2]) / 2; y += (q[1] + q[3]) / 2; n++; }); return [x / n, y / n]; }
// points in a row across the screen for a given shot (s = sideways metres, f = metres away from the camera)
function rowAt(key, s, f = 0) { const c = CAMS[key], a = c.a * Math.PI / 180; return [c.t[0] - Math.cos(a) * s - Math.sin(a) * f, c.t[1] + Math.sin(a) * s - Math.cos(a) * f]; }
Object.assign(CAMS, {
  s_open: { t: [-300, 100], d: 5200, p: 68, a: 20, h: 80 }, s_prob: { t: [1450, 900], d: 3400, p: 62, a: 30, h: 120 },
  s_idea: { t: [-500, -250], d: 4600, p: 58, a: 20 }, s_gap: { t: [-300, -200], d: 5400, p: 60, a: 10, h: 100 },
  s_built: { t: [-250, -150], d: 6000, p: 54, a: 15 }, s_sys: { t: [-60, 40], d: 4700, p: 58, a: 15 },
  s_bench: { t: [-900, -700], d: 4000, p: 60, a: 200, h: 80 }, s_end: { t: [-2260, -1700], d: 1500, p: 70, a: 215, h: 40 },
});
const SYS = [{ l: 'temp', en: 'Heat', ar: 'الحرارة' }, { l: 'traffic', en: 'Traffic', ar: 'المرور' }, { l: 'power', en: 'Electricity', ar: 'الكهرباء' }, { l: 'no2', en: 'Air', ar: 'الهواء' }];
let RUSH = null;
function pSlides() {
  const K = distC('karrada'), J = distC('jadriyah'), T = [-2390, -1706], KJ = f => [K[0] + (J[0] - K[0]) * f, K[1] + (J[1] - K[1]) * f];
  const L = id => LEAGUE.find(r => r.s.id === id).c, nm = L('normal'), ru = L('rush'), hw = L('heatwave');
  const cool = TwinModel.run(M, M.weather.hottest.temp, { green: .15, roofs: .6, calib: CAL }), cc = combine(cool, 'both');
  const pct = (a, b) => (a >= b ? '+' : '−') + fmt(Math.abs(a / b - 1) * 100, 0) + '%';
  return [
    { cam: 's_open', lapse: true, title: true },
    { cam: 's_prob', en: 'Baghdad is under pressure from four sides', ar: 'بغداد تحت ضغط من أربع جهات',
      say: ['The city keeps getting hotter, the grid cannot meet demand, the air is polluted and the roads have no public data. Every decision is made without a way to test it first.', 'المدينة تزداد حرارة، والشبكة لا تلبّي الطلب، والهواء ملوّث، ولا توجد بيانات معلنة عن الطرق. وكل قرار يُتّخذ دون وسيلة لاختباره مسبقاً.'], items: [
      { t: 'pillar', at: rowAt('s_prob', -1550, 150), h: 51.8 * 8, c: 'coral', r: 60, tag: 'Heat · الحرارة', big: '51.8 °C', en: 'hottest day, 28 July 2025', ar: 'أعلى حرارة، 28 تموز 2025' },
      { t: 'pillar', at: rowAt('s_prob', -520), h: 55 * 6, c: 'pearl', tag: 'Power · الكهرباء', big: '55 GW', en: 'electricity Iraq needs', ar: 'الكهرباء التي يحتاجها العراق', d: 250 },
      { t: 'pillar', at: rowAt('s_prob', -20, 260), h: 28 * 6, c: 'em', big: '28 GW', en: 'the most it has produced', ar: 'أعلى ما أنتجه', d: 400 },
      { t: 'pillar', at: rowAt('s_prob', 720), h: 27.7 / 5 * 70, c: 'tang', tag: 'Air · الهواء', big: fmt(27.7 / 5, 1) + '×', en: 'the WHO limit for fine dust, July', ar: 'ضعف حد منظمة الصحة للغبار الدقيق', d: 650 },
      { t: 'stake', at: rowAt('s_prob', 1400, -150), tag: 'Traffic · المرور', big: '0', en: 'public traffic counts for these roads', ar: 'إحصاءات مرور معلنة لهذه الطرق', d: 900 } ] },
    { cam: 's_idea', en: 'The idea: a digital twin', ar: 'الفكرة: توأم رقمي', flow: true,
      say: ['A digital twin is a copy of the city that runs on real data. We change one thing, like more cars, a heatwave or more trees, and watch heat, traffic, power and air respond.', 'التوأم الرقمي نسخة من المدينة تعمل ببيانات حقيقية. نغيّر شيئاً واحداً، كزيادة السيارات أو موجة حر أو زراعة الأشجار، ونرى كيف تستجيب الحرارة والمرور والكهرباء والهواء.'], items: [
      { t: 'stake', at: rowAt('s_idea', -1900, 300), big: '1', en: 'Real data: buildings, satellites, weather, people', ar: 'بيانات حقيقية: مبانٍ وأقمار صناعية وطقس وسكان' },
      { t: 'stake', at: rowAt('s_idea', -650, -300), big: '2', en: '3D twin: every building in its real place', ar: 'توأم ثلاثي الأبعاد: كل مبنى في مكانه', d: 300 },
      { t: 'stake', at: rowAt('s_idea', 600, 300), big: '3', en: 'Simulation: 4 systems, 24 hours', ar: 'محاكاة: 4 أنظمة على مدار 24 ساعة', d: 600 },
      { t: 'stake', at: rowAt('s_idea', 1850, -200), big: '4', en: 'What if? Test it before building it', ar: 'ماذا لو؟ نختبر قبل أن نبني', d: 900, hot: true } ] },
    { cam: 's_gap', split: true, en: 'Digital twins exist, but not for Baghdad', ar: 'التوائم الرقمية موجودة، لكن ليس لبغداد',
      say: ['Singapore spent S$73 million on its twin and Helsinki keeps an open 3D model. Studies of Baghdad used satellite images: one indicator at one moment. Ours is free, built for Baghdad, and answers what-if questions every hour.', 'أنفقت سنغافورة 73 مليون دولار سنغافوري على توأمها، وتملك هلسنكي نموذجاً مفتوحاً ثلاثي الأبعاد. أما دراسات بغداد فاعتمدت صور الأقمار الصناعية: مؤشر واحد في لحظة واحدة. عملنا مجاني ومبني لبغداد ويجيب عن «ماذا لو» كل ساعة.'], items: [
      { t: 'pillar', at: rowAt('s_gap', -2100, 200), h: 520, c: 'smoke', r: 80, big: 'S$73M', en: 'Virtual Singapore, 2014', ar: 'سنغافورة الافتراضية، 2014' },
      { t: 'pillar', at: rowAt('s_gap', -900, -200), h: 400, c: 'smoke', r: 80, big: '3D+', en: 'Helsinki’s open city model', ar: 'نموذج هلسنكي المفتوح', d: 250 },
      { t: 'pillar', at: rowAt('s_gap', 300, 200), h: 120, c: 'smoke', r: 80, big: '1 × 1', en: 'indicator × moment: Baghdad satellite studies', ar: 'مؤشر × لحظة: دراسات بغداد', d: 500 },
      { t: 'pillar', at: rowAt('s_gap', 1700, -100), h: 700, c: 'coral', r: 90, big: '4 × 24', en: 'systems × hours, free: ours', ar: 'أنظمة × ساعات، مجاناً: عملنا', d: 900 } ] },
    { cam: 's_built', rise: true, zones: true, en: 'What we built', ar: 'ماذا بنينا',
      say: ['Every building in its real place from open maps and satellites, a full year of real weather, population and land cover, all running in an ordinary browser.', 'كل مبنى في مكانه الحقيقي من الخرائط المفتوحة والأقمار الصناعية، مع سنة كاملة من الطقس الحقيقي والسكان والغطاء الأرضي، وكل ذلك يعمل في متصفح عادي.'], items: [
      { t: 'stake', at: KJ(.22), z: 60, big: '15,489', en: 'buildings in the two districts', ar: 'مبنى في المنطقتين', d: 900 },
      { t: 'stake', at: KJ(.45), z: 60, big: '176', en: 'zones simulated every hour', ar: 'منطقة تُحاكى كل ساعة', d: 1200 },
      { t: 'pillar', at: T, h: 83, c: 'coral', r: 26, big: '595', en: 'campus buildings + the 82.7 m tower', ar: 'مبنى في الحرم مع برج الرئاسة', d: 1500 },
      { t: 'stake', at: KJ(.68), z: 40, big: '8,760', en: 'hours of real 2025 weather', ar: 'ساعة من طقس 2025 الحقيقي', d: 1800 } ] },
    { cam: 's_sys', sys: true, en: 'Four systems, one model, every hour', ar: 'أربعة أنظمة، نموذج واحد، كل ساعة',
      say: ['Everything is connected: hotter air means more air conditioning, more cars mean dirtier air. Change one input and every map updates.', 'كل شيء مترابط: الهواء الأحرّ يعني تكييفاً أكثر، والسيارات الأكثر تعني هواءً أسوأ. غيّر مدخلاً واحداً فتتحدّث كل الخرائط.'], items: [
      { t: 'stake', ph: 0, at: KJ(.3), z: 40, big: fmt(hw.heat_hours, 1) + ' h', en: 'above 45 °C per resident, hottest day', ar: 'ساعة فوق 45 درجة لكل ساكن في أحرّ يوم' },
      { t: 'stake', ph: 0, at: KJ(.75), z: 40, big: '−' + fmt(Math.abs(cc.peak_temp - hw.peak_temp), 1) + ' °C', en: 'with trees and white roofs', ar: 'مع الأشجار والأسطح البيضاء', hot: true },
      { t: 'stake', ph: 1, at: KJ(.25), z: 40, big: '+60%', en: 'cars at rush hour', ar: 'سيارات أكثر في ساعة الذروة' },
      { t: 'stake', ph: 1, at: KJ(.7), z: 40, big: pct(ru.mean_traffic, nm.mean_traffic), en: 'congestion across both districts', ar: 'ازدحام في المنطقتين', hot: true },
      { t: 'stake', ph: 2, at: KJ(.3), z: 40, big: fmt(hw.peak_mw, 0) + ' MW', en: 'peak demand on the hottest day', ar: 'ذروة الطلب في أحرّ يوم' },
      { t: 'stake', ph: 2, at: KJ(.75), z: 40, big: pct(hw.peak_mw, nm.peak_mw), en: 'compared with a normal July day', ar: 'مقارنة بيوم تموز اعتيادي', hot: true },
      { t: 'stake', ph: 3, at: KJ(.3), z: 40, big: pct(ru.mean_no2, nm.mean_no2), en: 'NO₂ pollution at rush hour', ar: 'تلوث ثاني أكسيد النيتروجين في الذروة' },
      { t: 'stake', ph: 3, at: KJ(.75), z: 40, big: fmt(ru.over_who * 100, 0) + '%', en: 'of residents above the WHO guideline', ar: 'من السكان فوق حد منظمة الصحة', hot: true } ] },
    { cam: 's_bench', en: 'Benchmarks: checked against reality', ar: 'المقارنة المرجعية: مقارنة بالواقع',
      say: [`We tested the twin against satellites, a European air-quality model and Iraq’s real electricity peak, and we show what failed too. A whole day runs in ${fmt(RUN_MS, 1)} milliseconds.`, `اختبرنا التوأم مقابل الأقمار الصناعية ونموذج أوروبي لجودة الهواء وذروة الكهرباء الحقيقية في العراق، ونعرض ما لم ينجح أيضاً. اليوم الكامل يُحاكى في ${fmt(RUN_MS, 1)} جزء من الألف من الثانية.`], items: [
      { t: 'pillar', at: rowAt('s_bench', -1250), h: 115 * 4, c: 'coral', r: 60, big: '1.15 °C', en: 'AI forecast error, 72 unseen days', ar: 'خطأ تنبؤ الذكاء الاصطناعي' },
      { t: 'pillar', at: rowAt('s_bench', -500), h: 150 * 4, c: 'smoke', r: 60, big: '1.50 °C', en: '"same as yesterday"', ar: '«مثل الأمس»', d: 200 },
      { t: 'stake', at: rowAt('s_bench', 150, -300), chip: 'Pass', ok: 'pass', big: 'r = ' + fmt(M.bench.zone_corr, 2), en: 'hot zones match the satellite', ar: 'المناطق الحارة تطابق القمر الصناعي', d: 500 },
      { t: 'stake', at: rowAt('s_bench', 750, 250), chip: 'Half', ok: 'half', big: fmt(M.bench.no2_sim_mean, 1) + ' / ' + fmt(M.bench.no2_cams_mean, 1), en: 'NO₂ level right, night peak missed', ar: 'مستوى التلوث صحيح والذروة الليلية لا', d: 700 },
      { t: 'stake', at: rowAt('s_bench', 1350, -250), chip: 'Calibrated', ok: 'fix', big: fmt(RAW_PP, 1) + ' → ' + fmt(IRAQ_PEAK_KW_PER_PERSON, 1), en: 'kW per resident, fitted to Iraq’s 55 GW peak', ar: 'الكهرباء لكل ساكن، معايَرة على ذروة العراق', d: 900 } ] },
    { cam: 's_end', lapse: true, end: true, en: 'What held us back, and what comes next', ar: 'ما الذي أوقفنا، وما الخطوة التالية',
      say: ['No local sensors, and 75% of campus heights are estimates. With city data and a few sensors, the same twin can grow to cover all of Baghdad.', 'لا حساسات محلية، و75% من ارتفاعات مباني الحرم تقديرية. ببيانات المدينة وبضعة حساسات يمكن للتوأم نفسه أن يغطي بغداد كلها.'], items: [
      { t: 'stake', at: rowAt('s_end', -820, 300), big: 'No sensors', en: 'no traffic, meter or air stations here', ar: 'لا محطات مرور أو عدادات أو هواء هنا' },
      { t: 'stake', at: T, z: 90, big: '75%', en: 'of campus heights are estimated', ar: 'من ارتفاعات الحرم تقديرية', d: 300 },
      { t: 'stake', at: rowAt('s_end', 430, -300), big: 'Next', en: 'all of Baghdad, with live sensors', ar: 'بغداد كلها مع حساسات حية', d: 600, hot: true } ] },
  ];
}
let PGEO = null;
function pGeo() { if (PGEO) return PGEO; const cyl = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true); cyl.translate(0, .5, 0);
  const cap = new THREE.CircleGeometry(1, 40); cap.rotateX(-Math.PI / 2); const ring = new THREE.RingGeometry(1.25, 1.6, 48); ring.rotateX(-Math.PI / 2); return PGEO = { cyl, cap, ring }; }
function mkPillar(it) { const G = pGeo(), g = new THREE.Group(), r = it.r || 45, col = PC[it.c];
  const mat = o => new THREE.MeshBasicMaterial(Object.assign({ color: col, fog: false, transparent: true, depthWrite: false, toneMapped: false }, o));
  const core = new THREE.Mesh(G.cyl, mat({ opacity: .95, depthWrite: true, side: THREE.DoubleSide })); core.scale.set(r, .01, r);
  const glow = new THREE.Mesh(G.cyl, mat({ opacity: .1, blending: THREE.AdditiveBlending })); glow.scale.set(r * 2.4, .01, r * 2.4);
  const cap = new THREE.Mesh(G.cap, mat({ color: 0xffffff, opacity: 1 })); cap.scale.set(r, 1, r);
  const ring = new THREE.Mesh(G.ring, mat({ opacity: .9, blending: THREE.AdditiveBlending })); ring.position.y = 4;
  g.add(core, glow, cap, ring); g.position.set(it.at[0], 0, -it.at[1]); R3.S.add(g); return { g, core, glow, cap, ring, r }; }
function zoneLines() { if (ZL) return ZL; const p = []; for (const q of SCENE.zq) { const [a, b, c, d] = q, y = 6; p.push(a, y, -b, c, y, -b, c, y, -b, c, y, -d, c, y, -d, a, y, -d, a, y, -d, a, y, -b); }
  const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  ZL = new THREE.LineSegments(ge, new THREE.LineBasicMaterial({ color: PC.coral, transparent: true, opacity: 0, fog: false, depthWrite: false })); R3.S.add(ZL); return ZL; }
function clearP() { for (const x of PX) { if (x.p) { R3.S.remove(x.p.g); x.p.g.traverse(o => o.material && o.material.dispose()); } x.el.remove(); } PX = [];
  if (R3) for (const ch of R3.chunks) ch.me.scale.y = 1; pRise = null; pSys = null; pSplit = null; if (ZL) ZL.visible = false; }
function calloutEl(it, i) { const d = document.createElement('div'); d.className = 'co ' + (it.t === 'pillar' ? 'co-p' : 'co-s') + (it.hot ? ' hot' : '') + (it.grey ? ' grey' : '');
  d.style.setProperty('--c', PSTYLE[it.c] || '#ff5a4e'); d.style.setProperty('--dl', ((it.d || 0) % 1200 + (it.t === 'pillar' ? 900 : 200)) + 'ms');
  if (it.t === 'stake' && i % 2) d.style.setProperty('--L', '150px'); if (it.t === 'pillar' && i % 2) d.style.setProperty('--L', '70px');
  const m = /^([^\d]*?)([\d,]+(?:\.\d+)?)(.*)$/.exec(it.big), unit = s => esc(s).replace(/^(.*?)\s?(ms|h|kW|°C|GW|MW)$/, '$1<small>$2</small>');
  const big = m && !/[a-z]/i.test(m[1]) ? `${esc(m[1])}<span class="n" data-v="${m[2].replace(/,/g, '')}" data-d="${(m[2].split('.')[1] || '').length}">${m[2]}</span>${unit(m[3])}` : unit(it.big);
  d.innerHTML = `<i></i><div class="ce">${it.tag ? `<em class="dom">${esc(it.tag)}</em>` : ''}${it.chip ? `<em class="${it.ok}">${esc(it.chip)}</em>` : ''}<b>${big}</b><span>${esc(it.en)}</span></div><div class="ca" lang="ar" dir="rtl">${esc(it.ar)}</div>`;
  $('#pov').appendChild(d); return d; }
function subHTML(s) {
  if (s.title) return `<div class="sen"><h1><span>A living copy of Baghdad</span><span>to test the city before we change it</span></h1>
    <p class="say">Heat, traffic, electricity and air in Karrada, Jadriyah and the University of Baghdad, simulated hour by hour.</p>
    <div class="names"><span>Ali Zaid Mohammed Ali</span><span>Hassan Saeed Mohammed Hussain</span><span>Ahmed Haider Kadhim</span><span>Supervisor: Dr. Jalal Sadoon</span></div></div>
    <div class="sar" lang="ar" dir="rtl"><p class="q">نسخة حيّة من بغداد نختبر عليها المدينة قبل أن نغيّرها</p>
    <p class="say">الحرارة والمرور والكهرباء والهواء في الكرادة والجادرية وجامعة بغداد، بمحاكاة ساعة بساعة.</p>
    <div class="names"><span>علي زيد محمد علي</span><span>حسن سعيد محمد حسين</span><span>أحمد حيدر كاظم</span><span>المشرف: د. جلال سعدون</span></div></div>`;
  const n = s.say || ['', ''], chips = a => s.sys ? `<div class="sys">${SYS.map((x, k) => `<i data-k="${k}">${a ? x.ar : x.en}<u></u></i>`).join('')}</div>` : '';
  return `<div class="sen"><h2>${esc(s.en)}</h2>${chips(0)}<p class="say">${esc(n[0])}</p>${s.end ? '<a class="golive" href="#home">Open the live twin</a>' : ''}</div>
    <div class="sar" lang="ar" dir="rtl"><h2>${esc(s.ar)}</h2>${chips(1)}<p class="say">${esc(n[1])}</p>${s.end ? '<a class="golive" href="#home">افتح التوأم الحي</a>' : ''}</div>`;
}
// zone colours for one system at one hour
function layerZC(src, layer, h) { let maxPow = 0; for (const zr of BASE.zones) for (let k = 0; k < 24; k++) maxPow = Math.max(maxPow, zr.kwh[k] / zr.z.fa);
  return src.zones.map(zr => ramp(RAMPS[layer], zoneValue(zr, layer, h, maxPow))); }
function zoneDist(cx, cy) { return SCENE.zq.map(q => Math.hypot((q[0] + q[2]) / 2 - cx, (q[1] + q[3]) / 2 - cy)); }
// colour the city: zones on one side of a moving line keep the heat colours, the rest turn into a grey "satellite snapshot"
function paintSplit(th) { const key = CAMS.s_gap, a = key.a * Math.PI / 180, L = RAMPS.temp, grey = [.42, .44, .48];
  paint(HOME_R.zones.map((zr, i) => { const q = SCENE.zq[i], x = (q[0] + q[2]) / 2 - key.t[0], y = (q[1] + q[3]) / 2 - key.t[1], s = -x * Math.cos(a) + y * Math.sin(a);
    return s < th ? grey.map(v => v + (zr.temp[15] - 40) * .006) : ramp(L, zr.temp[15]); })); }
function shot(key) { const c = CAMS[key]; if (!c) return; camKey = key; drift = 0;
  // start each shot a little wider and turned, then push in slowly, like a dolly move
  Object.assign(cs, { tx: c.t[0], ty: c.t[1], d: c.d * 1.32, p: Math.min(80, c.p + 5), a: c.a - 16, h: c.h || 0 }); from = { ...cs };
  to = { tx: c.t[0], ty: c.t[1], d: c.d, p: c.p, a: c.a, h: c.h || 0 }; t0 = performance.now(); dur = RM ? 1 : 6500; }
function enterSlide(s) {
  const sub = $('#psub'); sub.classList.remove('in', 'out'); sub.classList.toggle('big', !!s.title); sub.innerHTML = subHTML(s); void sub.offsetWidth; sub.classList.add('in');
  clearP(); shot(s.cam); pT0 = performance.now(); pLapse = !!s.lapse; lastHomeH = -1; if (s.lapse && s.cam === 's_end') homeHour = 16.5; else if (s.title) homeHour = 5;
  if (!pLapse && HOME_R) recolor(HOME_R, 15, 'temp');
  if (!R3 || !SCENE) return;
  if (s.split) pSplit = { last: -1 };
  if (s.rise) pRise = { order: R3.chunks.map((ch, k) => k) };
  if (s.zones) zoneLines().visible = true;
  if (s.sys) { RUSH = RUSH || TwinModel.run(M, M.weather.july.temp, { traffic: 1.6, calib: CAL });
    const c = CAMS.s_sys; pSys = { ph: -1, dist: zoneDist(c.t[0], c.t[1]), cols: [layerZC(HOME_R, 'temp', 15), layerZC(RUSH, 'traffic', 8), layerZC(HOME_R, 'power', 15), layerZC(RUSH, 'no2', 8)], cur: null, last: -1 }; }
  (s.items || []).forEach((it, k) => PX.push({ it, el: calloutEl(it, k), p: it.t === 'pillar' ? mkPillar(it) : null }));
  $('#pflow').classList.toggle('on', !!s.flow);
}
function goSlide(i, force) { if (!PSL) PSL = pSlides(); i = Math.max(0, Math.min(PSL.length - 1, i)); if (i === pcur && !force) return; const first = pcur < 0; pcur = i; const s = PSL[i], tok = ++pTok;
  $('#pprog').innerHTML = PSL.map((_, k) => `<i class="${k < i ? 'done' : k === i ? 'on' : ''}"></i>`).join(''); $('#p-num').textContent = `${i + 1} / ${PSL.length}`;
  const fx = $('#pfx'); if (RM) { enterSlide(s); return; }
  if (first) { fx.className = 'black'; enterSlide(s); requestAnimationFrame(() => requestAnimationFrame(() => { fx.className = 'open'; })); return; }
  $('#psub').classList.add('out'); fx.className = 'dip';
  setTimeout(() => { if (tok !== pTok) return; enterSlide(s); fx.className = 'lift'; }, 420); }
function pTick(now) { const V = new THREE.Vector3(), cam = R3.cam, W = innerWidth, H = innerHeight, el = Math.max(0, now - pT0), ready = el > 1500 || RM, pts = [];
  if (pSys) { const ph = Math.floor(el / 6000) % 4, pe = el % 6000;
    if (ph !== pSys.ph) { pSys.from = pSys.cur || pSys.cols[3]; pSys.ph = ph; pSys.last = -1; $$('#psub .sys i').forEach(x => x.classList.toggle('on', +x.dataset.k === ph)); }
    const k = Math.min(1, pe / 1600), step = Math.round(k * 22); $$('#psub .sys i.on u').forEach(u => u.style.width = (pe / 6000 * 100).toFixed(1) + '%');
    if (step !== pSys.last) { pSys.last = step; const R = k * 7000, A = pSys.from, B = pSys.cols[ph];
      pSys.cur = B.map((c, z) => { const t = Math.max(0, Math.min(1, (R - pSys.dist[z]) / 600)); return c.map((v, j) => A[z][j] + (v - A[z][j]) * t); }); paint(pSys.cur); if (k >= 1) pSys.cur = B; } }
  for (const x of PX) { const it = x.it; let top = it.z || 0;
    if (x.p) { const g = Math.max(0, Math.min(1, (el - 700 - (it.d || 0)) / 1500)), e = RM ? 1 : 1 - Math.pow(1 - g, 3), h2 = Math.max(.01, it.h * e);
      x.p.core.scale.y = h2; x.p.glow.scale.y = h2 * 1.04; x.p.cap.position.y = h2 + .5; const pu = (now / 1400 + (it.d || 0) / 900) % 1; x.p.ring.scale.setScalar(x.p.r * (1 + pu * 1.8)); x.p.ring.material.opacity = .9 * (1 - pu); top = it.h; }
    V.set(it.at[0], top, -it.at[1]).project(cam); const px = (V.x + 1) / 2 * W, py = (1 - V.y) / 2 * H, vis = ready && V.z < 1 && (it.ph == null || (pSys && it.ph === pSys.ph && el % 6000 > 900));
    x.el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`; x.el.classList.toggle('flip', px > W * .72);
    if (vis && !x.el.classList.contains('on')) x.cnt = now + 250 + parseFloat(getComputedStyle(x.el).getPropertyValue('--dl')); x.el.classList.toggle('on', vis);
    if (x.cnt) { const n = x.el.querySelector('.n'); if (n) { const k = Math.max(0, Math.min(1, (now - x.cnt) / 1300)), e = 1 - Math.pow(1 - k, 4), v = +n.dataset.v * e;
      n.textContent = v.toLocaleString('en-US', { minimumFractionDigits: +n.dataset.d, maximumFractionDigits: +n.dataset.d }); if (k >= 1) x.cnt = 0; } else x.cnt = 0; }
    if (it.t === 'stake') pts.push(px.toFixed(0) + ',' + py.toFixed(0)); }
  if (PSL && PSL[pcur] && PSL[pcur].flow) $('#pflow polyline').setAttribute('points', pts.join(' '));
  if (ZL && ZL.visible) ZL.material.opacity = el > 2600 ? .35 + .25 * Math.sin(now / 500) : 0;
  if (pRise) { const o = pRise.order, n = o.length; let done = true;
    o.forEach((ci, k) => { const g = Math.max(0, Math.min(1, (el - 250 - k * (1400 / n)) / 1100)), e = g < 1 ? 1 + 2.2 * Math.pow(g - 1, 3) + 1.2 * Math.pow(g - 1, 2) : 1; R3.chunks[ci].me.scale.y = Math.max(.002, e); if (g < 1) done = false; });
    if (done) pRise = null; }
  if (pSplit && HOME_R) { const k = Math.min(1, Math.max(0, (el - 1200) / 2000)), step = Math.round(k * 18); if (step !== pSplit.last) { pSplit.last = step; paintSplit(4500 - k * 4500); } } }
addEventListener('keydown', e => { if (page !== 'present') return; if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); goSlide(pcur + 1); } else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); goSlide(pcur - 1); } else if (e.key === 'Escape') location.hash = 'home'; else if (e.key === 'Home') goSlide(0); else if (e.key === 'End') goSlide(99); });
$('#p-next').onclick = () => goSlide(pcur + 1); $('#p-prev').onclick = () => goSlide(pcur - 1);
$('#p-fs').onclick = () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); } catch (e) {} };
{ let tx = null; addEventListener('touchstart', e => { if (page === 'present') tx = e.touches[0].clientX; }, { passive: true }); addEventListener('touchend', e => { if (tx == null) return; const d = e.changedTouches[0].clientX - tx; if (Math.abs(d) > 50) goSlide(pcur + (d < 0 ? 1 : -1)); tx = null; }); }
// film grain, drawn once
{ const c = document.createElement('canvas'); c.width = c.height = 160; const g = c.getContext('2d'), im = g.createImageData(160, 160);
  for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } g.putImageData(im, 0, 0);
  try { $('#pgrain').style.backgroundImage = `url(${c.toDataURL()})`; } catch (e) {} }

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
  $$('.camv button').forEach(b => b.onclick = () => { $$('.camv button').forEach(x => x.classList.toggle('on', x === b)); flyTo(b.dataset.c); });
  $('#sv-btn').onclick = saveCurrent; $('#sv-name').onkeydown = e => { if (e.key === 'Enter') saveCurrent(); };
  $$('#my-metric button').forEach(b => b.onclick = () => { myMetric = b.dataset.m; $$('#my-metric button').forEach(x => x.classList.toggle('on', x === b)); renderMine(); });
  $('#reset').onclick = () => { Object.assign(st, { trees: false, roofs: false, tr: 1, ht: 0, gr: 0, rf: 0 }); [['#r-tr', 1, '#o-tr', '×1.00'], ['#r-ht', 0, '#o-ht', '+0.0 °C'], ['#r-gr', 0, '#o-gr', '+0.00'], ['#r-rf', 0, '#o-rf', '0%']].forEach(([i, v, o, t]) => { $(i).value = v; $(o).textContent = t; }); update(); };
  $$('#layers button').forEach(b => b.onclick = () => { st.layer = b.dataset.l; $$('#layers button').forEach(x => x.classList.toggle('on', x === b)); recolor(); });
  $$('#views button').forEach(b => b.onclick = () => { st.view = b.dataset.v; $$('#views button').forEach(x => x.classList.toggle('on', x === b)); flyTo(st.view === 'campus' ? 'campusv' : st.view); renderResults(); renderCharts(); });
}
function hourChanged() { $('#hro').textContent = hh(st.hour); $('#ck-h').textContent = hh(st.hour); recolor(); renderHourLine(); }

function update() {
  const s = scenById(st.scen);
  R = runScen(s);
  $$('#scen .sc').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === st.scen));
  $$('.sol').forEach(b => b.setAttribute('aria-pressed', st[b.dataset.sol]));
  $('#ck-s').textContent = WNAME[s.w];
  recolor(); renderResults(); renderCharts(); markLeague();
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
  const row = (l, a, bb, d, u, col) => { const mx = Math.max(a, bb) || 1; return `<div class="drow"><span>${l}</span><div><div class="bar"><i style="width:${a / mx * 100}%;background:#ff5a4e"></i></div><div class="bar" style="margin-top:2px"><i style="width:${bb / mx * 100}%;background:#2fbf8f"></i></div></div><span class="val">${fmt(a, d)}<br>${fmt(bb, d)}</span></div>`; };
  $('#dd').innerHTML = `<h4>Karrada <span style="color:#ff5a4e">■</span> vs Jadriyah <span style="color:#2fbf8f">■</span></h4>` +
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
const PALETTE = ['#ff5a4e', '#0f5c45', '#f28c28', '#2f6db5', '#7a0c2e', '#8a8d93'];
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
    elements: { point: { radius: 0 } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } }, y: { grid: { color: '#eee5d3' } } } }, plugins: [hourLinePlugin] });
}
const hourLinePlugin = { id: 'hourLine', afterDatasetsDraw(ch) { const x = ch.scales.x.getPixelForValue(st.hour), { top, bottom } = ch.chartArea, g = ch.ctx; g.save(); g.strokeStyle = '#ff5a4e'; g.lineWidth = 2; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.restore(); } };
function renderHourLine() { for (const k of ['temp', 'traffic', 'mw', 'no2']) charts[k] && charts[k].draw(); }
function renderCharts() {
  if (!charts.temp) { charts.temp = lineChart('#c-temp', '°C'); charts.traffic = lineChart('#c-traffic', 'idx'); charts.mw = lineChart('#c-mw', 'MW'); charts.no2 = lineChart('#c-no2', 'µg'); }
  const ds = st.view === 'karrada' || st.view === 'jadriyah' ? [st.view] : ['karrada', 'jadriyah'];
  const COL = { karrada: '#ff5a4e', jadriyah: '#0f5c45' }, N = { karrada: 'Karrada', jadriyah: 'Jadriyah' };
  for (const k of ['temp', 'traffic', 'mw', 'no2']) {
    charts[k].data.datasets = ds.flatMap(d => [
      { label: N[d], data: R.dist[d].hourly[k], borderColor: COL[d], backgroundColor: COL[d], borderWidth: 3, tension: .3 },
      { label: `${N[d]} · normal day`, data: BASE.dist[d].hourly[k], borderColor: COL[d], backgroundColor: COL[d], borderWidth: 1.5, borderDash: [5, 4], tension: .3 }]);
    charts[k].update(); }
  $('#cmp-sub').textContent = `${scenById(st.scen).name}${st.trees || st.roofs ? ' with solutions' : ''} (solid) against a normal summer day (dashed), hour by hour. The orange line is the hour you picked.`;
  // district comparison, Karrada = 100%
  const K = R.dist.karrada, J = R.dist.jadriyah, items = [['Heat hours', 'heat_hours'], ['Traffic', 'mean_traffic'], ['Peak power', 'peak_mw'], ['Electricity/day', 'mwh_day'], ['NO₂', 'mean_no2'], ['Residents', 'pop']];
  const data = { labels: items.map(i => i[0]), datasets: [{ label: 'Karrada', data: items.map(() => 100), backgroundColor: '#ff5a4e' }, { label: 'Jadriyah', data: items.map(i => J[i[1]] / K[i[1]] * 100), backgroundColor: '#0f5c45' }] };
  if (!charts.dist) charts.dist = new Chart($('#c-dist'), { type: 'bar', data, options: { indexAxis: 'y', maintainAspectRatio: false, animation: { duration: RM ? 0 : 500 }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmt(c.parsed.x, 0)}% of Karrada` } } }, scales: { x: { grid: { color: '#eee5d3' }, ticks: { callback: v => v + '%' } }, y: { grid: { display: false } } } } });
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
  new Chart($('#b1'), { type: 'line', data: { labels: H, datasets: [{ label: 'Measured July 2025', data: B.diurnal.measured, borderColor: '#ff5a4e', borderWidth: 3 }, { label: 'Model typical July', data: B.diurnal.typical, borderColor: '#9fd3c7', borderDash: [5, 4], borderWidth: 2 }] }, options: small });
  new Chart($('#b2'), { type: 'scatter', data: { datasets: [{ label: 'Karrada zones', data: B.zone_pts.filter(p => p[2] === 'k').map(p => ({ x: p[1], y: p[0] })), backgroundColor: '#ff5a4e', pointRadius: 3.5 }, { label: 'Jadriyah zones', data: B.zone_pts.filter(p => p[2] === 'j').map(p => ({ x: p[1], y: p[0] })), backgroundColor: '#2fbf8f', pointRadius: 3.5 }] },
    options: { ...small, elements: { point: { radius: 3.5 } }, scales: { x: { ticks: dk, grid, title: { display: true, text: 'Satellite surface °C', color: '#b9b3a3' } }, y: { ticks: dk, grid, title: { display: true, text: 'Model air °C', color: '#b9b3a3' } } } } });
  new Chart($('#b3'), { type: 'line', data: { labels: H, datasets: [{ label: 'CAMS (real model) July', data: B.no2_cams, borderColor: '#ff5a4e', borderWidth: 3 }, { label: 'Twin July', data: B.no2_sim, borderColor: '#9fd3c7', borderDash: [5, 4], borderWidth: 2 }] }, options: small });
  new Chart($('#b4'), { type: 'bar', data: { labels: ['Model, raw', 'Iraq 2025 real', 'Model, calibrated'], datasets: [{ data: [perPerson, IRAQ_PEAK_KW_PER_PERSON, IRAQ_PEAK_KW_PER_PERSON], backgroundColor: ['#e5654b', '#2fbf71', '#1f9a74'] }] }, options: { ...small, plugins: { legend: { display: false } }, scales: { x: { ticks: dk, grid: { display: false } }, y: { ticks: dk, grid, title: { display: true, text: 'kW per resident at peak', color: '#b9b3a3' } } } } });
  const C = M.climate, opt = { ...small, scales: { x: { ticks: dk, grid: { display: false } }, y: { ticks: dk, grid } } };
  new Chart($('#c-clim'), { type: 'line', data: { labels: C.month, datasets: [{ label: 'Hottest hour', data: C.max, borderColor: '#ff5a4e', borderWidth: 3 }, { label: 'Average', data: C.mean, borderColor: '#f3e2b3', borderWidth: 2 }, { label: 'Coldest hour', data: C.min, borderColor: '#2c7fb8', borderWidth: 2 }] }, options: opt });
  new Chart($('#c-air'), { type: 'bar', data: { labels: C.month, datasets: [{ label: 'NO₂', data: C.no2, backgroundColor: '#ff5a4e' }, { label: 'PM2.5', data: C.pm25, backgroundColor: '#1f9a74' }, { label: 'PM10 (dust)', data: C.pm10, backgroundColor: '#e8b43a' }] }, options: opt });
}
function buildAssumptions() {
  const A = M.assumptions, rows = [['Commercial share of floor area', 'commercial_share'], ['Base traffic (0–1)', 'traffic_base'], ['Electricity, kWh per m² per day', 'kwh_per_m2_day'], ['Air warming from traffic, °C', 'traffic_heat_c'], ['Background NO₂, µg/m³', 'no2_base_ugm3'], ['Extra NO₂ at full traffic', 'no2_per_traffic']];
  const C = M.climate_params, crow = [['Heat island at full building cover, °C', 'uhi_density_c'], ['Cooling per unit of vegetation, °C', 'uhi_ndvi_c'], ['Air °C per satellite surface °C', 'lst_coupling'], ['Air conditioning starts at, °C', 'cooling_base_c'], ['Extra electricity per °C above that', 'cooling_per_c'], ['Heat-stress line, °C', 'heat_stress_c']];
  $('#asm').innerHTML = `<thead><tr><th>Assumption</th><th>Karrada</th><th>Jadriyah</th></tr></thead><tbody>${rows.map(([l, k]) => `<tr><td>${l}</td><td>${A.karrada[k]}</td><td>${A.jadriyah[k]}</td></tr>`).join('')}${crow.map(([l, k]) => `<tr><td>${l}</td><td>${C[k]}</td><td>${C[k]}</td></tr>`).join('')}<tr><td>Electricity calibration (benchmark)</td><td>×${fmt(CAL, 3)}</td><td>×${fmt(CAL, 3)}</td></tr></tbody>`;
}

// ---------------------------------------------------------------- scroll → camera
const PAGES = ['present', 'home', 'lab', 'explore', 'compare', 'benchmarks', 'ai', 'campus', 'data'];
function route() {
  const p = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  page = p; document.body.dataset.page = p;
  $$('.page').forEach(s => s.classList.toggle('show', s.id === 'p-' + p));
  $$('#links a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + p));
  { const on = $('#links a.on'), L = $('#links'); if (on && L.scrollWidth > L.clientWidth) L.scrollTo({ left: on.offsetLeft - (L.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' }); }
  window.scrollTo(0, 0);
  const cam = { present: 'hero', home: 'hero', lab: st.view === 'campus' ? 'campusv' : st.view, explore: 'both', compare: 'compare', benchmarks: 'bench', ai: 'bench', campus: 'campus', data: 'data' }[p];
  tourI = 0; tourT = 0; flyTo(cam); $('#exinfo').hidden = true; selB = -1;
  if (p === 'lab') recolor(); if (p === 'explore') { $('#ex-s').textContent = scenById(st.scen).name + (st.trees || st.roofs ? ' + solutions' : ''); recolor(R, exHour, exLayer); }
  if (p === 'present') { const c = pcur; pcur = -1; goSlide(c < 0 ? 0 : c, true); } else if (PX.length || pSys || pRise) { clearP(); recolor(); }
  if (p === 'compare') renderMine(); if (p === 'ai') initAI(); if (p === 'home') { lastHomeH = -1; counters(); }
  if (window.Chart) requestAnimationFrame(() => Object.values(Chart.instances).forEach(c => c.resize()));
}
function counters() { $$('[data-count]').forEach(el => { const n = +el.dataset.count, t0 = performance.now();
  const f = now => { const k = Math.min(1, (now - t0) / 1600), v = Math.round(n * (1 - Math.pow(1 - k, 3))); el.textContent = v.toLocaleString('en-US'); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }); }
function watchSections() { addEventListener('hashchange', route); route(); }

// ---------------------------------------------------------------- boot
(async () => {
  try {
    M = await load('model.json', [0, 10], 'Model and real data');
    // calibrate electricity on the normal day (see the benchmark)
    const raw = TwinModel.run(M, M.weather.july.temp, { calib: 1 });
    const rawPeak = Math.max(...Array.from({ length: 24 }, (_, h) => raw.dist.jadriyah.hourly.mw[h] + raw.dist.karrada.hourly.mw[h])) * 1000;
    CAL = IRAQ_PEAK_KW_PER_PERSON * (raw.dist.jadriyah.pop + raw.dist.karrada.pop) / rawPeak;
    BASE = TwinModel.run(M, M.weather.july.temp, { calib: CAL }); HOME_R = TwinModel.run(M, M.weather.hottest.temp, { calib: CAL });
    const t = performance.now(); for (let i = 0; i < 20; i++) TwinModel.run(M, M.weather.july.temp, { calib: CAL }); const runMs = (performance.now() - t) / 20;
    $('#hs-ms').textContent = fmt(runMs, 1) + ' ms'; RUN_MS = runMs; RAW_PP = rawPeak / (BASE.dist.jadriyah.pop + BASE.dist.karrada.pop);
    loadSaved(); buildScenUI(); update(); buildLeague(); buildSolutions(); buildBench(rawPeak, runMs); buildAssumptions();
    R3 = window.THREE ? initGL() : null;
    if (!R3) { $('#loader').classList.add('done'); watchSections(); return; }
    PINS.forEach(p => { const d = document.createElement('div'); d.className = 'pin'; const b = document.createElement('b'); b.textContent = p.en; const i = document.createElement('i'); i.textContent = p.ar; b.appendChild(i); d.appendChild(b); d.appendChild(document.createElement('s')); $('#pins').appendChild(d); p.el = d; });
    setupExplore(); flyTo('hero'); requestAnimationFrame(frame);
    const D = await load('scene.json', [10, 85], 'City model'); SCENE = D;
    lstat.textContent = 'Building 3D city…';
    fetch('ground.png').then(r => r.blob()).then(b => new THREE.TextureLoader().load(URL.createObjectURL(b), t => { t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; const gb = D.gb;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(gb[1] - gb[0], gb[3] - gb[2]), new THREE.MeshLambertMaterial({ map: t })); m.rotation.x = -Math.PI / 2; m.position.set((gb[0] + gb[1]) / 2, 0, -(gb[2] + gb[3]) / 2); m.receiveShadow = true; R3.S.add(m); })).catch(() => {});
    flat(D.w, .3, new THREE.MeshLambertMaterial({ color: 0x1f5f73 })); flat(D.g, .2, new THREE.MeshLambertMaterial({ color: 0x9fb071 }), true);
    flat(D.pi || [], .35, new THREE.MeshLambertMaterial({ color: 0x5f7d44 }), true); flat(D.pk || [], .33, new THREE.MeshLambertMaterial({ color: 0x8b877d }), true);
    const cls = [[], [], []]; for (const r of D.r) cls[r[0]].push(r.slice(1));
    ribbons(cls[0], 7, .45, new THREE.MeshLambertMaterial({ color: 0xfbf7ee })); ribbons(cls[1], 16, .55, new THREE.MeshLambertMaterial({ color: 0x1d2438 })); ribbons(cls[2], 2.5, .5, new THREE.MeshLambertMaterial({ color: 0xefe4cf }));
    cars(cls[1].filter(l => l.some((v, i) => i % 2 === 0 && v > -3400 && v < 3400)));
    tower();
    let i = 0; const step = () => { buildChunk(D.b.slice(i, i + 2500), D.bz.slice(i, i + 2500), i); i += 2500; lbar.style.width = (85 + 15 * Math.min(1, i / D.b.length)) + '%';
      if (i < D.b.length) requestAnimationFrame(step); else { trees(D.t); recolor(); $('#loader').classList.add('done'); watchSections(); } };
    step();
  } catch (e) { lstat.textContent = 'Could not load: ' + e.message; console.error(e); }
})();
})();
