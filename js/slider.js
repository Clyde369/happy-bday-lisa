// Story-style swipe slider: drag/flick, tap the left/right side, arrow keys,
// or tap a progress segment.
export function createSlider({ slider, track, progress, onChange }) {
  const slides = [...track.children];
  const last = slides.length - 1;
  let index = -1;

  slides.forEach((s) => s.querySelectorAll('.r').forEach((el, i) => el.style.setProperty('--i', i)));

  const segs = slides.map((_, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-label', `Slide ${i + 1} of ${slides.length}`);
    b.innerHTML = '<i></i>';
    b.addEventListener('click', () => go(i));
    progress.appendChild(b);
    return b;
  });

  function go(i, { instant = false } = {}) {
    i = Math.max(0, Math.min(last, i));
    if (instant) track.classList.add('dragging');
    track.style.transform = `translate3d(${-i * 100}%, 0, 0)`;
    if (instant) {
      void track.offsetWidth;
      track.classList.remove('dragging');
    }
    if (i === index) return;
    index = i;
    slides.forEach((s, k) => {
      const on = k === i;
      s.classList.toggle('is-active', on);
      s.setAttribute('aria-hidden', on ? 'false' : 'true');
      s.inert = !on;
    });
    segs.forEach((b, k) => {
      b.classList.toggle('done', k < i);
      b.classList.toggle('active', k === i);
      b.setAttribute('aria-selected', k === i ? 'true' : 'false');
    });
    onChange?.(i, slides[i]);
  }

  let down = false;
  let pid = null;
  let sx = 0;
  let sy = 0;
  let dx = 0;
  let t0 = 0;
  let lock = null;

  slider.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    down = true;
    pid = e.pointerId;
    sx = e.clientX;
    sy = e.clientY;
    dx = 0;
    lock = null;
    t0 = performance.now();
  });

  slider.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== pid) return;
    const mx = e.clientX - sx;
    const my = e.clientY - sy;
    if (!lock && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
      lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
      if (lock === 'x') {
        try { slider.setPointerCapture(pid); } catch { /* ignore */ }
        track.classList.add('dragging');
      }
    }
    if (lock !== 'x') return;
    dx = mx;
    if ((index === 0 && dx > 0) || (index === last && dx < 0)) dx *= 0.32;
    track.style.transform = `translate3d(calc(${-index * 100}% + ${dx}px), 0, 0)`;
  });

  const end = (e) => {
    if (!down || e.pointerId !== pid) return;
    down = false;
    track.classList.remove('dragging');
    if (lock === 'x') {
      const w = slider.clientWidth || window.innerWidth;
      const v = dx / Math.max(1, performance.now() - t0);
      if (dx < -w * 0.16 || v < -0.45) go(index + 1);
      else if (dx > w * 0.16 || v > 0.45) go(index - 1);
      else go(index);
    } else if (lock === null && e.type === 'pointerup') {
      if (e.target.closest('button')) return;
      const r = slider.getBoundingClientRect();
      const x = (e.clientX - r.left) / Math.max(1, r.width);
      if (x > 0.58) go(index + 1);
      else if (x < 0.3) go(index - 1);
    }
  };
  slider.addEventListener('pointerup', end);
  slider.addEventListener('pointercancel', end);

  return {
    go,
    next: () => go(index + 1),
    prev: () => go(index - 1),
    get index() { return index; },
  };
}
