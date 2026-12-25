// PHONE. The layout for small touch screens. The parts of the window are the same as on a
// computer; here they are moved into a bar and panels at the bottom, one panel at a time.
// On a computer with a mouse nothing in this file changes anything.
'use strict';
const Phone = (() => {
  const $ = id => document.getElementById(id), root = document.documentElement;
  const finger = matchMedia('(pointer:coarse)'), little = matchMedia('(pointer:coarse) and (max-width:640px),(pointer:coarse) and (max-height:500px)');
  const touch = finger.matches, places = new Map(); // moved part -> the mark left where it came from
  const MOVES = () => [[$('colours').parentElement, 'strip'], [$('shapes'), 'strip'], [$('tapew').closest('.sliders'), 'strip'],
    [$('name'), 'menu'], [$('new').parentElement, 'menu'], [$('canvasbox'), 'menu'], [$('sound'), 'menu'], [$('help'), 'menu']];
  let open = '', from = '';

  // Open a panel: 'settings', 'layers' or 'menu'; the same one again, or '', closes it
  function show(name) {
    from = open; open = name; root.dataset.panel = name;
    document.querySelectorAll('[data-open]').forEach(b => b.setAttribute('aria-expanded', b.dataset.open === name));
  }
  function arrange() {
    const on = little.matches; root.classList.toggle('phone', on);
    if (on === places.size > 0) return;
    if (on) for (const [part, to] of MOVES()) { const mark = document.createComment(''); part.before(mark); places.set(part, mark); $(to).append(part); }
    else { places.forEach((mark, part) => mark.replaceWith(part)); places.clear(); }
    show(on && innerWidth > innerHeight ? 'settings' : '');
  }

  if (touch) {
    root.classList.add('touch');
    document.querySelectorAll('[data-touch]').forEach(p => { p.textContent = p.dataset.touch; });
    $('filein').removeAttribute('accept'); // many phones do not know this type of file and would refuse to pick it
    $('vpx').value = '1280';
  }
  document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => show(open === b.dataset.open ? '' : b.dataset.open));
  $('menu').addEventListener('click', e => { if (e.target.closest('button') && e.target.id !== 'sound') show(''); });
  arrange(); little.addEventListener('change', arrange);
  matchMedia('(orientation:landscape)').addEventListener('change', e => { if (places.size && e.matches && !open) show('settings'); }); // held sideways there is room beside the canvas

  return {
    touch, get small() { return little.matches; },
    say: (mouse, fingers) => touch ? fingers : mouse,
    editing(on) { if (places.size) show(on ? 'settings' : from === 'layers' ? 'layers' : open); }, // a layer was chosen in the list, or let go
  };
})();
