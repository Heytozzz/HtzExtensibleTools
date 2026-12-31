// Polls and chat games, and the picture of everything that is sent to the overlays. No DOM, no network.
import * as C from './core.js';

const HOLD = 15000; // how long the result stays on screen
const pick = (list, random) => list[Math.floor(random() * list.length)];
export const lines = (text, sep = /\n/) => String(text).split(sep).map((x) => x.trim()).filter(Boolean);

// --- Polls ---
export function startPoll(s, now, test = false) {
  const opts = s.pollCfg.opts.filter((o) => o.text.trim()).slice(0, 9);
  if (opts.length < 2) return 'La encuesta necesita al menos dos opciones';
  if (s.game?.type === 'number' && !s.game.over) return 'Espera a que termine «Adivina el número»: los dos usan números en el chat';
  s.poll = { id: C.uid(), q: s.pollCfg.q.trim(), opts: opts.map((o) => ({ ...o, text: o.text.trim() })), votes: {}, endsAt: now + Math.max(5, s.pollCfg.seconds) * 1000, over: null, test };
  return '';
}
export function pollCounts(p) {
  const c = p.opts.map(() => 0);
  Object.values(p.votes).forEach((i) => { c[i]++; });
  return c;
}
export function endPoll(s, now, random = Math.random) {
  const p = s.poll;
  if (!p || p.over) return;
  const c = pollCounts(p);
  const top = Math.max(...c);
  if (!top) { p.over = { at: now, win: -1, text: 'Sin votos' }; return; }
  const tied = c.map((n, i) => (n === top ? i : -1)).filter((i) => i >= 0);
  const win = pick(tied, random);
  const o = p.opts[win];
  p.over = { at: now, win, text: `${tied.length > 1 ? 'Empate, sale al azar' : 'Gana'}: ${o.text}` };
  if (o.act === 'min' && o.min) C.addTime(s, now, o.min * 60, { why: `Encuesta: ${o.text}`, kind: 'poll', test: p.test });
  if (o.act === 'happy') C.startHappy(s, now, s.happy.minutes, p.test);
  if (o.act === 'wheel') C.enqueue(s, (s.wheels.find((w) => w.id === o.wheel) || s.wheels[0]).id, { who: 'la encuesta', test: p.test });
}

// --- Games ---
export const GAMES = { boss: 'Jefe del chat', word: 'Palabra revuelta', number: 'Adivina el número', trivia: 'Trivia', teams: 'Batalla por equipos' };
export const teamCommand = (name) => `!${C.normName(name).replace(/\s/g, '')}`;

function shuffle(word, random) {
  const letters = [...word];
  if (new Set(letters).size < 2) return word;
  let out;
  do {
    out = [...letters];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  } while (out.join('') === word);
  return out.join('');
}

// Returns '' or the reason why it cannot start
export function startGame(s, now, type, { test = false, random = Math.random } = {}) {
  const cfg = s.gameCfg[type];
  if (!cfg) return 'No existe ese juego';
  const g = { id: C.uid(), type, test, over: null, endsAt: cfg.seconds > 0 ? now + cfg.seconds * 1000 : 0, players: {} };
  if (type === 'boss') { C.hits.length = 0; g.max = Math.max(1, cfg.hp); g.hp = g.max; g.title = cfg.name || GAMES.boss; }
  if (type === 'word') {
    const list = lines(cfg.list, /[\n,;]+/).filter((w) => [...w].length > 2);
    if (!list.length) return 'Añade palabras de tres letras o más';
    g.answer = pick(list, random).toLowerCase();
    g.shown = shuffle(g.answer, random).toUpperCase();
  }
  if (type === 'number') {
    if (s.poll && !s.poll.over) return 'Espera a que termine la encuesta: los dos usan números en el chat';
    g.lo = 1;
    g.hi = Math.max(2, Math.floor(cfg.max));
    g.answer = 1 + Math.floor(random() * g.hi);
  }
  if (type === 'trivia') {
    const all = lines(cfg.list).map((l) => l.split('|').map((x) => x.trim()).filter(Boolean)).filter((l) => l.length > 1);
    if (!all.length) return 'Escribe al menos una pregunta con su respuesta';
    let left = all.filter(([q]) => !(s.askedTrivia || []).includes(q));
    if (!left.length) { s.askedTrivia = []; left = all; }
    const [q, ...answers] = pick(left, random);
    s.askedTrivia = [...(s.askedTrivia || []), q];
    Object.assign(g, { shown: q, answers });
  }
  if (type === 'teams') {
    if (teamCommand(cfg.a) === teamCommand(cfg.b) || teamCommand(cfg.a) === '!' || teamCommand(cfg.b) === '!') return 'Los equipos necesitan nombres distintos';
    Object.assign(g, { a: cfg.a, b: cfg.b, pa: 0, pb: 0 });
    if (!g.endsAt) g.endsAt = now + 90000;
  }
  s.game = g;
  return '';
}

// who: the person who gets the time in the ranking; empty when it was everybody's work
function finish(s, now, text, min, who = '') {
  const g = s.game;
  g.over = { at: now, text, min };
  if (min) C.addTime(s, now, min * 60, { why: `${g.title || GAMES[g.type]}${who ? `: ${who}` : ''}`, who, kind: 'game', test: g.test });
}
const player = (g, m) => g.players[`u:${m.login}`] || (g.players[`u:${m.login}`] = { name: m.name, n: 0, hits: 0, last: 0, team: '' });

export function hitBoss(s, now, m, dmg, big) {
  const g = s.game;
  const real = Math.min(g.hp, Math.max(1, Math.round(dmg)));
  const p = player(g, m);
  p.n += real;
  p.hits++;
  g.hp -= real;
  if (m.test) g.test = true;
  C.showHit({ who: m.name, dmg: real, big: !!big, test: !!m.test });
  if (g.hp <= 0) finish(s, now, `¡${m.name} dio el golpe final!`, s.gameCfg.boss.win);
}
// Subs, bits and tips hit the boss too, according to the minutes they added
export function eventHit(s, now, who, sec, test) {
  if (s.game?.type !== 'boss' || s.game.over || !(sec > 0) || !(s.gameCfg.boss.perMin > 0)) return;
  hitBoss(s, now, { login: who.toLowerCase(), name: who, test }, (sec / 60) * s.gameCfg.boss.perMin, true);
}

// A chat message, for the poll and the game. True if something changed.
export function hear(s, now, m, random = Math.random) {
  if (C.BOTS.includes(m.login)) return false;
  let changed = false;
  const text = m.text.trim();
  const plain = C.normName(text);
  const p = s.poll;
  if (p && !p.over && /^[1-9]$/.test(text) && Number(text) <= p.opts.length) {
    const v = Number(text) - 1;
    const key = `u:${m.login}`;
    if (p.votes[key] !== v) {
      p.votes[key] = v;
      if (m.test) p.test = true;
      changed = true;
    }
  }
  const g = s.game;
  if (!g || g.over) return changed;
  const cfg = s.gameCfg[g.type];
  if (g.type === 'boss') {
    if (plain !== '!atacar') return changed;
    const me = player(g, m);
    if (now - me.last < cfg.cooldown * 1000) return changed;
    me.last = now;
    const crit = random() < 0.1;
    hitBoss(s, now, m, (5 + Math.floor(random() * 11)) * (crit ? 3 : 1), crit);
    return true;
  }
  if (g.type === 'teams') {
    const side = plain === teamCommand(g.a) ? 'a' : plain === teamCommand(g.b) ? 'b' : '';
    if (!side) return changed;
    const me = player(g, m);
    if (!me.team) me.team = side; // nobody can play for both
    if (me.team !== side || now - me.last < cfg.cooldown * 1000) return changed;
    me.last = now;
    me.n++;
    g[side === 'a' ? 'pa' : 'pb']++;
    if (m.test) g.test = true;
    return true;
  }
  const win = (answer) => { if (m.test) g.test = true; finish(s, now, `¡${m.name} acertó! Era ${answer}`, cfg.win, m.name); return true; };
  if (g.type === 'word' && plain === C.normName(g.answer)) return win(g.answer);
  if (g.type === 'trivia' && g.answers.some((a) => C.normName(a) === plain)) return win(g.answers[0]);
  if (g.type === 'number' && /^\d{1,9}$/.test(text)) {
    const n = Number(text);
    if (n === g.answer) return win(n);
    if (n < g.answer && n >= g.lo) { g.lo = n + 1; return true; }
    if (n > g.answer && n <= g.hi) { g.hi = n - 1; return true; }
  }
  return changed;
}

function timeUp(s, now) {
  const g = s.game;
  const cfg = s.gameCfg[g.type];
  if (g.type === 'boss') finish(s, now, `${g.title} escapó con ${g.hp} de vida`, -Math.abs(cfg.lose || 0));
  else if (g.type === 'teams') {
    if (g.pa === g.pb) finish(s, now, g.pa ? `Empate a ${g.pa}` : 'Nadie jugó', 0);
    else {
      const [side, name] = g.pa > g.pb ? ['a', g.a] : ['b', g.b];
      const best = Object.values(g.players).filter((p) => p.team === side).sort((x, y) => y.n - x.n)[0];
      finish(s, now, `¡Gana ${name}! Quien más sumó: ${best.name}`, cfg.win);
    }
  } else finish(s, now, `Se acabó el tiempo. Era ${g.type === 'trivia' ? g.answers[0] : g.answer}`, 0);
}

// Called several times a second. True if something changed.
export function step(s, now) {
  let changed = false;
  if (s.happy.until && now >= s.happy.until) { s.happy.until = 0; s.happy.test = false; changed = true; }
  if (s.poll && !s.poll.over && now >= s.poll.endsAt) { endPoll(s, now); changed = true; }
  if (s.poll?.over && now >= s.poll.over.at + HOLD) { s.poll = null; changed = true; }
  if (s.game && !s.game.over && s.game.endsAt && now >= s.game.endsAt) { timeUp(s, now); changed = true; }
  if (s.game?.over && now >= s.game.over.at + HOLD) { s.game = null; changed = true; }
  return C.checkGoals(s, now) || changed;
}

// Orders for polls and games: !ext encuesta, !ext jefe… Returns null if it is not one, or { error }
const WORDS = { jefe: 'boss', palabra: 'word', numero: 'number', trivia: 'trivia', equipos: 'teams' };
export function command(s, now, m) {
  const parts = m.text.trim().split(/\s+/);
  if (parts[0].toLowerCase() !== s.mods.prefix.trim().toLowerCase() || !C.mayCommand(s, m)) return null;
  const word = C.normName(parts[1]);
  if (word === 'encuesta') {
    if (s.poll && !s.poll.over) return { error: 'Ya hay una encuesta' };
    return { error: startPoll(s, now, !!m.test) };
  }
  if (word === 'parar') { s.poll = null; s.game = null; return { error: '' }; }
  if (Object.hasOwn(WORDS, word)) {
    if (s.game && !s.game.over) return { error: 'Ya hay un juego en marcha' };
    return { error: startGame(s, now, WORDS[word], { test: !!m.test }) };
  }
  return null;
}

// --- What the overlays receive: nothing private, only what is drawn. Answers travel once the game is over. ---
export function snapshot(s, now) {
  const w = s.wheels[0];
  const g = s.game;
  const p = s.poll;
  const players = g ? Object.values(g.players).filter((x) => x.n > 0).sort((a, b) => b.n - a.n) : [];
  return {
    t: 'state',
    left: C.timeLeft(s, now),
    ran: C.timeRan(s, now),
    running: s.clock.running,
    ended: s.clock.ended,
    look: s.look,
    happy: C.happyLeft(s, now) ? { left: C.happyLeft(s, now), mult: s.happy.mult } : null,
    idle: { name: w.name, segs: C.usable(w) },
    spin: s.spin && { ...s.spin, elapsed: now - s.spin.startedAt },
    feed: s.history.filter((h) => h.sec && !h.undone).slice(0, 10).map(({ id, why, sec, at }) => ({ id, why, sec, age: now - at })),
    rank: C.ranking(s, 20),
    goals: s.goals.map((x) => ({ id: x.id, name: x.name, type: x.type, currency: x.currency, target: x.target, done: x.done, now: C.goalNow(s, x, now) })),
    poll: p && { id: p.id, q: p.q, opts: p.opts.map((o) => o.text), counts: pollCounts(p), left: p.over ? 0 : p.endsAt - now, over: p.over && { win: p.over.win, text: p.over.text } },
    game: g && {
      id: g.id, type: g.type, title: g.title || GAMES[g.type], shown: g.shown, hp: g.hp, max: g.max, lo: g.lo, hi: g.hi,
      a: g.a, b: g.b, pa: g.pa, pb: g.pb, ca: g.a && teamCommand(g.a), cb: g.b && teamCommand(g.b),
      left: g.endsAt && !g.over ? g.endsAt - now : 0,
      over: g.over && { text: g.over.text, sec: (g.over.min || 0) * 60 },
      top: players.slice(0, 10).map((x) => ({ name: x.name, n: x.n, team: x.team })),
      count: players.length,
    },
    hits: g?.type === 'boss' ? C.hits.slice(-15) : [],
    talkers: C.talkers(s, 20),
  };
}
