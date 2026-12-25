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

    // Forget everything after the renderer was resized
    reset() { P.reset(); top.reset(); store.forgetMasks(); me.active = []; },

    // Keep a picture of some masks with the paint on them, to show while they are peeled off
    lift(masks, into, now) {
      const h = Math.min(R.height, 1100), A = R.aspect; play('peel', now, .5, panOf(masks[0]));
      if (calm) return;
      for (const m of masks) {
        const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(h * A); c.height = h;
        coverMask(g, m, h, A); g.globalCompositeOperation = 'source-in'; g.drawImage(glCanvas, 0, 0, c.width, c.height);
        into.push({ kind: 'peel', m, picture: c, at: now, dur: .55 });
      }
    },

    // Replay: everything in the list happens again, on an empty canvas
    start({ entries, steps }, bg, at) {
      me.active = []; me.motions = []; me.onNow = []; P.wipe([bg]);
      me.replay = { steps, on: [], i: 0, at, gap: clamp(26 / entries.length, .1, .5) };
    },
    next(now) { // the next step, when its time has come; true when the replay is over
      const r = me.replay; if (now <= r.at) return false;
      const step = r.steps[r.i++];
      if (!step) { if (me.active.length || me.motions.length) return false; me.replay = null; return true; }
      if (step.e) { me.active.push({ e: step.e, at: now }); r.at = now + r.gap; return false; }
      if (step.off) { me.lift(step.off, me.motions, now); r.on = r.on.filter(m => !step.off.includes(m)); }
      else {
        const m = step.mask; r.on = [...r.on, m]; play('stick', now, panOf(m));
        if (!calm) me.motions.push({ kind: m.kind === 'tape' ? 'unroll' : 'drop', m, at: now, dur: .32, height: .25, alone: true });
      }
      r.at = now + (calm ? 0 : Math.max(r.gap, step.off ? .5 : .36)); return false;
    },
    tidy(now) { const n = me.motions.length; me.motions = me.motions.filter(o => now - o.at <= o.dur); return me.motions.length < n; }, // true if a motion just ended

    // The painting at this moment. `on` = masks on the canvas; pin: see painter.js
    paint(now, on, light, eye, pin) {
      for (const a of me.active) {
        if (!a.flying) { a.flying = true; if (!calm) play('fly', now, a.e.t, FLY, panOf(a.e.t)); }
        a.time = calm ? 99 : (now - a.at - FLY) / SLOW;
        if (a.time > 0 && !a.hit) { a.hit = true; play('burst', now, a.e.t, panOf(a.e.t)); if (!calm) onHit(a.e.t, now); }
      }
      while (me.active.length && me.active[0].time > P.length(me.active[0].e)) P.bake(me.active.shift().e); // finished: join the picture
      P.animate(me.active);
      const now2 = me.onNow = on.filter(m => !me.motions.some(o => o.alone && o.m === m)); // `alone`: not yet part of the picture
      if (now2.length) { // the same bursts once more, on the tape and stencils they hit
        top.sync(hitsOn(P.done, now2), now2, pin); top.animate(me.active.flatMap(a => hitsOn([a.e], now2).map(e => ({ e, time: a.time }))));
      }
      R.present(light, eye, P.surface, now2.length ? top.surface : null, now2.length ? store.cover(now2) : null);
    },
    // Everything in the air, in canvas units. `face` = how a balloon flying straight in meets the canvas.
    effects(c, now, eye, face) {
      const A = R.aspect;
      for (const o of me.motions) {
        const u = clamp((now - o.at) / o.dur);
        if (o.kind === 'peel') { Effects.peel(c, o.m, o.picture, u, A); continue; }
        c.save(); c.beginPath(); c.rect(0, 0, A, 1); c.clip(); o.kind === 'unroll' ? Effects.unroll(c, o.m, u, A) : Effects.drop(c, o.m, u, A, o.height); c.restore();
      }
      for (const a of me.active) a.time > 0 ? Effects.splash(c, a.e.t, store.burst(a.e.t).b, a.time, eye, A) : Effects.flight(c, a.e.t, clamp((now - a.at) / FLY), eye, A, face);
    },
  };
  return me;
}
