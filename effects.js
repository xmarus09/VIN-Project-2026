// EFFECTS. Short animations and the aim, drawn on the see-through layer above the painting.
// They never touch the painting itself, so a picture is the same with or without them.
// All of these draw in canvas units: 1 = canvas height, x from the left edge.
'use strict';
const Effects = {
  // A balloon with its knot. `angle` = where the knot points, `pull` = how far it is stretched that way.
  balloon(c, r, colour, angle, pull = 0) {
    c.save(); c.rotate(angle); c.scale(1 + pull, 1 / Math.sqrt(1 + pull));
    c.fillStyle = colour; c.beginPath(); c.moveTo(r * .9, 0); c.lineTo(r * 1.26, -r * .17); c.quadraticCurveTo(r * 1.18, 0, r * 1.26, r * .17); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(-r, 0); c.bezierCurveTo(-r, -r * 1.32, r * .72, -r * 1.16, r * 1.04, 0); c.bezierCurveTo(r * .72, r * 1.16, -r, r * 1.32, -r, 0); c.fill();
    c.rotate(-angle); // the light stays at the upper left
    const g = c.createRadialGradient(-r * .35, -r * .4, r * .1, 0, 0, r * 1.15); g.addColorStop(0, '#fff6'); g.addColorStop(.4, '#fff0'); g.addColorStop(.7, '#0000'); g.addColorStop(1, '#0005');
    c.rotate(angle); c.fillStyle = g; c.fill(); c.rotate(-angle);
    c.fillStyle = '#fffd'; c.beginPath(); c.ellipse(-r * .4, -r * .45, r * .2, r * .11, -.7, 0, 7); c.fill();
    c.restore();
  },

  // A balloon on the canvas. On a turned canvas it is drawn longer, so that it looks round on screen.
  ball(c, x, y, r, colour, face, angle, pull) {
    c.save(); c.translate(x, y); c.rotate(face.dir); c.scale(1 / Math.sqrt(1 - Math.min(face.slant, .96) ** 2), 1); c.rotate(-face.dir);
    this.balloon(c, r, colour, angle, pull); c.restore();
  },
  // Coming in along its flight path, with its shadow closing in. `u` = 0 thrown, 1 landing.
  flight(c, t, u, eye, A, face) {
    const v = 1 - u, r = radiusOf(t.size) * lerp(3.4, 1, u), up = Math.sqrt(1 - Math.min(t.slant, .96) ** 2) * v * .5;
    // the point on the path above the canvas, moved along the line of sight onto the canvas
    const x = t.x + A / 2 - Math.cos(t.dir) * t.slant * v * .5 - eye[0] / eye[2] * up, y = t.y - Math.sin(t.dir) * t.slant * v * .5 + eye[1] / eye[2] * up;
    c.fillStyle = `rgba(30,24,18,${.1 + .22 * u})`; c.beginPath(); c.arc(x + v * .1, y + v * .14, r * .9, 0, 7); c.fill();
    const back = t.slant > .02 ? t.dir + Math.PI : -1.2; // the knot trails behind
    this.ball(c, x, y, r, t.colour, face, back + Math.sin(u * 14) * .25, .12 + .3 * t.slant * t.power);
  },

  // The first moments of a burst: torn pieces of the skin and the larger drops, still in the air.
  // They come from the same seed as the splash, so each drop flies to the place where it lands.
  parts: new WeakMap(),
  splash(c, t, b, time, eye, A) {
    if (time <= 0 || time > .6) return;
    if (!this.parts.has(b)) {
      const R = rng(t.seed + 1), drops = b.stamps.filter(s => s.time > .115 && s.time < .45 && s.rx > .0028 && s.k === 1).sort((p, q) => q.rx - p.rx).slice(0, 70);
      const skin = Array.from({ length: Math.round(lerp(9, 4, t.skin)) }, () => { const a = R() * 6.283; return { a, d: b.core * lerp(1.1, 2.6, R()) * (1 + t.slant * Math.cos(a - t.dir) * .8), r: radiusOf(t.size) * lerp(.3, .75, R()), turn: (R() - .5) * 14, wide: lerp(.25, .6, R()) }; });
      this.parts.set(b, { drops, skin });
    }
    const { drops, skin } = this.parts.get(b), rise = h => [-eye[0] / eye[2] * h, eye[1] / eye[2] * h]; // a point above the canvas, moved along the line of sight
    for (const s of drops) {
      const u = time / s.time; if (u >= 1) continue;
      const x = lerp(b.cx, s.x, u) + A / 2, y = lerp(b.cy, s.y, u), h = 4 * u * (1 - u) * .11, [ex, ey] = rise(h), r = Math.sqrt(s.rx * s.ry) * (1.15 + h * 3);
      c.fillStyle = '#1e181233'; c.beginPath(); c.arc(x + h * .3, y + h * .42, r, 0, 7); c.fill();
      c.fillStyle = t.colour; c.beginPath(); c.ellipse(x + ex, y + ey, r * 1.5, r, Math.atan2(s.y - b.cy, s.x - b.cx), 0, 7); c.fill();
      c.fillStyle = '#fff9'; c.beginPath(); c.arc(x + ex - r * .3, y + ey - r * .3, r * .25, 0, 7); c.fill();
    }
    const u = time / .5; if (u >= 1) return;
    for (const p of skin) {
      const d = p.d * (1 - (1 - u) ** 2), h = 4 * u * (1 - u) * .16, [ex, ey] = rise(h), x = b.cx + A / 2 + Math.cos(p.a) * d + t.g[0] * u * u * .08 + ex, y = b.cy + Math.sin(p.a) * d + t.g[1] * u * u * .08 + ey;
      c.save(); c.globalAlpha = Math.min(1, (1 - u) * 3); c.translate(x, y); c.rotate(p.a + p.turn * u);
      c.fillStyle = t.colour; c.strokeStyle = '#0006'; c.lineWidth = .0012; c.beginPath(); c.moveTo(-p.r, 0); c.quadraticCurveTo(0, -p.r * p.wide * 1.6, p.r, -p.r * .1); c.quadraticCurveTo(p.r * .2, p.r * p.wide * .3, -p.r, 0); c.fill(); c.stroke(); c.restore();
    }
  },

  // Tape and stencils. `u` runs from 0 to 1.
  along(m, A) { // the direction a mask is peeled in, with where it starts and ends
    if (m.kind === 'tape') { const l = Math.hypot(m.x2 - m.x1, m.y2 - m.y1) || 1e-6, d = [(m.x2 - m.x1) / l, (m.y2 - m.y1) / l], s = (m.x1 + A / 2) * d[0] + m.y1 * d[1]; return { d, from: s - m.w * .1, to: s + l + m.w * .1 }; }
    const d = [-.8, .6]; // stencils from the upper right corner
    if (m.inside || m.shape === 'full') return { d, from: -.8 * A, to: .6 };
    const s = (m.x + A / 2) * d[0] + m.y * d[1]; const far = m.r * (m.sx ? 1.42 : 1.15); return { d, from: s - far, to: s + far };
  },
  half(c, d, s, side) { // keep only one side of the line where a point's distance along d is s
    c.beginPath(); const x = d[0] * s, y = d[1] * s, n = [-d[1], d[0]], F = 9;
    c.moveTo(x + n[0] * F, y + n[1] * F); c.lineTo(x - n[0] * F, y - n[1] * F); c.lineTo(x - n[0] * F + d[0] * F * side, y - n[1] * F + d[1] * F * side); c.lineTo(x + n[0] * F + d[0] * F * side, y + n[1] * F + d[1] * F * side); c.closePath(); c.clip();
  },
  // Peeling: the part still stuck shows the mask with its paint; the rest is folded back over it.
  peel(c, m, picture, u, A) {
    const { d, from, to } = this.along(m, A), e = u * u * (3 - 2 * u), s = lerp(from, to + .02, Math.min(1, e * 1.08)), BACK = { tape: '#b9d3e0', stencil: '#f2e8d2' };
    c.save(); this.half(c, d, s, 1); c.drawImage(picture, 0, 0, A, 1); c.restore();
    c.save(); c.globalAlpha = Math.min(1, (1 - u) * 4);
    for (const shadow of [true, false]) {
      c.save(); if (shadow) c.translate(.008 + .02 * u, .012 + .03 * u);
      // mirror image across the fold
      c.transform(1 - 2 * d[0] * d[0], -2 * d[0] * d[1], -2 * d[0] * d[1], 1 - 2 * d[1] * d[1], 2 * s * d[0], 2 * s * d[1]);
      c.beginPath(); c.rect(0, 0, A, 1); c.clip(); this.half(c, d, s, -1);
      if (shadow) c.fillStyle = '#0003';
      else { const g = c.createLinearGradient(d[0] * s, d[1] * s, d[0] * (s - .07), d[1] * (s - .07)); g.addColorStop(0, '#8b8274'); g.addColorStop(.35, '#fff'); g.addColorStop(1, BACK[m.kind]); c.fillStyle = g; }
      coverMask(c, m, 1, A); c.restore();
    }
    c.restore();
  },
  // A piece that was cut out falls off the canvas.
  fall(c, m, picture, u, A) {
    const x = (m.x ?? (m.x1 + m.x2) / 2) + A / 2, y = m.y ?? (m.y1 + m.y2) / 2;
    c.save(); c.globalAlpha = Math.min(1, (1 - u) * 2.5); c.translate(x, y + .7 * u * u); c.rotate(.5 * u * (x > A / 2 ? 1 : -1)); c.translate(-x, -y);
    c.shadowColor = '#0006'; c.shadowBlur = 14; c.shadowOffsetX = 6; c.shadowOffsetY = 9; c.drawImage(picture, 0, 0, A, 1); c.restore();
  },
  unroll(c, m, u, A) { // tape leaving its roll, in the replay
    const { d, from, to } = this.along(m, A), s = lerp(from, to, u);
    c.save(); this.half(c, d, s, -1); c.fillStyle = MATERIAL.tape; coverMask(c, m, 1, A); c.restore();
    const x = d[0] * (s - from) + m.x1 + A / 2, y = d[1] * (s - from) + m.y1, r = lerp(.03, .018, u);
    c.save(); c.translate(x, y); c.rotate(Math.atan2(d[1], d[0])); c.fillStyle = '#0003'; c.fillRect(-r + .01, -m.w / 2 + .012, r * 2, m.w);
    const g = c.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, '#4d7c97'); g.addColorStop(.4, '#a9cadb'); g.addColorStop(1, '#4d7c97'); c.fillStyle = g; c.fillRect(-r, -m.w / 2 * 1.03, r * 2, m.w * 1.03); c.restore();
  },
  drop(c, m, u, A, height) { // a mask coming down flat on the canvas
    const h = (1 - u) ** 2 * height, k = 1 + h, x = m.kind === 'tape' ? (m.x1 + m.x2) / 2 + A / 2 : m.x + A / 2, y = m.kind === 'tape' ? (m.y1 + m.y2) / 2 : m.y;
    for (const shadow of [true, false]) {
      c.save(); if (shadow) c.translate(h * .1, h * .15); c.translate(x, y); c.scale(k, k); c.translate(-x, -y);
      c.globalAlpha = Math.min(1, u * 4 + .3); c.fillStyle = shadow ? '#0003' : MATERIAL[m.kind]; coverMask(c, m, 1, A); c.restore();
    }
  },

  // Where a throw will land: the middle, the puddle and how far most drops will fly.
  // `p` is the throw. The drops themselves are not shown; they stay a surprise.
  // `f` keeps lines and symbols the same size on screen when the canvas is zoomed in.
  target(c, p, x, y, A, f) {
    const { core, splash } = spread(p), st = stretch(p.slant), cs = Math.cos(p.dir), sn = Math.sin(p.dir), slide = skid(core, p.slant), HALO = '#fff', INK = '#1d1a17';
    const both = (wide, thin, dash) => { c.setLineDash((dash || []).map(v => v * f)); c.strokeStyle = HALO; c.lineWidth = wide * f; c.stroke(); c.strokeStyle = INK; c.lineWidth = thin * f; c.stroke(); c.setLineDash([]); };
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    // spray, only where there is canvas
    c.save(); c.beginPath(); c.rect(0, 0, A, 1); c.clip();
    c.beginPath(); for (let i = 0; i <= 72; i++) { const a = i / 72 * 6.2832, d = reach(p, a, core, splash); c.lineTo(x + cs * (core * p.slant * .35 + slide) + Math.cos(a) * d, y + sn * (core * p.slant * .35 + slide) + Math.sin(a) * d); } c.closePath();
    c.save(); c.globalAlpha *= .13; c.fillStyle = p.colour; c.fill(); c.restore(); both(.0055, .0025, [.012, .014]);
    // puddle
    c.beginPath(); c.ellipse(x + cs * (core * p.slant * .5 + slide), y + sn * (core * p.slant * .5 + slide), core * .85 * st, core * .85 * Math.pow(st, -.25), p.dir, 0, 7);
    c.save(); c.globalAlpha *= .5; c.fillStyle = p.colour; c.fill(); c.restore(); c.restore();
    // the exact landing point
    c.beginPath(); c.arc(x, y, .012 * f, 0, 7); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(x + i * .007 * f, y + j * .007 * f); c.lineTo(x + i * .021 * f, y + j * .021 * f); } both(.007, .003);
    c.restore();
  },
  // The falling angle, seen from the side: a line for the canvas, a line for the balloon's path,
  // and the angle between them. 90 degrees = straight on, 180 = flat along the canvas.
  angle(c, x, y, slant, f) {
    const a = Math.PI / 2 + Math.asin(slant), px = Math.cos(a) * .058, py = -Math.sin(a) * .058;
    c.save(); c.translate(x, y); c.scale(f, f); c.lineCap = 'round'; c.lineJoin = 'round';
    for (const [col, w] of [['#fff', .006], ['#1d1a17', 0]]) { // white edge first, so it reads on any paint
      c.strokeStyle = col;
      c.lineWidth = .003 + w; c.beginPath(); c.moveTo(0, 0); c.lineTo(.05, 0); c.moveTo(.024, 0); c.arc(0, 0, .024, 0, -a, true); c.stroke();
      c.lineWidth = .006 + w; c.beginPath(); c.moveTo(px, py); c.lineTo(0, 0); c.stroke();
    }
    c.scale(.001, .001); // browsers space letters badly in tiny font sizes
    c.font = '700 32px "Familjen Grotesk",system-ui,sans-serif'; c.textAlign = 'center'; c.lineWidth = 8; c.strokeStyle = '#fff'; c.fillStyle = '#1d1a17';
    const text = Math.round(a * 180 / Math.PI) + '°'; c.strokeText(text, 4, 38); c.fillText(text, 4, 38); c.restore();
  },
};
