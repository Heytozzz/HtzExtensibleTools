// Clock, time rules, wheels and history. No DOM and no network, so it can be tested with Node.
// Every function takes the state and, where time matters, the current time in ms.

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clampNum = (v, min, max, fallback = min) => {
  const n = v === '' || v === null ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
// Card names are compared without case, accents or repeated spaces
export const normName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

const HISTORY_MAX = 1500;

// Latest hits to the boss, newest last. They are not saved: after a reload the list starts empty.
export const hits = [];
export function showHit(item) {
  hits.push({ id: uid(), ...item });
  if (hits.length > 25) hits.shift();
}
const SEEN_MAX = 600;

export function defaultWheel(name = 'Ruleta del tiempo') {
  return {
    id: uid(),
    name,
    cards: ['Ruleta del tiempo'],
    seconds: 6,
    segs: [[1, 30], [5, 30], [10, 20], [-5, 10], [30, 8], [60, 2]].map(([min, weight]) => ({ min, weight })),
  };
}

const DEFAULT_TRIVIA = `¿Cuál es el planeta más grande del sistema solar? | Júpiter
¿Cuántos lados tiene un hexágono? | 6 | seis
¿En qué año llegó el ser humano a la Luna? | 1969
¿Cuál es el océano más grande? | Pacífico | Océano Pacífico
¿Qué gas necesitan las plantas para la fotosíntesis? | Dióxido de carbono | CO2
¿Cuál es el metal líquido a temperatura ambiente? | Mercurio
¿Quién escribió Don Quijote de la Mancha? | Cervantes | Miguel de Cervantes
¿Cuántas cuerdas tiene una guitarra clásica? | 6 | seis
¿Cuál es la capital de Australia? | Canberra
¿De qué color es la caja negra de un avión? | Naranja
¿Cuántos corazones tiene un pulpo? | 3 | tres
¿Cuál es el hueso más largo del cuerpo humano? | Fémur`;

export function defaultState() {
  return {
    v: 1,
    clock: { left: 4 * 3600, ran: 0, running: false, since: 0, ended: false },
    startHours: 4,
    startMinutes: 0,
    rules: {
      sub1: 5, sub2: 10, sub3: 25, gift1: 5, gift2: 10, gift3: 25,
      bitsPer: 100, bitsMin: 1, chestMin: 3,
      tips: [{ currency: 'USD', per: 1, min: 1 }, { currency: 'MXN', per: 20, min: 1 }, { currency: 'EUR', per: 1, min: 1 }],
      wholeBlocks: false,
      revive: true,
    },
    capHours: 0, // 0 = no limit
    wheels: [defaultWheel()],
    queue: [], // { wheelId, who, src, test }
    spin: null, // the spin being shown; its result is already decided
    history: [],
    seen: [], // ids of events already counted
    cards: [], // names of the Streamloots cards seen, newest first
    mods: { on: true, prefix: '!ext', allMods: true, names: '', maxMin: 60 },
    look: {
      palette: 'red', panel: true, label: 'para el final', autoHideWheel: true, feedCount: 3,
      showRan: false, ranLabel: 'transcurrido', rankCount: 5, hitCount: 8,
    },
    happy: { minutes: 15, mult: 2, until: 0, test: false },
    people: {}, // time added by each person: { key: { name, sec } }
    totals: { subs: 0, bits: 0, money: {} },
    goals: [], // { id, name, type: subs | bits | money | hours, target, currency, reward, done }
    chatters: {}, // messages written by each person: { key: { name, n, last } }
    talkCfg: { gap: 0, skip: '' },
    pollCfg: { q: '¿Qué hacemos con el reloj?', seconds: 60, opts: [{ text: 'Sumar 10 minutos', act: 'min', min: 10 }, { text: 'Girar la ruleta', act: 'wheel', min: 0 }, { text: 'Hora feliz', act: 'happy', min: 0 }] },
    poll: null,
    gameCfg: {
      boss: { name: 'Jefe del chat', hp: 1000, seconds: 0, cooldown: 3, perMin: 10, win: 10, lose: 0 },
      word: { list: 'ruleta, directo, extensible, victoria, partida, maratón, aventura, teclado, comunidad, madrugada, campeón, desafío, estrella, tormenta, misterio', win: 3, seconds: 120 },
      number: { max: 100, win: 3, seconds: 180 },
      trivia: { list: DEFAULT_TRIVIA, win: 3, seconds: 45 },
      teams: { a: 'Rojo', b: 'Azul', seconds: 90, cooldown: 2, win: 5 },
    },
    game: null,
  };
}

// Fills in whatever an older saved state lacks and drops what cannot be used
export function loadState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const s = { ...base, ...raw };
  ['clock', 'rules', 'mods', 'look', 'happy', 'totals', 'talkCfg', 'pollCfg'].forEach((k) => { s[k] = { ...base[k], ...(raw[k] || {}) }; });
  s.gameCfg = Object.fromEntries(Object.entries(base.gameCfg).map(([k, v]) => [k, { ...v, ...(raw.gameCfg?.[k] || {}) }]));
  ['queue', 'history', 'seen', 'cards', 'goals'].forEach((k) => { if (!Array.isArray(s[k])) s[k] = []; });
  if (!Array.isArray(s.wheels) || !s.wheels.length) s.wheels = base.wheels;
  if (!Array.isArray(s.rules.tips)) s.rules.tips = base.rules.tips;
  if (!raw.people) { // saved before there was a ranking: work it out from the history
    s.people = {};
    s.history.forEach((h) => { countEvent(s, h, 1); if (!h.undone) credit(s, h, h.sec); });
  }
  return s;
}

// --- Clock ---
export const sinceStart = (s, now) => (s.clock.running ? Math.max(0, (now - s.clock.since) / 1000) : 0);
export const timeLeft = (s, now) => Math.max(0, s.clock.left - sinceStart(s, now));
export const timeRan = (s, now) => s.clock.ran + Math.min(s.clock.left, sinceStart(s, now));

function settle(s, now) {
  const left = timeLeft(s, now);
  s.clock.ran = timeRan(s, now);
  s.clock.left = left;
  s.clock.since = now;
}
export function start(s, now) {
  if (s.clock.running || s.clock.left <= 0) return false;
  Object.assign(s.clock, { running: true, since: now, ended: false });
  return true;
}
export function pause(s, now) {
  if (!s.clock.running) return false;
  settle(s, now);
  s.clock.running = false;
  return true;
}
// Call it often: it notices when the countdown reaches zero. True the moment it ends.
export function checkEnd(s, now) {
  if (!s.clock.running || timeLeft(s, now) > 0) return false;
  settle(s, now);
  Object.assign(s.clock, { running: false, ended: true });
  addEntry(s, now, { why: 'La cuenta llegó a 0', kind: 'end' });
  return true;
}
export function resetRun(s, now) {
  const left = s.startHours * 3600 + s.startMinutes * 60;
  s.clock = { left, ran: 0, running: false, since: now, ended: false };
  s.history = [];
  s.queue = [];
  s.spin = null;
  s.people = {};
  s.chatters = {};
  s.totals = { subs: 0, bits: 0, money: {} };
  s.goals.forEach((g) => { g.done = false; });
  s.happy.until = 0;
  s.poll = null;
  s.game = null;
  hits.length = 0;
}

// --- Totals: time added by each person (ranking) and what the goals count ---
const RANKED = ['sub', 'gift', 'bits', 'tip', 'chest', 'wheel', 'game'];
function credit(s, h, sec) {
  if (!sec || !h.who || h.who === 'Anónimo' || !RANKED.includes(h.kind)) return;
  const key = `u:${h.who.toLowerCase()}`;
  const p = s.people[key] || (s.people[key] = { name: h.who, sec: 0 });
  p.sec += sec;
  if (Math.abs(p.sec) < 0.5) delete s.people[key];
}
function countEvent(s, h, sign, n = h.n) {
  if (h.kind === 'sub' || h.kind === 'gift') s.totals.subs += sign * n;
  if (h.kind === 'bits') s.totals.bits += sign * n;
  if (h.kind === 'tip') s.totals.money[h.currency] = (s.totals.money[h.currency] || 0) + sign * h.amount;
}
// Who writes the most. It counts from the first time the clock starts until it reaches zero.
const CHATTERS_MAX = 8000;
export function countMessage(s, now, m) {
  if (s.clock.ended || (!s.clock.running && !s.clock.ran)) return false;
  if (BOTS.includes(m.login) || m.text.trim().startsWith('!') || nameList(s.talkCfg.skip).includes(m.login)) return false;
  const key = `${m.test ? 't' : 'u'}:${m.login}`;
  const p = s.chatters[key] || (s.chatters[key] = { name: m.name, n: 0, last: 0 });
  if (p.n && now - p.last < s.talkCfg.gap * 1000) return false;
  p.n++;
  p.last = now;
  p.name = m.name;
  const keys = Object.keys(s.chatters);
  if (keys.length > CHATTERS_MAX) { // forget the oldest among those with the fewest messages
    keys.sort((a, b) => s.chatters[a].n - s.chatters[b].n || s.chatters[a].last - s.chatters[b].last).slice(0, 1000).forEach((k) => { delete s.chatters[k]; });
  }
  return true;
}
export const talkers = (s, count) => Object.values(s.chatters).sort((a, b) => b.n - a.n || a.last - b.last).slice(0, count).map(({ name, n }) => ({ name, n }));
export const ranking = (s, count) => Object.values(s.people).filter((p) => p.sec > 0).sort((a, b) => b.sec - a.sec).slice(0, count);

// --- History ---
function addEntry(s, now, entry) {
  const full = { id: uid(), at: now, sec: 0, who: '', kind: '', n: 0, note: '', ...entry };
  s.history.unshift(full);
  s.history.length = Math.min(s.history.length, HISTORY_MAX);
  credit(s, full, full.sec);
  countEvent(s, full, 1);
  return full;
}

function shift(s, now, sec) {
  settle(s, now);
  const before = s.clock.left;
  s.clock.left = Math.max(0, before + sec);
  if (s.clock.left > 0 && s.clock.ended) Object.assign(s.clock, { ended: false, running: true, since: now });
  return before + sec >= 0 ? sec : -before; // not a subtraction: decimals would creep in
}

// Adds (or removes) time, within the cap, and writes it down. Returns the history entry.
export function addTime(s, now, sec, info = {}) {
  checkEnd(s, now);
  let note = info.note || '';
  let wanted = Math.round(sec);
  if (wanted && s.clock.ended && !s.rules.revive && info.kind !== 'manual') {
    wanted = 0;
    note = 'la cuenta ya había terminado';
  }
  if (wanted > 0 && s.capHours > 0) {
    const room = Math.max(0, s.capHours * 3600 - timeRan(s, now) - timeLeft(s, now));
    if (wanted > room) {
      wanted = Math.floor(room);
      note = 'llegó al tope de horas';
    }
  }
  const applied = wanted ? shift(s, now, wanted) : 0;
  // Gift bombs arrive as one notice per sub: they are shown as a single entry
  if (info.mergeKey) {
    const same = s.history.find((h) => h.mergeKey === info.mergeKey && !h.undone && now - h.at < 15000);
    if (same) {
      same.sec += applied;
      same.n += info.n || 0;
      same.at = now;
      same.note = note || same.note;
      same.why = info.whyFor(same.n);
      credit(s, same, applied);
      countEvent(s, same, 1, info.n || 0);
      return same;
    }
  }
  const { whyFor, ...rest } = info;
  return addEntry(s, now, { ...rest, why: whyFor ? whyFor(info.n) : info.why, sec: applied, note });
}

export function undo(s, now, id) {
  const entry = id ? s.history.find((h) => h.id === id) : s.history.find((h) => h.sec && !h.undone);
  if (!entry || entry.undone || !entry.sec) return null;
  entry.undone = true;
  credit(s, entry, -entry.sec);
  shift(s, now, -entry.sec);
  return entry;
}
export function undoTests(s, now) {
  const list = s.history.filter((h) => h.test);
  // Removals of time are put back first, so that the clock does not touch zero on the way
  [...list].sort((a, b) => a.sec - b.sec).forEach((h) => undo(s, now, h.id));
  list.forEach((h) => countEvent(s, h, -1));
  s.history = s.history.filter((h) => !h.test);
  hits.splice(0, hits.length, ...hits.filter((h) => !h.test));
  Object.keys(s.chatters).filter((k) => k.startsWith('t:')).forEach((k) => { delete s.chatters[k]; });
  if (s.happy.test) Object.assign(s.happy, { until: 0, test: false });
  if (s.poll?.test) s.poll = null;
  if (s.game?.test) s.game = null;
  s.goals.forEach((g) => { if (g.done && goalNow(s, g, now) < g.target) g.done = false; });
  s.queue = s.queue.filter((q) => !q.test);
  if (s.spin?.test) s.spin = null;
}

// --- Wheels ---
export const usable = (wheel) => wheel.segs.filter((g) => g.weight > 0 && g.min);
export function chances(wheel) {
  const total = usable(wheel).reduce((a, g) => a + g.weight, 0);
  return wheel.segs.map((g) => (g.weight > 0 && g.min && total ? (g.weight / total) * 100 : 0));
}
export function enqueue(s, wheelId, info) {
  s.queue.push({ wheelId, who: info.who || '', test: !!info.test });
}
// Starts the next spin if none is showing. The result is fixed here and saved with the state, so
// that a reload in the middle neither loses it nor spins again.
export function nextSpin(s, now, random = Math.random) {
  if (s.spin) return null;
  while (s.queue.length) {
    const q = s.queue.shift();
    const wheel = s.wheels.find((w) => w.id === q.wheelId);
    const segs = wheel ? usable(wheel) : [];
    if (!segs.length) continue;
    const total = segs.reduce((a, g) => a + g.weight, 0);
    let r = random() * total;
    let i = 0;
    let before = 0;
    while (i < segs.length - 1 && r >= segs[i].weight) { r -= segs[i].weight; before += segs[i].weight; i++; }
    s.spin = {
      id: uid(),
      ...q,
      wheelName: wheel.name,
      segs: segs.map((g) => ({ ...g })),
      index: i,
      at: (before + segs[i].weight * (0.12 + random() * 0.76)) / total, // where the arrow stops, 0..1
      from: random(),
      startedAt: now,
      ms: clampNum(wheel.seconds, 1, 30, 6) * 1000,
      done: false,
    };
    return s.spin;
  }
  return null;
}
// Counts the time once the wheel has stopped, only once
export function finishSpin(s, now) {
  const p = s.spin;
  if (!p || p.done || now < p.startedAt + p.ms) return null;
  p.done = true;
  p.doneAt = now;
  return addTime(s, now, p.segs[p.index].min * 60, { why: `${p.wheelName}${p.who ? ` de ${p.who}` : ''}`, who: p.who, kind: 'wheel', n: 1, test: p.test });
}
export const HOLD_MS = 4500; // the result stays on screen this long before the next spin
export function clearSpin(s, now) {
  if (s.spin?.done && now >= s.spin.doneAt + HOLD_MS) { s.spin = null; return true; }
  return false;
}

// --- Happy hour and goals ---
export const happyLeft = (s, now) => Math.max(0, s.happy.until - now);
export function startHappy(s, now, minutes = s.happy.minutes, test = false) {
  if (!(minutes > 0)) return false;
  s.happy.until = Math.max(now, s.happy.until) + minutes * 60000; // a second one is added to the first
  s.happy.test = test;
  return true;
}
export function stopHappy(s) { s.happy.until = 0; }
export function goalNow(s, g, now) {
  if (g.type === 'subs') return s.totals.subs;
  if (g.type === 'bits') return s.totals.bits;
  if (g.type === 'money') return s.totals.money[String(g.currency || '').toUpperCase()] || 0;
  return (timeRan(s, now) + timeLeft(s, now)) / 3600;
}
// Marks the goals that have been reached and gives their prize, once each
export function checkGoals(s, now) {
  const hit = s.goals.filter((g) => !g.done && g.target > 0 && goalNow(s, g, now) >= g.target);
  const test = !!s.history[0]?.test;
  hit.forEach((g) => {
    g.done = true;
    if (g.reward === 'happy') startHappy(s, now, s.happy.minutes, test);
    if (g.reward === 'wheel') enqueue(s, s.wheels[0].id, { who: '', test });
  });
  return hit.length > 0;
}

// --- Events ---
// { type: sub | gift | bits | tip | chest | card, who, tier, n, amount, currency, card, id, test }
const TIER = { 1: 'Tier 1', 2: 'Tier 2', 3: 'Tier 3' };
const blocks = (s, amount, per) => {
  if (!(per > 0)) return 0;
  return s.rules.wholeBlocks ? Math.floor(amount / per + 1e-9) : amount / per;
};

export function ingest(s, now, ev) {
  if (ev.id) {
    if (s.seen.includes(ev.id)) return null;
    s.seen.push(ev.id);
    if (s.seen.length > SEEN_MAX) s.seen.splice(0, s.seen.length - SEEN_MAX);
  }
  const r = s.rules;
  const who = ev.who || 'Anónimo';
  const base = { who, kind: ev.type, n: ev.n || 1, test: !!ev.test };
  const mult = happyLeft(s, now) ? s.happy.mult : 1;
  const add = (min, info) => addTime(s, now, min * 60 * mult, { ...base, ...info, note: info.note || (mult !== 1 ? `hora feliz x${mult}` : '') });
  switch (ev.type) {
    case 'sub': return add(r[`sub${ev.tier}`] || 0, { why: `Sub ${ev.prime ? 'Prime' : TIER[ev.tier]} de ${who}` });
    case 'gift': return add((r[`gift${ev.tier}`] || 0) * base.n, {
      mergeKey: `gift|${who}|${ev.tier}|${base.test}`,
      whyFor: (n) => `${who} regaló ${n} ${n === 1 ? 'sub' : 'subs'} ${TIER[ev.tier]}`,
    });
    case 'bits': return add(blocks(s, ev.n, r.bitsPer) * r.bitsMin, { why: `${ev.n} bits de ${who}` });
    case 'tip': {
      const currency = String(ev.currency || '').toUpperCase();
      const rule = r.tips.find((x) => x.currency.toUpperCase() === currency);
      return add(rule ? blocks(s, ev.amount, rule.per) * rule.min : 0, {
        why: `Donación de ${ev.amount} ${currency} de ${who}`, amount: ev.amount, currency, note: rule ? '' : `sin regla para ${currency || 'esta moneda'}`,
      });
    }
    case 'chest': return add(r.chestMin * base.n, { why: `${who} ${ev.giftee ? 'regaló' : 'compró'} ${base.n} ${base.n === 1 ? 'cofre' : 'cofres'}` });
    case 'card': {
      const name = String(ev.card || '').trim();
      if (!name) return null;
      if (!ev.test) s.cards = [name, ...s.cards.filter((c) => normName(c) !== normName(name))].slice(0, 60);
      const wheels = s.wheels.filter((w) => w.cards.some((c) => normName(c) === normName(name)));
      wheels.forEach((w) => enqueue(s, w.id, { who, test: ev.test }));
      return { card: name, wheels: wheels.length };
    }
    default: return null;
  }
}

// --- Chat commands ---
// Bots repeat what viewers write, so they never give orders even though they are moderators
export const BOTS = ['nightbot', 'streamelements', 'streamlabs', 'botrix', 'botrixoficial', 'moobot', 'fossabot', 'wizebot', 'sery_bot', 'streamer.bot'];
const nameList = (text) => text.toLowerCase().split(/[\s,]+/).map((x) => x.replace(/^@/, '')).filter(Boolean);
export function mayCommand(s, m) {
  if (!s.mods.on || BOTS.includes(m.login)) return false;
  if (m.broadcaster) return true;
  if (m.mod && s.mods.allMods) return true;
  return nameList(s.mods.names).includes(m.login);
}
// +5, -10m, +30s, +1h, +1h30m
export function parseDuration(text) {
  const m = /^([+-])\s*(?:(\d+)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*(?:m|min)?)?\s*(?:(\d+)\s*s)?$/i.exec(text.trim());
  if (!m || (!m[2] && !m[3] && !m[4])) {
    const secs = /^([+-])\s*(\d+)\s*s$/i.exec(text.trim());
    return secs ? (secs[1] === '-' ? -1 : 1) * Number(secs[2]) : null;
  }
  // "+30s" is seconds, not minutes
  const onlySecs = /^([+-])\s*(\d+)\s*s$/i.exec(text.trim());
  if (onlySecs) return (onlySecs[1] === '-' ? -1 : 1) * Number(onlySecs[2]);
  return (m[1] === '-' ? -1 : 1) * ((m[2] || 0) * 3600 + (m[3] || 0) * 60 + Number(m[4] || 0));
}
export function command(s, now, m) {
  const prefix = s.mods.prefix.trim().toLowerCase();
  const text = m.text.trim();
  const first = text.split(/\s+/)[0].toLowerCase();
  if (!prefix || first !== prefix || !mayCommand(s, m)) return null;
  const rest = text.slice(first.length).trim();
  const word = normName(rest.split(/\s+/)[0]);
  const by = { who: m.name, kind: 'manual' };
  const sec = parseDuration(rest);
  if (sec !== null) {
    const max = m.broadcaster || !(s.mods.maxMin > 0) ? Infinity : s.mods.maxMin * 60;
    const e = addTime(s, now, Math.max(-max, Math.min(max, sec)), { ...by, why: `Ajuste de ${m.name}`, note: Math.abs(sec) > max ? 'recortado al máximo por comando' : '' });
    return { did: 'time', entry: e };
  }
  if (['pausa', 'pausar'].includes(word)) return pause(s, now) ? { did: 'pausa' } : null;
  if (['sigue', 'seguir', 'iniciar'].includes(word)) return start(s, now) ? { did: 'sigue' } : null;
  if (word === 'deshacer') { const e = undo(s, now); return e ? { did: 'deshacer', entry: e } : null; }
  if (word === 'feliz') {
    const arg = rest.split(/\s+/)[1];
    if (normName(arg) === 'fin') { stopHappy(s); return { did: 'feliz' }; }
    const max = m.broadcaster || !(s.mods.maxMin > 0) ? 1e4 : s.mods.maxMin;
    return startHappy(s, now, Math.min(max, clampNum(arg ?? s.happy.minutes, 0, 1e4, 0))) ? { did: 'feliz' } : null;
  }
  if (word === 'girar') {
    const name = normName(rest.slice(rest.split(/\s+/)[0].length));
    const w = name ? s.wheels.find((x) => normName(x.name) === name) : s.wheels[0];
    if (!w) return null;
    enqueue(s, w.id, { who: m.name });
    return { did: 'girar' };
  }
  return null;
}

// --- Text ---
const two = (n) => String(n).padStart(2, '0');
export function clockText(sec) {
  const s = Math.ceil(sec);
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
export function deltaText(sec) {
  const a = Math.abs(Math.round(sec));
  const parts = [[Math.floor(a / 3600), 'h'], [Math.floor(a / 60) % 60, 'min'], [a % 60, 's']].filter(([n]) => n).map(([n, u]) => `${n} ${u}`);
  return `${sec < 0 ? '−' : '+'}${parts.join(' ') || '0 s'}`;
}
