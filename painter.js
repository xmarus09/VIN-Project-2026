// PAINTER. Keeps the picture on screen in step with the list of layers.
// It remembers which layers are already in the picture and redraws only from the first
// one that changed, starting from the nearest saved snapshot.
'use strict';

// Shape of a stencil or tape as a path. Coordinates: canvas units, x from the centre.
function maskPath(c, m, S, A) {
  c.beginPath();
  if (m.kind === 'tape') {
    const dx = m.x2 - m.x1, dy = m.y2 - m.y1, l = Math.hypot(dx, dy) || 1e-6, nx = -dy / l * m.w / 2, ny = dx / l * m.w / 2;
    const p = (x, y) => [(x + A / 2) * S, y * S], teeth = 7;
    c.moveTo(...p(m.x1 + nx, m.y1 + ny)); c.lineTo(...p(m.x2 + nx, m.y2 + ny));
    for (let i = 1; i < teeth; i++) { const u = 1 - 2 * i / teeth, o = i % 2 ? .1 * m.w : 0; c.lineTo(...p(m.x2 + nx * u + dx / l * o, m.y2 + ny * u + dy / l * o)); } // torn end
    c.lineTo(...p(m.x2 - nx, m.y2 - ny)); c.lineTo(...p(m.x1 - nx, m.y1 - ny));
    for (let i = 1; i < teeth; i++) { const u = 2 * i / teeth - 1, o = i % 2 ? .1 * m.w : 0; c.lineTo(...p(m.x1 + nx * u - dx / l * o, m.y1 + ny * u - dy / l * o)); }
    c.closePath(); return;
  }
  const cs = Math.cos(m.rot) * m.r, sn = Math.sin(m.rot) * m.r, P = (x, y) => [(m.x + A / 2 + x * cs - y * sn) * S, (m.y + x * sn + y * cs) * S];
  const poly = pts => { pts.forEach((q, i) => i ? c.lineTo(...P(...q)) : c.moveTo(...P(...q))); c.closePath(); };
  const ring = (n, f) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.28318 - Math.PI / 2, r = f(i); return [Math.cos(a) * r, Math.sin(a) * r]; });
  switch (m.shape) {
    case 'circle': poly(ring(120, () => 1)); break;
    case 'square': poly([[-.85, -.85], [.85, -.85], [.85, .85], [-.85, .85]]); break;
    case 'triangle': poly(ring(3, () => 1.1)); break;
    case 'star': poly(ring(10, i => i % 2 ? .45 : 1.1)); break;
    case 'heart': poly(Array.from({ length: 90 }, (_, i) => { const t = i / 90 * 6.28318; return [Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16]; })); break;
    case 'drop': poly(Array.from({ length: 90 }, (_, i) => { const t = i / 90 * 6.28318; return [.75 * Math.sin(t) * Math.sin(t / 2) ** 1.5, -Math.cos(t)]; })); break;
    case 'outline': poly(m.pts); break;
  }
}
// The covered area: the shape itself, or everything except the shape.
function coverMask(c, m, S, A) {
  maskPath(c, m, S, A);
  if (m.inside) { c.rect(-S, -S, (A + 2) * S, 3 * S); c.fill('evenodd'); } else c.fill();
}

const MATERIAL = { tape: '#6fa3c0', stencil: '#d9c39a' };
const alike = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Bursts and mask pictures on the graphics card, shared by the painters of one renderer.
function makeStore(R) {
  const bursts = new Map(), masks = new Map(), none = R.maskTexture(null), sheet = document.createElement('canvas');
  const blankSheet = colour => { sheet.width = R.width; sheet.height = R.height; const c = sheet.getContext('2d'); c.fillStyle = colour; c.fillRect(0, 0, R.width, R.height); return c; };
  return {
    burst(t) { // the oldest bursts are forgotten first
      let c = bursts.get(t);
      if (!c) { const b = burst(t); c = { b, g: R.upload(b) }; } else bursts.delete(t);
      bursts.set(t, c);
      if (bursts.size > 300) { const [k, o] = bursts.entries().next().value; R.free(o.g); bursts.delete(k); }
      return c;
    },
    cover(list) { // white where any of these masks covers the canvas
      if (!list.length) return none;
      for (const [k, t] of masks) if (alike(k, list)) { masks.delete(k); masks.set(k, t); return t; }
      const c = blankSheet('#000'); c.fillStyle = '#fff';
      for (const m of list) coverMask(c, m, R.height, R.aspect);
      const t = R.maskTexture(sheet); masks.set(list, t);
      if (masks.size > 12) { const [k, o] = masks.entries().next().value; R.freeMask(o); masks.delete(k); }
      return t;
    },
    clean(list) { // the masks themselves, unpainted
      const c = blankSheet('#000');
      for (const m of list) { c.fillStyle = MATERIAL[m.kind]; coverMask(c, m, R.height, R.aspect); }
      return sheet;
    },
    forgetMasks() { masks.forEach(t => R.freeMask(t)); masks.clear(); },
  };
}

// One painter per surface. `ground` is what lies under the paint, as a list: [background
// colour] for the canvas, or the masks for the painter that paints on top of them.
function makePainter(R, store, onMasks = false) {
  const surface = R.surface(onMasks ? 1 : 0); let ground = null, done = [], snaps = [];
  const same = (a, b) => a.t === b.t && alike(a.m, b.m);
  const start = g => { onMasks ? surface.fill(store.clean(g)) : surface.clear(g[0]); ground = g; done = []; };
  const keep = i => { // save the picture after i layers; hold a few, evenly useful ones
    if (snaps.some(s => s.i === i)) return;
    snaps.push({ i, s: surface.snapshot() }); snaps.sort((a, b) => a.i - b.i);
    if (snaps.length > (onMasks ? 2 : 6)) {
      let worst = 0, gap = Infinity;
      for (let j = 0; j < snaps.length - 1; j++) { const g = snaps[j].i - (j ? snaps[j - 1].i : 0); if (snaps[j].i !== i && g < gap) { gap = g; worst = j; } }
      R.drop(snaps.splice(worst, 1)[0].s);
    }
  };
  const draw = (e, now) => { const c = store.burst(e.t); surface.layer(e.t, c.b, c.g, now, store.cover(e.m)); };
  const bake = e => { surface.begin(); draw(e, 99); surface.bake(); done.push(e); if (done.length % 8 === 0) keep(done.length); };
  const forget = i => { snaps = snaps.filter(s => s.i <= i || (R.drop(s.s), false)); };

  return {
    surface, get done() { return done; },
    reset() { snaps.forEach(s => R.drop(s.s)); snaps = []; done = []; ground = null; }, // after the renderer was resized
    // Entries are {t: layer, m: masks that were on the canvas}. `pin` saves a snapshot just below the change.
    sync(entries, g, pin) {
      const kept = ground && alike(g, ground); let k = 0;
      if (kept) while (k < done.length && k < entries.length && same(done[k], entries[k])) k++;
      if (k < done.length || !kept) {
        forget(k); const s = snaps.at(-1);
        if (s && kept) { surface.restore(s.s); done.length = s.i; } else start(g);
        while (done.length < k) bake(entries[done.length]);
        if (pin && k) keep(k);
      }
      while (done.length < entries.length) bake(entries[done.length]);
      surface.begin();
    },
    startsWith(entries) { return done.length <= entries.length && done.every((e, i) => same(e, entries[i])); },
    wipe(g) { forget(0); start(g); },
    length: e => store.burst(e.t).b.end,
    bake,
    // Bursts still in motion, drawn over the finished picture for this frame only.
    animate(list) { surface.begin(); for (const a of list) if (a.time > 0) draw(a.e, a.time); },
  };
}
// The throws that hit any of these masks, with just the masks they hit.
const hitsOn = (entries, masks) => masks.length ? entries.map(e => ({ t: e.t, m: e.m.filter(m => masks.includes(m)) })).filter(e => e.m.length) : [];

// Light from the upper left, for an upright canvas. Used for exports and thumbnails.
const LIGHT = [-.4243, .5657, .7071], EYE = [0, 0, 1];

// Draw a whole project into a separate canvas of the given size.
function renderPicture(project, longSide) {
  const A = FORMATS[project.canvas.format], w = Math.round(A >= 1 ? longSide : longSide * A), h = Math.round(w / A);
  const canvas = document.createElement('canvas'), R = makeRenderer(canvas);
  if (!R || Math.max(w, h) > R.maxSize) { R?.destroy(); throw new Error('This computer cannot draw a picture that large.'); }
  R.resize(w, h); const P = makePainter(R, makeStore(R)); P.sync(walk(project.items).entries, [project.canvas.bg]); R.present(LIGHT, EYE, P.surface); // tape and stencils are left out
  return new Promise((ok, fail) => canvas.toBlob(b => { R.destroy(); b ? ok(b) : fail(new Error('The picture could not be saved.')); }, 'image/png'));
}
