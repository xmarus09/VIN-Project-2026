// SHOW. Plays bursts, tape and stencils over time and puts each moment together:
// the finished paint, the bursts still in motion and the effects above them.
// The screen and the video export use the same show, only with a different clock.
'use strict';
const FLY = .26, SLOW = 1.5; // flight time in seconds; bursts play a little slower than real time

// `play(name, time, ...)` makes a sound, `onHit` hears about every landing, `calm` = no motion.
function makeShow(R, glCanvas, { calm = false, play = () => { }, onHit = () => { } } = {}) {
  const store = makeStore(R), P = makePainter(R, store), top = makePainter(R, store, true); // P paints the canvas, top paints tape and stencils
  const pan = v => clamp(v / R.aspect * 1.4, -.8, .8), panOf = o => pan(o.x ?? o.x1);
  const me = {
    store, P, panOf,
    active: [],   // bursts in motion: {e: entry, at: start time}
    motions: [],  // tape and stencils being placed or peeled
    onNow: [],    // masks lying on the canvas in this moment
    replay: null,

    clear() { for (const a of me.active) if (a.live) store.forget(a.e.t); me.active = []; },
    // Wet brushwork: a layer that is being painted (held), or was just now and still drips.
    // `when` = the moment of each point in seconds after `at`.
    wet(e, when, at, held) { me.clear(); store.prime(e.t, brushwork(e.t, when)); me.active = [{ e, at, live: true, held, hit: true }]; },

    // Forget everything after the renderer was resized
    reset() { P.reset(); top.reset(); store.forgetMasks(); me.clear(); },

    // Keep a picture of some masks with the paint on them, to show while they are peeled off
    lift(masks, into, now) {
      const h = Math.min(R.height, 1100), A = R.aspect; play('peel', now, .5, panOf(masks[0]));
      if (calm) return;
      for (const m of masks) {
        const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(h * A); c.height = h;
        coverMask(g, m, h, A);
        g.globalCompositeOperation = 'destination-out'; for (const q of me.onNow.slice(me.onNow.findIndex(q => q.id === m.id) + 1)) coverMask(g, q, h, A); // hidden by sheets above it
        g.globalCompositeOperation = 'source-in'; g.drawImage(glCanvas, 0, 0, c.width, c.height);
        into.push({ kind: 'peel', m, picture: c, at: now, dur: .55 });
      }
    },

    // The same for a piece that is cut out of these masks; it falls off
    snip(cut, masks, into, now) {
      play('snip', now, panOf(cut)); if (calm) return;
      const h = Math.min(R.height, 1100), A = R.aspect, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(h * A); c.height = h;
      for (const m of masks) coverMask(g, m, h, A);
      g.globalCompositeOperation = 'destination-in'; coverMask(g, cut, h, A); g.globalCompositeOperation = 'source-in'; g.drawImage(glCanvas, 0, 0, c.width, c.height);
      into.push({ kind: 'fall', m: cut, picture: c, at: now, dur: .6 });
    },

    // Replay: everything in the list happens again, on an empty canvas
    start({ entries, steps }, bg, at) {
      me.clear(); me.motions = []; me.onNow = []; P.wipe([bg]);
      me.replay = { steps, on: [], i: 0, at, gap: clamp(26 / entries.length, .1, .5) };
    },
    next(now) { // the next step, when its time has come; true when the replay is over
      const r = me.replay; if (now <= r.at) return false;
      const step = r.steps[r.i++];
      if (!step) { if (me.active.length || me.motions.length) return false; me.replay = null; return true; }
      if (step.e) { me.active.push({ e: step.e, at: now }); r.at = now + (step.e.t.strokes && !calm ? Math.max(r.gap, P.length(step.e) * SLOW) : r.gap); return false; }
      r.on = step.on;
      if (step.off) me.lift(step.off, me.motions, now);
      else if (step.cut) me.snip(step.cut, step.before, me.motions, now);
      else {
        const m = step.mask; play('stick', now, panOf(m));
        if (!calm) me.motions.push({ kind: m.kind === 'tape' ? 'unroll' : 'drop', m, at: now, dur: .32, height: .25, alone: true });
      }
      r.at = now + (calm ? 0 : Math.max(r.gap, step.mask ? .36 : .5)); return false;
    },
    tidy(now) { const n = me.motions.length; me.motions = me.motions.filter(o => now - o.at <= o.dur); return me.motions.length < n; }, // true if a motion just ended

    // The painting at this moment. `on` = masks on the canvas; pin: see painter.js
    paint(now, on, light, eye, pin) {
      for (const a of me.active) {
        if (a.e.t.strokes) { // a brush does not fly
          if (!a.hit) { a.hit = true; play('brush', now, P.length(a.e) * SLOW); }
          a.time = calm ? 99 : a.live ? now - a.at + .01 : (now - a.at) / SLOW + .01; continue;
        }
        if (!a.flying) { a.flying = true; if (!calm) play('fly', now, a.e.t, FLY, panOf(a.e.t)); }
        a.time = calm ? 99 : (now - a.at - FLY) / SLOW;
        if (a.time > 0 && !a.hit) { a.hit = true; play('burst', now, a.e.t, panOf(a.e.t)); if (!calm) onHit(a.e.t, now); }
      }
      while (me.active.length && !me.active[0].held && me.active[0].time > P.length(me.active[0].e)) { const a = me.active.shift(); if (a.live) store.forget(a.e.t); P.bake(a.e); } // finished: join the picture
      P.animate(me.active);
      const now2 = me.onNow = on.filter(m => !me.motions.some(o => o.alone && o.m === m)); // `alone`: not yet part of the picture
      if (now2.length) { // the same bursts once more, on the tape and stencils they hit
        top.sync(sheetsOf(P.done, now2), ['#000000'], pin);
        top.animate(me.active.map(a => ({ e: landed(a.e, now2, now2.filter(m => !a.e.m.some(q => q.id === m.id))), time: a.time })).filter(a => a.e));
      }
      R.present(light, eye, P.surface, now2.length ? top.surface : null, now2.length ? store.cover(now2) : null);
    },
    // The paint colour at a point of the canvas, or on the tape or stencil lying there. Mixing shifts
    // a colour a little; if it is next to one from `known`, that exact colour is meant.
    colourAt(x, y, known) {
      const c = document.createElement('canvas').getContext('2d'), S = 1000, A = R.aspect;
      const covered = me.onNow.some(m => covers(c, m, x, y, S, A));
      const rgb = (covered ? top : P).surface.colourAt(x / A + .5, y), parts = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
      let best = null, off = 15; for (const hex of known) { const d = Math.max(...parts(hex).map((v, i) => Math.abs(v - rgb[i]))); if (d < off) { off = d; best = hex; } }
      return best ?? '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
    },
    // Everything in the air, in canvas units. `face` = how a balloon flying straight in meets the canvas.
    effects(c, now, eye, face) {
      const A = R.aspect;
      for (const o of me.motions) {
        const u = clamp((now - o.at) / o.dur);
        if (o.kind === 'peel') { Effects.peel(c, o.m, o.picture, u, A); continue; }
        if (o.kind === 'fall') { Effects.fall(c, o.m, o.picture, u, A); continue; }
        c.save(); c.beginPath(); c.rect(0, 0, A, 1); c.clip(); o.kind === 'unroll' ? Effects.unroll(c, o.m, u, A) : Effects.drop(c, o.m, u, A, o.height); c.restore();
      }
      for (const a of me.active) if (!a.e.t.strokes) a.time > 0 ? Effects.splash(c, a.e.t, store.burst(a.e.t).b, a.time, eye, A) : Effects.flight(c, a.e.t, clamp((now - a.at) / FLY), eye, A, face);
    },
  };
  return me;
}
