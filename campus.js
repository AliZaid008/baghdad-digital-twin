// The campus page: the gate and the tower in full detail, one alive at a time, and the whole campus in the live city.
const $ = s => document.querySelector(s), wait = t => new Promise(r => setTimeout(r, t));
const PLACES = {
  gate: { n: '01', en: 'The Open Mind', ar: 'قوس جامعة بغداد', sub: 'The arch over the Jadriyah gate, by Walter Gropius and The Architects Collaborative.', light: .62 },
  tower: { n: '02', en: 'The Tower', ar: 'برج جامعة بغداد', sub: 'The presidency of the university, 82.7 m above the lawns.', light: .8 },
  all: { n: '03', en: 'The whole campus', ar: 'مجمع الجادرية', sub: '595 buildings on 175 hectares in a bend of the Tigris.', light: .27 },
};
const VIEWS = { campusv: 'From the river', campus: 'Presidency Tower', faculties: 'The faculties' };
export function campus({ pause, flyTo, shadows }) {
  const stage = $('#stage'), cut = $('#uob-cut'), bar = $('#uob-bar'), time = $('#uob-time'), views = $('#uob-views'), fly = $('#uob-fly'), q = $('#uob-q'), stat = $('#uob-stat');
  let live = null, at = '', here = false, turn = 0;
  // a fresh canvas every time, so a place that was left while loading can't touch the next one
  const drop = () => { if (live) live.stop(); live = null; const c = $('#uob'), d = c.cloneNode(); c.replaceWith(d); d.classList.remove('on'); };
  const sign = p => { const P = PLACES[p]; $('#uob-t').textContent = P.en; $('#uob-ar').textContent = P.ar; $('#uob-s').textContent = P.sub; $('#uob-places').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === p)); time.value = P.light; };
  const mark = k => views.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === k));
  async function go(p) {
    if (p === at && (live || p === 'all')) return; const mine = ++turn; at = p; const P = PLACES[p], c = cut.children;
    c[0].textContent = P.n; c[1].textContent = P.en; c[2].textContent = P.ar; bar.style.setProperty('--p', 0); stage.classList.remove('fly'); stage.classList.add('wait'); cut.classList.add('on'); const t = performance.now();
    await wait(520); if (mine !== turn) return; drop(); sign(p); q.setAttribute('aria-pressed', false);
    if (p === 'all') {
      pause(false); fly.hidden = q.hidden = stat.hidden = true; views.innerHTML = Object.keys(VIEWS).map(k => `<button data-v="${k}">${VIEWS[k]}</button>`).join('');
      views.onclick = e => { const k = e.target.dataset.v; if (k) { mark(k); flyTo(k); } }; time.oninput = null; mark('campusv'); flyTo('campusv'); shadows();
    } else {
      fly.hidden = q.hidden = stat.hidden = false; pause(true);
      try {
        const ui = { c: $('#uob'), stage, views, fly, time, q, stat, cut, idle: () => scrollY > innerHeight * .98, tick: k => mine === turn && bar.style.setProperty('--p', k) };
        const s = await (await import(`./uob/${p}.js`)).default(`assets/uob/${p}/`, ui);
        if (mine !== turn || !here) { s.stop(); return; }
        live = s; ui.c.classList.add('on'); s.start();
      } catch (e) { if (mine !== turn) return; console.error(e); at = ''; return go('all'); }
    }
    await wait(Math.max(200, 1500 - (performance.now() - t))); if (mine !== turn) return; cut.classList.remove('on'); stage.classList.remove('wait');
  }
  $('#uob-places').onclick = e => { const b = e.target.closest('button'); if (b) go(b.dataset.p); };
  // below the stage the picture rests; the page scrolls smoothly on a small laptop
  return {
    enter() { here = true; go('gate'); }, leave() { here = false; turn++; at = ''; drop(); cut.classList.remove('on'); stage.classList.remove('fly', 'wait'); pause(false); },
    get hour() { return at === 'all' ? 16.6 + 3 * time.value : 18.9; }, get place() { return at; },
  };
}
