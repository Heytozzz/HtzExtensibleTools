import { clockText, deltaText } from './core.js';
import { drawWheel, spinAngle, PALETTES } from './wheel.js';
import { overlayLink } from './link.js';

const params = new URLSearchParams(location.search);
const type = params.get('type');
const room = params.get('room') || '';
const root = document.getElementById('root');
const KEY = `htz_ext_overlay_${room}`;
const el = (tag, id, cls = '') => { const e = document.createElement(tag); if (id) e.id = id; e.className = cls; return e; };

let state = null;
let endsAt = 0; // on this computer's own clock
let gotAt = 0; // when the last message arrived
let spin = null; // { data, startedAt }
let lastFeed = null;
// Seconds of something that was `ms` away when the last message arrived
const countdown = (ms) => Math.max(0, Math.ceil((ms - (Date.now() - gotAt)) / 1000));
const short = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec} s`);
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
const NUM = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 });
const ran = () => state.ran + (state.running ? Math.min(state.left, (Date.now() - gotAt) / 1000) : 0);

// Keeps one row per item, by id, so that only new ones are animated
function rows(box, items, make, fill) {
  const old = new Map([...box.children].map((c) => [c.dataset.id, c]));
  const first = !box.dataset.ready;
  box.dataset.ready = '1';
  // Rows stay in the page and are only moved when the order changes: taking one out and putting it
  // back would start its animation again with every message
  items.forEach((it, i) => {
    const id = String(it.id);
    let row = old.get(id);
    old.delete(id);
    if (!row) {
      row = make();
      row.dataset.id = id;
      if (!first) row.classList.add('new');
      row.addEventListener('animationend', () => row.classList.remove('new'));
    }
    if (box.children[i] !== row) box.insertBefore(row, box.children[i] || null);
    fill(row, it);
  });
  old.forEach((row) => row.remove());
}
const pair = () => { const r = el('div', '', 'line'); r.append(el('span'), el('b')); return r; };
// A table of names with a bar, for rankings and damage
function table(box, items, text) {
  const top = Math.max(1, ...items.map((x) => x.value));
  rows(box, items, () => { const r = pair(); r.prepend(el('i')); return r; }, (r, it) => {
    r.children[0].style.width = `${(it.value / top) * 100}%`;
    put(r.children[1], `${it.pos}. ${it.name}`);
    put(r.children[2], text(it.value));
  });
}
const placed = (list, key) => list.slice(0, state.look.rankCount).map((p, i) => ({ id: p.name, name: p.name, value: p[key], pos: i + 1 }));
function panel(title) {
  const box = el('div', '', 'card panel');
  const h = el('h2');
  h.textContent = title;
  const body = el('div', '', 'body');
  box.append(h, body);
  root.append(box);
  return { box, h, body };
}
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
      label.textContent = state.ended ? '¡Terminó el extensible!' : !state.running ? 'En pausa'
        : state.happy && countdown(state.happy.left) ? `Hora feliz x${state.happy.mult} · ${short(countdown(state.happy.left))}`
          : [state.look.label, state.look.showRan && `${clockText(ran())} ${state.look.ranLabel}`].filter(Boolean).join(' · ');
      label.classList.toggle('happy', !!state.happy && state.running);
      label.hidden = !label.textContent;
    }, 200);
    return () => {
      const top = state.feed[0];
      const mark = top ? `${top.id}|${top.sec}` : '';
      if (lastFeed !== null && top && mark !== lastFeed && top.age < 15000) {
        pop.textContent = deltaText(top.sec);
        pop.className = top.sec < 0 ? 'neg' : '';
        void pop.offsetWidth;
        pop.classList.add('go');
      }
      lastFeed = mark;
    };
  },
  elapsed() {
    const box = el('div', 'elapsed', 'card');
    const clock = el('div', 'clock');
    const label = el('div', 'label');
    box.append(clock, label);
    root.append(box);
    setInterval(() => {
      if (!state) return;
      const text = clockText(Math.floor(ran()));
      put(clock, text);
      clock.className = text.length > 8 ? 'long' : '';
      put(label, state.look.ranLabel);
      label.hidden = !state.look.ranLabel;
    }, 200);
    return () => {};
  },
  rank() {
    const p = panel('Más tiempo añadido');
    return () => { p.box.hidden = !state.rank.length; table(p.body, placed(state.rank, 'sec'), deltaText); };
  },
  talk() {
    const p = panel('Más comentarios');
    return () => { p.box.hidden = !state.talkers.length; table(p.body, placed(state.talkers, 'n'), (n) => NUM.format(n)); };
  },
  goals() {
    const p = panel('Metas');
    return () => {
      p.box.hidden = !state.goals.length;
      rows(p.body, state.goals, () => { const r = pair(); r.prepend(el('i')); return r; }, (r, g) => {
        const unit = g.type === 'money' ? ` ${String(g.currency).toUpperCase()}` : g.type === 'hours' ? ' h' : '';
        r.children[0].style.width = `${Math.min(100, (g.now / (g.target || 1)) * 100)}%`;
        put(r.children[1], g.name);
        put(r.children[2], g.done ? '¡Cumplida!' : `${NUM.format(g.now)} / ${NUM.format(g.target)}${unit}`);
        r.classList.toggle('win', g.done);
      });
    };
  },
  poll() {
    const p = panel('');
    const foot = el('p', '', 'foot');
    p.box.append(foot);
    p.box.hidden = true;
    setInterval(() => {
      const q = state?.poll;
      if (q) put(foot, q.over ? q.over.text : `Escribe el número en el chat · ${short(countdown(q.left))}`);
    }, 200);
    return () => {
      const q = state.poll;
      p.box.hidden = !q;
      if (!q) return;
      put(p.h, q.q);
      const total = q.counts.reduce((a, b) => a + b, 0);
      rows(p.body, q.opts.map((text, i) => ({ id: `${q.id}-${i}`, text, i })), () => { const r = pair(); r.prepend(el('i')); return r; }, (r, o) => {
        const pct = total ? Math.round((q.counts[o.i] / total) * 100) : 0;
        r.children[0].style.width = `${pct}%`;
        put(r.children[1], `${o.i + 1}. ${o.text}`);
        put(r.children[2], `${pct}% (${q.counts[o.i]})`);
        r.classList.toggle('win', q.over?.win === o.i);
      });
    };
  },
  game() {
    const p = panel('');
    const big = el('div', 'big');
    const bar = el('div', 'hp');
    const fill = el('i');
    bar.append(fill);
    const foot = el('p', '', 'foot');
    p.body.append(big, bar);
    p.box.append(foot);
    p.box.hidden = true;
    const draw = () => {
      const g = state?.game;
      p.box.hidden = !g;
      if (!g) return;
      put(p.h, g.title);
      const boss = g.type === 'boss'; const teams = g.type === 'teams';
      bar.hidden = !boss && !teams;
      bar.className = teams ? 'teams' : '';
      fill.style.width = `${boss ? (g.hp / g.max) * 100 : g.pa + g.pb ? (g.pa / (g.pa + g.pb)) * 100 : 50}%`;
      big.classList.toggle('small', g.type === 'trivia');
      put(big, boss ? `${NUM.format(g.hp)} / ${NUM.format(g.max)}` : teams ? `${g.a} ${g.pa} – ${g.pb} ${g.b}` : g.type === 'number' ? `${g.lo} – ${g.hi}` : g.shown);
      const how = { boss: 'Escribe !atacar', teams: `Escribe ${g.ca} o ${g.cb}`, number: 'Escribe un número', word: 'Escribe la palabra ordenada', trivia: 'Escribe la respuesta' }[g.type];
      put(foot, g.over ? `${g.over.text}${g.over.sec ? ` (${deltaText(g.over.sec)})` : ''}` : `${how}${g.left ? ` · ${short(countdown(g.left))}` : ''}`);
    };
    setInterval(draw, 200);
    return draw;
  },
  hits() {
    const p = panel('Daño al jefe');
    const live = el('div', '', 'live');
    p.box.append(live);
    p.box.hidden = true;
    return () => {
      const g = state.game;
      p.box.hidden = g?.type !== 'boss';
      if (p.box.hidden) { live.replaceChildren(); delete live.dataset.ready; return; }
      put(p.h, `Daño a ${g.title}`);
      table(p.body, placed(g.top, 'n'), (n) => NUM.format(n));
      rows(live, state.hits.slice(-state.look.hitCount), pair, (r, h) => {
        put(r.children[0], h.who);
        put(r.children[1], `−${NUM.format(h.dmg)}${h.big ? ' ¡fuerte!' : ''}`);
        r.classList.toggle('crit', h.big);
      });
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
    return () => rows(list, state.feed.slice(0, state.look.feedCount), () => { const r = el('div', '', 'card'); r.append(el('span'), el('b')); return r; }, (r, f) => {
      put(r.children[0], f.why);
      put(r.children[1], deltaText(f.sec));
      r.children[1].className = f.sec < 0 ? 'neg' : '';
    });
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
    gotAt = Date.now();
    endsAt = fromCache || Date.now() + m.left * 1000;
    if (!m.spin) spin = null;
    // Once started, a spin follows its own clock: later messages do not make it jump
    else if (spin?.data.id !== m.spin.id) spin = { data: m.spin, startedAt: Date.now() - m.spin.elapsed };
    document.body.classList.toggle('bare', !m.look.panel);
    document.body.style.setProperty('--accent', (PALETTES[m.look.palette] || PALETTES.red).accent);
    update();
  };
  // If OBS starts before the panel, the clock goes on from the last thing it knew
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (c) apply({ ...c.m, spin: null, poll: null, game: null, happy: null, ran: c.m.ran + (c.m.running ? (Date.now() - c.at) / 1000 : 0) }, c.endsAt);
  } catch (e) { /* nothing saved */ }
  let savedAt = 0;
  overlayLink(room, (m) => {
    apply(m);
    if (Date.now() - savedAt < 3000) return; // during a game there are several messages per second
    savedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify({ m, endsAt, at: Date.now() })); } catch (e) { /* no storage */ }
  });
}
