// PROJECT. What a painting is, how it changes and where it is kept.
// A painting is plain data: canvas settings and one list of layers.
// Objects are never changed in place; every edit makes a new state, which is what makes
// undo and redo simple: they just step through earlier states.
'use strict';
// An error with a text for the person using the app
const plain = text => Object.assign(new Error(text), { plain: true });
const FORMATS = { '3:2': 1.5, '16:9': 16 / 9, '1:1': 1, '2:3': 2 / 3 };
// A custom size is given in pixels: its shape is the shape of the canvas, its size the size of the exported picture.
const SIDE = [200, 5000], LONGEST = 4; // smallest and largest side; how many times longer than the other a side may be
const aspectOf = canvas => canvas.format === 'custom' ? canvas.w / canvas.h : FORMATS[canvas.format];
// Bring a custom size into range. If the shape is too long, the second side gives way to the first.
function customSize(first, second) {
  const a = Math.round(clamp(first, ...SIDE));
  return [a, Math.round(clamp(second, Math.max(SIDE[0], a / LONGEST), Math.min(SIDE[1], a * LONGEST)))];
}
const SHAPES = ['circle', 'square', 'triangle', 'star', 'heart', 'drop', 'outline'];
const FULL = { shape: 'full', inside: false, x: 0, y: .5, r: 1, rot: 0 }; // covers the whole canvas, whatever its size
const newId = () => Math.random().toString(36).slice(2, 10);
const blank = () => ({ v: 2, id: newId(), name: 'Untitled painting', count: 0, canvas: { format: '3:2', bg: '#f4f0e8' }, colours: Array(6).fill(null), items: [] }); // colours = the person's own, null = free place

// Everything lives in one list, `items`, in the order it happened (bottom to top):
//   balloon          paint thrown at the canvas
//   brush            handwriting: one or more strokes made shortly after each other
//   tape, stencil    protects the canvas from the balloons above it in the list ...
//   peel             ... up to the place where it is peeled off again
//   cut              a hole in all tape and stencils that lie there at that moment
const isMask = o => o.kind === 'tape' || o.kind === 'stencil';

// A mask with one more hole. The same mask and cut always give the same object, so that the
// painter can tell what changed by comparing objects.
const carved = new WeakMap();
function carve(m, cut) {
  if (!carved.has(m)) carved.set(m, new WeakMap());
  const known = carved.get(m); if (!known.has(cut)) known.set(cut, { ...m, whole: m.whole ?? m, cuts: [...m.cuts ?? [], cut] });
  return known.get(cut);
}

// Walk the list. For each visible balloon or brush layer: which masks were on the canvas when it hit.
// `on` = the masks still on the canvas at the end; `steps` = everything that happened, for the replay.
function walk(items) {
  let on = []; const entries = [], steps = [];
  for (const o of items) {
    if (o.kind === 'peel') { const off = on.filter(m => o.of.includes(m.id)); on = on.filter(m => !off.includes(m)); if (off.length) steps.push({ off, on }); }
    else if (o.hidden) continue;
    else if (isMask(o)) { on = [...on, o]; steps.push({ mask: o, on }); }
    else if (o.kind === 'cut') { if (on.length) { const before = on; on = on.map(m => carve(m, o)); steps.push({ cut: o, before, on }); } }
    else { const e = { t: o, m: on }; entries.push(e); steps.push({ e }); }
  }
  return { entries, on, steps };
}
// Take an item out, together with any mention of it in a peel.
const without = (items, id) => unpeel(items.filter(o => o.id !== id), id);

// Projects from the first version kept masks apart from balloons; put them into one list.
function upgrade(raw) {
  const items = raw.layers.map(t => ({ ...t, kind: 'balloon' }));
  for (const m of Array.isArray(raw.masks) ? raw.masks : []) {
    const hit = items.map((t, i) => Array.isArray(t.masks) && t.masks.includes(m.id) ? i : -1).filter(i => i >= 0);
    if (!m.on) items.splice(hit.length ? hit.at(-1) + 1 : items.length, 0, { id: newId(), kind: 'peel', of: [m.id] });
    items.splice(hit.length ? hit[0] : m.on ? items.length : items.length - 1, 0, m);
  }
  return { ...raw, v: 2, items };
}

// Put a peeled mask back, as if it had never been peeled off.
const unpeel = (items, id) => items.map(o => o.kind === 'peel' && o.of.includes(id) ? { ...o, of: o.of.filter(q => q !== id) } : o).filter(o => o.kind !== 'peel' || o.of.length);

// Check a project read from a file or from storage. Unknown or broken parts are dropped
// and numbers are kept in range, so a damaged file cannot break the app.
function readProject(raw) {
  if (raw?.v === 1 && Array.isArray(raw.layers)) raw = upgrade({ ...raw, layers: raw.layers.filter(t => t && typeof t === 'object'), masks: Array.isArray(raw.masks) ? raw.masks.filter(m => m && typeof m === 'object') : [] });
  if (raw?.v !== 2 || !Array.isArray(raw.items)) throw new Error('This is not a paint balloon project.');
  const num = (v, a, b, d) => Number.isFinite(v) ? clamp(v, a, b) : d;
  const hex = (v, d) => /^#[0-9a-f]{6}$/i.test(v) ? v : d;
  const id = v => typeof v === 'string' && /^\w{1,20}$/.test(v) ? v : newId();
  const p = blank();
  p.id = id(raw.id); p.name = String(raw.name || p.name).slice(0, 80);
  p.canvas = { format: Object.hasOwn(FORMATS, raw.canvas?.format) ? raw.canvas.format : '3:2', bg: hex(raw.canvas?.bg, '#f4f0e8') };
  if (raw.canvas?.format === 'custom') { const [w, h] = customSize(num(raw.canvas.w, ...SIDE, 2400), num(raw.canvas.h, ...SIDE, 1600)); Object.assign(p.canvas, { format: 'custom', w, h }); }
  if (Array.isArray(raw.colours)) p.colours = p.colours.map((_, i) => hex(raw.colours[i], null));
  p.items = raw.items.slice(0, 2500).map((o, i) => {
    if (!o || typeof o !== 'object') return null;
    const base = { id: id(o.id), kind: o.kind, n: num(o.n, 1, 1e5, i + 1), hidden: !!o.hidden };
    if (o.kind === 'balloon') return { ...base, colour: hex(o.colour, '#d3202a'),
      x: num(o.x, -3, 3, 0), y: num(o.y, -3, 3, .5), dir: num(o.dir, -10, 10, 0), slant: num(o.slant, 0, 1, 0),
      power: num(o.power, 0, 1, .6), size: num(o.size, 0, 1, .5), visc: num(o.visc, 0, 1, .35), skin: num(o.skin, 0, 1, .3),
      g: [num(o.g?.[0], -1, 1, 0), num(o.g?.[1], -1, 1, 1)], seed: num(o.seed, 0, 2 ** 31, 1) | 0 };
    if (o.kind === 'brush') {
      const strokes = Array.isArray(o.strokes) ? o.strokes.slice(0, 400).map(s => Array.isArray(s) ? s.slice(0, 3000).map(q => [num(q?.[0], -4, 4, 0), num(q?.[1], -4, 4, 0)]) : []).filter(s => s.length) : [];
      return strokes.length ? { ...base, colour: hex(o.colour, '#16151a'), x: num(o.x, -3, 3, 0), y: num(o.y, -3, 3, 0), size: num(o.size, 0, 1, .3), visc: num(o.visc, 0, 1, .6),
        g: [num(o.g?.[0], -1, 1, 0), num(o.g?.[1], -1, 1, 1)], seed: num(o.seed, 0, 2 ** 31, 1) | 0, strokes } : null;
    }
    if (o.kind === 'tape') return { ...base, x1: num(o.x1, -3, 3, 0), y1: num(o.y1, -3, 3, 0), x2: num(o.x2, -3, 3, 0), y2: num(o.y2, -3, 3, 1), w: num(o.w, .005, .5, .06) };
    if (o.kind === 'peel') return Array.isArray(o.of) ? { id: base.id, kind: 'peel', of: o.of.filter(q => typeof q === 'string') } : null;
    if (o.kind === 'cut' && o.shape === 'strip') return { ...base, shape: 'strip', x1: num(o.x1, -3, 3, 0), y1: num(o.y1, -3, 3, 0), x2: num(o.x2, -3, 3, 0), y2: num(o.y2, -3, 3, 1), w: num(o.w, .005, .5, .06) };
    if (o.kind === 'stencil' && o.shape === 'full') return { ...base, ...FULL };
    if (!['stencil', 'cut'].includes(o.kind) || !SHAPES.includes(o.shape)) return null;
    const pts = o.shape === 'outline' && Array.isArray(o.pts) ? o.pts.slice(0, 600).map(q => [num(q?.[0], -9, 9, 0), num(q?.[1], -9, 9, 0)]) : undefined;
    if (o.shape === 'outline' && (!pts || pts.length < 3)) return null;
    return { ...base, shape: o.shape, inside: !!o.inside, x: num(o.x, -3, 3, 0), y: num(o.y, -3, 3, .5), r: num(o.r, .001, 3, .2), rot: num(o.rot, -10, 10, 0), ...(pts && { pts }), ...(o.sx && { sx: num(o.sx, .01, 1, 1), sy: num(o.sy, .01, 1, 1) }) };
  }).filter(Boolean);
  const known = new Set(p.items.filter(isMask).map(m => m.id));
  p.items = p.items.map(o => o.kind === 'peel' ? { ...o, of: o.of.filter(q => known.has(q)) } : o).filter(o => o.kind !== 'peel' || o.of.length);
  p.count = p.items.reduce((a, o) => Math.max(a, o.n || 0), num(raw.count, 0, 1e6, 0));
  return p;
}

// Files are laid out for reading: indented, with lists of numbers on one line.
const writeProject = p => { const flat = list => list.replace(/\s+/g, ' '); return JSON.stringify(p, null, 2).replace(/\[[^\[\]{}"]*\]/g, flat).replace(/\[(\s*\[[^\[\]{}"]*\],?)+\s*\]/g, flat); };

// Undo and redo. `set(state)` is a finished change; `preview(state)` is a change still in
// progress, such as a slider being dragged, which becomes one single undo step.
function makeHistory(first, onChange) {
  let past = [], future = [], now = first, before = null;
  return {
    get now() { return now; }, get canUndo() { return past.length > 0; }, get canRedo() { return future.length > 0; },
    preview(s) { before ??= now; now = s; onChange(false); },
    set(s) { past.push(before ?? now); if (past.length > 500) past.shift(); before = null; future = []; now = s; onChange(true); },
    commit() { if (before && before !== now) this.set(now); before = null; },
    cancel() { if (before) { now = before; before = null; onChange(true); } }, // forget a change in progress
    undo() { this.commit(); if (past.length) { future.push(now); now = past.pop(); onChange(true); } },
    redo() { this.commit(); if (future.length) { past.push(now); now = future.pop(); onChange(true); } },
    load(s) { past = []; future = []; before = null; now = s; onChange(true); },
  };
}

// Paintings kept in this browser. Every method copes with storage being blocked or full.
const shelf = {
  key: 'paint-balloon:',
  list() {
    const out = [];
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(this.key + 'p:')) { const e = JSON.parse(localStorage[k]); out.push({ id: k.slice(this.key.length + 2), name: String(e.project.name), at: Number(e.at) || 0, thumb: String(e.thumb || '') }); } } } catch { }
    return out.sort((a, b) => b.at - a.at);
  },
  save(project, thumb) { try { localStorage.setItem(this.key + 'p:' + project.id, JSON.stringify({ at: Date.now(), thumb, project })); localStorage.setItem(this.key + 'last', project.id); return true; } catch { return false; } },
  has(id) { try { return localStorage.getItem(this.key + 'p:' + id) !== null; } catch { return false; } },
  open(id) { return readProject(JSON.parse(localStorage.getItem(this.key + 'p:' + id)).project); },
  remove(id) { try { localStorage.removeItem(this.key + 'p:' + id); } catch { } },
  last() { try { return this.open(localStorage.getItem(this.key + 'last')); } catch { return null; } },
};

// Hand a file to the person: through claude.ai when the app runs there, otherwise as a normal download.
const hosted = window.claude?.use ? window.claude.use('downloads') : null;
async function giveFile(filename, blob) {
  if (hosted) { const d = await hosted; if (!d) throw plain('Files cannot be saved here. Please open the app in its own tab.'); return d.save({ filename, data: blob }); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
