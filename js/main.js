import { createExperience } from './experience.js';
import { createSlider } from './slider.js';

// Midnight, December 10 2026, in the viewer's own time zone.
// Preview helpers:  ?celebrate  -> jump straight to the birthday
//                   ?in=10      -> countdown that ends in 10 seconds
const params = new URLSearchParams(location.search);
let target = new Date(2026, 11, 10, 0, 0, 0, 0).getTime();
if (params.has('in')) target = Date.now() + Math.max(0, Number(params.get('in')) || 0) * 1000;
const forceCelebrate = params.has('celebrate');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = (s) => document.querySelector(s);
const body = document.body;
const countdownView = $('#countdownView');
const celebrateView = $('#celebrateView');
const timerEl = $('#timer');
const hint = $('#hint');

document.querySelectorAll('.reveal-up').forEach((el, i) => el.style.setProperty('--d', `${0.35 + i * 0.12}s`));

/* ---------------- 3D stage ---------------- */
let exp = null;
try {
  exp = await createExperience($('#scene'), { reducedMotion });
} catch (err) {
  console.warn('WebGL unavailable, using the CSS background instead.', err);
  body.classList.add('no-webgl');
}
$('#scene').addEventListener('webglcontextlost', () => body.classList.add('no-webgl'));

/* ---------------- slides ---------------- */
const slider = createSlider({
  slider: $('#slider'),
  track: $('#track'),
  progress: $('#progress'),
  onChange(i) {
    if (i > 0) hint.classList.add('gone');
  },
});

$('#replay').addEventListener('click', () => {
  slider.go(0);
  flash();
  exp?.rebloom();
});

document.addEventListener('keydown', (e) => {
  if (celebrateView.hidden) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') slider.next();
  if (e.key === 'ArrowLeft' || e.key === 'PageUp') slider.prev();
});

function flash() {
  const f = $('#flash');
  f.classList.remove('go');
  void f.offsetWidth;
  f.classList.add('go');
}

/* ---------------- countdown ---------------- */
const pad = (n) => String(n).padStart(2, '0');
const nums = Object.fromEntries(
  [...timerEl.querySelectorAll('.cell')].map((c) => [c.dataset.unit, c.querySelector('.num')]),
);

function setDigits(el, str) {
  const cur = el.lastElementChild;
  if (cur && cur.textContent === str) return;
  el.querySelectorAll('.out').forEach((n) => n.remove());
  if (cur) {
    cur.classList.remove('in');
    cur.classList.add('out');
    setTimeout(() => cur.remove(), 600);
  }
  const next = document.createElement('span');
  next.className = 'in';
  next.textContent = str;
  el.appendChild(next);
}

let timerId = 0;
let lastLabel = '';
function tick() {
  const ms = target - Date.now();
  if (ms <= 0) {
    setDigits(nums.s, '00');
    celebrate();
    return;
  }
  const total = Math.ceil(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  setDigits(nums.d, pad(d));
  setDigits(nums.h, pad(h));
  setDigits(nums.m, pad(m));
  setDigits(nums.s, pad(s));
  timerEl.classList.toggle('final-ten', total <= 10);
  const label = `${d} days, ${h} hours and ${m} minutes until December 10`;
  if (label !== lastLabel) {
    timerEl.setAttribute('aria-label', label);
    lastLabel = label;
  }
}

/* ---------------- the big moment ---------------- */
let celebrated = false;
function showSlides() {
  celebrateView.hidden = false;
  celebrateView.classList.add('is-entering');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    celebrateView.classList.remove('is-entering');
    slider.go(0, { instant: true });
  }));
}

function celebrate({ instant = false } = {}) {
  if (celebrated) return;
  celebrated = true;
  clearInterval(timerId);
  body.classList.add('celebrating');
  exp?.setMode('celebrate');
  if (instant) {
    countdownView.hidden = true;
    setTimeout(() => exp?.burst(), 1900);
    setTimeout(showSlides, 900);
    return;
  }
  countdownView.classList.add('is-leaving');
  flash();
  setTimeout(() => exp?.burst(), 1500);
  setTimeout(() => {
    countdownView.hidden = true;
    showSlides();
  }, 1700);
}

/* ---------------- boot ---------------- */
const birthday = forceCelebrate || Date.now() >= target;
if (birthday) countdownView.hidden = true;
else exp?.setMode('countdown');
exp?.start();

// Keep the loader up until fonts are in and the first frames have rendered,
// so the one-off shader compile never shows as a stutter.
await Promise.race([
  Promise.all([document.fonts?.ready, exp?.ready]),
  new Promise((r) => setTimeout(r, 4000)),
]);
requestAnimationFrame(() => body.classList.add('is-ready'));

if (birthday) {
  celebrate({ instant: true });
} else {
  tick();
  timerId = setInterval(tick, 200);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !celebrated) tick(); });
}
