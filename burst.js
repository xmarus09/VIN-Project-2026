// BURST MODEL. A throw (a few numbers plus a random seed) becomes a list of "stamps":
// soft ellipses with a landing time. Nothing here touches the screen, so the same
// throw gives the same burst every time and at any output resolution.
// Units: 1 = canvas height, which stands for CANVAS_M metres. x is measured from the canvas
// centre and y from the top, so a painting stays centred when the canvas format changes.
'use strict';
const CANVAS_M = 1.3;

// Small seeded random generator (mulberry32).
function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// How much longer than wide the puddle gets. A round balloon hitting a surface at an angle
// touches an ellipse of length 1 / cos(angle); slant is the sine of that angle.
const stretch = slant => 1 + .4 * slant + .8 * (1 / Math.sqrt(1 - Math.min(slant, .94) ** 2) - 1) + 3.2 * graze(slant);
// The last degrees before flat along the canvas (slant above .96): 0 to 1. The balloon hardly
// bursts there; it skids and leaves a long streak.
const graze = slant => slant <= .96 ? 0 : (Math.asin(Math.min(1, slant)) - Math.asin(.96)) / (Math.PI / 2 - Math.asin(.96));
const skid = (core, slant) => core * 2.6 * graze(slant); // how far the middle of the puddle slides on

// Physical numbers for a throw: how hard it splashes and how wide the sheet of paint spreads.
const diameter = size => lerp(.028, .2, size); // m
function spread(t) {
  const v = lerp(3, 18, t.power), D = diameter(t.size);             // m/s, m
  const mu = .02 * Math.pow(100, t.visc), rho = 1200, sigma = .035; // Pa s, kg/m3, N/m
  const We = rho * v * v * D / sigma, Re = rho * v * D / mu;        // inertia vs surface tension / viscosity
  const K = Math.sqrt(We) * Math.pow(Re, .25);                      // splash parameter
  const splash = clamp(Math.log(K / 900) / Math.log(14));           // tuned: 0 = flops, 1 = explodes
  const core = lerp(.28, .6, t.power) * Math.pow(Re, .2) * D / 2 / CANVAS_M; // how far the sheet spreads
  return { We, Re, K, splash, core };
}
const radiusOf = size => diameter(size) / 2 / CANVAS_M; // of the balloon itself, in canvas units
const forward = (slant, turn) => Math.pow(1 + .85 * slant * Math.cos(turn), 1.7) * lerp(1, .12 + .88 * Math.max(0, Math.cos(turn)) ** 6, graze(slant)); // slanted throws spray forward, a skid only forward
// How far most of the drops fly in direction a. For aiming; the burst itself adds chance.
const reach = (t, a, core, splash) => core * (.7 + 1.5 * lerp(.12, 1.8, splash) * forward(t.slant, a - t.dir));

// t = {x, y, dir, slant, power, size, visc, skin, g, seed}; slant to skin are 0..1,
// slant 0 = straight on, 1 = grazing.
// dir and slant say how the flight met the canvas at the tilt it had at that moment.
function burst(t) {
  if (t.strokes) return brushwork(t);
  const R = rng(t.seed), gauss = () => (R() + R() + R() + R() - 2) * 1.0;
  const out = [];
  const add = (x, y, rx, ry, rot, time, k = 1) => out.push({ x, y, rx, ry, rot, time, k });

  // 1. Physical numbers for this throw.
  const { We, Re, K, splash, core } = spread(t);
  const cs = Math.cos(t.dir), sn = Math.sin(t.dir), fwd = t.slant;

  // 2. The skin tears along a few lines; tough skin tears in fewer places and jets through them.
  const nTear = Math.round(lerp(9, 1.6, t.skin)) + (R() < .5 ? 1 : 0), tears = [];
  for (let i = 0, a = R() * 6.283; i < nTear; i++) tears.push(a + (i + (R() - .5) * .9) * 6.283 / nTear);
  const jet = a => {
    let s = 0;
    for (const q of tears) { const d = Math.atan2(Math.sin(a - q), Math.cos(a - q)); s += Math.exp(-d * d * lerp(5, 30, t.skin)); }
    return lerp(1, .04 + 3.6 * Math.min(1, s), t.skin);
  };
  const push = a => forward(fwd, a - t.dir);

  // 3. The puddle: overlapping lobes around the impact, stretched along the throw.
  const st = stretch(fwd), thin = Math.pow(st, -.25), ox = cs * core * fwd * .5, oy = sn * core * fwd * .5;
  const far0 = skid(core, fwd), sx = cs * far0, sy = sn * far0, tight = lerp(1, .3, graze(fwd)); // a skid slides on and stays narrow
  add(t.x + ox + sx, t.y + oy + sy, core * .6 * st, core * .6 * thin, t.dir, .02, 1.6);
  const lobes = 34;
  for (let i = 0; i < lobes; i++) {
    const a = i / lobes * 6.283 + R() * .3, e = Math.sqrt(jet(a) * push(a));
    const d = core * lerp(.4, .82, R()) * clamp(e, .5, 2), r = core * lerp(.1, .34, R() * R());
    const along = Math.cos(a - t.dir) * d * lerp(1, st, .8), across = Math.sin(a - t.dir) * d * thin;
    add(t.x + ox * .6 + sx + cs * along - sn * across, t.y + oy * .6 + sy + sn * along + cs * across, r * 1.25, r, a, .03 + .05 * R(), .8);
  }

  // 4. Fingers: the rim breaks into threads that thin out and pinch off into drops.
  const n = Math.round(lerp(12, 62, splash) * lerp(1.35, .45, t.visc));
  for (let i = 0; i < n; i++) {
    const a = (i + gauss() * .8) / n * 6.283, e = jet(a) * push(a) * Math.exp(gauss() * lerp(.4, .9, t.skin));
    const far = core * lerp(.12, 1.8, splash) * e, w0 = core * lerp(.045, .1, R()) * lerp(.65, 2, t.visc);
    const bend = gauss() * .3, along = i * .618 % 1 * 2, x0 = t.x + ox * .7 + sx * along, y0 = t.y + oy * .7 + sy * along;
    const at = d => { const b = a + bend * d / (core * 3); return [x0 + Math.cos(b) * d, y0 + Math.sin(b) * d, b]; };
    const from = core * .7 * tight, len = far * lerp(.35, .75, t.visc * .7 + R() * .3); // thick paint holds longer threads
    for (let u = 0, j = 0; u < 1 && j < 220; j++) {     // step length follows the thread's width, so it never breaks into dots
      const [x, y, b] = at(from + len * u);
      const w = w0 * (Math.pow(1 - u, 2.2) * 1.5 + .17 + .06 * Math.sin(u * 13 + i));
      add(x, y, w * 1.3, w, b, .05 + u * .1, .75);
      u += Math.max(w * .75 / len, .006);
    }
    const [hx, hy, hb] = at(from + len); // bead at the tip
    add(hx, hy, w0 * .62, w0 * .5, hb, .15, 1);
    // Drops that flew on. Farther drops are smaller and land at a flatter angle, so they are longer.
    const drops = Math.floor(lerp(.4, 7, splash) * Math.pow(e, .6) * lerp(1.7, .4, t.visc) + R());
    for (let j = 0; j < drops; j++) {
      const f = Math.pow(R(), 1.5), d = from + len + far * lerp(.1, 2.6, f);
      const [x, y, b] = at(d), aa = b + gauss() * .07;
      const r = w0 * lerp(.75, .13, Math.sqrt(f)) * lerp(.5, 1.25, R());
      const alpha = lerp(1.4, .3, clamp(f * .7 + fwd * .45 * Math.max(0, Math.cos(b - t.dir)) + .15 * R())); // impact angle
      const L = Math.min(4, 1 / Math.sin(alpha)), time = .12 + .3 * f;                                    // width / length = sin(alpha)
      add(x, y, r * L, r, aa, time);
      if (L > 1.9 && r > .0015) add(x + Math.cos(aa) * r * L * 1.35, y + Math.sin(aa) * r * L * 1.35, r * .75, r * .2, aa, time + .01, .8);
      if (L > 2.2 && r > .002) add(x + Math.cos(aa) * r * L * 2.3, y + Math.sin(aa) * r * L * 2.3, r * .24, r * .2, aa, time + .02);
    }
  }

  // 5. Fine mist with a power-law size spread.
  const mist = Math.round(520 * splash * splash * lerp(1.7, .03, t.visc));
  for (let i = 0; i < mist; i++) {
    const a = R() * 6.283, e = jet(a) * push(a), d = core * (.9 + 3.6 * Math.pow(R(), 1.6) * splash * Math.sqrt(e) * 1.2);
    const r = Math.min(.006, .0009 * Math.pow(R() + .02, -.45));
    add(t.x + ox + sx + Math.cos(a) * d, t.y + oy + sy + Math.sin(a) * d, r * lerp(1, 1.9, R() * d / core / 4), r, a, .1 + .3 * R());
  }

  // 6. Drips: where there is more paint than the canvas can hold, it runs downhill.
  // t.g is gravity in the canvas plane at the moment of the throw; its length is 1 on an
  // upright canvas and near 0 on a flat one, where nothing runs.
  const pull = Math.hypot(t.g[0], t.g[1]), slope = clamp((pull - .33) / .6);
  const ux = pull ? t.g[0] / pull : 0, uy = pull ? t.g[1] / pull : 1, turn = Math.atan2(uy, ux) - Math.PI / 2;
  const run = lerp(2, 0, Math.pow(t.visc, .6)) * lerp(.35, 1.2, t.size);
  const nd = Math.round(lerp(3, 12, R()) * run);
  for (let i = 0; i < nd; i++) {
    const s = out[1 + Math.floor(R() * lobes)], side = gauss() * s.rx * .5;
    const length = core * run * lerp(.5, 3.4, Math.pow(R(), 1.7)) * slope, r = lerp(.0024, .0058, R()) * lerp(.85, 1.5, t.visc);
    const ph = R() * 9, start = .35 + R() * .5, m = Math.min(260, Math.ceil(length / (r * .6)));
    if (slope < .03) continue;
    let w = side; // sideways wander
    const put = (d, rx, ry, time, k) => add(s.x + ux * d - uy * w, s.y + uy * d + ux * w, rx, ry, turn, time, k);
    for (let j = 0; j <= m; j++) {
      const u = j / m; w += Math.sin(u * 7 + ph) * r * .03;
      put(s.ry * .5 + length * u, r * lerp(1.15, .72, u), r * 1.1, start + 2.6 * (1 - Math.pow(1 - u, .45)), .8);
    }
    put(s.ry * .5 + length + r * .3, r * 1.25, r * 1.9, start + 2.6, 1.1);
  }
  out.sort((a, b) => a.time - b.time);
  return { stamps: out, end: out[out.length - 1].time + .08, core, splash, We, Re, K, cx: t.x + ox, cy: t.y + oy };
}

// BRUSH. Handwriting becomes stamps too, close enough together to fuse into one line, so it
// mixes, shines and lies on tape like the paint of a balloon.
// t = {x, y, size, visc, g, seed, strokes}; every stroke is a list of points, moved by x, y.
// Everything about a piece of a stroke depends only on the stroke up to there, so drawing on,
// or adding strokes, never changes the paint and the drips that are already on the canvas.
// `when` is given while somebody draws: the second at which each point was drawn. The line is
// then there at once, and each drip starts to run at its own moment.
const brushRadius = size => .0015 + .032 * Math.pow(size, 1.6);
function brushwork(t, when) {
  const out = [], runny = clamp((.5 - t.visc) / .5), r = t.r ?? brushRadius(t.size) * lerp(1, 1.35, runny); // runny paint spreads
  const add = (x, y, rx, ry, rot, time, k) => out.push({ x: x + t.x, y: y + t.y, rx, ry, rot, time, k });
  const pull = Math.hypot(t.g[0], t.g[1]), slope = clamp((pull - .33) / .6), ux = pull ? t.g[0] / pull : 0, uy = pull ? t.g[1] / pull : 1, down = Math.atan2(uy, ux);
  const step = r * .5, apart = runny && slope > .03 ? 1 / (9 * runny) : Infinity, drips = []; let time = .02; // apart: usual distance between two drips
  t.strokes.forEach((pts, s) => {
    const R = rng(t.seed + s * 7919), D = rng(t.seed + s * 7919 + 1); // chance for the line and for its drips
    if (pts.length < 2) { add(...pts[0], r, r, 0, when ? -1 : time, 1); time += .1; return; }
    // Curves through the middle of each pair of points smooth out the steps of the mouse.
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let p = pts[0], left = 0, far = 0, next = apart * lerp(.15, 1.3, D());
    const go = (q, i, last) => {
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]), a = Math.atan2(q[1] - p[1], q[0] - p[0]);
      for (; left <= d; left += step) {
        const u = d ? left / d : 0, x = lerp(p[0], q[0], u), y = lerp(p[1], q[1], u), w = r * (1 + .08 * (R() - .5));
        time += step / 2.2; far += step; add(x, y, w, w, a, when ? -1 : time, .42);
        if (far > next && !last) { drips.push({ x, y, at: when ? when[s][i] : time, long: D(), wide: D() }); next += apart * lerp(.4, 1.6, D()); }
      }
      left -= d; p = q;
    };
    for (let i = 1; i < pts.length; i++) {
      const last = i === pts.length - 1, c = pts[i - 1], b = last ? pts[i] : mid(pts[i], c); // the last piece still changes while drawing, so it gets no drip
      const from = i === 1 ? pts[0] : mid(pts[i - 2], pts[i - 1]), n = Math.max(1, Math.min(12, Math.ceil(Math.hypot(b[0] - from[0], b[1] - from[1]) / step)));
      for (let j = 1; j <= n; j++) { const u = j / n, v = 1 - u; go([v * v * from[0] + 2 * u * v * c[0] + u * u * b[0], v * v * from[1] + 2 * u * v * c[1] + u * u * b[1]], i, last); }
    }
    time += .06;
  });
  const slow = when ? 1 : Math.min(1, 3 / time); if (!when) for (const s of out) s.time *= slow; // long handwriting is replayed faster

  // Runny paint drips towards the edge that was lowest.
  for (const { x, y, at, long, wide } of drips) {
    const length = r * lerp(3, 16, long ** 1.6) * lerp(.6, 1.4, runny) * slope, w = r * lerp(.42, .6, wide), m = Math.ceil(length / (w * .5)), start = at * slow + .15;
    for (let j = 0; j <= m; j++) { const u = j / m, d = r * .5 + length * u; add(x + ux * d, y + uy * d, w * lerp(1.1, .8, u), w, down, start + 1.6 * (1 - Math.pow(1 - u, .5)), .42); }
    add(x + ux * (r * .5 + length), y + uy * (r * .5 + length), w * 1.5, w * 1.15, down, start + 1.6, 1); // bead at the end
  }
  out.sort((a, b) => a.time - b.time);
  return { stamps: out, end: out.at(-1).time + .08, core: 1e-5, splash: 0, cx: -20, cy: -20 }; // no impact: its centre is far away
}
