// APP. Connects the mouse, the panels and the painting.
// Flow: a gesture or a panel makes a new project state -> history stores it -> the main
// loop notices and asks the painter to bring the picture up to date.
'use strict';
{
  const $ = id => document.getElementById(id), KEYS = ['power', 'size', 'visc', 'skin'];
  const COLOURS = { Red: '#d3202a', Orange: '#f2622a', Yellow: '#f3b515', Green: '#3c8c3a', Teal: '#0d7f77', Blue: '#1747b8', Pink: '#e9638f', Black: '#16151a', White: '#fbf8f1' };
  const ICON = {
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
    shut: '<svg viewBox="0 0 24 24"><path d="M3 9.5c2 3 5 4.800 9 4.800s7-1.800 9-4.800M5.500 13l-1.700 2.600M12 14.500V18M18.500 13l1.700 2.600"/></svg>',
    bin: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13M10.500 11v5M13.500 11v5"/></svg>' };
  const PAD = .3;               // the overlay reaches this far beyond the canvas, for the flying balloon
  const FLY = .26, SLOW = 1.5;  // flight time in seconds; bursts play a little slower than real time
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const stage = $('stage'), frame = $('frame'), over = $('over'), ink = over.getContext('2d');
  const R = makeRenderer($('gl'));

  if (!R) { frame.hidden = $('hint').hidden = true; $('fail').hidden = false; }
  else {
    const store = makeStore(R), P = makePainter(R, store), top = makePainter(R, store, true), view = makeView(frame); // P paints the canvas, top paints tape and stencils
    const next = { power: .6, size: .5, visc: .35, skin: .3, colour: COLOURS.Red, tapew: .06, shape: 'circle', inside: true }; // settings for the next throw or mask
    let tool = 'throw', sel = null;       // sel = id of the selected layer or mask
    let drag = null, active = [], replay = null, animateNew = false;
    let hover = null, motions = [], entering = [], jolts = [];   // aim under the resting mouse; masks being placed or peeled; hits that shake the canvas
    let dirty = true, repaint = true, S = 600, shownShape = 0, levelling = null, onNow = [];   // onNow = masks lying on the canvas in this frame

    // ---------- state ----------
    const H = makeHistory(blank(), final => { dirty = true; replay = null; if (final) { ui(); saveSoon(); } else values(); });
    const chosen = () => H.now.items.find(o => o.id === sel), layer = () => { const o = chosen(); return o?.kind === 'balloon' ? o : undefined; }, mask = () => { const o = chosen(); return o && isMask(o) ? o : undefined; };
    const change = (id, patch) => ({ ...H.now, items: H.now.items.map(o => o.id === id ? { ...o, ...patch } : o) });
    const append = o => { const n = H.now.count + 1; H.set({ ...H.now, count: n, items: [...H.now.items, { id: newId(), n, hidden: false, ...o }] }); };
    // Change the selected thing, or the settings for the next one.
    function tweak(patch, live) {
      if (chosen()) { const s = change(sel, patch); live ? H.preview(s) : H.set(s); } else { Object.assign(next, patch); ui(); }
    }
    let saveTimer = 0;
    function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
    function saveNow() {
      clearTimeout(saveTimer); saveTimer = 0;
      if (!H.now.items.length) return; // nothing worth keeping yet
      if (active.length || replay) saveSoon();                 // save again later for a finished thumbnail
      const c = document.createElement('canvas'), k = 320 / Math.max(R.width, R.height); c.width = R.width * k; c.height = R.height * k;
      c.getContext('2d').drawImage($('gl'), 0, 0, c.width, c.height);
      if (!shelf.save(H.now, c.toDataURL('image/jpeg', .8)) && !saveNow.told) { saveNow.told = true; note('This browser is not keeping paintings. Use “Save file” to keep your work.'); }
    }
    let noteTimer = 0;
    function note(text) { $('note').textContent = text; $('note').classList.add('on'); clearTimeout(noteTimer); noteTimer = setTimeout(() => $('note').classList.remove('on'), 4500); }

    // ---------- picture ----------
    function fit() { // size on screen
      const b = stage.getBoundingClientRect(), A = aspectOf(H.now.canvas), room = 34;
      S = Math.max(80, Math.min(b.height - room * 2, (b.width - room * 2) / A));
      Object.assign(frame.style, { width: S * A + 'px', height: S + 'px', left: (b.width - S * A) / 2 + 'px', top: (b.height - S) / 2 + 'px' });
      const k = Math.min(2, devicePixelRatio || 1);
      over.width = S * (A + PAD * 2) * k; over.height = S * (1 + PAD * 2) * k;
      Object.assign(over.style, { left: -PAD * S + 'px', top: -PAD * S + 'px', width: S * (A + PAD * 2) + 'px', height: S * (1 + PAD * 2) + 'px' });
      view.size(S * A, S, b.width, b.height); repaint = true;
    }
    function setFormat() { // working resolution, about three megapixels
      const A = aspectOf(H.now.canvas), h = Math.round(Math.min(1500, 2100 / Math.max(A, 1)));
      P.reset(); top.reset(); store.forgetMasks(); R.resize(Math.round(h * A), h); shownShape = A; active = []; fit();
    }
    function startReplay() {
      const { entries: list, steps } = walk(H.now.items); if (!list.length) return;
      select(null); active = []; motions = []; P.wipe([H.now.canvas.bg]); onNow = [];
      replay = { steps, on: [], i: 0, at: 0, gap: clamp(26 / list.length, .1, .5) }; repaint = true; ui();
    }
    function stopReplay() { // jump to the finished painting
      if (replay) { replay = null; dirty = true; ui(); } }

    const seconds = () => performance.now() / 1000;
    function sync() { // bring the picture in line with the project
      if (aspectOf(H.now.canvas) !== shownShape) setFormat();
      const list = walk(H.now.items).entries, n = P.done.length + active.length;
      const fresh = animateNew && list.length === n + 1 && P.startsWith(list) && active.every((a, i) => a.e.t === list[P.done.length + i].t);
      if (fresh) active.push({ e: list[n], at: seconds() });
      else { active = []; P.sync(list, [H.now.canvas.bg], !!sel); }
      frame.style.setProperty('--side', H.now.canvas.bg);
      motions = entering; entering = [];
      animateNew = false; dirty = false; repaint = true;
    }
    function tick() {
      const now = seconds();
      if (dirty) { replay = null; sync(); }
      if (replay && now > replay.at) {
        const step = replay.steps[replay.i++];
        if (step?.e) { active.push({ e: step.e, at: now }); replay.at = now + replay.gap; }
        else if (step) {
          if (step.mask) { if (!calm) motions.push({ kind: step.mask.kind === 'tape' ? 'unroll' : 'drop', m: step.mask, at: now, dur: .32, height: .25, alone: true }); play('stick', panOf(step.mask.x ?? step.mask.x1)); replay.on = [...replay.on, step.mask]; }
          else { lift(step.off, motions); replay.on = replay.on.filter(m => !step.off.includes(m)); }
          repaint = true; replay.at = now + (calm ? 0 : Math.max(replay.gap, step.off ? .5 : .36));
        } else if (!active.length && !motions.length) { replay = null; ui(); repaint = true; }
      }
      if (levelling) { const u = clamp((now - levelling.at) / .3); levelling.go(1 - (1 - u) ** 3); repaint = true; if (u === 1) { levelling = null; $('straight').hidden = true; } }
      if (motions.some(o => now - o.at > o.dur)) { motions = motions.filter(o => now - o.at <= o.dur); repaint = true; }
      const picture = active.length || repaint;
      if (picture) {
        for (const a of active) {
          if (!a.flying) { a.flying = true; if (!calm) play('fly', a.e.t, FLY, panOf(a.e.t.x)); }
          a.time = calm ? 99 : (now - a.at - FLY) / SLOW;
          if (a.time > 0 && !a.hit) { a.hit = true; play('burst', a.e.t, panOf(a.e.t.x)); if (!calm) jolts.push({ t: a.e.t, at: now }); }
        }
        while (active.length && active[0].time > P.length(active[0].e)) P.bake(active.shift().e); // finished: join the picture
        P.animate(active);
        const on = replay ? replay.on : walk(H.now.items).on; onNow = on.filter(m => !motions.some(o => o.alone && o.m === m)); // `alone`: not yet part of the picture
        if (onNow.length) { // the same bursts once more, on the tape and stencils they hit
          top.sync(hitsOn(P.done, onNow), onNow, !!sel); top.animate(active.flatMap(a => hitsOn([a.e], onNow).map(e => ({ e, time: a.time }))));
        }
        R.present(view.light, view.eye, P.surface, onNow.length ? top.surface : null, onNow.length ? store.cover(onNow) : null); repaint = false;
      }
      if (picture || drag || motions.length || hover && now - hover.at < 2) overlay(now);
      if (jolts.length) { // small, and gone in a third of a second
        jolts = jolts.filter(j => now - j.at < .35); let x = 0, y = 0;
        for (const { t, at } of jolts) { const u = now - at, a = .022 * t.power * lerp(.5, 1, t.size) * Math.exp(-9 * u) * Math.sin(30 * u); x += (.5 - t.y) * a * 2; y += t.x * a * 2; }
        view.shake(x, y);
      }
      requestAnimationFrame(tick);
    }

    // ---------- overlay: masks, aiming, flying balloon ----------
    // Keep a picture of some masks with the paint on them, to show while they are peeled off
    function lift(masks, into) {
      const h = Math.min(R.height, 1100), A = aspectOf(H.now.canvas); play('peel', .5, panOf(masks[0].x ?? masks[0].x1));
      if (calm) return;
      for (const m of masks) {
        const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(h * A); c.height = h;
        coverMask(g, m, h, A); g.globalCompositeOperation = 'source-in'; g.drawImage($('gl'), 0, 0, c.width, c.height);
        into.push({ kind: 'peel', m, picture: c, at: seconds(), dur: .55 });
      }
    }
    function overlay(now) {
      const A = aspectOf(H.now.canvas), k = over.height / (1 + PAD * 2);
      ink.setTransform(1, 0, 0, 1, 0, 0); ink.clearRect(0, 0, over.width, over.height); ink.translate(PAD * k, PAD * k);
      ink.save(); ink.beginPath(); ink.rect(0, 0, A * k, k); ink.clip();
      const m = mask(); // masks on the canvas are part of the picture; only drafts, peeled ones and outlines are drawn here
      if (m) sticker(m, k, A, !onNow.includes(m));
      if (drag?.draft) sticker(drag.draft, k, A, true);
      ink.restore();
      ink.save(); ink.scale(k, k);
      for (const o of motions) { const u = clamp((now - o.at) / o.dur); if (o.kind === 'peel') Effects.peel(ink, o.m, o.picture, u, A); else { ink.save(); ink.beginPath(); ink.rect(0, 0, A, 1); ink.clip(); o.kind === 'unroll' ? Effects.unroll(ink, o.m, u, A) : Effects.drop(ink, o.m, u, A, o.height); ink.restore(); } }
      for (const a of active) Effects.splash(ink, a.e.t, store.burst(a.e.t).b, a.time, view.eye, A);
      if (hover && !drag && !sel && !replay && tool === 'throw' && !active.some(a => a.time < .8)) { // what a click here would do
        ink.globalAlpha = .6 * (1 - clamp((now - hover.at - 1.3) / .4)); if (ink.globalAlpha > .01) Effects.target(ink, { ...next, ...facing() }, hover.x + A / 2, hover.y, 0, A);
      }
      ink.restore();
      const t = layer();
      if (t) { // ring around the balloon being edited
        ink.lineWidth = k * .004; ink.setLineDash([k * .012, k * .01]); ink.strokeStyle = '#fff'; ring(t, k, A, 0); ink.strokeStyle = '#1d1a17'; ring(t, k, A, k * .011); ink.setLineDash([]); ink.lineDashOffset = 0;
      }
      for (const a of active) if (a.time <= 0) balloon(a.e.t, clamp((now - a.at) / FLY), k, A);
      if (drag?.kind === 'throw') aim(k, A);
    }
    function ring(t, k, A, shift) { ink.lineDashOffset = shift; ink.beginPath(); ink.arc((t.x + A / 2) * k, t.y * k, k * lerp(.05, .11, t.size), 0, 7); ink.stroke(); }
    function sticker(m, k, A, filled) {
      if (filled) { ink.globalAlpha = m.id ? .35 : .92; ink.fillStyle = MATERIAL[m.kind]; coverMask(ink, m, k, A); ink.globalAlpha = 1; }
      maskPath(ink, m, k, A); ink.lineWidth = m.id === sel ? k * .006 : k * .002; ink.strokeStyle = m.id === sel ? '#1d1a17' : '#0004'; ink.stroke();
    }
    const facing = () => view.impact([0, 0, -1]); // how a balloon flying straight into the screen meets the canvas
    function balloon(t, u, k, A) { // coming in along its flight path, with its shadow closing in
      const v = 1 - u, r = radiusOf(t.size) * k * lerp(3.4, 1, u), e = view.eye, up = Math.sqrt(1 - Math.min(t.slant, .96) ** 2) * v * .5;
      // point on the path above the canvas, moved along the line of sight onto the canvas plane
      const x = (t.x + A / 2 - Math.cos(t.dir) * t.slant * v * .5 - e[0] / e[2] * up) * k, y = (t.y - Math.sin(t.dir) * t.slant * v * .5 + e[1] / e[2] * up) * k;
      ink.fillStyle = `rgba(30,24,18,${.1 + .22 * u})`; ink.beginPath(); ink.arc(x + v * k * .1, y + v * k * .14, r * .9, 0, 7); ink.fill();
      const vx = -Math.cos(t.dir) * t.slant, vy = -Math.sin(t.dir) * t.slant; // the knot trails behind
      ball(x, y, r, t.colour, Math.atan2(vy, vx || 1e-6) + Math.sin(u * 14) * .25, .12 + .3 * t.slant * t.power);
    }
    function ball(x, y, r, colour, angle, pull) { // drawn longer on a turned canvas, so that it looks round on screen
      const f = facing(); ink.save(); ink.translate(x, y); ink.rotate(f.dir); ink.scale(1 / Math.sqrt(1 - f.slant ** 2), 1); ink.rotate(-f.dir);
      Effects.balloon(ink, r, colour, angle, pull); ink.restore();
    }
    // THE THROW. Everything about how a pull becomes a flight is here. The pull is read in the
    // plane of the screen, so turning the canvas never turns the throw. The balloon flies into
    // the screen and leans opposite to the pull: the longer the pull, the flatter it comes in.
    // A click flies straight in. The canvas tilt then decides the angle of impact. Strength has
    // nothing to do with the pull; it is set by its slider.
    const FLATTEST = 75 * Math.PI / 180, pullOf = d => clamp((Math.hypot(d.px, d.py) - .02) / .45); // 0 = click, 1 = longest useful pull
    function throwOf(d) {
      const l = Math.hypot(d.px, d.py), a = pullOf(d) * FLATTEST;
      return { power: next.power, ...(l < .02 ? facing() : view.impact([-d.px / l * Math.sin(a), -d.py / l * Math.sin(a), -Math.cos(a)])) };
    }
    function aim(k, A) {
      const p = throwOf(drag), x = drag.x0 + A / 2, y = drag.y0, l = Math.hypot(drag.px, drag.py), u = pullOf(drag), pulled = l >= .02, r = radiusOf(next.size), now = calm ? 0 : seconds();
      const hx = drag.x + A / 2, hy = drag.y;
      ink.save(); ink.scale(k, k); Effects.target(ink, { ...next, ...p }, x, y, now, A);
      const back = Math.atan2(hy - y, hx - x);
      if (pulled) { // the sling: two rubber bands, thinner the further they are pulled
        const nx = -Math.sin(back), ny = Math.cos(back), w = lerp(.011, .005, u); ink.lineCap = 'round';
        for (const side of [-1, 1]) for (const [col, lw] of [['#fff', w + .005], ['#8a3b22', w]]) { ink.strokeStyle = col; ink.lineWidth = lw; ink.beginPath(); ink.moveTo(x + nx * side * .035, y + ny * side * .035); ink.lineTo(hx + nx * side * r * .85, hy + ny * side * r * .85); ink.stroke(); }
        ink.strokeStyle = '#fff'; ink.lineWidth = .004; ink.setLineDash([.002, .016]); ink.lineCap = 'round'; ink.lineDashOffset = now * .12; ink.beginPath(); ink.moveTo(hx, hy); ink.lineTo(x, y); ink.stroke(); ink.setLineDash([]); ink.lineDashOffset = 0;
      }
      ink.restore();
      ball(hx * k, hy * k, r * k, next.colour, pulled ? back : -1.2, pulled ? .35 * u : 0);
      if (!pulled) return;
      ink.save(); ink.scale(k, k); Effects.angle(ink, hx + (hx < A / 2 ? -1 : 1) * (r * 1.3 + .1), hy, Math.asin(p.slant)); ink.restore(); // beside the balloon, on the outer side
    }

    // ---------- sound ----------
    // Browsers allow sound only after the first click or key press, so it is set up then.
    let sound = null, quiet = false; try { quiet = localStorage.getItem('paint-balloon:quiet') === '1'; } catch { }
    const panOf = x => clamp(x / aspectOf(H.now.canvas) * 1.4, -.8, .8);
    function play(name, ...args) { if (sound && !quiet && sound.ctx.state === 'running') sound[name](...args); }
    function wake() { if (quiet) return; try { sound ??= makeSound(new AudioContext()); sound.on = true; if (sound.ctx.state === 'suspended') sound.ctx.resume(); } catch { } } // no sound device: go on in silence
    function mute(v) { quiet = v; try { localStorage.setItem('paint-balloon:quiet', v ? '1' : '0'); } catch { } if (v) { if (sound) sound.on = false; } else wake(); $('sound').textContent = v ? 'Sound: off' : 'Sound: on'; }
    addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true);
    $('sound').onclick = () => mute(!quiet); mute(quiet);

    // ---------- mouse ----------
    const centre = () => { const b = stage.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
    const at = e => { const c = centre(); return view.pick(e.clientX - c[0], e.clientY - c[1]); };
    let lastRight = 0;
    stage.addEventListener('contextmenu', e => e.preventDefault());
    stage.addEventListener('pointerdown', e => {
      if (e.target.closest('button,#banner') || drag) return;
      if (document.activeElement !== document.body) document.activeElement.blur();
      if (e.button === 2) {
        const t = seconds(); levelling = null;
        if (t - lastRight < .35) { lastRight = 0; straighten(); return; }
        lastRight = t; drag = { kind: 'turn', button: 2, sx: e.clientX, sy: e.clientY };
      } else if (e.button === 0) {
        const [x, y] = at(e), A = aspectOf(H.now.canvas);
        if (Math.abs(x) > A / 2 || y < 0 || y > 1) return;
        stopReplay(); $('hint').classList.add('gone');
        if (sel) drag = { kind: 'move', x, y };
        else drag = { kind: tool, x0: x, y0: y, x, y, pts: [[x, y]], sx: e.clientX, sy: e.clientY, px: 0, py: 0 };
        drag.button = 0;
      } else return;
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', e => {
      if (!drag) { hover = null; if (tool === 'throw' && !sel && !e.target.closest('button,#banner')) { const [x, y] = at(e); if (Math.abs(x) <= aspectOf(H.now.canvas) / 2 && y >= 0 && y <= 1) hover = { x, y, at: seconds() }; } if (!hover) repaint = true; return; }
      if (drag.kind === 'turn') {
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) lastRight = 0; // a real drag is not half of a double click
        if (e.shiftKey) { const c = centre(), a = (x, y) => Math.atan2(y - c[1], x - c[0]), d = a(e.clientX, e.clientY) - a(drag.sx, drag.sy); view.spin(Math.atan2(Math.sin(d), Math.cos(d))); }
        else view.tilt(dx, dy);
        drag.sx = e.clientX; drag.sy = e.clientY; $('straight').hidden = !view.turned; repaint = true; return;
      }
      const [x, y] = at(e);
      if (drag.kind === 'move') {
        const dx = x - drag.x, dy = y - drag.y, t = layer(), m = mask(); drag.x = x; drag.y = y;
        if (t) tweak({ x: t.x + dx, y: t.y + dy }, true);
        else if (m) tweak(m.kind === 'tape' ? { x1: m.x1 + dx, y1: m.y1 + dy, x2: m.x2 + dx, y2: m.y2 + dy } : { x: m.x + dx, y: m.y + dy }, true);
        return;
      }
      const moved = Math.hypot(x - drag.x, y - drag.y); if (drag.kind === 'tape') play('unroll', moved);
      drag.x = x; drag.y = y; drag.px = (e.clientX - drag.sx) / S; drag.py = (e.clientY - drag.sy) / S; // pull in screen space
      if (drag.kind === 'throw' && Math.hypot(drag.px, drag.py) >= .02) play('stretch', pullOf(drag), moved);
      if (drag.kind === 'stencil' && next.shape === 'outline') { const q = drag.pts.at(-1); if (Math.hypot(x - q[0], y - q[1]) > .008 && drag.pts.length < 600) drag.pts.push([x, y]); }
      if (drag.kind !== 'throw') drag.draft = draft(drag);
    });
    stage.addEventListener('pointerup', e => {
      if (!drag || e.button !== drag.button) return;
      const d = drag; drag = null; hover = null; repaint = true;
      if (d.kind === 'move') H.commit();
      else if (d.kind === 'throw') toss(d);
      else if (d.kind !== 'turn') { const m = draft(d); if (m) { append(m); play('stick', panOf(m.x ?? m.x1)); if (!calm) entering = [{ kind: 'drop', m: H.now.items.at(-1), at: seconds(), dur: .18, height: .05 }]; } }
    });
    stage.addEventListener('pointerleave', () => { if (hover) { hover = null; repaint = true; } });
    stage.addEventListener('pointercancel', () => { H.commit(); drag = null; repaint = true; });

    function toss(d) {
      animateNew = true;
      append({ kind: 'balloon', x: d.x0, y: d.y0, ...throwOf(d), size: next.size, visc: next.visc, skin: next.skin, colour: next.colour,
        g: view.gravity, seed: Math.random() * 2 ** 31 | 0 });
    }
    function draft(d) { // the tape or stencil being placed
      const l = Math.hypot(d.x - d.x0, d.y - d.y0);
      if (d.kind === 'tape') return l < .02 ? null : { kind: 'tape', x1: d.x0, y1: d.y0, x2: d.x, y2: d.y, w: next.tapew };
      const base = { kind: 'stencil', shape: next.shape, inside: next.inside };
      if (next.shape !== 'outline') return { ...base, x: d.x0, y: d.y0, r: l < .02 ? .22 : l, rot: l < .02 ? 0 : Math.atan2(d.y - d.y0, d.x - d.x0) + Math.PI / 2 };
      if (d.pts.length < 8) return null;
      const xs = d.pts.map(q => q[0]), ys = d.pts.map(q => q[1]), mid = v => (Math.min(...v) + Math.max(...v)) / 2, x = mid(xs), y = mid(ys);
      const r = Math.max(.02, ...d.pts.map(q => Math.hypot(q[0] - x, q[1] - y)));
      return { ...base, x, y, r, rot: 0, pts: d.pts.map(q => [(q[0] - x) / r, (q[1] - y) / r]) };
    }
    function straighten() { levelling = { at: seconds(), go: view.reset() }; }

    // ---------- panels ----------
    function select(id) { H.commit(); if (id) stopReplay(); sel = id; repaint = true; ui(); }
    function remove(id) { if (sel === id) sel = null; H.set({ ...H.now, items: without(H.now.items, id) }); }
    function peel(ids) { if (ids.includes(sel)) sel = null; stopReplay(); lift(walk(H.now.items).on.filter(m => ids.includes(m.id)), entering); H.set({ ...H.now, items: [...H.now.items, { id: newId(), kind: 'peel', of: ids }] }); }
    function putBack(ids) { H.set({ ...H.now, items: ids.reduce(unpeel, H.now.items) }); }
    function moveLayer(id, to) { // `to` = place in the bottom-to-top list, counted without the moved layer
      const t = H.now.items.find(q => q.id === id), rest = H.now.items.filter(q => q.id !== id), i = clamp(to, 0, rest.length);
      if (H.now.items[i] !== t) H.set({ ...H.now, items: [...rest.slice(0, i), t, ...rest.slice(i)] });
    }
    const button = (cls, label, act, html) => { const b = document.createElement('button'); b.className = cls; b.type = 'button'; if (html) { b.innerHTML = html; b.setAttribute('aria-label', label); b.title = label; } else b.textContent = label; b.onclick = act; return b; };
    const nameOf = o => o.kind === 'peel' ? `Peeled off ${o.of.map(id => nameOf(H.now.items.find(q => q.id === id))).join(', ')}` : o.kind === 'tape' ? `Tape ${o.n}` : o.kind === 'stencil' ? `${o.shape[0].toUpperCase() + o.shape.slice(1)} ${o.n}` : `Balloon ${o.n}`;
    const press = (el, on) => el.setAttribute('aria-pressed', !!on);
    const slider = (id, v, text = v) => { const i = $(id); if (+i.value !== v) i.value = v; i.parentElement.querySelector('output').textContent = text; };

    // A small test throw next to the sliders, always showing what the current settings do
    const PV = makeRenderer($('pv')), pv = PV && (PV.resize(360, 240), makePainter(PV, makeStore(PV))); let tried = '';
    function preview(t) {
      if (!pv) return;
      const q = { x: 0, y: .42, dir: 0, slant: 0, g: [0, 1], seed: 7, power: t.power, size: t.size, visc: t.visc, skin: t.skin, colour: t.colour }, key = JSON.stringify(q) + H.now.canvas.bg;
      if (key === tried) return; tried = key;
      pv.sync([{ t: q, m: [] }], [H.now.canvas.bg]); PV.present(LIGHT, EYE, pv.surface);
    }

    function values() { // everything that shows the settings of the selection, or of the next throw
      const m = mask(), t = layer() || next, w = m || next;
      for (const k of KEYS) slider(k, Math.round(t[k] * 100));
      $('colours').querySelectorAll('button').forEach(b => press(b, b.dataset.c === t.colour)); $('custom').value = t.colour;
      preview(t);
      slider('tapew', Math.round((m?.kind === 'tape' ? m.w : next.tapew) * 100));
      if (m?.kind === 'stencil') { slider('sr', Math.round(m.r * 100)); const a = Math.round(Math.atan2(Math.sin(m.rot), Math.cos(m.rot)) * 180 / Math.PI); slider('srot', a, a + '°'); }
      $('shapes').querySelectorAll('button').forEach(b => press(b, b.dataset.s === w.shape));
      $('sides').querySelectorAll('button').forEach(b => press(b, !!b.dataset.inside === !!w.inside));
      const dot = layer() && $('layers').querySelector('.sel .blob'); if (dot) dot.style.background = t.colour;
    }
    function ui() {
      const s = H.now; if (sel && !chosen()) sel = null;
      const t = layer(), m = mask(), pane = t ? 'throw' : m ? m.kind : tool;
      if (document.activeElement !== $('name')) $('name').value = s.name;
      $('undo').disabled = !H.canUndo; $('redo').disabled = !H.canRedo; $('replay').disabled = !s.items.some(q => q.kind === 'balloon' && !q.hidden);
      $('replay').textContent = replay ? 'Stop' : 'Replay';
      $('format').value = s.canvas.format; $('custombox').hidden = s.canvas.format !== 'custom'; $('cw').value = s.canvas.w ?? ''; $('ch').value = s.canvas.h ?? ''; $('bg').value = s.canvas.bg;
      for (const k of ['throw', 'tape', 'stencil']) $('p-' + k).hidden = pane !== k;
      document.querySelectorAll('#tools button').forEach(b => press(b, !sel && b.dataset.tool === tool));
      $('again').hidden = !t; $('stencilsliders').hidden = !m; $('stenciltip').hidden = !!m;
      $('stenciltip').textContent = next.shape === 'outline' ? 'Draw a closed outline on the canvas.' : 'Drag from the centre outwards to place a stencil.';
      $('shapes').querySelectorAll('button').forEach(b => b.disabled = !!m && (m.shape === 'outline' || b.dataset.s === 'outline'));
      $('banner').hidden = !sel; $('banner').firstElementChild.textContent = sel ? `Editing ${nameOf(t || m)}. Drag on the canvas to move it.` : '';

      const focus = document.activeElement?.closest?.('li')?.dataset.id;
      const on = walk(s.items).on;
      $('nolayers').hidden = s.items.length > 0; $('peelall').hidden = on.length < 2;
      $('layers').replaceChildren(...s.items.toReversed().map(q => { // newest on top
        const li = document.createElement('li'), name = nameOf(q), isPeel = q.kind === 'peel', dot = document.createElement('i'), n = document.createElement('span');
        const p = button('pick', '', () => { if (!isPeel) select(sel === q.id ? null : q.id); }); n.textContent = name; p.title = name;
        dot.className = q.kind === 'balloon' ? 'blob' : `chip ${q.kind}`; dot.style.background = q.colour || MATERIAL[q.kind] || 'none'; p.append(dot, n); if (!isPeel) press(p, sel === q.id); p.style.background = 'none'; p.style.color = 'inherit';
        li.dataset.id = q.id; li.draggable = true; li.className = `${q.kind} ${sel === q.id ? 'sel' : ''} ${q.hidden ? 'off' : ''}`; li.append(p);
        const peeled = isMask(q) && !q.hidden && s.items.some(o => o.kind === 'peel' && o.of.includes(q.id));
        if (on.includes(q)) { const b = button('peelone', 'Peel off', () => peel([q.id])); b.title = `Peel off ${name}: the canvas under it stays clean`; li.append(b); }
        else if (peeled || isPeel) { const b = button('peelone', 'Put back', () => putBack(isPeel ? q.of : [q.id])); b.title = `Put back ${isPeel ? q.of.map(id => nameOf(s.items.find(o => o.id === id))).join(', ') : name}, as if never peeled off`; li.append(b); }
        if (!isPeel) li.append(button('icon', q.hidden ? `Show ${name}` : `Hide ${name}`, () => H.set(change(q.id, { hidden: !q.hidden })), q.hidden ? ICON.shut : ICON.eye));
        if (!isPeel) li.append(button('icon', `Delete ${name}`, () => remove(q.id), ICON.bin));
        return li;
      }));
      if (focus) $('layers').querySelector(`[data-id="${focus}"] .pick`)?.focus();
      values();
    }

    // Drag a layer to a new place in the list
    let carried = null; const list = $('layers'), clearMarks = () => list.querySelectorAll('.up,.down').forEach(l => l.classList.remove('up', 'down'));
    const dropSpot = e => { const li = e.target.closest?.('li'); if (!li) return null; const b = li.getBoundingClientRect(); return { li, above: e.clientY < b.top + b.height / 2 }; };
    list.addEventListener('dragstart', e => { carried = e.target.closest('li')?.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', carried); });
    list.addEventListener('dragover', e => { const d = carried && dropSpot(e); if (!d) return; e.preventDefault(); clearMarks(); d.li.classList.add(d.above ? 'up' : 'down'); });
    list.addEventListener('drop', e => {
      const d = carried && dropSpot(e); if (!d) return; e.preventDefault(); clearMarks();
      const rest = H.now.items.filter(t => t.id !== carried), i = rest.findIndex(t => t.id === d.li.dataset.id);
      if (i >= 0) moveLayer(carried, d.above ? i + 1 : i); carried = null; // the list shows the top layer first
    });
    list.addEventListener('dragend', () => { carried = null; clearMarks(); });

    // Sliders and pickers: preview while dragging, one undo step when released
    const bindRange = (id, patch) => { $(id).oninput = e => { stopReplay(); tweak(patch(+e.target.value), true); values(); }; $(id).onchange = () => H.commit(); };
    KEYS.forEach(k => bindRange(k, v => ({ [k]: v / 100 })));
    bindRange('tapew', v => mask() ? { w: v / 100 } : { tapew: v / 100 });
    bindRange('sr', v => ({ r: v / 100 })); bindRange('srot', v => ({ rot: v * Math.PI / 180 }));
    for (const [name, c] of Object.entries(COLOURS)) { const b = button('', name, () => tweak({ colour: c }), '<i class="blob"></i>'); b.dataset.c = c; b.firstChild.style.background = c; $('colours').append(b); }
    $('custom').oninput = e => { tweak({ colour: e.target.value }, true); values(); }; $('custom').onchange = () => H.commit();
    $('again').onclick = () => tweak({ seed: Math.random() * 2 ** 31 | 0 });
    for (const s of SHAPES) {
      const b = button('', s === 'outline' ? 'Draw your own' : s[0].toUpperCase() + s.slice(1), () => tweak({ shape: s }), s === 'outline' ? null : '<canvas width="48" height="48"></canvas>'); b.dataset.s = s;
      if (s !== 'outline') { const c = b.firstChild.getContext('2d'); const draw = () => { c.clearRect(0, 0, 48, 48); c.fillStyle = getComputedStyle(b).color; maskPath(c, { shape: s, x: 0, y: .5, r: .43, rot: 0 }, 48, 1); c.fill(); }; new MutationObserver(draw).observe(b, { attributes: true }); requestAnimationFrame(draw); }
      $('shapes').append(b);
    }
    $('sides').onclick = e => { const b = e.target.closest('button'); if (b) tweak({ inside: !!b.dataset.inside }); };
    const useTool = t => { tool = t; select(null); };
    $('tools').onclick = e => { const b = e.target.closest('button'); if (b) useTool(b.dataset.tool); };
    $('peelall').onclick = () => peel(walk(H.now.items).on.map(m => m.id));
    const setCanvas = patch => H.set({ ...H.now, canvas: { ...H.now.canvas, ...patch } });
    $('format').onchange = e => {
      const c = H.now.canvas, A = aspectOf(c), format = e.target.value; // a first custom size starts from the shape on screen
      setCanvas(format === 'custom' && !c.w ? { format, w: Math.round(2400 * Math.min(1, A)), h: Math.round(2400 / Math.max(1, A)) } : { format });
    };
    for (const id of ['cw', 'ch']) {
      const i = $(id); [i.min, i.max] = SIDE;
      i.onkeydown = e => { if (e.key === 'Enter') i.blur(); };
      i.onchange = () => {
        const wide = id === 'cw', c = H.now.canvas, typed = Math.round(+i.value), other = wide ? c.h : c.w;
        if (!typed) return ui();
        const [a, b] = customSize(typed, other);
        if (a !== typed) note(`Each side can be ${SIDE[0]} to ${SIDE[1]} px.`);
        else if (b !== other) note(`One side can be at most ${LONGEST} times the other, so the ${wide ? 'height' : 'width'} is now ${b} px.`);
        setCanvas(wide ? { w: a, h: b } : { w: b, h: a });
      };
    }
    $('bg').oninput = e => H.preview({ ...H.now, canvas: { ...H.now.canvas, bg: e.target.value } }); $('bg').onchange = () => H.commit();
    $('name').onchange = e => H.set({ ...H.now, name: e.target.value.trim() || 'Untitled painting' });
    $('name').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
    $('undo').onclick = () => H.undo(); $('redo').onclick = () => { animateNew = true; H.redo(); };
    $('replay').onclick = () => replay ? stopReplay() : startReplay();
    $('done').onclick = () => select(null); $('straight').onclick = straighten;

    // ---------- files ----------
    const load = p => { sel = null; if (saveTimer) saveNow(); H.load(p); view.reset()(1); $('straight').hidden = true; };
    const fileName = ext => (H.now.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'painting') + ext;
    async function deliver(name, blob) { try { await giveFile(name, blob); note(`${name} is ready.`); } catch (e) { note(e?.message || 'The file was not saved.'); } }
    $('new').onclick = () => { load({ ...blank(), canvas: { ...H.now.canvas } }); note('New canvas. Your last painting is under Open.'); };
    $('save').onclick = () => deliver(fileName('.json'), new Blob([JSON.stringify(H.now)], { type: 'application/json' }));
    $('export').onclick = () => {
      const c = H.now.canvas, o = $('ownsize'), own = c.format === 'custom'; o.hidden = o.disabled = !own;
      if (own) { o.value = Math.max(c.w, c.h); o.textContent = `${o.value} px, your canvas size`; o.selected = true; } else if (o.selected) $('px').value = '2400';
      $('d-export').showModal();
    };
    $('doexport').onclick = async () => {
      const b = $('doexport'); b.disabled = true; b.textContent = 'Drawing…'; await new Promise(r => setTimeout(r, 40));
      try { const blob = await renderPicture(H.now, +$('px').value); $('d-export').close(); await deliver(fileName('.png'), blob); } catch (e) { note(e.message); }
      b.disabled = false; b.textContent = 'Export';
    };
    function fillShelf() {
      const items = shelf.list();
      $('shelf').replaceChildren(...items.map(it => {
        const a = document.createElement('article'), c = button('card', '', () => { try { const p = shelf.open(it.id); load(p); $('d-open').close(); } catch { note('This painting could not be opened.'); } });
        const im = new Image(), n = document.createElement('b'), when = document.createElement('small'); im.alt = ''; if (it.thumb.startsWith('data:image/')) im.src = it.thumb;
        n.textContent = it.name; when.textContent = new Date(it.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); c.append(im, n, when); a.append(c);
        if (it.id === H.now.id) { const o = document.createElement('small'); o.textContent = 'Open now'; a.append(o); }
        else { const r = button('rm', 'Delete', () => { if (r.dataset.sure) { shelf.remove(it.id); fillShelf(); } else { r.dataset.sure = 1; r.textContent = 'Delete for good?'; } }); a.append(r); }
        return a;
      }));
      if (!items.length) $('shelf').textContent = 'No paintings kept yet.';
    }
    $('open').onclick = () => { if (saveTimer) saveNow(); fillShelf(); $('d-open').showModal(); };
    $('file').onclick = () => $('filein').click();
    $('filein').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { const p = readProject(JSON.parse(await f.text())); load({ ...p, id: newId() }); saveSoon(); $('d-open').close(); note(`Opened ${p.name}.`); } // a new id, so it never replaces a kept painting
      catch { $('d-open').close(); note('That file is not a paint balloon project.'); }
    };
    $('help').onclick = () => $('d-help').showModal();
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

    // ---------- keyboard ----------
    addEventListener('keydown', e => {
      if (document.querySelector('dialog[open]')) return;
      const field = e.target.matches('input:not([type=range],[type=color])'), typing = field || e.target.matches('select');
      // On keyboards with another alphabet, shortcuts go by the place of the key
      const k = /^[^\x00-\x7f]$/.test(e.key) && e.code.startsWith('Key') ? e.code[3].toLowerCase() : e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !field) {
        if (k === 'z') { e.preventDefault(); e.shiftKey ? $('redo').click() : H.undo(); }
        else if (k === 'y') { e.preventDefault(); $('redo').click(); }
        else if (k === 's') { e.preventDefault(); $('save').click(); }
        return;
      }
      if (typing) return;
      const li = e.target.closest?.('#layers li');
      if (e.altKey && li && /^arrow(up|down)$/.test(k)) { e.preventDefault(); const i = H.now.items.findIndex(t => t.id === li.dataset.id); moveLayer(li.dataset.id, i + (k === 'arrowup' ? 1 : -1)); }
      else if (k === 'escape') { if (replay) stopReplay(); else if (drag && drag.kind !== 'move') { drag = null; repaint = true; } else select(null); }
      else if ((k === 'delete' || k === 'backspace') && sel) remove(sel);
      else if (k === 'm') mute(!quiet);
      else if ('123'.includes(k)) useTool(['throw', 'tape', 'stencil'][k - 1]);
    });
    addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
    $('gl').addEventListener('webglcontextlost', e => { e.preventDefault(); if (saveTimer) saveNow(); note('The graphics card was reset. Reloading your painting.'); setTimeout(() => location.reload(), 1200); });

    // ---------- start: the last painting, or a short example on the first visit ----------
    const kept = shelf.last(), g = [0, 1];
    if (kept) { H.load(kept); $('hint').classList.toggle('gone', kept.items.length > 0); }
    else {
      const e = (n, o) => ({ id: newId(), kind: 'balloon', n, hidden: false, g, ...o });
      H.load({ ...blank(), name: 'First painting', count: 3, items: [
        e(1, { x: -.23, y: .42, dir: -.25, slant: .55, power: .8, size: .75, visc: .3, skin: .35, colour: COLOURS.Blue, seed: 11 }),
        e(2, { x: .27, y: .5, dir: 2.7, slant: .3, power: .62, size: .55, visc: .35, skin: .7, colour: COLOURS.Yellow, seed: 5 }),
        e(3, { x: .03, y: .3, dir: .9, slant: .5, power: .9, size: .4, visc: .15, skin: .2, colour: COLOURS.Red, seed: 23 })] });
    }
    sync(); if (!kept && !calm) startReplay();
    new ResizeObserver(fit).observe(stage);
    window.studio = { get project() { return H.now; }, get baked() { return P.done.length; }, get moving() { return motions[0]?.kind; }, get busy() { return active.length > 0 || motions.length > 0 || !!replay || dirty; } }; // read-only, for tests
    requestAnimationFrame(tick);
  }
}
