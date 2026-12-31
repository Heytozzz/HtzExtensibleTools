import { clockText, deltaText } from './core.js';
import { drawWheel, spinAngle } from './wheel.js';
import { overlayLink } from './link.js';

const params = new URLSearchParams(location.search);
const type = params.get('type');
const room = params.get('room') || '';
const root = document.getElementById('root');
const KEY = `htz_ext_overlay_${room}`;
const el = (tag, id, cls = '') => { const e = document.createElement(tag); if (id) e.id = id; e.className = cls; return e; };

let state = null;
let endsAt = 0; // on this computer's own clock
let spin = null; // { data, startedAt }
let lastFeed = null;
const left = () => (state.running ? Math.max(0, (endsAt - Date.now()) / 1000) : state.left);

const views = {
  timer() {
    const box = el('div', 'timer', 'card');
    const pop = el('div', 'pop');
    const clock = el('div', 'clock');
    const label = el('div', 'label');
    box.append(pop, clock, label);
    root.append(box);
    setInterval(() => {
      if (!state) return;
      const text = clockText(left());
      clock.textContent = text;
      clock.className = `${text.length > 8 ? 'long' : ''} ${left() < 600 ? 'low' : ''}`;
      label.textContent = state.ended ? '¡Terminó el extensible!' : state.running ? state.look.label : 'En pausa';
      label.hidden = !label.textContent;
    }, 200);
    return () => {
      const top = state.feed[0];
      const mark = top ? `${top.id}|${top.sec}` : '';
      if (lastFeed !== null && top && mark !== lastFeed && Date.now() - top.at < 15000) {
        pop.textContent = deltaText(top.sec);
        pop.className = top.sec < 0 ? 'neg' : '';
        void pop.offsetWidth;
        pop.classList.add('go');
      }
      lastFeed = mark;
    };
  },
  wheel() {
    const box = el('div', 'wheelBox', 'off');
    const canvas = el('canvas', 'wheel');
    const msg = el('div', 'msg', 'card');
    box.append(canvas, msg);
    root.append(box);
    let drawn = '';
    const frame = () => {
      requestAnimationFrame(frame);
      if (!state) return;
      const { look } = state;
      box.classList.toggle('off', look.autoHideWheel && !state.spin);
      const elapsed = spin ? Date.now() - spin.startedAt : 0;
      const turning = spin && elapsed < spin.data.ms;
      if (spin) {
        const who = spin.data.who ? ` por ${spin.data.who}` : '';
        msg.textContent = turning ? `${spin.data.wheelName}${who}` : `${deltaText(spin.data.segs[spin.data.index].min * 60)}${who}`;
      } else msg.textContent = '';
      const key = `${spin?.data.id}|${turning}|${look.palette}|${canvas.clientWidth}|${JSON.stringify(state.idle.segs)}`;
      if (!turning && key === drawn) return;
      drawn = key;
      if (spin) drawWheel(canvas, spin.data.segs, spinAngle(spin.data, elapsed), look.palette);
      else drawWheel(canvas, state.idle.segs, -0.8, look.palette);
    };
    document.fonts?.ready.then(() => { drawn = ''; });
    frame();
    return () => {};
  },
  feed() {
    const list = el('div', 'feed');
    root.append(list);
    return () => {
      const known = new Set([...list.children].map((c) => c.dataset.id));
      list.replaceChildren(...state.feed.slice(0, state.look.feedCount).map((f) => {
        const row = el('div', '', `card${known.size && !known.has(f.id) ? ' new' : ''}`);
        row.dataset.id = f.id;
        const a = el('span'); const b = el('b', '', f.sec < 0 ? 'neg' : '');
        a.textContent = f.why; b.textContent = deltaText(f.sec);
        row.append(a, b);
        return row;
      }));
    };
  },
};

if (!views[type] || !room) {
  const p = el('p', '', 'help card');
  p.textContent = 'Copia el enlace completo desde la pestaña Overlays del panel.';
  root.append(p);
} else {
  const update = views[type]();
  const apply = (m, fromCache) => {
    state = m;
    endsAt = fromCache || Date.now() + m.left * 1000;
    if (!m.spin) spin = null;
    // Once started, a spin follows its own clock: later messages do not make it jump
    else if (spin?.data.id !== m.spin.id) spin = { data: m.spin, startedAt: Date.now() - m.spin.elapsed };
    document.body.classList.toggle('bare', !m.look.panel);
    update();
  };
  // If OBS starts before the panel, the clock goes on from the last thing it knew
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (c) apply({ ...c.m, spin: null }, c.endsAt);
  } catch (e) { /* nothing saved */ }
  overlayLink(room, (m) => {
    apply(m);
    try { localStorage.setItem(KEY, JSON.stringify({ m, endsAt })); } catch (e) { /* no storage */ }
  });
}
