import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import * as P from '../js/play.js';

const T = 1_000_000;
const fresh = () => { const s = C.defaultState(); C.resetRun(s, T); s.clock.left = 3600; return s; };
const say = (s, name, text, now = T, random = () => 0.5) => P.hear(s, now, { login: name.toLowerCase(), name, text }, random);

test('ranking adds up per person and follows undo; manual time does not count', () => {
  const s = fresh();
  C.ingest(s, T, { type: 'sub', tier: 1, who: 'Ana' });
  C.ingest(s, T, { type: 'bits', n: 1000, who: 'ana' });
  C.ingest(s, T, { type: 'sub', tier: 3, who: 'Leo' });
  C.addTime(s, T, 9999, { who: 'Mod', kind: 'manual', why: 'x' });
  assert.deepEqual(C.ranking(s, 5).map((p) => [p.name, p.sec]), [['Leo', 1500], ['Ana', 900]]);
  C.undo(s, T, s.history.find((h) => h.who === 'Leo').id);
  assert.deepEqual(C.ranking(s, 5).map((p) => p.name), ['Ana']);
});
test('a state saved by the first version keeps its data and gets a ranking', () => {
  const old = JSON.parse(JSON.stringify(fresh()));
  ['happy', 'people', 'totals', 'goals', 'info', 'pollCfg', 'poll', 'gameCfg', 'game'].forEach((k) => delete old[k]);
  old.look = { palette: 'blue', panel: true, label: 'mío', autoHideWheel: false, feedCount: 4 };
  old.history = [{ id: 'a', at: T, sec: 300, who: 'Ana', kind: 'sub', n: 1, why: 'x' }, { id: 'b', at: T, sec: 60, who: 'Leo', kind: 'gift', n: 2, undone: true, why: 'x' }];
  const s = C.loadState(old);
  assert.equal(s.look.label, 'mío'); assert.equal(s.look.rankCount, 5);
  assert.deepEqual(C.ranking(s, 5), [{ name: 'Ana', sec: 300 }]);
  assert.equal(s.totals.subs, 3);
  assert.equal(P.startGame(s, T, 'boss'), '');
  P.snapshot(s, T);
});
test('happy hour multiplies events, not wheels or manual time, and ends', () => {
  const s = fresh(); C.startHappy(s, T, 10);
  assert.equal(C.ingest(s, T, { type: 'sub', tier: 1, who: 'a' }).sec, 600);
  assert.equal(C.addTime(s, T, 60, { kind: 'manual' }).sec, 60);
  P.step(s, T + 600_001);
  assert.equal(C.ingest(s, T + 600_002, { type: 'sub', tier: 1, who: 'a' }).sec, 300);
});
test('goals are reached once and give their prize', () => {
  const s = fresh();
  s.goals = [{ id: '1', name: 'Subs', type: 'subs', target: 5, reward: 'happy' }, { id: '2', name: 'Dinero', type: 'money', currency: 'usd', target: 10, reward: 'wheel' }, { id: '3', name: 'Horas', type: 'hours', target: 2, reward: '' }];
  for (let i = 0; i < 5; i++) C.ingest(s, T, { type: 'gift', tier: 1, who: 'a', n: 1 });
  assert.equal(P.step(s, T), true);
  assert.equal(s.goals[0].done, true); assert.ok(C.happyLeft(s, T) > 0);
  assert.equal(P.step(s, T), false);
  C.ingest(s, T, { type: 'tip', who: 'a', amount: 10, currency: 'USD' }); P.step(s, T);
  assert.equal(s.queue.length, 1); assert.ok(!s.goals[2].done);
  C.addTime(s, T, 3600, {}); P.step(s, T); assert.equal(s.goals[2].done, true);
});
test('removing the tests also removes their totals, goals, happy hour and games', () => {
  const s = fresh();
  s.goals = [{ id: '1', name: 'Bits', type: 'bits', target: 100, reward: 'happy' }];
  C.ingest(s, T, { type: 'bits', n: 500, who: 'x', test: true });
  C.ingest(s, T, { type: 'tip', amount: 5, currency: 'JPY', who: 'x', test: true });
  P.step(s, T); P.startGame(s, T, 'boss', { test: true });
  C.undoTests(s, T);
  assert.equal(s.totals.bits, 0); assert.equal(s.totals.money.JPY, 0);
  assert.equal(s.goals[0].done, false); assert.equal(C.happyLeft(s, T), 0);
  assert.equal(s.game, null); assert.equal(C.timeLeft(s, T), 3600); assert.deepEqual(C.ranking(s, 5), []);
});
test('poll: one vote each, it can change, and the winner acts on the clock', () => {
  const s = fresh(); assert.equal(P.startPoll(s, T), '');
  say(s, 'Ana', '2'); say(s, 'Ana', '1'); say(s, 'Leo', ' 1 '); say(s, 'Zoe', '3'); say(s, 'Zoe', '7'); say(s, 'Nightbot', '3');
  assert.deepEqual(P.pollCounts(s.poll), [2, 0, 1]);
  P.step(s, T + 60000);
  assert.equal(C.timeLeft(s, T), 4200); assert.equal(s.poll.over.win, 0);
  P.step(s, T + 60001); assert.equal(C.timeLeft(s, T), 4200);
  P.step(s, T + 80000); assert.equal(s.poll, null);
  P.startPoll(s, T); say(s, 'a', '2'); P.endPoll(s, T); assert.equal(s.queue.length, 1);
  P.startPoll(s, T); P.endPoll(s, T); assert.equal(s.poll.over.win, -1);
  assert.match(P.startGame({ ...s, poll: { over: null } }, T, 'number'), /encuesta/);
});
test('boss: damage per player adds up to its health, with cooldown, and pays once', () => {
  const s = fresh(); s.gameCfg.boss.hp = 40; P.startGame(s, T, 'boss');
  say(s, 'Ana', '!atacar'); say(s, 'Ana', '!atacar', T + 1000); // too soon
  assert.equal(s.game.hp, 30);
  say(s, 'Leo', '!ATACAR', T, () => 0.05); // critical: (5+0)*3
  assert.equal(s.game.hp, 15);
  P.eventHit(s, T, 'Zoe', 300, false);
  assert.equal(s.game.hp, 0);
  const snap = P.snapshot(s, T);
  assert.equal(snap.game.top.reduce((a, p) => a + p.n, 0), 40);
  assert.equal(snap.hits.length, 3); assert.equal(snap.hits[2].dmg, 15);
  assert.equal(C.timeLeft(s, T), 4200);
  assert.equal(say(s, 'Ana', '!atacar', T + 9000), false);
});
test('a boss that escapes can take time away', () => {
  const s = fresh(); Object.assign(s.gameCfg.boss, { seconds: 10, lose: 5 }); P.startGame(s, T, 'boss');
  P.step(s, T + 10000); assert.equal(C.timeLeft(s, T), 3300); assert.match(s.game.over.text, /escapó/);
});
test('word, number and trivia: only the right answer wins and it stays hidden until then', () => {
  const s = fresh(); s.gameCfg.word.list = 'maratón'; P.startGame(s, T, 'word', { random: Math.random });
  assert.ok(!JSON.stringify(P.snapshot(s, T)).includes('"maratón"')); assert.notEqual(s.game.shown, 'MARATÓN');
  say(s, 'Ana', 'nada'); assert.equal(s.game.over, null); say(s, 'Ana', 'MARATON'); assert.ok(s.game.over);
  assert.equal(C.ranking(s, 1)[0].name, 'Ana');
  P.startGame(s, T, 'number', { random: () => 0.5 }); // 51
  say(s, 'a', '20'); say(s, 'a', '80'); say(s, 'a', '10'); assert.deepEqual([s.game.lo, s.game.hi], [21, 79]);
  say(s, 'a', '51'); assert.ok(s.game.over);
  P.startGame(s, T, 'trivia', { random: () => 0 }); say(s, 'a', 'jupiter'); assert.ok(s.game.over);
  P.startGame(s, T, 'trivia', { random: () => 0 }); assert.match(s.game.shown, /hexágono/);
  P.step(s, T + 45000); assert.match(s.game.over.text, /Era 6/);
});
test('teams: nobody plays for both, and the winner is the one with more points', () => {
  const s = fresh(); P.startGame(s, T, 'teams');
  say(s, 'Ana', '!rojo'); say(s, 'Ana', '!azul', T + 5000); say(s, 'Ana', '!rojo', T + 5000); say(s, 'Leo', '!azul');
  assert.deepEqual([s.game.pa, s.game.pb], [2, 1]);
  P.step(s, T + 90000); assert.match(s.game.over.text, /Gana Rojo.*Ana/); assert.equal(C.timeLeft(s, T), 3900);
});
test('chat orders for games, polls and happy hour', () => {
  const s = fresh(); const mod = (text) => ({ login: 'm', name: 'M', mod: true, text });
  assert.deepEqual(P.command(s, T, mod('!ext jefe')), { error: '' }); assert.equal(s.game.type, 'boss');
  assert.ok(P.command(s, T, mod('!ext trivia')).error);
  P.command(s, T, mod('!ext encuesta')); assert.ok(s.poll);
  P.command(s, T, mod('!ext parar')); assert.equal(s.game, null);
  assert.equal(P.command(s, T, mod('!ext constructor')), null);
  assert.equal(P.command(s, T, { ...mod('!ext jefe'), mod: false }), null);
  C.command(s, T, mod('!ext feliz 5')); assert.equal(C.happyLeft(s, T), 300000);
  C.command(s, T, mod('!ext feliz fin')); assert.equal(C.happyLeft(s, T), 0);
});
test('names such as __proto__ are only names', () => {
  const s = fresh(); P.startPoll(s, T); say(s, '__proto__', '1'); say(s, 'constructor', '1');
  assert.deepEqual(P.pollCounts(s.poll), [2, 0, 0]);
  C.ingest(s, T, { type: 'sub', tier: 1, who: 'constructor' }); assert.equal(C.ranking(s, 1)[0].sec, 300);
});
test('comment ranking: only while the event lasts, without bots or commands', () => {
  const s = fresh(); const m = (name, text, more) => C.countMessage(s, T, { login: name.toLowerCase(), name, text, ...more });
  assert.equal(m('Ana', 'antes'), false);
  C.start(s, T); s.talkCfg.skip = '@Dueño, otro';
  m('Ana', 'hola'); m('Ana', 'qué tal'); m('Leo', 'hey'); m('Leo', '!atacar'); m('Nightbot', 'x'); m('Dueño', 'x');
  m('Sim', 'a', { test: true }); m('Sim', 'b', { test: true }); m('Sim', 'c', { test: true });
  assert.deepEqual(C.talkers(s, 5).map((p) => [p.name, p.n]), [['Sim', 3], ['Ana', 2], ['Leo', 1]]);
  C.undoTests(s, T); assert.equal(C.talkers(s, 5)[0].name, 'Ana');
  C.pause(s, T + 1000); assert.equal(m('Leo', 'en pausa'), true);
  s.talkCfg.gap = 5; assert.equal(m('Leo', 'rápido'), false);
  s.clock.ended = true; assert.equal(m('Leo', 'fin'), false);
});
test('overlays receive nothing private', () => {
  const s = fresh(); s.mods.names = 'secreto'; assert.ok(!JSON.stringify(P.snapshot(s, T)).includes('secreto'));
});
