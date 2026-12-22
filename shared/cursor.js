/* The site's cursor dot (same behaviour as main.js), for /archive and /catalogue. */
(function () {
  'use strict';
  const dot = document.createElement('div');
  dot.id = 'cursor-dot';
  document.body.appendChild(dot);
  const move = (x, y) => { dot.style.left = (x - 8) + 'px'; dot.style.top = (y - 8) + 'px'; };
  window.addEventListener('mousemove', (ev) => {
    move(ev.clientX, ev.clientY);
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    dot.classList.toggle('hover', !!(el && el.closest('a, button, img, p, h1, h2, h3, li, label, input, select, textarea')));
  }, { passive: true });
  window.addEventListener('mousedown', () => { dot.classList.remove('hover'); dot.classList.add('press'); });
  window.addEventListener('mouseup', () => dot.classList.remove('press'));
})();
