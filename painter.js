// PAINTER. Keeps the picture on screen in step with the list of layers.
// It remembers which layers are already in the picture and redraws only from the first
// one that changed, starting from the nearest saved snapshot.
'use strict';

// Shape of a stencil or tape as a path. Coordinates: canvas units, x from the centre.
function maskPath(c, m, S, A) {
  c.beginPath();
  if (m.shape === 'full') { c.rect(-.02 * S, -.02 * S, (A + .04) * S, 1.04 * S); return; }
  if (m.kind === 'tape' || m.shape === 'strip') {
    const dx = m.x2 - m.x1, dy = m.y2 - m.y1, l = Math.hypot(dx, dy) || 1e-6, nx = -dy / l * m.w / 2, ny = dx / l * m.w / 2;
    const p = (x, y) => [(x + A / 2) * S, y * S], teeth = 7, torn = m.kind === 'tape' ? .1 : 0; // a cut has straight ends
    c.moveTo(...p(m.x1 + nx, m.y1 + ny)); c.lineTo(...p(m.x2 + nx, m.y2 + ny));
    for (let i = 1; i < teeth; i++) { const u = 1 - 2 * i / teeth, o = i % 2 ? torn * m.w : 0; c.lineTo(...p(m.x2 + nx * u + dx / l * o, m.y2 + ny * u + dy / l * o)); } // torn end
    c.lineTo(...p(m.x2 - nx, m.y2 - ny)); c.lineTo(...p(m.x1 - nx, m.y1 - ny));
    for (let i = 1; i < teeth; i++) { const u = 2 * i / teeth - 1, o = i % 2 ? torn * m.w : 0; c.lineTo(...p(m.x1 + nx * u - dx / l * o, m.y1 + ny * u - dy / l * o)); }
    c.closePath(); return;
  }
  const cs = Math.cos(m.rot) * m.r, sn = Math.sin(m.rot) * m.r, P = (x, y) => [(m.x + A / 2 + x * cs - y * sn) * S, (m.y + x * sn + y * cs) * S];
  const poly = all => {
    let pts = all;
    if (m.sx) { // drawn from corner to corner: the shape is stretched to fill its box exactly
      const [x0, x1, y0, y1] = [0, 1].flatMap(i => [Math.min(...all.map(q => q[i])), Math.max(...all.map(q => q[i]))]);
      pts = all.map(q => [((q[0] - x0) / (x1 - x0) * 2 - 1) * m.sx, ((q[1] - y0) / (y1 - y0) * 2 - 1) * m.sy]);
    }
    pts.forEach((q, i) => i ? c.lineTo(...P(...q)) : c.moveTo(...P(...q))); c.closePath();
  };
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
  const all = () => c.rect(-S, -S, (A + 2) * S, 3 * S);
  if (m.cuts) { c.save(); for (const cut of m.cuts) { maskPath(c, cut, S, A); all(); c.clip('evenodd'); } } // keep out of the holes
  maskPath(c, m, S, A);
  if (m.inside && m.kind !== 'cut') { all(); c.fill('evenodd'); } else c.fill();
  if (m.cuts) c.restore();
}
// Is this point of the canvas under the mask?
function covers(c, m, x, y, S, A) {
  const hit = q => { maskPath(c, q, S, A); return c.isPointInPath((x + A / 2) * S, y * S); };
  return hit(m) !== !!m.inside && !m.cuts?.some(hit);
}

const MATERIAL = { tape: '#6fa3c0', stencil: '#d9c39a' };
const alike = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Bursts and mask pictures on the graphics card, shared by the painters of one renderer.
function makeStore(R) {
  const bursts = new Map(), masks = new Map(), none = R.maskTexture(null), sheet = document.createElement('canvas');
  return {
    burst(t) { // the oldest bursts are forgotten first
      let c = bursts.get(t);
      if (!c) { const b = burst(t); c = { b, g: R.upload(b) }; } else bursts.delete(t);
      bursts.set(t, c);
      if (bursts.size > 300) { const [k, o] = bursts.entries().next().value; R.free(o.g); bursts.delete(k); }
      return c;
    },
    prime(t, b) { this.forget(t); bursts.set(t, { b, g: R.upload(b) }); }, // use this burst for t until it is forgotten
    forget(t) { const c = bursts.get(t); if (c) { R.free(c.g); bursts.delete(t); } },
    cover(list) { // white where these masks cover the canvas, black again where a sheet that is gone lay over them
      if (!list.length) return none;
      for (const [k, t] of masks) if (alike(k, list)) { masks.delete(k); masks.set(k, t); return t; }
      sheet.width = R.width; sheet.height = R.height; const c = sheet.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, R.width, R.height);
      for (const m of list) { c.fillStyle = m.gone ? '#000' : '#fff'; coverMask(c, m, R.height, R.aspect); }
      const t = R.maskTexture(sheet); masks.set(list, t);
      if (masks.size > 12) { const [k, o] = masks.entries().next().value; R.freeMask(o); masks.delete(k); }
      return t;
    },
    forgetMasks() { masks.forEach(t => R.freeMask(t)); masks.clear(); },
  };
}

// One painter per surface: the canvas, or the tape and stencils on it. `ground` is [background colour].
function makePainter(R, store, onMasks = false) {
  const surface = R.surface(onMasks ? 1 : 0); let ground = null, done = [], snaps = [];
  const same = (a, b) => a.t === b.t && a.lay === b.lay && alike(a.m, b.m);
  const start = g => { surface.clear(g[0]); ground = g; done = []; };
  const keep = i => { // save the picture after i layers; hold a few, evenly useful ones
    if (snaps.some(s => s.i === i)) return;
    snaps.push({ i, s: surface.snapshot() }); snaps.sort((a, b) => a.i - b.i);
    if (snaps.length > (onMasks ? 3 : 6)) {
      let worst = 0, gap = Infinity;
      for (let j = 0; j < snaps.length - 1; j++) { const g = snaps[j].i - (j ? snaps[j - 1].i : 0); if (snaps[j].i !== i && g < gap) { gap = g; worst = j; } }
      R.drop(snaps.splice(worst, 1)[0].s);
    }
  };
  const draw = (e, now) => { const c = store.burst(e.t); surface.layer(e.t, c.b, c.g, now, store.cover(e.m)); };
  const bake = e => { surface.begin(); e.lay ? surface.lay(store.cover([e.lay]), MATERIAL[e.lay.kind]) : draw(e, 99); surface.bake(); done.push(e); if (done.length % 8 === 0) keep(done.length); };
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
// Tape and stencils lie on each other like real sheets. Paint lands on the topmost sheet, a
// new sheet hides the paint under it, and a sheet that is gone took only its own paint along.
// `gone` marks a mask that is no longer there but caught the paint at the time.
const missing = new WeakMap(), gone = m => { if (!missing.has(m)) missing.set(m, { ...m, gone: true }); return missing.get(m); };
// Where a throw left paint on the sheets in `on`. `above` = sheets that were laid over the throw later.
function landed(e, on, above = []) {
  const list = []; for (const m of e.m) if (on.some(q => q.id === m.id)) list.push(m); else if (list.length) list.push(gone(m));
  return list.length ? { t: e.t, m: [...list, ...above.map(gone)] } : null;
}
// The story of the sheets in `on`: each one is laid down ({lay}), with the throws that hit them in between.
function sheetsOf(entries, on) {
  const out = [], laid = new Set(), lay = id => { if (laid.has(id)) return; laid.add(id); const m = on.find(q => q.id === id); if (m) out.push({ lay: m.whole ?? m, m: [] }); };
  for (const e of on.length ? entries : []) { e.m.forEach(m => lay(m.id)); const hit = landed(e, on); if (hit) out.push(hit); }
  on.forEach(m => lay(m.id)); return out;
}

// Light from the upper left, for an upright canvas. Used for exports and thumbnails.
const LIGHT = [-.4243, .5657, .7071], EYE = [0, 0, 1];

// Draw a whole project into a separate canvas of the given size.
function renderPicture(project, longSide) {
  const A = aspectOf(project.canvas), w = Math.round(A >= 1 ? longSide : longSide * A), h = Math.round(w / A);
  const canvas = document.createElement('canvas'), R = makeRenderer(canvas);
  if (!R || Math.max(w, h) > R.maxSize) { R?.destroy(); throw plain(`This ${Phone.say('computer', 'device')} cannot make a picture this large. Try a smaller size.`); }
  R.resize(w, h); const P = makePainter(R, makeStore(R)); P.sync(walk(project.items).entries, [project.canvas.bg]); R.present(LIGHT, EYE, P.surface); // tape and stencils are left out
  return new Promise((ok, fail) => canvas.toBlob(b => { const lost = R.lost; R.destroy(); if (lost) fail(plain('The picture was too large. Try a smaller size.')); else b ? ok(b) : fail(plain('The picture was not saved. Please try again.')); }, 'image/png'));
}
