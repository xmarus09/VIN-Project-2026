// VIDEO. Turns the replay into an MP4 file. Frames are drawn one by one on a clock of their
// own, so the video is smooth even when the computer needs longer than real time to draw it.
'use strict';
const FPS = 30;
const VIDEO_CODECS = [['avc1.640033', 'avc'], ['avc1.4d0033', 'avc'], ['avc1.42e033', 'avc'], ['vp09.00.50.08', 'vp9']]; // H.264 first: it plays everywhere
const PHONE_CODECS = ['33', '32', '2a', '28'].flatMap(level => ['avc1.6400', 'avc1.4d00', 'avc1.42e0'].map(p => [p + level, 'avc'])); // the video chips of phones differ in what they take
const AUDIO_CODECS = [['mp4a.40.2', 'aac'], ['opus', 'opus']];
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); // let the page react; not slowed down in a hidden tab

// The first codec from the list that this browser can use, with its settings
async function pickCodec(Encoder, list, settings) {
  for (const [codec, short] of list) { try { if ((await Encoder.isConfigSupported({ codec, ...settings })).supported) return { config: { codec, ...settings }, short }; } catch { } }
  return null;
}

// `progress(0..1)` is called now and then; `signal` can stop the work.
async function renderVideo(project, { longSide, withSound, progress, signal }) {
  if (!window.VideoEncoder) throw plain(Phone.say('This browser cannot make videos. Try the newest Chrome or Edge.', 'This browser cannot make videos. Choose “Save painting”, open the file on a computer and make the video there.'));
  const story = walk(project.items), A = aspectOf(project.canvas), step = Phone.touch ? 16 : 2, even = v => Math.round(v / step) * step; // chips want sides in steps of 16
  const width = even(A >= 1 ? longSide : longSide * A), height = even(A >= 1 ? longSide / A : longSide);
  // Thousands of small drops need far more data than ordinary film. The built-in software encoder
  // keeps them sharper than many graphics cards do, so it comes first.
  const quality = { width, height, framerate: FPS, bitrate: Math.min(120e6, Math.round(width * height * FPS * .5)), latencyMode: 'quality' };
  // A phone would be far too slow without its chip.
  const video = Phone.touch && await pickCodec(VideoEncoder, PHONE_CODECS, { ...quality, bitrate: Math.min(20e6, quality.bitrate) }) || await pickCodec(VideoEncoder, VIDEO_CODECS, { ...quality, hardwareAcceleration: 'prefer-software' }) || await pickCodec(VideoEncoder, VIDEO_CODECS, quality);
  if (!video) throw plain('This browser cannot make a video this large. Try a smaller size, or the newest Chrome or Edge.');

  const glCanvas = document.createElement('canvas'), R = makeRenderer(glCanvas), page = document.createElement('canvas'), ink = page.getContext('2d', { alpha: false });
  if (!R) throw plain(`This ${Phone.say('computer', 'device')} could not make the video.`);
  const awake = Phone.touch && await navigator.wakeLock?.request('screen').catch(() => null); // a phone that goes to sleep would stop the video
  let failed = null; const chunks = [], fail = e => { failed ??= e; };
  const encoder = new VideoEncoder({ output: (chunk, meta) => chunks.push({ kind: 'Video', chunk, meta }), error: fail });
  const check = () => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); if (failed) throw failed; };
  try {
    R.resize(width, height); page.width = width; page.height = height; encoder.configure(video.config);
    const sounds = [], show = makeShow(R, glCanvas, { play: (name, at, ...args) => sounds.push({ name, at, args }) });
    show.start(story, project.canvas.bg, .6); // a short look at the empty canvas first
    let frame = 0, last = Infinity;
    for (; frame / FPS < last; frame++) {
      const now = frame / FPS;
      if (show.replay && show.next(now)) last = now + 1.2; // stay on the finished painting for a moment
      show.tidy(now); show.paint(now, show.replay ? show.replay.on : story.on, LIGHT, EYE);
      ink.setTransform(1, 0, 0, 1, 0, 0); ink.drawImage(glCanvas, 0, 0); ink.scale(height, height); show.effects(ink, now, EYE, { dir: 0, slant: 0 });
      const f = new VideoFrame(page, { timestamp: Math.round(now * 1e6), duration: Math.round(1e6 / FPS) }); encoder.encode(f, { keyFrame: frame % 150 === 0 }); f.close();
      if (frame % 3 === 0) progress?.(show.replay ? .95 * Math.min(1, show.replay.i / (story.steps.length + 2)) : .95);
      do { await breathe(); check(); } while (encoder.encodeQueueSize > 4);
    }
    await encoder.flush(); check();
    const audio = withSound && window.AudioEncoder ? await soundtrack(sounds, frame / FPS, chunks, fail) : null; check();

    await loadMuxer();
    const target = new Mp4Muxer.ArrayBufferTarget(), muxer = new Mp4Muxer.Muxer({ target, fastStart: 'in-memory', video: { codec: video.short, width, height, frameRate: FPS }, ...(audio && { audio }) });
    chunks.sort((a, b) => a.chunk.timestamp - b.chunk.timestamp).forEach(c => muxer[`add${c.kind}Chunk`](c.chunk, c.meta));
    muxer.finalize(); progress?.(1);
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally { awake?.release?.(); if (encoder.state !== 'closed') encoder.close(); R.destroy(); }
}

// All the sounds of the replay at their moments, mixed and compressed
async function soundtrack(sounds, seconds, chunks, fail) {
  const rate = 48000, settings = { sampleRate: rate, numberOfChannels: 2, bitrate: 192000 }, found = await pickCodec(AudioEncoder, AUDIO_CODECS, settings); if (!found) return null;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate), s = makeSound(ctx); s.on = true;
  for (const { name, at, args } of sounds) s[name](...args, at);
  const mix = await ctx.startRendering(), both = [0, 1].map(ch => mix.getChannelData(ch));
  let peak = 0; for (const ch of both) for (const v of ch) peak = Math.max(peak, Math.abs(v)); // turn it down if the loudest moment would distort
  if (peak > .9) for (const ch of both) for (let i = 0; i < ch.length; i++) ch[i] *= .9 / peak;
  const encoder = new AudioEncoder({ output: (chunk, meta) => chunks.push({ kind: 'Audio', chunk, meta }), error: fail }), N = 4800;
  encoder.configure(found.config);
  for (let i = 0; i < mix.length; i += N) {
    const n = Math.min(N, mix.length - i), data = new Float32Array(n * 2); for (const ch of [0, 1]) data.set(both[ch].subarray(i, i + n), ch * n);
    const d = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / rate * 1e6), data }); encoder.encode(d); d.close();
  }
  await encoder.flush(); encoder.close();
  return { codec: found.short, sampleRate: rate, numberOfChannels: 2 };
}

// The file writer is only loaded when the first video is made
let muxerReady = null;
const loadMuxer = () => muxerReady ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'mp4-muxer.js'; s.onload = ok; s.onerror = () => { muxerReady = null; no(plain('The video could not be made. Check your internet connection and try again.')); }; document.head.append(s); });
