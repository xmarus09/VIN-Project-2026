// PROJECT. What a painting is, how it changes and where it is kept.
// A painting is plain data: canvas settings, masks and balloon layers (bottom to top).
// Objects are never changed in place; every edit makes a new state, which is what makes
// undo and redo simple: they just step through earlier states.
'use strict';
const FORMATS = { '3:2': 1.5, '16:9': 16 / 9, '1:1': 1, '2:3': 2 / 3 };
const SHAPES = ['circle', 'square', 'triangle', 'star', 'heart', 'drop', 'outline'];
const newId = () => Math.random().toString(36).slice(2, 10);
const blank = () => ({ v: 1, id: newId(), name: 'Untitled painting', count: 0, canvas: { format: '3:2', bg: '#f4f0e8' }, masks: [], layers: [] });

// Check a project read from a file or from storage. Unknown or broken parts are dropped
// and numbers are kept in range, so a damaged file cannot break the app.
function readProject(raw) {
  if (!raw || raw.v !== 1 || !Array.isArray(raw.layers)) throw new Error('This is not a paint balloon project.');
  const num = (v, a, b, d) => Number.isFinite(v) ? clamp(v, a, b) : d;
  const hex = (v, d) => /^#[0-9a-f]{6}$/i.test(v) ? v : d;
  const id = v => typeof v === 'string' && /^\w{1,20}$/.test(v) ? v : newId();
  const p = blank();
  p.id = id(raw.id); p.name = String(raw.name || p.name).slice(0, 80);
  p.canvas = { format: Object.hasOwn(FORMATS, raw.canvas?.format) ? raw.canvas.format : '3:2', bg: hex(raw.canvas?.bg, '#f4f0e8') };
  p.masks = (Array.isArray(raw.masks) ? raw.masks : []).slice(0, 200).map(m => {
    const base = { id: id(m?.id), n: num(m?.n, 1, 1e5, 1), on: !!m?.on };
    if (m?.kind === 'tape') return { ...base, kind: 'tape', x1: num(m.x1, -3, 3, 0), y1: num(m.y1, -3, 3, 0), x2: num(m.x2, -3, 3, 0), y2: num(m.y2, -3, 3, 1), w: num(m.w, .005, .5, .06) };
    if (m?.kind !== 'stencil' || !SHAPES.includes(m.shape)) return null;
    const pts = m.shape === 'outline' && Array.isArray(m.pts) ? m.pts.slice(0, 600).map(q => [num(q?.[0], -9, 9, 0), num(q?.[1], -9, 9, 0)]) : undefined;
    if (m.shape === 'outline' && (!pts || pts.length < 3)) return null;
    return { ...base, kind: 'stencil', shape: m.shape, inside: !!m.inside, x: num(m.x, -3, 3, 0), y: num(m.y, -3, 3, .5), r: num(m.r, .01, 3, .2), rot: num(m.rot, -10, 10, 0), ...(pts && { pts }) };
  }).filter(Boolean);
  const known = new Set(p.masks.map(m => m.id));
  p.layers = raw.layers.slice(0, 2000).filter(t => t && typeof t === 'object').map((t, i) => ({
    id: id(t.id), n: num(t.n, 1, 1e5, i + 1), hidden: !!t.hidden, colour: hex(t.colour, '#d3202a'),
    x: num(t.x, -3, 3, 0), y: num(t.y, -3, 3, .5), dir: num(t.dir, -10, 10, 0), slant: num(t.slant, 0, 1, 0),
    power: num(t.power, 0, 1, .6), size: num(t.size, 0, 1, .5), visc: num(t.visc, 0, 1, .35), skin: num(t.skin, 0, 1, .3),
    g: [num(t.g?.[0], -1, 1, 0), num(t.g?.[1], -1, 1, 1)], seed: num(t.seed, 0, 2 ** 31, 1) | 0,
    masks: (Array.isArray(t.masks) ? t.masks : []).filter(m => known.has(m)),
  }));
  p.count = Math.max(num(raw.count, 0, 1e6, 0), ...p.layers.map(t => t.n), ...p.masks.map(m => m.n), 0);
  return p;
}

// Undo and redo. `set(state)` is a finished change; `preview(state)` is a change still in
// progress, such as a slider being dragged, which becomes one single undo step.
function makeHistory(first, onChange) {
  let past = [], future = [], now = first, before = null;
  return {
    get now() { return now; }, get canUndo() { return past.length > 0; }, get canRedo() { return future.length > 0; },
    preview(s) { before ??= now; now = s; onChange(false); },
    set(s) { past.push(before ?? now); if (past.length > 500) past.shift(); before = null; future = []; now = s; onChange(true); },
    commit() { if (before && before !== now) this.set(now); before = null; },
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
  open(id) { return readProject(JSON.parse(localStorage.getItem(this.key + 'p:' + id)).project); },
  remove(id) { try { localStorage.removeItem(this.key + 'p:' + id); } catch { } },
  last() { try { return this.open(localStorage.getItem(this.key + 'last')); } catch { return null; } },
};

// Hand a file to the person: through claude.ai when the app runs there, otherwise as a normal download.
const hosted = window.claude?.use ? window.claude.use('downloads') : null;
async function giveFile(filename, blob) {
  if (hosted) { const d = await hosted; if (!d) throw new Error('Saving files is not available in this view.'); return d.save({ filename, data: blob }); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
