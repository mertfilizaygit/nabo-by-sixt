/* Nabo pretzel-wheel loader.
   NaboLoader.mount(el, {size}) -> api {loading(), error(), idle(), setTime(t, mode)}
   loading: wheel spins, salt grains fall from above and stick to the pretzel.
   error:   the pretzel snaps into pieces that fly apart, the tire wobbles to a stop. */
(function () {
  const GOLD = '#F29E0C', CRUST = '#C26A00', INK = '#111111', SALT = '#FFFFFF';
  const NS = 'http://www.w3.org/2000/svg';
  // rope pieces (centerline paths) -> each can fly away on error
  const rim = (a0, a1) => {
    const r = 54, c = 100, p = a => [c + r * Math.cos(a * Math.PI / 180), c + r * Math.sin(a * Math.PI / 180)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A54 54 0 ${(a1 - a0) > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const PIECES = [
    { d: rim(-160, -20), w: 17, dir: [0, -1], rot: -18 },
    { d: rim(-20, 75), w: 17, dir: [1, 0.4], rot: 24 },
    { d: rim(75, 200), w: 17, dir: [-1, 0.5], rot: -26 },
    { d: 'M49.3 81.6 C 66 88, 84 100, 98 112', w: 15, dir: [-0.8, -0.7], rot: -40 },
    { d: 'M98 112 C 110 124, 120 138, 125 151', w: 15, dir: [0.6, 1], rot: 35 },
    { d: 'M150.7 81.6 C 134 88, 116 100, 102 112', w: 15, dir: [0.8, -0.7], rot: 40 },
    { d: 'M102 112 C 90 124, 80 138, 75 151', w: 15, dir: [-0.6, 1], rot: -35 },
  ];
  // salt landing spots on the rope (angle on rim or points on arms)
  const SPOTS = [];
  for (let i = 0; i < 14; i++) { const a = (-150 + i * 22) * Math.PI / 180; SPOTS.push([100 + 54 * Math.cos(a), 100 + 54 * Math.sin(a)]); }
  [[64, 87], [80, 98], [118, 126], [122, 98], [86, 128], [136, 87], [110, 104]].forEach(p => SPOTS.push(p));

  function el(tag, attrs, parent) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }

  function mount(host, opts = {}) {
    const size = opts.size || 120;
    const svg = el('svg', { viewBox: '-40 -60 280 300', width: size * 1.4, height: size * 1.5, role: 'img', 'aria-label': opts.label || 'Loading' });
    svg.style.overflow = 'visible';
    host.appendChild(svg);
    const wheelG = el('g', {}, svg);
    el('circle', { cx: 100, cy: 100, r: 88, fill: 'none', stroke: INK, 'stroke-width': 18 }, wheelG);
    el('circle', { cx: 100, cy: 100, r: 79, fill: SALT }, wheelG);
    // tread notches on the tire so the spin is readable
    for (let i = 0; i < 12; i++) { const a = i * 30; el('rect', { x: 98, y: 4, width: 4, height: 9, rx: 1.5, fill: '#3a3a3a', transform: `rotate(${a} 100 100)` }, wheelG); }
    const pz = el('g', { fill: 'none', 'stroke-linecap': 'round' }, wheelG);
    const pieces = PIECES.map(p => {
      const g = el('g', {}, pz);
      el('path', { d: p.d, stroke: CRUST, 'stroke-width': p.w + 7 }, g);
      el('path', { d: p.d, stroke: GOLD, 'stroke-width': p.w }, g);
      return { g, ...p };
    });
    const saltG = el('g', { fill: SALT }, wheelG);
    const fallG = el('g', { fill: SALT }, svg); // falling grains (not rotating)
    let mode = 'idle', t0 = performance.now(), raf = null;
    const landed = [];

    function grain(parent, x, y, r) { return el('rect', { x: x - 3.4, y: y - 2.5, width: 6.8, height: 5, rx: 1.6, stroke: '#D9B27A', 'stroke-width': 0.9, transform: `rotate(${r} ${x} ${y})` }, parent); }

    function render(t) {
      // t: seconds since mode start
      if (mode === 'loading') {
        const ang = (t * 300) % 360;
        wheelG.setAttribute('transform', `rotate(${ang} 100 100)`);
        pieces.forEach(p => { p.g.setAttribute('transform', ''); p.g.style.opacity = 1; });
        // salt: a grain every 0.18s; falls 0.55s from y=-50 to landing spot (in screen space), then sticks (rotates with wheel)
        const period = 0.18, fall = 0.55;
        const n = Math.floor(t / period);
        // stuck grains = those whose fall finished; keep last 21
        const done = Math.max(0, Math.floor((t - fall) / period) + 1);
        while (landed.length < Math.min(done, SPOTS.length)) {
          const i = landed.length, s = SPOTS[(i * 7) % SPOTS.length];
          landed.push(grain(saltG, s[0], s[1], (i * 37) % 90 - 45));
        }
        if (done > SPOTS.length + 6) { landed.forEach(g => g.remove()); landed.length = 0; t0 = performance.now(); }
        fallG.innerHTML = '';
        for (let k = Math.max(0, n - 3); k <= n; k++) {
          const lt = t - k * period; if (lt < 0 || lt > fall) continue;
          const i = k % SPOTS.length; const s = SPOTS[(i * 7) % SPOTS.length];
          // landing point rotates with the wheel at landing time -> approximate with current rotation
          const a = (ang) * Math.PI / 180, cx = 100, cy = 100;
          const lx = cx + (s[0] - cx) * Math.cos(a) - (s[1] - cy) * Math.sin(a);
          const ly = cy + (s[0] - cx) * Math.sin(a) + (s[1] - cy) * Math.cos(a);
          const e = lt / fall, y = -50 + (ly + 50) * e * e, x = 100 + (lx - 100) * e;
          grain(fallG, x, y, k * 53 % 180);
        }
      } else if (mode === 'error') {
        fallG.innerHTML = '';
        const e = Math.min(1, t / 0.9), ease = 1 - Math.pow(1 - e, 3);
        // crack shake first 0.15s
        const shake = t < 0.18 ? Math.sin(t * 120) * 3 : 0;
        const wob = t < 1.2 ? Math.sin(t * 18) * 8 * (1 - t / 1.2) : 0;
        wheelG.setAttribute('transform', `translate(${shake} 0) rotate(${wob} 100 100)`);
        const p2 = Math.max(0, (t - 0.15) / 0.85), ease2 = 1 - Math.pow(1 - Math.min(1, p2), 3);
        pieces.forEach(p => {
          const dx = p.dir[0] * 70 * ease2, dy = p.dir[1] * 70 * ease2 + 60 * ease2 * ease2;
          p.g.setAttribute('transform', `translate(${dx} ${dy}) rotate(${p.rot * ease2} 100 100)`);
          p.g.style.opacity = String(1 - Math.max(0, (p2 - 0.6) / 0.4));
        });
        saltG.style.opacity = String(1 - ease);
      } else {
        wheelG.setAttribute('transform', '');
        pieces.forEach(p => { p.g.setAttribute('transform', ''); p.g.style.opacity = 1; });
        fallG.innerHTML = ''; saltG.style.opacity = 1;
      }
    }
    function loop() { render((performance.now() - t0) / 1000); if (mode !== 'idle') raf = requestAnimationFrame(loop); }
    function set(m) { mode = m; t0 = performance.now(); landed.forEach(g => g.remove()); landed.length = 0; saltG.style.opacity = 1; cancelAnimationFrame(raf); if (m === 'idle') render(0); else loop(); }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return {
      loading() { set('loading'); if (reduce) cancelAnimationFrame(raf); },
      error() { set('error'); },
      idle() { set('idle'); },
      setTime(t, m) { cancelAnimationFrame(raf); if (m !== mode) { mode = m; landed.forEach(g => g.remove()); landed.length = 0; } render(t); },
      svg,
    };
  }
  window.NaboLoader = { mount };
})();
