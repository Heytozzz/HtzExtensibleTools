import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../web/js/core.js';
import * as S from '../web/js/sources.js';

const T = 1_000_000;
const fresh = () => { const s = C.defaultState(); s.clock.left = 3600; return s; };

test('the clock runs, pauses and survives a reload', () => {
  const s = fresh();
  C.start(s, T);
  assert.equal(C.timeLeft(s, T + 60000), 3540);
  const again = C.loadState(JSON.parse(JSON.stringify(s)));
  assert.equal(C.timeLeft(again, T + 120000), 3480);
  C.pause(again, T + 120000);
  assert.equal(C.timeLeft(again, T + 999000), 3480);
  assert.equal(C.timeRan(again, T + 999000), 120);
});
test('ends at zero, once, and an event revives it only if allowed', () => {
  const s = fresh(); C.start(s, T);
  const end = T + 3600_000;
  assert.equal(C.checkEnd(s, end), true);
  assert.equal(C.checkEnd(s, end + 1), false);
  s.rules.revive = false;
  assert.equal(C.ingest(s, end + 2, { type: 'sub', tier: 1, who: 'a' }).sec, 0);
  assert.equal(s.clock.ended, true);
  s.rules.revive = true;
  C.ingest(s, end + 3, { type: 'sub', tier: 1, who: 'a' });
  assert.equal(s.clock.running, true);
  assert.equal(C.timeLeft(s, end + 3), 300);
});
test('no cap by default; with a cap, elapsed time counts', () => {
  const s = fresh();
  assert.equal(C.addTime(s, T, 1e6, {}).sec, 1e6);
  const c = fresh(); c.capHours = 2; C.start(c, T);
  const e = C.addTime(c, T + 600_000, 7200, {});
  assert.equal(e.sec, 3600);
  assert.equal(C.addTime(c, T + 700_000, 60, {}).sec, 0);
});
test('undo is exact, also when a removal hit zero', () => {
  const s = fresh();
  const e = C.addTime(s, T, -9999, {});
  assert.equal(e.sec, -3600);
  C.undo(s, T, e.id);
  assert.equal(C.timeLeft(s, T), 3600);
  assert.equal(C.undo(s, T, e.id), null);
});
test('test events can be removed together', () => {
  const s = fresh();
  C.ingest(s, T, { type: 'sub', tier: 3, who: 'x', test: true });
  C.addTime(s, T, -5000, { test: true });
  C.ingest(s, T, { type: 'sub', tier: 1, who: 'real' });
  C.undoTests(s, T);
  assert.equal(C.timeLeft(s, T), 3600 + 300);
  assert.equal(s.history.length, 1);
});
test('repeated events count once', () => {
  const s = fresh();
  const ev = { type: 'bits', who: 'a', n: 250, id: 'tw:1' };
  assert.equal(C.ingest(s, T, ev).sec, 150);
  assert.equal(C.ingest(s, T, ev), null);
  s.rules.wholeBlocks = true;
  assert.equal(C.ingest(s, T, { ...ev, id: 'tw:2' }).sec, 120);
});
test('tips use the rule of their currency', () => {
  const s = fresh();
  assert.equal(C.ingest(s, T, { type: 'tip', who: 'a', amount: 100, currency: 'mxn' }).sec, 300);
  const e = C.ingest(s, T, { type: 'tip', who: 'a', amount: 100, currency: 'JPY' });
  assert.equal(e.sec, 0); assert.match(e.note, /JPY/);
});
test('only wheels linked to the card spin, one after another, and pay once', () => {
  const s = fresh();
  const w2 = C.defaultWheel('Grande'); w2.cards = ['Súper  Ruleta']; w2.segs = [{ min: 60, weight: 1 }]; s.wheels.push(w2);
  C.ingest(s, T, { type: 'card', who: 'a', card: 'otra' });
  assert.equal(s.queue.length, 0);
  C.ingest(s, T, { type: 'card', who: 'a', card: 'super ruleta' });
  C.ingest(s, T, { type: 'card', who: 'b', card: 'RULETA DEL TIEMPO' });
  const p = C.nextSpin(s, T);
  assert.equal(p.wheelName, 'Grande');
  assert.equal(C.nextSpin(s, T), null);
  assert.equal(C.finishSpin(s, T + 10), null);
  const r = C.loadState(JSON.parse(JSON.stringify(s))); // reload in the middle
  assert.equal(C.finishSpin(r, T + 6000).sec, 3600);
  assert.equal(C.finishSpin(r, T + 6001), null);
  C.clearSpin(r, T + 6000 + C.HOLD_MS);
  assert.equal(C.nextSpin(r, T + 20000).who, 'b');
});
test('results follow the weights, and the arrow is on the winning slice', () => {
  const s = fresh(); const seen = [0, 0, 0, 0, 0, 0]; const N = 40000;
  for (let i = 0; i < N; i++) {
    C.enqueue(s, s.wheels[0].id, {}); const p = C.nextSpin(s, T); seen[p.index]++;
    let a = 0; const tot = p.segs.reduce((x, g) => x + g.weight, 0);
    for (let k = 0; k < p.index; k++) a += p.segs[k].weight / tot;
    assert.ok(p.at > a && p.at < a + p.segs[p.index].weight / tot);
    s.spin = null;
  }
  [30, 30, 20, 10, 8, 2].forEach((w, i) => assert.ok(Math.abs(seen[i] / N * 100 - w) < 1.2, `${i}: ${seen[i]}`));
});
test('mod commands', () => {
  const s = fresh();
  const mod = (text, more = {}) => C.command(s, T, { login: 'm', name: 'M', mod: true, text, ...more });
  assert.equal(mod('!ext +5').entry.sec, 300);
  assert.equal(mod('!ext -30s').entry.sec, -30);
  assert.equal(mod('!ext +1h30m').entry.sec, 3600); // cut to 60 min
  assert.equal(mod('!ext +1h30m', { broadcaster: true }).entry.sec, 5400);
  assert.equal(mod('!ext +5', { mod: false }), null);
  assert.equal(mod('!ext +5', { login: 'nightbot' }), null);
  assert.equal(mod('!extra +5'), null);
  assert.equal(mod('!ext hola'), null);
  assert.equal(mod('!ext +'), null);
  assert.equal(mod('!ext sigue').did, 'sigue');
  assert.equal(mod('!ext pausa').did, 'pausa');
  assert.equal(mod('!ext girar ruleta del tiempo').did, 'girar');
  assert.equal(mod('!ext deshacer').entry.sec, 5400);
  s.mods.allMods = false; assert.equal(mod('!ext +5'), null);
  s.mods.names = '@M, otro'; assert.equal(mod('!ext +5').entry.sec, 300);
});
test('Twitch lines', () => {
  const g = (id, n) => `@display-name=Ana;id=${n};login=ana;msg-id=${id};msg-param-sub-plan=1000;room-id=1 :tmi.twitch.tv USERNOTICE #c`;
  assert.deepEqual(S.readTwitch(g('submysterygift', 'z')), {});
  const s = fresh();
  for (let i = 0; i < 5; i++) C.ingest(s, T + i, S.readTwitch(g('subgift', i)).event);
  assert.equal(s.history.length, 1);
  assert.equal(s.history[0].sec, 1500);
  assert.equal(s.history[0].why, 'Ana regaló 5 subs Tier 1');
  assert.equal(S.readTwitch(g('resub', 1).replace('1000', '3000')).event.tier, 3);
  assert.equal(S.readTwitch(g('sub', 1).replace('1000', 'Prime')).event.prime, true);
  const b = S.readTwitch('@badges=moderator/1;bits=300;display-name=Leo;id=q;mod=1 :leo!leo@leo.tmi.twitch.tv PRIVMSG #c :Cheer300 hola :)');
  assert.equal(b.event.n, 300); assert.equal(b.chat.mod, true); assert.equal(b.chat.text, 'Cheer300 hola :)');
  assert.deepEqual(S.readTwitch('@room-id=1;source-room-id=2;bits=5 :a!a@a PRIVMSG #c :x'), {});
  assert.equal(S.cleanChannel(' https://www.twitch.tv/Heytoz/videos '), 'heytoz');
});
test('Streamloots and StreamElements messages', () => {
  const f = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
  assert.deepEqual(S.readStreamloots(JSON.stringify({ type: 'alert', ack: { correlationId: 'k' }, data: { type: 'redemption', cardName: 'X', fields: f({ rarity: 'EPIC', username: 'Ana' }) } })), { type: 'card', who: 'Ana', card: 'X', id: 'sl:k' });
  assert.equal(S.readStreamloots(JSON.stringify({ data: { type: 'purchase', fields: f({ giftee: 'Leo', quantity: '4', username: 'Ana' }) } })).n, 4);
  assert.equal(S.readStreamloots(': ping'), null);
  assert.equal(S.streamlootsId('https://widgets.streamloots.com/alerts/12345678-aaaa-bbbb-cccc-1234567890ab?x=1'), '12345678-aaaa-bbbb-cccc-1234567890ab');
  assert.equal(S.streamlootsId('https://evil.example/alerts/12345678-aaaa'), '');
  const tip = { type: 'message', topic: 'channel.tips', id: 'm', data: { _id: 't', status: 'success', donation: { user: { username: 'Ana' }, amount: 4.2, currency: 'USD' } } };
  assert.deepEqual(S.readTip(tip), { type: 'tip', who: 'Ana', amount: 4.2, currency: 'USD', id: 'se:t' });
  tip.data.status = 'pending'; assert.equal(S.readTip(tip), null);
});
test('overlays receive nothing private', () => {
  const s = fresh(); s.mods.names = 'secreto';
  assert.ok(!JSON.stringify(C.snapshot(s, T)).includes('secreto'));
});
