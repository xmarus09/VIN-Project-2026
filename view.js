// VIEW. The canvas as an object in 3D space, turned with the right mouse button.
// Only the view changes: the picture itself is never altered by turning it.
'use strict';
function makeView(frame) {
  const MAX = 72 * Math.PI / 180; // steeper than this, the canvas would be seen edge-on
  let ax = 0, ay = 0, spin = 0, w = 1, h = 1, depth = 1600, roomX = 1, roomY = 1, zoom = 1, near = 1, panX = 0, panY = 0, m = [1, 0, 0, 0, 1, 0, 0, 0, 1], jolt = '';
  const update = () => {
    // m = rotateX(ax) * rotateY(ay) * rotateZ(spin), row by row, matching the CSS transform below
    const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(spin), sz = Math.sin(spin);
    m = [cy * cz, -cy * sz, sy,
      cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy,
      sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy];
    // shrink a turned canvas so that all four corners stay on the stage
    let bx = 1, by = 1;
    for (const [x, y] of [[w, h], [w, -h], [-w, h], [-w, -h]]) {
      const k = depth / (depth - (m[6] * x + m[7] * y) / 2);
      bx = Math.max(bx, Math.abs(m[0] * x + m[1] * y) / 2 * k); by = Math.max(by, Math.abs(m[3] * x + m[4] * y) / 2 * k);
    }
    zoom = Math.min(1, roomX / bx, roomY / by);
    const farX = bx * zoom * (near - 1), farY = by * zoom * (near - 1); // never lose the canvas while moving around
    panX = clamp(panX, -farX, farX); panY = clamp(panY, -farY, farY);
    frame.style.transform = `translate(${panX}px,${panY}px) scale(${zoom}) perspective(${depth * near}px) rotateX(${ax}rad) rotateY(${ay}rad) rotateZ(${spin}rad)${jolt}`;
  };
  const toCanvas = v => [0, 1, 2].map(i => m[i] * v[0] + m[3 + i] * v[1] + m[6 + i] * v[2]); // screen direction -> canvas direction
  return {
    size(W, H, stageW, stageH, edge) { w = W; h = H; roomX = stageW / 2 - edge; roomY = stageH / 2 - edge; depth = Math.max(W, H) * 2.2; update(); },
    tilt(dx, dy) { ax = clamp(ax - dy * .006, -MAX, MAX); ay = clamp(ay + dx * .006, -MAX, MAX); update(); },
    spin(a) { spin += a; update(); },
    reset() { spin = Math.atan2(Math.sin(spin), Math.cos(spin)); const a = [ax, ay, spin]; return u => { [ax, ay, spin] = a.map(v => v * (1 - u)); update(); }; },
    // The canvas gives a little when a balloon hits it. Only for show: aiming ignores it.
    shake(x, y) { const j = x || y ? ` rotateX(${x}rad) rotateY(${y}rad)` : ''; if (j !== jolt) { jolt = j; update(); } },
    // The frame itself is laid out `near` times larger (see fit in app.js), which keeps it sharp.
    // Looking closer: 1 = the whole canvas. The point (sx, sy) on screen, measured from the middle, stays where it is.
    get near() { return near; },
    zoomTo(z, sx = 0, sy = 0) { const old = near; near = clamp(z, 1, 6); panX = sx - (sx - panX) * near / old; panY = sy - (sy - panY) * near / old; update(); },
    pan(dx, dy) { panX += dx; panY += dy; update(); },
    get turned() { return Math.abs(ax) + Math.abs(ay) + Math.abs(spin) > .01; },
    // Gravity along the canvas surface: length 1 when upright, near 0 when laid flat.
    get gravity() { const g = toCanvas([0, 1, 0]); return [g[0], g[1]]; },
    get light() { const l = toCanvas([-.4243, -.5657, .7071]); return [l[0], -l[1], Math.max(.05, l[2])]; },
    get eye() { const e = toCanvas([0, 0, 1]); return [e[0], -e[1], e[2]]; },
    // A flight direction fixed to the screen (x right, y down, z towards the viewer) -> how it
    // meets the turned canvas: dir = direction along the canvas, slant = 0 head-on to 1 flat along it.
    impact(flight) {
      const v = toCanvas(flight), along = Math.hypot(v[0], v[1]);
      if (along < .02 && v[2] < 0) return { dir: 0, slant: 0 };
      return { dir: Math.atan2(v[1], v[0]), slant: v[2] >= 0 ? 1 : Math.min(1, along) }; // from behind the canvas counts as flat along it
    },
    // Mouse position (pixels from the canvas centre on screen) -> point on the canvas in canvas units.
    pick(sx, sy) {
      sx = (sx - panX) / (zoom * near); sy = (sy - panY) / (zoom * near);
      // Solve depth*(m0 x + m1 y) = sx*(depth - m6 x - m7 y), and the same for y.
      const a = depth * m[0] + sx * m[6], b = depth * m[1] + sx * m[7], c = depth * m[3] + sy * m[6], d = depth * m[4] + sy * m[7];
      const det = a * d - b * c || 1e-9, x = (sx * depth * d - b * sy * depth) / det, y = (a * sy * depth - c * sx * depth) / det;
      return [x / h, y / h + .5];
    },
  };
}
