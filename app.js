// APP. Connects the mouse, the panels and the painting.
// Flow: a gesture or a panel makes a new project state -> history stores it -> the main
// loop notices and asks the painter to bring the picture up to date.
'use strict';
{
  const $ = id => document.getElementById(id), KEYS = ['power', 'size', 'visc', 'skin'], BRUSH = { bsize: 'size', bvisc: 'visc' }; // sliders of the brush and what they set
  const COLOURS = { Red: '#d3202a', Orange: '#f2622a', Yellow: '#f3b515', Green: '#3c8c3a', Teal: '#0d7f77', Blue: '#1747b8', Pink: '#e9638f', Black: '#16151a', White: '#fbf8f1' };
  const ICON = {
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
    shut: '<svg viewBox="0 0 24 24"><path d="M3 9.5c2 3 5 4.800 9 4.800s7-1.800 9-4.800M5.500 13l-1.700 2.600M12 14.500V18M18.500 13l1.700 2.600"/></svg>',
    grip: '<svg viewBox="0 0 24 24"><path stroke-width="3" d="M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01"/></svg>',
    bin: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13M10.500 11v5M13.500 11v5"/></svg>' };
  let PAD = .3;                 // the overlay reaches this far beyond the canvas, for the flying balloon
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const stage = $('stage'), frame = $('frame'), over = $('over'), ink = over.getContext('2d');
  const R = makeRenderer($('gl'));

  if (!R) { frame.hidden = $('hint').hidden = true; $('fail').hidden = false; }
  else {
    const view = makeView(frame), show = makeShow(R, $('gl'), { calm, play: (name, at, ...args) => play(name, ...args), onHit: (t, at) => jolts.push({ t, at }) }), P = show.P;
    const next = { power: .6, size: .5, visc: .35, skin: .3, colour: COLOURS.Red, tapew: .06, shape: 'circle', inside: true, cut: 'strip', cutw: .06, bsize: .3, bvisc: .6 }; // settings for the next throw or mask
    let tool = 'throw', sel = null;       // sel = id of the selected layer or mask
    let drag = null, animateNew = false;
    let picking = false;                  // the next click takes a colour from the painting
    let hover = null, entering = [], jolts = [];   // aim under the resting mouse; tape or stencil motions that start with the next change; hits that shake the canvas
    let dirty = true, repaint = true, S = 600, shownShape = 0, levelling = null;

    // ---------- state ----------
    const H = makeHistory(blank(), final => { dirty = true; show.replay = null; if (final) { ui(); saveSoon(); } else values(); });
    const chosen = () => H.now.items.find(o => o.id === sel), layer = () => { const o = chosen(); return o?.colour ? o : undefined; }, mask = () => { const o = chosen(); return o && (isMask(o) || o.kind === 'cut') ? o : undefined; }; // tape, stencil or cut
    // Five decimals are finer than any pixel and keep project files readable
    const fine = pts => pts.map(p => p.map(q => Math.round(q * 1e4) / 1e4));
    const neat = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : k === 'g' ? v.map(q => Math.round(q * 1e5) / 1e5) : k === 'pts' ? fine(v) : k === 'strokes' ? v.map(fine) : v]));
    const change = (id, patch) => ({ ...H.now, items: H.now.items.map(o => o.id === id ? { ...o, ...neat(patch) } : o) });
    const append = o => { const n = H.now.count + 1; H.set({ ...H.now, count: n, items: [...H.now.items, { id: newId(), n, hidden: false, ...neat(o) }] }); };
    // Change the selected thing, or the settings for the next one.
    function tweak(patch, live) {
      if (chosen()) { const s = change(sel, patch); live ? H.preview(s) : H.set(s); } else { Object.assign(next, patch); ui(); }
    }
    function thumbnail() {
      const c = document.createElement('canvas'), k = 320 / Math.max(R.width, R.height); c.width = R.width * k; c.height = R.height * k;
      c.getContext('2d').drawImage($('gl'), 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .8);
    }
    let saveTimer = 0;
    function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
    function saveNow() {
      clearTimeout(saveTimer); saveTimer = 0;
      if (!H.now.items.length && !H.now.colours.some(Boolean) && !shelf.has(H.now.id)) return; // nothing worth keeping yet
      if (show.active.length || show.replay) saveSoon();                 // save again later for a finished thumbnail
      if (!shelf.save(H.now, thumbnail()) && !saveNow.told) { saveNow.told = true; note('This browser cannot keep your paintings. Use “Save painting” so you do not lose this one.'); }
    }
    let noteTimer = 0;
    function note(text) { $('note').textContent = text; $('note').classList.add('on'); clearTimeout(noteTimer); noteTimer = setTimeout(() => $('note').classList.remove('on'), 4500); }

    // ---------- picture ----------
    function fit() { // size on screen
      const b = stage.getBoundingClientRect(), A = aspectOf(H.now.canvas), room = Phone.small ? 10 : 34;
      S = Math.max(80, Math.min(b.height - room * 2, (b.width - room * 2) / A));
      const L = S * view.near; PAD = Phone.small ? clamp(130 / L, .05, .9) : .3; // L = canvas height with zoom
      const k = Math.min(Math.min(2, devicePixelRatio || 1), Math.max(1000, (Phone.small ? 2400 : 4000) / Math.max(A, 1)) / (L * (1 + PAD * 2)));
      Object.assign(frame.style, { width: L * A + 'px', height: L + 'px', left: (b.width - L * A) / 2 + 'px', top: (b.height - L) / 2 + 'px' }); frame.style.setProperty('--edge', 18 * view.near + 'px');
      over.width = L * (A + PAD * 2) * k; over.height = L * (1 + PAD * 2) * k;
      Object.assign(over.style, { left: -PAD * L + 'px', top: -PAD * L + 'px', width: L * (A + PAD * 2) + 'px', height: L * (1 + PAD * 2) + 'px' });
      view.size(S * A, S, b.width, b.height, Phone.small ? 6 : 16); repaint = true;
    }
    function setFormat() { // working resolution, about three megapixels, or one on a phone; saved pictures are always drawn at full size
      const A = aspectOf(H.now.canvas), h = Math.round(Math.min(1500, 2100 / Math.max(A, 1)) * (Phone.small ? .6 : 1));
      show.reset(); R.resize(Math.round(h * A), h); shownShape = A; fit();
    }
    function startReplay() {
      const story = walk(H.now.items); if (!story.entries.length) return;
      select(null); show.start(story, H.now.canvas.bg, 0); repaint = true; ui();
    }
    function stopReplay() { if (show.replay) { show.replay = null; dirty = true; ui(); } } // jump to the finished painting

    const seconds = () => performance.now() / 1000;
    function sync() { // bring the picture in line with the project
      if (aspectOf(H.now.canvas) !== shownShape) setFormat();
      const list = walk(H.now.items).entries, n = P.done.length + show.active.length;
      const fresh = animateNew && list.length === n + 1 && P.startsWith(list) && show.active.every((a, i) => a.e.t === list[P.done.length + i].t);
      if (wet) { P.sync(list.slice(0, -1), [H.now.canvas.bg], true); show.wet(list.at(-1), wet.when, wet.t0, false); wet = null; } // a stroke that was just finished goes on dripping
      else if (fresh) show.active.push({ e: list[n], at: seconds() });
      else { show.clear(); P.sync(list, [H.now.canvas.bg], !!sel); }
      frame.style.setProperty('--side', H.now.canvas.bg);
      show.motions = entering; entering = [];
      animateNew = false; dirty = false; repaint = true;
    }
    function tick() {
      const now = seconds();
      if (drag?.moved) pinch();
      if (dirty) { show.replay = null; sync(); if (drag?.kind === 'brush') drag.fresh = true; }
      if (show.replay) { if (show.next(now)) ui(); repaint = true; }
      if (levelling) { const u = clamp((now - levelling.at) / .3); levelling.go(1 - (1 - u) ** 3); repaint = true; if (u === 1) { levelling = null; $('straight').hidden = true; } }
      if (show.tidy(now)) repaint = true;
      if (drag?.fresh) { // the layer with the stroke so far, over the finished layers below it
        drag.fresh = false; const { entries, on } = walk(H.now.items), { base, joins } = drag;
        P.sync(joins ? entries.slice(0, -1) : entries, [H.now.canvas.bg], true);
        show.wet({ t: { ...base, strokes: [...base.strokes, drag.pts] }, m: on }, [...drag.when, drag.times], drag.t0, true); repaint = true;
      }
      const picture = show.active.some(a => !a.held || !(a.time > P.length(a.e))) || repaint; // a held brush whose drips have run needs no new picture
      if (picture) { show.paint(now, show.replay ? show.replay.on : walk(H.now.items).on, view.light, view.eye, !!sel); repaint = false; }
      if (picture || drag || show.motions.length || hover && now - hover.at < 2) overlay(now);
      if (jolts.length) { // small, and gone in a third of a second
        jolts = jolts.filter(j => now - j.at < .35); let x = 0, y = 0;
        for (const { t, at } of jolts) { const u = now - at, a = .022 * t.power * lerp(.5, 1, t.size) * Math.exp(-9 * u) * Math.sin(30 * u); x += (.5 - t.y) * a * 2; y += t.x * a * 2; }
        view.shake(x, y);
      }
      requestAnimationFrame(tick);
    }

    // ---------- overlay: masks, aiming, flying balloon ----------
    function overlay(now) {
      const A = aspectOf(H.now.canvas), k = over.height / (1 + PAD * 2);
      ink.setTransform(1, 0, 0, 1, 0, 0); ink.clearRect(0, 0, over.width, over.height); ink.translate(PAD * k, PAD * k);
      ink.save(); ink.beginPath(); ink.rect(0, 0, A * k, k); ink.clip();
      const m = mask(); // masks on the canvas are part of the picture; only drafts, peeled ones and outlines are drawn here
      if (m) sticker(m, k, A, isMask(m) && !show.onNow.some(o => o.id === m.id));
      if (drag?.draft) sticker(drag.draft, k, A, true);
      ink.restore();
      ink.save(); ink.scale(k, k); show.effects(ink, now, view.eye, facing());
      if (hover && !drag && !sel && !show.replay && tool === 'throw' && !show.active.some(a => a.time < .8)) { // what a click here would do
        ink.globalAlpha = .6 * (1 - clamp((now - hover.at - 1.3) / .4)); if (ink.globalAlpha > .01) Effects.target(ink, { ...next, ...facing() }, hover.x + A / 2, hover.y, A, thick());
      }
      if (hover && !drag && !sel && !show.replay && tool === 'brush') for (const [c, w] of [['#fff', .004], ['#1d1a17', .002]]) { ink.strokeStyle = c; ink.lineWidth = w / view.near; ink.beginPath(); ink.arc(hover.x + A / 2, hover.y, brushRadius(next.bsize), 0, 7); ink.stroke(); }
      ink.restore();
      const t = layer();
      if (t) { // ring around the balloon being edited
        ink.lineWidth = k * .004; ink.setLineDash([k * .012, k * .01]); ink.strokeStyle = '#fff'; ring(t, k, A, 0); ink.strokeStyle = '#1d1a17'; ring(t, k, A, k * .011); ink.setLineDash([]); ink.lineDashOffset = 0;
      }
      if (drag?.kind === 'throw') aim(k, A);
      magnify(A);
    }
    function ring(t, k, A, shift) {
      ink.lineDashOffset = shift; ink.beginPath();
      if (t.strokes) { // a box around the handwriting
        let [l, u, r, d] = [9, 9, -9, -9]; for (const s of t.strokes) for (const [x, y] of s) { l = Math.min(l, x); r = Math.max(r, x); u = Math.min(u, y); d = Math.max(d, y); }
        const m = brushRadius(t.size) + .015; ink.rect((l + t.x + A / 2 - m) * k, (u + t.y - m) * k, (r - l + 2 * m) * k, (d - u + 2 * m) * k);
      } else ink.arc((t.x + A / 2) * k, t.y * k, k * lerp(.05, .11, t.size), 0, 7);
      ink.stroke();
    }
    function sticker(m, k, A, filled) {
      if (m.kind === 'cut') { // a dashed line, like on paper to be cut
        maskPath(ink, m, k, A); if (!m.id) { ink.fillStyle = '#0003'; ink.fill(); }
        for (const [col, w] of [['#fff', .007], ['#1d1a17', .0035]]) { ink.lineWidth = k * w / view.near; ink.strokeStyle = col; ink.setLineDash(col === '#fff' ? [] : [k * .014 / view.near, k * .009 / view.near]); ink.stroke(); }
        ink.setLineDash([]); return;
      }
      if (filled) { ink.globalAlpha = m.id ? .35 : .92; ink.fillStyle = MATERIAL[m.kind]; coverMask(ink, m, k, A); ink.globalAlpha = 1; }
      maskPath(ink, m, k, A); ink.lineWidth = m.id === sel ? k * .006 : k * .002; ink.strokeStyle = m.id === sel ? '#1d1a17' : '#0004'; ink.stroke();
    }
    const thick = () => (Phone.small ? clamp(430 / S, 1, 1.8) : 1) / view.near; // thickness of lines and signs, larger on a small canvas
    const facing = () => view.impact([0, 0, -1]); // how a balloon flying straight into the screen meets the canvas
    // THE THROW. Everything about how a pull becomes a flight is here. The pull is read in the
    // plane of the screen, so turning the canvas never turns the throw. The balloon flies into
    // the screen and leans opposite to the pull: the longer the pull, the flatter it comes in,
    // up to flat along the screen.
    // A click flies straight in. The canvas tilt then decides the angle of impact. Strength has
    // nothing to do with the pull; it is set by its slider.
    const FLATTEST = Math.PI / 2, pullOf = d => clamp((Math.hypot(d.px, d.py) - .02) / .45); // 0 = click, 1 = longest useful pull
    function throwOf(d) {
      const l = Math.hypot(d.px, d.py), a = pullOf(d) * FLATTEST;
      return { power: next.power, ...(l < .02 ? facing() : view.impact([-d.px / l * Math.sin(a), -d.py / l * Math.sin(a), -Math.cos(a)])) };
    }
    function aim(k, A) {
      const p = throwOf(drag), x = drag.x0 + A / 2, y = drag.y0, l = Math.hypot(drag.px, drag.py), u = pullOf(drag), pulled = l >= .02, r = radiusOf(next.size), f = thick();
      const hx = drag.x + A / 2, hy = drag.y;
      ink.save(); ink.scale(k, k); Effects.target(ink, { ...next, ...p }, x, y, A, f);
      const back = Math.atan2(hy - y, hx - x);
      if (pulled) { // the sling: two rubber bands, thinner the further they are pulled
        const nx = -Math.sin(back), ny = Math.cos(back), w = lerp(.011, .005, u) * f; ink.lineCap = 'round';
        for (const side of [-1, 1]) for (const [col, lw] of [['#fff', w + .005 * f], ['#8a3b22', w]]) { ink.strokeStyle = col; ink.lineWidth = lw; ink.beginPath(); ink.moveTo(x + nx * side * .035, y + ny * side * .035); ink.lineTo(hx + nx * side * r * .85, hy + ny * side * r * .85); ink.stroke(); }
      }
      if (pulled || !drag.touch) Effects.ball(ink, hx, hy, r, next.colour, facing(), pulled ? back : -1.2, pulled ? .35 * u : 0);
      if (pulled && drag.touch) { // the finger hides the balloon, so the angle is shown at the landing point, away from the hand
        const far = .13 * f + .05, spots = [Math.PI, Math.PI / 2, -Math.PI / 2, 2.4, -2.4].map(a => [x + Math.cos(back + a) * far, y + Math.sin(back + a) * far]);
        const [ax, ay] = spots.find(([p, q]) => p > .07 * f && p < A - .07 * f && q > .07 * f && q < 1 - .05 * f) ?? spots[0]; Effects.angle(ink, ax, ay, p.slant, f);
      } else if (pulled) Effects.angle(ink, hx + (hx < A / 2 ? -1 : 1) * (r * 1.3 + .075 * f), hy, p.slant, f); // beside the balloon, on the outer side
      ink.restore();
    }

    // ---------- sound ----------
    // Browsers allow sound only after the first click or key press, so it is set up then.
    let sound = null, quiet = false; try { quiet = localStorage.getItem('paint-balloon:quiet') === '1'; } catch { }
    function play(name, ...args) { if (sound && !quiet && sound.ctx.state === 'running') sound[name](...args); }
    function wake() { if (quiet) return; try { sound ??= makeSound(new AudioContext()); sound.on = true; if (sound.ctx.state === 'suspended') sound.ctx.resume(); } catch { } } // no sound device: go on in silence
    function mute(v) { quiet = v; try { localStorage.setItem('paint-balloon:quiet', v ? '1' : '0'); } catch { } if (v) { if (sound) sound.on = false; } else wake(); $('sound').textContent = v ? 'Sound: off' : 'Sound: on'; }
    addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true);
    $('sound').onclick = () => mute(!quiet); mute(quiet);

    // ---------- fingers ----------
    // One finger does what the left mouse button does. A second finger takes that back, and
    // both together zoom and move. With Turn on, one finger turns the canvas and two can spin it.
    const fingers = new Map(); let turning = false, even = false; // even: tape and stencils as wide as high, like Shift
    const setTurning = v => { if (turning && !v) $('note').classList.remove('on'); turning = v; press($('turn'), v); if (v) { setPicking(false); $('hint').classList.add('gone'); note('Drag on the canvas to turn it. Tap “Turn” again to go on painting.'); } };
    $('turn').onclick = () => setTurning(!turning);
    $('even').onclick = () => { even = !even; press($('even'), even); };
    const both = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, wide: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x) }; };
    function pinch() { // once a frame
      const n = both(), l = drag.last, c = centre(); drag.moved = false; drag.last = n;
      view.pan(n.x - l.x, n.y - l.y); if (turning) { view.spin(Math.atan2(Math.sin(n.a - l.a), Math.cos(n.a - l.a))); $('straight').hidden = !view.turned; }
      zoom(view.near * n.wide / l.wide, n.x - c[0], n.y - c[1]);
    }
    function takeBack() { if (drag?.kind === 'move') H.cancel(); else if (drag?.kind === 'brush') dirty = true; drag = null; repaint = true; }
    const mine = e => { e.preventDefault(); e.stopImmediatePropagation(); }; // the mouse part below does not see it
    const onStage = (name, act) => stage.addEventListener(name, e => { if (e.pointerType === 'touch') act(e); }, true);
    onStage('pointerdown', e => {
      if (e.target.closest('button,#banner')) return;
      const writing = drag?.kind === 'brush' && (drag.pts.length > 6 || seconds() - drag.at > .25); // a resting palm does not spoil a stroke
      if (fingers.size > 1 || writing) return mine(e);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) { takeBack(); $('loupe').hidden = true; levelling = null; drag = { kind: 'pinch', last: both() }; }
      else if (picking) { drag = { kind: 'pick' }; loupe(e); }
      else if (turning) { levelling = null; drag = { kind: 'turn', button: 0, sx: e.clientX, sy: e.clientY }; }
      else return; // the chosen tool
      stage.setPointerCapture(e.pointerId); mine(e);
    });
    onStage('pointermove', e => {
      const f = fingers.get(e.pointerId); if (!f || !drag) return mine(e);
      f.x = e.clientX; f.y = e.clientY;
      if (drag.kind === 'pinch') drag.moved = true; else if (drag.kind === 'pick') loupe(e); else if (drag.kind !== 'rest') return;
      mine(e);
    });
    const lifted = e => {
      if (!fingers.delete(e.pointerId) || !drag) return mine(e);
      if (drag.kind === 'pinch' || drag.kind === 'rest') drag = fingers.size ? { kind: 'rest' } : null; // the finger that is left does not paint
      else if (drag.kind === 'pick') { drag = null; $('loupe').hidden = true; const c = e.type === 'pointerup' && colourUnder(e); if (c) { setPicking(false); tweak({ colour: c }); } }
      else return;
      hover = null; repaint = true; mine(e);
    };
    onStage('pointerup', lifted); onStage('pointercancel', lifted);
    // A finger has less room than a mouse. The longest pull is short enough for a thumb, and shorter
    // still when the edge of the screen is near, so every angle can be reached from every place.
    function reachable(d, e) {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy, l = Math.hypot(dx, dy), STILL = 10; if (l < STILL) { d.px = d.py = 0; return; } // a tap is never quite still
      const ux = dx / l, uy = dy / l, room = Math.min(ux > 0 ? (innerWidth - 14 - d.sx) / ux : ux < 0 ? (14 - d.sx) / ux : 1e4, uy > 0 ? (innerHeight - 14 - d.sy) / uy : uy < 0 ? (14 - d.sy) / uy : 1e4);
      const full = Math.max(24, Math.min(.47 * S, 130, room)), pull = .02 + .45 * clamp((l - STILL) / (full - STILL)); d.px = ux * pull; d.py = uy * pull;
    }
    // The finger covers the spot it works on, so a lens above it shows that spot enlarged.
    const lens = $('lens'), glass = lens.getContext('2d'), LENS = 104; lens.width = lens.height = LENS * 2;
    function magnify(A) {
      const f = drag?.touch && (drag.kind === 'throw' ? pullOf(drag) === 0 : ['tape', 'stencil', 'cut'].includes(drag.kind)) && [...fingers.values()][0]; lens.hidden = !f; if (!f) return;
      const b = stage.getBoundingClientRect(), n = 2 * LENS, r = LENS / 2 / (S * view.near * 1.7), at = drag.kind === 'throw' ? [drag.x0, drag.y0] : [drag.x, drag.y]; // r = half its view, in canvas units
      glass.fillStyle = '#cbc5bc'; glass.fillRect(0, 0, n, n);
      for (const [pic, k, edge] of [[$('gl'), $('gl').height, 0], [over, over.height / (1 + PAD * 2), PAD]]) glass.drawImage(pic, (at[0] + A / 2 + edge - r) * k, (at[1] + edge - r) * k, 2 * r * k, 2 * r * k, 0, 0, n, n);
      const x = f.x - b.left, y = f.y - b.top, up = y > LENS + 50; // above the finger, or beside it near the top
      lens.style.left = clamp(up ? x - LENS / 2 : x + (x > b.width / 2 ? -LENS - 46 : 46), 4, b.width - LENS - 4) + 'px'; lens.style.top = Math.max(4, up ? y - LENS - 46 : y - LENS / 2) + 'px';
    }

    // ---------- mouse ----------
    const centre = () => { const b = stage.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
    const at = e => { const c = centre(); return view.pick(e.clientX - c[0], e.clientY - c[1]); };
    let lastRight = 0;
    stage.addEventListener('contextmenu', e => e.preventDefault());
    stage.addEventListener('pointerdown', e => {
      if (e.target.closest('button,#banner') || drag) return;
      if (e.button === 1 || e.button === 0 && space) { e.preventDefault(); drag = { kind: 'pan', button: e.button, sx: e.clientX, sy: e.clientY }; stage.setPointerCapture(e.pointerId); return; }
      if (document.activeElement !== document.body) document.activeElement.blur();
      if (picking && e.button === 0) { const c = colourUnder(e); if (c) { setPicking(false); tweak({ colour: c }); } return; }
      if (e.button === 2) {
        const t = e.timeStamp / 1000; levelling = null; // when the button went down, even if the page is busy
        if (t - lastRight < .45) { lastRight = 0; straighten(); return; }
        lastRight = t; drag = { kind: 'turn', button: 2, sx: e.clientX, sy: e.clientY };
      } else if (e.button === 0) {
        const [x, y] = at(e), A = aspectOf(H.now.canvas);
        if (Math.abs(x) > A / 2 || y < 0 || y > 1) return;
        stopReplay(); $('hint').classList.add('gone');
        if (sel) drag = { kind: 'move', x, y };
        else drag = { kind: tool, x0: x, y0: y, x, y, pts: [[x, y]], sx: e.clientX, sy: e.clientY, px: 0, py: 0, at: seconds() };
        drag.button = 0; drag.touch = e.pointerType === 'touch'; if (drag.kind === 'brush') dip(drag);
      } else return;
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', e => {
      if (!drag) { hover = null; if (picking) loupe(e); else if ((tool === 'throw' || tool === 'brush') && !sel && !e.target.closest('button,#banner')) { const [x, y] = at(e); if (Math.abs(x) <= aspectOf(H.now.canvas) / 2 && y >= 0 && y <= 1) hover = { x, y, at: seconds() }; } if (!hover) repaint = true; return; }
      if (drag.kind === 'pan') { view.pan(e.clientX - drag.sx, e.clientY - drag.sy); drag.sx = e.clientX; drag.sy = e.clientY; return; }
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
        else if (m && m.shape !== 'full') tweak('x1' in m ? { x1: m.x1 + dx, y1: m.y1 + dy, x2: m.x2 + dx, y2: m.y2 + dy } : { x: m.x + dx, y: m.y + dy }, true);
        return;
      }
      if (drag.kind === 'brush') { // every position of the mouse, also those between two frames
        for (const q of e.getCoalescedEvents?.() ?? [e]) { const p = drag.spot(at(q)), l = drag.pts.at(-1), d = Math.hypot(p[0] - l[0], p[1] - l[1]); if (d > .0025 && drag.pts.length < 3000) { drag.pts.push(p); drag.times.push(seconds() - drag.t0); drag.fresh = true; play('wipe', d); } }
        return;
      }
      const moved = Math.hypot(x - drag.x, y - drag.y); if (drag.kind === 'tape') play('unroll', moved);
      drag.x = x; drag.y = y; drag.px = (e.clientX - drag.sx) / S; drag.py = (e.clientY - drag.sy) / S; // pull in screen space
      if (drag.touch && drag.kind === 'throw') reachable(drag, e);
      if (drag.kind === 'throw' && Math.hypot(drag.px, drag.py) >= .02) play('stretch', pullOf(drag), moved);
      if (shapeFor(drag.kind) === 'outline') { const q = drag.pts.at(-1); if (Math.hypot(x - q[0], y - q[1]) > .008 / view.near && drag.pts.length < 600) drag.pts.push([x, y]); }
      drag.even = e.shiftKey || even; // as wide as high
      if (drag.kind !== 'throw') drag.draft = draft(drag);
    });
    stage.addEventListener('pointerup', e => {
      if (!drag || e.button !== drag.button) return;
      const d = drag; drag = null; hover = null; repaint = true;
      if (d.kind === 'move') H.commit();
      else if (d.kind === 'throw') toss(d);
      else if (d.kind === 'brush') write(d);
      else if (d.kind === 'cut') { const m = draft(d); if (m) makeCut(m); }
      else if (d.kind !== 'turn' && d.kind !== 'pan') { const m = draft(d); if (m) place(m); }
    });
    // Zoom: the wheel looks closer at the point under the mouse. Only the view changes, never the painting.
    let space = false;
    function zoom(z, sx, sy) { view.zoomTo(z, sx, sy); $('zoomed').textContent = Math.round(view.near * 100) + '%'; $('zoomout').disabled = view.near <= 1; $('zoomin').disabled = view.near >= 6; hover = null; fit(); }
    stage.addEventListener('wheel', e => {
      e.preventDefault(); if (drag) return;
      const c = centre(), step = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1); // some browsers count in lines or pages
      zoom(view.near * Math.exp(-clamp(step, -300, 300) * (e.ctrlKey ? .01 : .0018)), e.clientX - c[0], e.clientY - c[1]); // ctrlKey: pinch on a touchpad
    }, { passive: false });
    $('zoomin').onclick = () => zoom(view.near * 1.4); $('zoomout').onclick = () => zoom(view.near / 1.4); $('zoomed').onclick = () => zoom(1);
    const hold = v => { space = v; stage.classList.toggle('grab', v); };
    addEventListener('keyup', e => { if (e.key === ' ') hold(false); }); addEventListener('blur', () => hold(false));
    stage.addEventListener('pointerleave', () => { $('loupe').hidden = true; if (hover) { hover = null; repaint = true; } });
    stage.addEventListener('pointercancel', () => { H.commit(); if (drag?.kind === 'brush') dirty = true; drag = null; repaint = true; });

    function toss(d) {
      animateNew = true;
      append({ kind: 'balloon', x: d.x0, y: d.y0, ...throwOf(d), size: next.size, visc: next.visc, skin: next.skin, colour: next.colour,
        g: view.gravity, seed: Math.random() * 2 ** 31 | 0 });
    }
    // Strokes made shortly after each other, such as a signature, become one layer.
    const brushOf = () => ({ kind: 'brush', colour: next.colour, size: next.bsize, visc: next.bvisc, g: view.gravity, seed: 7 }), TOGETHER = 3; // seconds
    let written = { id: null, at: 0, t0: 0, when: [] }, wet = null; // the last brush layer; the stroke to go on dripping
    function dip(d) { // start a stroke: a new layer, or one more stroke of the last one
      const b = neat(brushOf()), o = H.now.items.at(-1);
      d.joins = !!o && o.id === written.id && d.at - written.at < TOGETHER && !o.hidden && ['colour', 'size', 'visc'].every(k => o[k] === b[k]) && b.g.every((v, i) => Math.abs(v - o.g[i]) < .001);
      d.base = d.joins ? o : { ...b, x: 0, y: 0, strokes: [], seed: Math.random() * 2 ** 31 | 0 };
      d.t0 = d.joins ? written.t0 : d.at; d.when = d.joins ? written.when.slice(0, o.strokes.length) : [];
      d.spot = p => [p[0] - d.base.x, p[1] - d.base.y].map(v => Math.round(v * 1e4) / 1e4); // as it will be saved
      d.pts = [d.spot([d.x0, d.y0])]; d.times = [d.at - d.t0]; d.fresh = true;
    }
    function write(d) {
      const strokes = [...d.base.strokes, d.pts], when = [...d.when, d.times]; wet = { t0: d.t0, when };
      if (d.joins) H.set(change(d.base.id, { strokes })); else append({ ...d.base, strokes });
      written = { id: H.now.items.at(-1).id, at: seconds(), t0: d.t0, when };
    }
    const shapeFor = kind => kind === 'stencil' ? next.shape : kind === 'cut' ? next.cut : null;
    function place(m) { append(m); play('stick', show.panOf(m)); if (!calm) entering = [{ kind: 'drop', m: H.now.items.at(-1), at: seconds(), dur: .18, height: .05 }]; }
    function makeCut(m) {
      const on = walk(H.now.items).on; if (!on.length) { note('There is nothing to cut yet. Stick some tape or a stencil on the canvas first.'); return; }
      const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), A = aspectOf(H.now.canvas), h = 240; c.width = h * A; c.height = h; // does it touch any tape or stencil?
      for (const q of on) coverMask(g, q, h, A); g.globalCompositeOperation = 'destination-in'; coverMask(g, m, h, A);
      if (!g.getImageData(0, 0, c.width, h).data.some((v, i) => i % 4 === 3 && v > 60)) { note('There is no tape or stencil under this cut.'); return; }
      show.snip(m, on, entering, seconds()); append(m);
    }
    function draft(d) { // the tape, stencil or cut being drawn
      if (Math.hypot(d.px, d.py) * S < 4) return null; // a click or a shaking hand, in screen pixels at any zoom
      if (d.kind === 'tape') return { kind: 'tape', x1: d.x0, y1: d.y0, x2: d.x, y2: d.y, w: next.tapew };
      if (d.kind === 'cut' && next.cut === 'strip') return { kind: 'cut', shape: 'strip', x1: d.x0, y1: d.y0, x2: d.x, y2: d.y, w: next.cutw };
      const shape = shapeFor(d.kind), base = d.kind === 'cut' ? { kind: 'cut', shape } : { kind: 'stencil', shape, inside: next.inside };
      if (shape !== 'outline') { // from one corner of the shape's box to the opposite one
        let w = Math.abs(d.x - d.x0), h = Math.abs(d.y - d.y0);
        if (d.even) w = h = Math.max(w, h);
        w = Math.max(w, .001); h = Math.max(h, .001); const r = Math.max(w, h) / 2;
        return { ...base, x: d.x0 + (d.x < d.x0 ? -w : w) / 2, y: d.y0 + (d.y < d.y0 ? -h : h) / 2, r, sx: Math.max(.01, w / 2 / r), sy: Math.max(.01, h / 2 / r), rot: 0 };
      }
      if (d.pts.length < 8) return null;
      const xs = d.pts.map(q => q[0]), ys = d.pts.map(q => q[1]), mid = v => (Math.min(...v) + Math.max(...v)) / 2, x = mid(xs), y = mid(ys);
      const r = Math.max(.001, ...d.pts.map(q => Math.hypot(q[0] - x, q[1] - y)));
      return { ...base, x, y, r, rot: 0, pts: d.pts.map(q => [(q[0] - x) / r, (q[1] - y) / r]) };
    }
    function straighten() { levelling = { at: seconds(), go: view.reset() }; }

    // ---------- panels ----------
    function select(id) { setPicking(false); H.commit(); if (id) stopReplay(); sel = id; repaint = true; ui(); }
    function remove(id) { if (sel === id) sel = null; H.set({ ...H.now, items: without(H.now.items, id) }); }
    function peel(ids) { if (ids.includes(sel)) sel = null; stopReplay(); show.lift(walk(H.now.items).on.filter(m => ids.includes(m.id)), entering, seconds()); H.set({ ...H.now, items: [...H.now.items, { id: newId(), kind: 'peel', of: ids }] }); }
    function putBack(ids) { H.set({ ...H.now, items: ids.reduce(unpeel, H.now.items) }); }
    function moveLayer(id, to) { // `to` = place in the bottom-to-top list, counted without the moved layer
      const t = H.now.items.find(q => q.id === id), rest = H.now.items.filter(q => q.id !== id), i = clamp(to, 0, rest.length);
      if (H.now.items[i] !== t) H.set({ ...H.now, items: [...rest.slice(0, i), t, ...rest.slice(i)] });
    }
    const button = (cls, label, act, html) => { const b = document.createElement('button'); b.className = cls; b.type = 'button'; if (html) { b.innerHTML = html; b.setAttribute('aria-label', label); b.title = label; } else b.textContent = label; b.onclick = act; return b; };
    const nameOf = o => o.kind === 'peel' ? `Peeled off ${o.of.map(id => nameOf(H.now.items.find(q => q.id === id))).join(', ')}` : o.kind === 'tape' ? `Tape ${o.n}` : o.kind === 'cut' ? `Cut ${o.n}` : o.shape === 'full' ? `Full stencil ${o.n}` : o.kind === 'stencil' ? `${o.shape[0].toUpperCase() + o.shape.slice(1)} ${o.n}` : o.kind === 'brush' ? `Brush ${o.n}` : `Balloon ${o.n}`;
    const press = (el, on) => el.setAttribute('aria-pressed', !!on);
    const slider = (id, v, text = v) => { const i = $(id); if (+i.value !== v) i.value = v; i.parentElement.querySelector('output').textContent = text; };

    const SIGN = [Array.from({ length: 60 }, (_, i) => { const u = i / 59, a = u * 21; return [-.55 + 1.05 * u + .07 * Math.sin(a), .5 - .16 * Math.cos(a) * (1 - .55 * u)]; })]; // a scribble for the preview
    // A small test throw or scribble next to the sliders, always showing what the current settings do
    const PV = makeRenderer($('pv')), pv = PV && (PV.resize(360, 240), makePainter(PV, makeStore(PV))); let tried = '';
    function preview(t) {
      if (!pv) return;
      const q = t.strokes ? { x: 0, y: 0, g: [0, 1], seed: 7, size: t.size, visc: t.visc, r: brushRadius(t.size) * 2, colour: t.colour, strokes: SIGN } : { x: 0, y: .42, dir: 0, slant: 0, g: [0, 1], seed: 7, power: t.power, size: t.size, visc: t.visc, skin: t.skin, colour: t.colour }, key = JSON.stringify(q) + H.now.canvas.bg;
      if (key === tried) return; tried = key;
      pv.sync([{ t: q, m: [] }], [H.now.canvas.bg]); PV.present(LIGHT, EYE, pv.surface);
    }

    function values() { // everything that shows the settings of the selection, or of the next throw
      const m = mask(), t = layer() || next, cutting = m ? m.kind === 'cut' : tool === 'cut', shape = m ? m.shape : cutting ? next.cut : next.shape;
      const signing = layer() ? !!layer().strokes : tool === 'brush', b = layer()?.strokes ? { size: t.size, visc: t.visc } : { size: next.bsize, visc: next.bvisc };
      if (!t.strokes) for (const k of KEYS) slider(k, Math.round(t[k] * 100));
      for (const [id, k] of Object.entries(BRUSH)) slider(id, Math.round(b[k] * 100));
      $('colours').querySelectorAll('button').forEach(b => press(b, b.dataset.c === t.colour)); $('slots').querySelectorAll('.slot').forEach(b => press(b, b.dataset.c === t.colour)); $('custom').value = t.colour;
      preview(signing ? { ...b, colour: t.colour, strokes: SIGN } : t);
      slider('tapew', Math.round((m?.kind === 'tape' ? m.w : next.tapew) * 100));
      slider('cutw', Math.round((m?.shape === 'strip' ? m.w : next.cutw) * 100));
      if (m && 'r' in m) { slider('sr', Math.round(m.r * 100)); const a = Math.round(Math.atan2(Math.sin(m.rot), Math.cos(m.rot)) * 180 / Math.PI); slider('srot', a, a + '°'); }
      $('shapes').querySelectorAll('button').forEach(b => press(b, b.dataset.s === shape));
      $('sides').querySelectorAll('button').forEach(b => press(b, !!b.dataset.inside === !!(m || next).inside));
      const dot = layer() && $('layers').querySelector('.sel .blob'); if (dot) dot.style.background = t.colour;
    }
    function ui() {
      const s = H.now; if (sel && !chosen()) sel = null;
      const t = layer(), m = mask(), signing = t ? !!t.strokes : !m && tool === 'brush', kind = t || signing ? 'throw' : m ? m.kind : tool, cutting = kind === 'cut', pane = cutting ? 'stencil' : kind, shape = m ? m.shape : cutting ? next.cut : next.shape; // cuts share the stencil panel, the brush shares the one for throws
      document.documentElement.toggleAttribute('data-chosen', !!sel);
      if (document.activeElement !== $('name')) $('name').value = s.name;
      $('undo').disabled = !H.canUndo; $('redo').disabled = !H.canRedo; $('replay').disabled = !s.items.some(q => q.colour && !q.hidden);
      $('replay').textContent = show.replay ? 'Stop' : 'Replay';
      $('format').value = s.canvas.format; $('custombox').hidden = s.canvas.format !== 'custom'; $('cw').value = s.canvas.w ?? ''; $('ch').value = s.canvas.h ?? ''; $('bg').value = s.canvas.bg;
      document.documentElement.dataset.pane = pane; for (const k of ['throw', 'tape', 'stencil']) $('p-' + k).hidden = pane !== k;
      document.querySelectorAll('#tools button').forEach(b => press(b, !sel && b.dataset.tool === tool));
      $('again').hidden = !t || signing; $('s-throw').hidden = signing; $('s-brush').hidden = !signing; $('brushtip').hidden = !!t; $('stencilsliders').hidden = !(m && 'r' in m) || shape === 'full'; $('cutslider').hidden = !(cutting && shape === 'strip'); $('sides').hidden = cutting || shape === 'full'; $('full').hidden = cutting || !!m; $('even').hidden = !!m || shape === 'outline' || shape === 'strip'; $('stenciltip').hidden = !!m && shape !== 'full';
      const how = shape === 'strip' ? 'Drag across' : shape === 'outline' ? 'Draw a closed outline on' : 'Drag from one corner to the opposite one on';
      $('stenciltip').textContent = shape === 'full' ? 'This stencil covers the whole canvas. Use Cut to make holes in it.' : cutting ? `${how} tape or a stencil to cut a hole. Paint thrown later gets through it.`
        : shape === 'outline' ? 'Draw a closed outline on the canvas.' : 'Drag from one corner to the opposite one. ' + Phone.say('Hold Shift to make', '“Equal sides” makes') + ' it as wide as it is high.';
      $('shapes').querySelectorAll('button').forEach(b => { b.hidden = b.dataset.s === 'strip' && !cutting || m?.shape === 'full'; b.disabled = !!m && b.dataset.s !== shape && [m.shape, b.dataset.s].some(v => v === 'outline' || v === 'strip'); });
      $('banner').hidden = !sel; $('banner').firstElementChild.textContent = sel ? `Editing ${nameOf(t || m)}. ${m?.shape === 'full' ? '' : 'Drag on the canvas to move it.'}` : '';

      if (row?.moving) { fillSlots(); values(); return; } // the list is filled again when the row in the hand has settled
      const focus = document.activeElement?.closest?.('li')?.dataset.id, scrolled = $('layers').scrollTop;
      const on = walk(s.items).on;
      $('nolayers').hidden = s.items.length > 0; $('peelall').hidden = on.length < 2; $('clear').disabled = !s.items.length;
      $('layers').replaceChildren(...s.items.toReversed().map(q => { // newest on top
        const li = document.createElement('li'), name = nameOf(q), isPeel = q.kind === 'peel', dot = document.createElement('i'), n = document.createElement('span');
        const p = button('pick', '', () => { if (!isPeel) { select(sel === q.id ? null : q.id); Phone.editing(!!sel); } }); n.textContent = name; p.title = name;
        dot.className = q.kind === 'balloon' ? 'blob' : q.kind === 'brush' ? 'chip brush blob' : `chip ${q.kind}`; dot.style.background = q.colour || MATERIAL[q.kind] || 'none'; p.append(dot, n); if (!isPeel) press(p, sel === q.id); p.style.background = 'none'; p.style.color = 'inherit';
        li.dataset.id = q.id; li.className = `${q.kind} ${sel === q.id ? 'sel' : ''} ${q.hidden ? 'off' : ''}`; if (Phone.touch) li.append(button('icon grip', `Move ${name}`, null, ICON.grip)); li.append(p);
        const peeled = isMask(q) && !q.hidden && s.items.some(o => o.kind === 'peel' && o.of.includes(q.id));
        if (on.some(m => m.id === q.id)) { const b = button('peelone', 'Peel off', () => peel([q.id])); b.title = `Peel off ${name} and show the clean canvas under it`; li.append(b); }
        else if (peeled || isPeel) { const b = button('peelone', 'Put back', () => putBack(isPeel ? q.of : [q.id])); b.title = `Put back ${isPeel ? q.of.map(id => nameOf(s.items.find(o => o.id === id))).join(', ') : name}`; li.append(b); }
        if (!isPeel) li.append(button('icon', q.hidden ? `Show ${name}` : `Hide ${name}`, () => H.set(change(q.id, { hidden: !q.hidden })), q.hidden ? ICON.shut : ICON.eye));
        if (!isPeel) li.append(button('icon', `Delete ${name}`, () => remove(q.id), ICON.bin));
        return li;
      }));
      $('layers').scrollTop = scrolled; fillSlots();
      if (focus) $('layers').querySelector(`[data-id="${focus}"] .pick`)?.focus();
      values();
    }

    // Drag a layer to a new place in the list: the row follows the mouse, the others slide aside
    // to show where it will land, and the painting changes once, when the row has settled.
    const list = $('layers'), SETTLE = calm ? 0 : 170; let row = null, wasDrag = false;
    list.addEventListener('pointerdown', e => {
      wasDrag = false; const li = e.target.closest('li'); const grip = e.target.closest('.grip');
      if (e.button || row || !li || !grip && (e.pointerType === 'touch' || e.target.closest('.icon,.peelone'))) return; // a finger on the row itself scrolls the list
      row = { li, y: e.clientY, at: e.clientY, pointer: e.pointerId };
    });
    function lift() {
      const all = [...list.children], tops = all.map(l => l.offsetTop), from = all.indexOf(row.li);
      Object.assign(row, { moving: true, all, tops, from, to: from, height: row.li.offsetHeight, scroll: list.scrollTop, end: list.scrollHeight });
      row.step = all.length > 1 ? (tops.at(-1) - tops[0]) / (all.length - 1) : row.height; // from one row to the next
      wasDrag = true; list.setPointerCapture(row.pointer); list.classList.add('sorting'); row.li.classList.add('lifted'); requestAnimationFrame(follow);
    }
    function follow() { // every frame, because the list may scroll under a resting mouse
      if (!row?.moving || row.done) return;
      const b = list.getBoundingClientRect(), edge = 34, near = row.at < b.top + edge ? row.at - b.top - edge : row.at > b.bottom - edge ? row.at - b.bottom + edge : 0;
      if (near) list.scrollTop = clamp(list.scrollTop + clamp(near / edge, -1, 1) * 9, 0, row.end - list.clientHeight); // near an edge: scroll
      const top = row.tops[row.from], go = clamp(top + row.at - row.y + list.scrollTop - row.scroll, row.tops[0], row.tops.at(-1)) - top;
      row.to = clamp(Math.round(row.from + go / row.step), 0, row.all.length - 1); row.li.style.transform = `translateY(${go}px)`;
      row.all.forEach((l, i) => { if (l !== row.li) l.style.transform = i > row.from && i <= row.to ? `translateY(${-row.step}px)` : i < row.from && i >= row.to ? `translateY(${row.step}px)` : ''; });
      requestAnimationFrame(follow);
    }
    function settle(keep) { // keep = false: back to where it came from
      const r = row; if (!r?.moving) { row = null; return; } if (r.done) return;
      r.done = true; if (!keep) { r.to = r.from; r.all.forEach(l => { if (l !== r.li) l.style.transform = ''; }); }
      r.li.classList.add('settling'); r.li.style.transform = `translateY(${r.tops[r.to] - r.tops[r.from]}px)`;
      setTimeout(() => {
        row = null; list.classList.remove('sorting'); const id = r.li.dataset.id, below = r.all.filter(l => l !== r.li)[r.to]?.dataset.id; // the list shows the top layer first
        const rest = H.now.items.filter(t => t.id !== id), i = below ? rest.findIndex(t => t.id === below) + 1 : 0, before = H.now;
        if (r.to !== r.from) moveLayer(id, i); if (H.now === before) ui();
      }, SETTLE);
    }
    list.addEventListener('pointermove', e => { if (!row || row.done) return; row.at = e.clientY; if (!row.moving && Math.abs(row.at - row.y) > 4) { if (e.buttons & 1) lift(); else row = null; } });
    list.addEventListener('pointerup', () => settle(true)); list.addEventListener('pointercancel', () => settle(false)); addEventListener('blur', () => settle(false));
    addEventListener('pointerup', () => { if (row && !row.moving) row = null; });
    addEventListener('keydown', e => { if (row?.moving) { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') settle(false); } }, true); // no other shortcuts while a row is in the hand
    list.addEventListener('click', e => { if (wasDrag) { wasDrag = false; e.preventDefault(); e.stopPropagation(); } }, true); // letting go is not a click
    list.addEventListener('dragstart', e => e.preventDefault());

    // Sliders and pickers: preview while dragging, one undo step when released
    const bindRange = (id, patch) => { $(id).oninput = e => { stopReplay(); tweak(patch(+e.target.value), true); values(); }; $(id).onchange = () => H.commit(); };
    // Slider keys: hold Q, W, E, R (first slider, second, ...) and turn the wheel. Several keys
    // change several sliders together. They go by the place of the key on the keyboard.
    const DIAL = ['KeyQ', 'KeyW', 'KeyE', 'KeyR'], held = new Set(), mouse = { x: 0, y: 0 }; let turned = 0;
    document.querySelectorAll('.sliders').forEach(g => g.querySelectorAll('label').forEach((l, i) => {
      const s = l.querySelector('span'), t = document.createElement('b'), key = document.createElement('kbd'); key.textContent = DIAL[i].slice(3); key.dataset.key = DIAL[i]; key.setAttribute('aria-hidden', 'true');
      t.append(key, s.firstChild); s.prepend(t); l.title = `Hold ${key.textContent} and turn the mouse wheel. Add Shift for small steps`;
    }));
    navigator.keyboard?.getLayoutMap?.().then(m => document.querySelectorAll('.sliders kbd').forEach(k => { const c = m.get(k.dataset.key); if (c) k.textContent = c.toUpperCase(); })).catch(() => { }); // the letter printed on this keyboard
    const dials = () => { const all = [...document.querySelectorAll('.pane .sliders input')].filter(i => i.offsetParent); return DIAL.flatMap((k, n) => held.has(k) && all[n] ? [all[n]] : []); }; // sliders on screen whose keys are held
    function showDials() {
      const on = dials(), d = $('dial'), b = stage.getBoundingClientRect(), inside = mouse.x > b.left && mouse.x < b.right && mouse.y > b.top && mouse.y < b.bottom;
      document.querySelectorAll('.sliders label.held').forEach(l => l.classList.remove('held')); on.forEach(i => i.parentElement.classList.add('held'));
      d.hidden = !on.length || !inside; if (d.hidden) return;
      d.replaceChildren(...on.map(i => { const p = document.createElement('p'), v = document.createElement('b'), s = i.parentElement.querySelector('span'); v.textContent = s.querySelector('output').textContent; p.append(s.firstChild.lastChild.textContent.trim(), v); return p; }));
      d.style.left = Math.min(mouse.x - b.left + 26, b.width - d.offsetWidth - 8) + 'px'; d.style.top = clamp(mouse.y - b.top - d.offsetHeight - 14, 8, b.height - d.offsetHeight - 8) + 'px';
    }
    const release = code => { const was = dials(); if (code ? !held.delete(code) : !held.size) return; if (!code) held.clear(); if (was.length) H.commit(); turned = 0; showDials(); }; // one undo step for each hold
    addEventListener('keyup', e => release(e.code)); addEventListener('blur', () => release());
    addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; if (held.size) showDials(); }, true);
    addEventListener('wheel', e => {
      const on = dials(); if (!on.length || document.querySelector('dialog[open]')) return;
      e.preventDefault(); e.stopPropagation(); if (drag && drag.kind !== 'throw') return;
      turned -= (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) / 100; // about one for each notch; with Shift some browsers turn the wheel sideways
      const n = Math.trunc(turned); if (!n) return; turned -= n;
      for (const i of on) { const by = e.shiftKey ? 1 : i.id === 'srot' ? 5 : i.max - i.min > 50 ? 3 : 1, v = clamp(+i.value + clamp(n, -5, 5) * by, +i.min, +i.max); if (v !== +i.value) { i.value = v; i.oninput({ target: i }); } }
      if (hover) hover.at = seconds(); repaint = true; showDials(); // the aim shows the new setting at once
    }, { passive: false, capture: true });
    KEYS.forEach(k => bindRange(k, v => ({ [k]: v / 100 })));
    for (const [id, k] of Object.entries(BRUSH)) bindRange(id, v => ({ [layer() ? k : id]: v / 100 }));
    bindRange('tapew', v => mask() ? { w: v / 100 } : { tapew: v / 100 });
    bindRange('cutw', v => mask() ? { w: v / 100 } : { cutw: v / 100 });
    bindRange('sr', v => ({ r: v / 100 })); bindRange('srot', v => ({ rot: v * Math.PI / 180 }));
    for (const [name, c] of Object.entries(COLOURS)) { const b = button('', name, () => tweak({ colour: c }), '<i class="blob"></i>'); b.dataset.c = c; b.firstChild.style.background = c; $('colours').append(b); }
    $('custom').oninput = e => { tweak({ colour: e.target.value }, true); values(); }; $('custom').onchange = () => H.commit();
    // Your own colours: six places that belong to this painting
    const current = () => (layer() || next).colour;
    function setSlot(i, c) { H.set({ ...H.now, colours: H.now.colours.map((v, k) => k === i ? c : v) }); $('slots').children[i].firstChild.focus({ focusVisible: false }); }
    let shownSlots = null;
    function fillSlots() {
      if (shownSlots === H.now.colours) return; shownSlots = H.now.colours;
      $('slots').replaceChildren(...shownSlots.map((c, i) => {
        const box = document.createElement('span'), b = button(c ? 'slot' : 'slot empty', c ? `Use your colour ${c}` : 'Save the current colour here', () => c ? tweak({ colour: c }) : setSlot(i, current()), c ? '<i></i>' : '+');
        box.append(b); if (!c) return box;
        b.dataset.c = c; b.firstChild.style.background = c; b.title += '. Right-click puts the current colour here instead'; b.oncontextmenu = e => { e.preventDefault(); setSlot(i, current()); };
        box.append(button('unslot', `Clear your colour ${c}`, () => setSlot(i, null), '×')); return box;
      }));
    }

    // Colour picker: takes the colour of the paint under the mouse
    function setPicking(v) { if (v) { stopReplay(); setTurning(false); } picking = v; hover = null; repaint = true; press($('pick'), v); stage.classList.toggle('picking', v); $('loupe').hidden = true; }
    function colourUnder(e) {
      const [x, y] = at(e); if (Math.abs(x) > aspectOf(H.now.canvas) / 2 || y < 0 || y > 1) return null;
      return show.colourAt(x, y, [...H.now.items.filter(o => o.colour).map(o => o.colour), ...Object.values(MATERIAL), H.now.canvas.bg]);
    }
    function loupe(e) {
      const c = colourUnder(e), b = stage.getBoundingClientRect(), l = $('loupe'); l.hidden = !c; if (!c) return;
      l.style.background = c; l.style.left = e.clientX - b.left + 'px'; l.style.top = e.clientY - b.top + 'px';
    }
    $('pick').onclick = () => setPicking(!picking);
    $('again').onclick = () => tweak({ seed: Math.random() * 2 ** 31 | 0 });
    for (const s of ['strip', ...SHAPES]) {
      const words = { outline: 'Draw your own', strip: 'Strip' }[s];
      const b = button('', words ?? s[0].toUpperCase() + s.slice(1), () => tweak(!mask() && tool === 'cut' ? { cut: s } : { shape: s }), words ? null : '<canvas width="48" height="48"></canvas>'); b.dataset.s = s;
      if (!words) { const c = b.firstChild.getContext('2d'); const draw = () => { c.clearRect(0, 0, 48, 48); c.fillStyle = getComputedStyle(b).color; maskPath(c, { shape: s, x: 0, y: .5, r: .43, rot: 0 }, 48, 1); c.fill(); }; new MutationObserver(draw).observe(b, { attributes: true }); requestAnimationFrame(draw); }
      $('shapes').append(b);
    }
    $('full').onclick = () => { place({ kind: 'stencil', ...FULL }); note('The whole canvas is covered. Use Cut to make holes in it.'); };
    $('sides').onclick = e => { const b = e.target.closest('button'); if (b) tweak({ inside: !!b.dataset.inside }); };
    const useTool = t => { tool = t; setTurning(false); select(null); };
    $('tools').onclick = e => { const b = e.target.closest('button'); if (b) useTool(b.dataset.tool); };
    $('clear').onclick = () => { stopReplay(); $('d-clear').showModal(); };
    $('doclear').onclick = () => { $('d-clear').close(); sel = null; H.set({ ...H.now, count: 0, items: [] }); note('All layers are deleted. “Undo” brings them back.'); };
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
        if (a !== typed) note(`Each side can be ${SIDE[0]} to ${SIDE[1]} pixels.`);
        else if (b !== other) note(`One side can be at most ${LONGEST} times the other, so the ${wide ? 'height' : 'width'} is now ${b} pixels.`);
        setCanvas(wide ? { w: a, h: b } : { w: b, h: a });
      };
    }
    $('bg').oninput = e => H.preview({ ...H.now, canvas: { ...H.now.canvas, bg: e.target.value } }); $('bg').onchange = () => H.commit();
    $('name').onchange = e => H.set({ ...H.now, name: e.target.value.trim() || 'Untitled painting' });
    $('name').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
    $('undo').onclick = () => H.undo(); $('redo').onclick = () => { animateNew = true; H.redo(); };
    $('replay').onclick = () => show.replay ? stopReplay() : startReplay();
    $('done').onclick = () => { select(null); Phone.editing(false); }; $('straight').onclick = straighten;

    // ---------- files ----------
    // A painting in progress is kept under Open before another one takes its place
    const load = p => { sel = null; if (saveTimer) saveNow(); H.load(p); view.reset()(1); zoom(1); $('straight').hidden = true; };
    const fileName = ext => (H.now.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'painting') + ext;
    const trouble = e => { console.error(e); note(e?.plain ? e.message : 'That did not work. Please try again.'); }; // technical messages go to the console only
    async function deliver(name, blob) { try { await giveFile(name, blob); note(`Saved: ${name}`); } catch (e) { trouble(e); } }
    let warned = 0; // where the browser keeps nothing, ask for a second click before a painting is lost
    const mayLeave = () => {
      if (!H.now.items.length || shelf.save(H.now, thumbnail()) || seconds() - warned < 8) return true;
      warned = seconds(); note(`This painting would be lost. Use “Save painting” first, or ${Phone.say('click', 'tap')} again to go on without it.`); return false;
    };
    $('new').onclick = () => { if (!mayLeave()) return; load({ ...blank(), canvas: { ...H.now.canvas } }); note('New canvas. Your last painting is under Open.'); };
    $('save').onclick = () => deliver(fileName('.json'), new Blob([writeProject(H.now)], { type: 'application/json' }));
    let making = null; // stops the video being made
    const exportKind = kind => {
      const film = kind === 'video'; $('kinds').querySelectorAll('button').forEach(b => press(b, b.dataset.kind === kind));
      $('o-picture').hidden = film; $('o-video').hidden = !film; $('doexport').disabled = film && $('replay').disabled;
      $('t-video').textContent = $('replay').disabled ? 'Throw a balloon first. The video shows how the painting was made.' : 'Shows how your painting was made, from the empty canvas to the end. This can take a few minutes.';
    };
    $('kinds').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) exportKind(b.dataset.kind); };
    $('export').onclick = () => {
      const c = H.now.canvas, o = $('ownsize'), own = c.format === 'custom'; o.hidden = o.disabled = !own;
      if (own) { o.value = Math.max(c.w, c.h); o.textContent = `Your own size, ${o.value} pixels`; o.selected = true; } else if (o.selected) $('px').value = '2400';
      stopReplay(); exportKind($('o-video').hidden ? 'picture' : 'video'); $('d-export').showModal();
    };
    $('d-export').addEventListener('close', () => making?.abort()); // Cancel, Esc
    $('doexport').onclick = async () => {
      const b = $('doexport'), film = !$('o-video').hidden, stop = making = new AbortController(), busy = v => { b.disabled = v; $('kinds').querySelectorAll('button').forEach(q => q.disabled = v); $('o-video').querySelectorAll('select,input').forEach(q => q.disabled = v); $('progress').hidden = !(v && film); };
      busy(true); $('progress').value = 0; b.textContent = film ? 'Making the video…' : 'Saving…'; await new Promise(r => setTimeout(r, 40));
      try {
        const blob = film ? await renderVideo(H.now, { longSide: +$('vpx').value, withSound: $('vsound').checked, signal: stop.signal, progress: v => { $('progress').value = v; } }) : await renderPicture(H.now, +$('px').value);
        making = null; $('d-export').close(); await deliver(fileName(film ? '.mp4' : '.png'), blob);
      } catch (e) { if (!stop.signal.aborted) { $('d-export').close(); trouble(e); } }
      making = null; busy(false); b.textContent = 'Save';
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
    $('examples').replaceChildren(...EXAMPLES.map(({ thumb, project }) => {
      const a = document.createElement('article'), im = new Image(), n = document.createElement('b'); im.alt = ''; im.src = thumb; n.textContent = project.name;
      const c = button('card', '', () => {
        if (!mayLeave()) { $('d-open').close(); return; }
        load({ ...readProject(project), id: newId() }); clearTimeout(saveTimer); saveTimer = 0; // the copy is kept once it is changed
        $('d-open').close(); note(`Opened a copy of ${project.name}. Change it as you like.`);
      });
      c.append(im, n); a.append(c); return a;
    }));
    $('open').onclick = () => { if (saveTimer) saveNow(); fillShelf(); $('d-open').showModal(); };
    $('file').onclick = () => $('filein').click();
    $('filein').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { const p = readProject(JSON.parse(await f.text())); load({ ...p, id: newId() }); saveSoon(); $('d-open').close(); note(`Opened ${p.name}.`); } // a new id, so it never replaces a kept painting
      catch { $('d-open').close(); note('This is not a painting from this app.'); }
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
      if (DIAL.includes(e.code) && !e.altKey) { if (!e.repeat && !held.has(e.code)) { held.add(e.code); turned = 0; if (dials().length) stopReplay(); showDials(); } return; }
      const li = e.target.closest?.('#layers li');
      if (e.altKey && li && /^arrow(up|down)$/.test(k)) { e.preventDefault(); const i = H.now.items.findIndex(t => t.id === li.dataset.id); moveLayer(li.dataset.id, i + (k === 'arrowup' ? 1 : -1)); }
      else if (k === 'escape') { if (picking) setPicking(false); else if (show.replay) stopReplay(); else if (drag && drag.kind !== 'move') { drag = null; repaint = true; } else select(null); }
      else if ((k === 'delete' || k === 'backspace') && sel) remove(sel);
      else if (k === 'm') mute(!quiet);
      else if (k === 'i') { if (!$('p-throw').hidden) setPicking(!picking); }
      else if (k === ' ' && !e.target.closest('button,input[type=color]')) { e.preventDefault(); hold(true); }
      else if (k === '+' || k === '=') $('zoomin').click(); else if (k === '-') $('zoomout').click(); else if (k === '0') zoom(1);
      else if ('12345'.includes(k)) useTool(['throw', 'tape', 'stencil', 'cut', 'brush'][k - 1]);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); }); // phones may close a hidden page without a word
    addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
    $('gl').addEventListener('webglcontextlost', e => { e.preventDefault(); if (saveTimer) saveNow(); note('The picture disappeared for a moment. Your painting is coming back.'); setTimeout(() => location.reload(), 1200); });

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
    window.studio = { get project() { return H.now; }, get baked() { return P.done.length; }, get moving() { return show.motions[0]?.kind; }, get busy() { return show.active.length > 0 || show.motions.length > 0 || !!show.replay || dirty; } }; // read-only, for tests
    requestAnimationFrame(tick);
  }
}
