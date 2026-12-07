// Baghdad twin model, ported line by line from simulate.py (the team's Python model).
// Same formulas and the same numbers in ASSUMPTIONS / CLIMATE / SOLUTIONS; the only difference is that the
// random day-to-day noise is left out, so every scenario gives one clear, repeatable answer.
(function (root) {
  const TRAFFIC = [.10, .07, .05, .05, .08, .20, .45, .85, 1.0, .80, .65, .65, .70, .70, .65, .70, .85, 1.0, .90, .75, .55, .40, .28, .18];
  const norm = a => { const m = a.reduce((s, v) => s + v, 0) / a.length; return a.map(v => v / m); };
  const HOMES = norm([.80, .75, .70, .66, .64, .64, .66, .68, .66, .64, .66, .70, .76, .82, .86, .88, .90, .94, .98, 1.0, 1.0, .97, .92, .86]);
  const SHOPS = norm([.35, .30, .28, .27, .27, .30, .38, .52, .72, .88, .95, 1.0, 1.0, 1.0, .98, .95, .94, .95, .97, .98, .95, .85, .65, .45]);
  const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function run(M, air24, o = {}) {
    const p = Object.assign({ traffic: 1, heat: 0, green: 0, roofs: 0, weekend: false, calib: 1 }, o);
    const A = M.assumptions, C = M.climate_params, S = M.solutions, Z = M.zones;
    const withLst = Z.filter(z => z.lst != null);
    const meanLst = withLst.reduce((s, z) => s + z.lst, 0) / withLst.length;
    const base = z => C.uhi_density_c * z.den - C.uhi_ndvi_c * (z.ndvi == null ? 0.1 : z.ndvi) + C.lst_coupling * (z.lst == null ? 0 : z.lst - meanLst);
    const offset = Z.reduce((s, z) => s + base(z), 0) / Z.length;
    const wk = p.weekend ? 0.7 : 1.0;
    const zones = [];
    const dist = {};
    for (const z of Z) {
      const d = z.d === 'j' ? 'jadriyah' : 'karrada', a = A[d];
      const ndvi = (z.ndvi == null ? 0.1 : z.ndvi) + p.green;
      const lstA = z.lst == null ? 0 : z.lst - meanLst;
      const uhi = C.uhi_density_c * z.den - C.uhi_ndvi_c * ndvi + C.lst_coupling * lstA - S.cool_roof_air_c * p.roofs * z.den - offset;
      const floors = Math.max(z.h / 3, 1), roofCut = 1 - S.cool_roof_saving * p.roofs / floors;
      const sh = a.commercial_share;
      const r = { temp: [], traffic: [], kwh: [], kwh0: [], no2: [] };
      for (let h = 0; h < 24; h++) {
        const tr = clip(TRAFFIC[h] * a.traffic_base * (0.5 + z.den) * wk * p.traffic, 0, 1.5);
        const t = air24[h] + p.heat + uhi + a.traffic_heat_c * tr;
        const cool = 1 + C.cooling_per_c * Math.max(t - C.cooling_base_c, 0) * roofCut;
        const kwh = z.fa * a.kwh_per_m2_day / 24 * ((1 - sh) * HOMES[h] + sh * SHOPS[h]) * cool * p.calib;
        const no2 = (a.no2_base_ugm3 + a.no2_per_traffic * tr) * (1 + a.no2_heat_per_c * Math.max(t - 35, 0));
        r.temp.push(t); r.traffic.push(tr); r.kwh.push(kwh); r.kwh0.push(kwh / cool); r.no2.push(no2);
      }
      zones.push({ z, d, ...r });
    }
    for (const d of ['jadriyah', 'karrada']) {
      const zs = zones.filter(x => x.d === d), n = zs.length * 24;
      const hourly = k => Array.from({ length: 24 }, (_, h) => zs.reduce((s, x) => s + x[k][h], 0));
      const tempH = hourly('temp').map(v => v / zs.length), trafH = hourly('traffic').map(v => v / zs.length);
      const kwhH = hourly('kwh'), kwh0H = hourly('kwh0'), no2H = hourly('no2').map(v => v / zs.length);
      const pop = zs.reduce((s, x) => s + Math.max(x.z.pop, 0), 0);
      const heatH = zs.reduce((s, x) => s + Math.max(x.z.pop, 0) * x.temp.filter(t => Math.round(t * 100) / 100 >= C.heat_stress_c).length, 0) / pop;
      const hot50 = zs.reduce((s, x) => s + Math.max(x.z.pop, 0) * x.temp.filter(t => Math.round(t * 100) / 100 >= 50).length, 0) / pop;
      let hotZ = zs[0]; for (const x of zs) if (Math.max(...x.temp) > Math.max(...hotZ.temp)) hotZ = x;
      const overWho = zs.reduce((s, x) => s + Math.max(x.z.pop, 0) * ((x.no2.reduce((a, b) => a + b, 0) / 24) > M.who_no2 ? 1 : 0), 0) / pop;
      dist[d] = {
        mean_temp: tempH.reduce((a, b) => a + b, 0) / 24,
        peak_temp: Math.max(...zs.map(x => Math.max(...x.temp))),
        mean_traffic: trafH.reduce((a, b) => a + b, 0) / 24,
        peak_traffic: Math.max(...zs.map(x => Math.max(...x.traffic))),
        mwh_day: kwhH.reduce((a, b) => a + b, 0) / 1000,
        peak_mw: Math.max(...kwhH) / 1000,
        mean_no2: no2H.reduce((a, b) => a + b, 0) / 24,
        peak_no2: Math.max(...zs.map(x => Math.max(...x.no2))),
        heat_hours: heatH, over_who: overWho, pop, hours50: hot50, night_min: Math.min(...tempH), peak_hour: tempH.indexOf(Math.max(...tempH)),
        ac_share: 1 - kwh0H.reduce((a, b) => a + b, 0) / kwhH.reduce((a, b) => a + b, 0), hot_zone: hotZ.z.id, hot_zone_t: Math.max(...hotZ.temp),
        hourly: { temp: tempH, traffic: trafH, mw: kwhH.map(v => v / 1000), no2: no2H },
      };
    }
    return { zones, dist, params: p };
  }
  root.TwinModel = { run, TRAFFIC };
})(typeof window !== 'undefined' ? window : globalThis);
