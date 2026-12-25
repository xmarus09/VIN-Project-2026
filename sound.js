// SOUND. Every sound is made here from noise and simple tones; there are no audio files.
// The settings of a balloon shape its sound: a bigger one is deeper, a harder throw is
// louder, runny paint patters, thick paint thuds and a tough skin pops sharply.
'use strict';
function makeSound(ctx) {
  const out = ctx.createGain(), limit = ctx.createDynamicsCompressor(), rand = (a, b) => a + (b - a) * Math.random();
  limit.threshold.value = -14; limit.ratio.value = 8; limit.attack.value = .002; limit.release.value = .12;
  out.connect(limit); limit.connect(ctx.destination);
  const hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), h = hiss.getChannelData(0);
  for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;

  // Rise quickly, then fade out.
  function shape(at, dur, gain, attack, pan) {
    const g = ctx.createGain(), p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
    g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(Math.max(.0002, gain), at + attack); g.gain.exponentialRampToValueAtTime(.0001, at + dur);
    g.connect(p); p.connect(out); return g;
  }
  function noise(at, dur, { type = 'bandpass', from, to = from, q = 1, gain, attack = .002, pan = 0 }) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = hiss; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + dur);
    s.connect(f); f.connect(shape(at, dur, gain, attack, pan)); s.start(at, Math.random() * 1.5); s.stop(at + dur + .02);
  }
  function tone(at, dur, { from, to, gain, pan = 0 }) {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + dur);
    o.connect(shape(at, dur, gain, .002, pan)); o.start(at); o.stop(at + dur + .02);
  }

  // Two sounds that last as long as the hand moves: rubber being stretched and tape leaving its roll
  function held(source, filter) { const g = ctx.createGain(); g.gain.value = 0; source.connect(filter); filter.connect(g); g.connect(out); source.start(); return g.gain; }
  const rubber = ctx.createOscillator(), rubberTone = ctx.createBiquadFilter(); rubber.type = 'sawtooth'; rubber.frequency.value = 40; rubberTone.type = 'bandpass'; rubberTone.Q.value = 7;
  const roll = ctx.createBufferSource(), rollTone = ctx.createBiquadFilter(); roll.buffer = hiss; roll.loop = true; roll.playbackRate.value = .5; rollTone.type = 'bandpass'; rollTone.frequency.value = 2300; rollTone.Q.value = .8;
  const rubberGain = held(rubber, rubberTone), rollGain = held(roll, rollTone);
  const pulse = (g, level) => { const t = ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(level, t, .015); g.setTargetAtTime(0, t + .06, .05); };

  return {
    ctx, out: limit,
    set on(v) { out.gain.setTargetAtTime(v ? 2.6 : 0, ctx.currentTime, .01); },
    stretch(power, speed) { const t = ctx.currentTime; rubber.frequency.setTargetAtTime(28 + 60 * power, t, .03); rubberTone.frequency.setTargetAtTime(380 + 1100 * power, t, .03); pulse(rubberGain, clamp(speed * 9, 0, .5)); },
    unroll(speed) { rollTone.frequency.value = 2300; pulse(rollGain, clamp(speed * 6, 0, .18)); },
    wipe(speed) { rollTone.frequency.value = 800; pulse(rollGain, clamp(speed * 4, 0, .09)); }, // a wet brush
    brush(dur, at = ctx.currentTime) { noise(at, dur, { from: 700, to: 950, q: .8, gain: .07, attack: .05 }); },
    fly(t, dur, pan = 0, at = ctx.currentTime) { noise(at, dur, { from: 350, to: 900 + 1300 * t.power, q: 1.4, gain: .08 + .3 * t.power, attack: dur * .8, pan }); },
    burst(t, pan = 0, at = ctx.currentTime) {
      const { splash } = spread(t), thin = 1 - t.visc, level = lerp(.35, 1, t.power) * lerp(.6, 1, t.size);
      // the skin
      noise(at, lerp(.03, .06, t.size), { type: 'highpass', from: lerp(700, 1500, t.skin), gain: level * lerp(.35, 1, t.skin) });
      tone(at, lerp(.07, .13, t.size), { from: lerp(560, 190, t.size) * lerp(.85, 1.35, t.skin), to: lerp(170, 60, t.size), gain: level * .7, pan });
      // the paint hitting the canvas
      noise(at + .012, lerp(.14, .42, t.size), { type: 'lowpass', from: lerp(700, 4200, thin * .7 + splash * .3), to: 220, q: 2, gain: level * .9, pan });
      tone(at + .01, lerp(.12, .22, t.size), { from: lerp(170, 75, t.size), to: 38, gain: level * lerp(.35, 1, t.visc), pan });
      if (t.visc > .4) noise(at + .05, .2, { from: 320, to: 850, q: 5, gain: level * t.visc, attack: .06, pan }); // a thick squelch
      // drops landing around it
      for (let i = Math.round(24 * splash * thin); i > 0; i--) noise(at + .1 + .55 * Math.random() ** 1.5, rand(.012, .035), { from: rand(1300, 5200), q: 4, gain: level * rand(.08, .3), pan: pan + rand(-.6, .6) });
    },
    stick(pan = 0, at = ctx.currentTime) { noise(at, .06, { type: 'lowpass', from: 1500, to: 500, gain: 1.3, pan }); tone(at, .07, { from: 150, to: 80, gain: .9, pan }); },
    snip(pan = 0, at = ctx.currentTime) { for (const [t, f] of [[0, 2600], [.09, 3400]]) { noise(at + t, .07, { from: f, to: f * 1.7, q: 2.5, gain: .55, attack: .02, pan }); noise(at + t + .055, .02, { type: 'highpass', from: 3500, gain: .5, pan }); } }, // two strokes of a blade
    peel(dur, pan = 0, at = ctx.currentTime) { // many tiny rips, getting brighter
      noise(at, dur, { from: 1100, to: 3200, q: 1, gain: .16, attack: dur * .6, pan });
      for (let t = 0; t < dur; t += rand(.008, .026)) noise(at + t, .014, { from: 1200 + 2600 * t / dur, q: 2, gain: rand(.1, .45), pan });
    },
  };
}
