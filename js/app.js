import * as C from './core.js';
import * as P from './play.js';
import * as Src from './sources.js';
import { drawWheel, spinAngle, PALETTES } from './wheel.js';
import { hostLink, newRoom } from './link.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const now = () => Date.now();
const STATE_KEY = 'htz_ext_state';
const PRIVATE_KEY = 'htz_ext_private'; // Streamloots link and StreamElements token: never leave this browser
const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };

let s = C.defaultState();
let priv = { twitch: '', streamloots: '', streamelements: '', room: '' };
let link = null;
let tab = 'times';
let saveFailed = false;
const conns = {};
const status = { twitch: ['off', ''], streamloots: ['off', ''], streamelements: ['off', ''], overlays: ['off', ''] };

function save() {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); saveFailed = false; } catch (e) {
    if (!saveFailed) toast('El navegador no deja guardar: si recargas, se perderá la cuenta');
    saveFailed = true;
  }
}
const savePrivate = () => { try { localStorage.setItem(PRIVATE_KEY, JSON.stringify(priv)); } catch (e) { /* told by save() */ } };
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
// After any change: save, draw and tell the overlays
function changed() { save(); renderTop(); link?.send(); }
// The chat can bring many messages a second: those changes are shown together on the next tick and saved every 3 s
let chatDirty = false;
let unsaved = false;
let savedAt = 0;

// --- Events and connections ---
function onEvent(ev) {
  const r = C.ingest(s, now(), ev);
  if (!r) return;
  if (r.sec) P.eventHit(s, now(), r.who, ev.type === 'gift' ? r.sec / r.n : r.sec, ev.test);
  if (r.card) {
    if (!r.wheels) toast(`Carta «${r.card}» de ${ev.who}: ninguna ruleta la usa`);
    renderSeen();
  }
  step();
  changed();
}
function onChat(m) {
  if (!m.test && C.command(s, now(), m)) { step(); changed(); return; }
  const order = m.test ? null : P.command(s, now(), m);
  if (order) {
    if (order.error) toast(order.error);
    changed();
    return;
  }
  const heard = P.hear(s, now(), m);
  if (C.countMessage(s, now(), m) || heard) chatDirty = true;
  if (heard && s.game?.over) { unsaved = false; changed(); } // a win may have added time: saved at once
}
function setStatus(k, st, text) { status[k] = [st, text]; renderChips(); const e = $(`st-${k}`); if (e) e.textContent = text; }
function connect(k) {
  conns[k]?.close();
  conns[k] = null;
  const on = { onEvent, onChat, onStatus: (st, text) => setStatus(k, st, text) };
  const v = priv[k];
  if (!v) { setStatus(k, 'off', 'Sin conectar'); return; }
  conns[k] = { twitch: Src.connectTwitch, streamloots: Src.connectStreamloots, streamelements: Src.connectStreamElements }[k](v, on);
}
function openLink() {
  link?.close();
  link = hostLink(priv.room, () => P.snapshot(s, now()), (n, err) => setStatus('overlays', err ? 'error' : n ? 'on' : 'off', err ? `Overlays: ${err}` : `${n} en OBS`));
}

// --- Main loop ---
function step() {
  const t = now();
  let any = C.checkEnd(s, t);
  any = P.step(s, t) || any;
  any = !!C.finishSpin(s, t) || any;
  any = C.clearSpin(s, t) || any;
  any = !!C.nextSpin(s, t) || any;
  return any;
}
let beat = 0;
function tick() {
  if (step()) { changed(); chatDirty = false; }
  else if (chatDirty) { chatDirty = false; unsaved = true; renderTop(); link?.send(); }
  else if (++beat % 20 === 0) link?.send(); // every 5 s, so that the overlays know the panel is alive
  if (unsaved && now() - savedAt > 3000) { unsaved = false; savedAt = now(); save(); }
  renderClock();
  renderNow();
}

// --- Top of the panel ---
function renderClock() {
  const left = C.timeLeft(s, now());
  const text = C.clockText(left);
  $('clock').textContent = text;
  $('clock').className = `${text.length > 8 ? 'long' : ''} ${left < 600 ? 'low' : ''}`;
  const ran = C.timeRan(s, now());
  $('clockNote').textContent = `${s.clock.ended ? 'Terminó. ' : s.clock.running ? '' : 'En pausa. '}Llevas ${C.clockText(ran)}${s.capHours > 0 ? ` de un máximo de ${s.capHours} h` : ''}`;
  $('play').textContent = s.clock.running ? 'Pausar' : 'Iniciar';
  $('play').disabled = !s.clock.running && left <= 0;
}
const setHtml = (e, html) => { if (e.dataset.h !== html) { e.dataset.h = html; e.innerHTML = html; } };
const hhmm = (t) => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
function renderHistory() {
  setHtml($('history'), s.history.slice(0, 100).map((h) => `<div class="li ${h.undone ? 'undone' : ''}"><span>${esc(h.why)}${h.test ? ' <span class="tag">prueba</span>' : ''}<br><span class="note">${hhmm(h.at)}${h.undone ? ' · deshecho' : ''}${h.note ? ` · ${esc(h.note)}` : ''}</span></span><span class="row">${h.kind === 'end' ? '' : `<b class="${h.sec < 0 ? 'neg' : h.sec ? 'pos' : ''}">${h.sec ? C.deltaText(h.sec) : 'sin tiempo'}</b>`}${h.sec && !h.undone ? `<button data-undo="${h.id}">Deshacer</button>` : ''}</span></div>`).join('')
    || '<p class="note">Aquí aparece cada cambio de tiempo. Puedes probar con la pestaña «Simular».</p>');
  $('undoLast').disabled = !s.history.some((h) => h.sec && !h.undone);
}
const wheelOptions = (cur) => s.wheels.map((w) => `<option value="${w.id}" ${w.id === cur ? 'selected' : ''}>${esc(w.name)}</option>`).join('');
// What is going on now: happy hour, poll and game, with a button to stop each one
const mmss = (ms) => { const x = Math.ceil(Math.max(0, ms) / 1000); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
function renderNow() {
  const t = now();
  const list = [];
  const happy = C.happyLeft(s, t);
  if (happy) list.push(['happy', `Hora feliz x${s.happy.mult}`, `Quedan ${mmss(happy)}`, 'Terminar']);
  if (s.poll) {
    const c = P.pollCounts(s.poll);
    list.push(['poll', s.poll.q, s.poll.over ? s.poll.over.text : `${s.poll.opts.map((o, i) => `${o.text}: ${c[i]}`).join(' · ')} · quedan ${mmss(s.poll.endsAt - t)}`, s.poll.over ? 'Quitar' : 'Terminar y aplicar']);
  }
  const g = s.game;
  if (g) {
    const top = Object.values(g.players).sort((a, b) => b.n - a.n)[0];
    const how = { boss: () => `${g.hp} de ${g.max} de vida${top?.n ? ` · más daño: ${top.name} (${top.n})` : ''}`, word: () => `${g.shown} · respuesta: ${g.answer}`, number: () => `Entre ${g.lo} y ${g.hi} · respuesta: ${g.answer}`, trivia: () => `${g.shown} · respuesta: ${g.answers[0]}`, teams: () => `${g.a} ${g.pa}, ${g.b} ${g.pb}` }[g.type]();
    list.push(['game', g.title || P.GAMES[g.type], g.over ? g.over.text : `${how}${g.endsAt ? ` · quedan ${mmss(g.endsAt - t)}` : ''}`, g.over ? 'Quitar' : 'Cancelar']);
  }
  const box = $('now');
  box.hidden = !list.length;
  // The buttons are only rebuilt when the list changes, so that a click is never lost
  setHtml(box, list.map(([k, title, , label]) => `<div class="li"><span><b style="white-space:normal">${esc(title)}</b><br><span class="note" data-line="${k}"></span></span><button data-stop="${k}">${label}</button></div>`).join(''));
  list.forEach(([k, , line]) => { const e = box.querySelector(`[data-line="${k}"]`); if (e.textContent !== line) e.textContent = line; });
  const rank = $('rankList');
  if (rank) setHtml(rank, C.ranking(s, 10).map((p, i) => `<div class="li"><span>${i + 1}. ${esc(p.name)}</span><b class="pos">${C.deltaText(p.sec)}</b></div>`).join('') || '<p class="note">Aún nadie ha sumado tiempo.</p>');
  const talk = $('talkList');
  if (talk) setHtml(talk, C.talkers(s, 10).map((p, i) => `<div class="li"><span>${i + 1}. ${esc(p.name)}</span><b>${p.n}</b></div>`).join('') || '<p class="note">Se cuenta desde que inicias el reloj.</p>');
  document.querySelectorAll('[data-goal]').forEach((e) => { const x = s.goals[e.dataset.goal]; const text = x ? `${x.done ? 'Cumplida. ' : ''}Van ${Math.round(C.goalNow(s, x, t) * 10) / 10}` : ''; if (e.textContent !== text) e.textContent = text; });
}
function renderWheelBox() {
  const pick = $('wheelPick');
  const cur = pick.value;
  setHtml(pick, wheelOptions());
  if (s.wheels.some((w) => w.id === cur)) pick.value = cur;
  const p = s.spin;
  const more = s.queue.length ? ` · ${s.queue.length} en cola` : '';
  const who = p?.who ? ` por ${p.who}` : '';
  $('wheelMsg').textContent = !p ? '' : p.done ? `${C.deltaText(p.segs[p.index].min * 60)}${who}${more}` : `${p.wheelName}${who}${more}`;
  paintWheel();
}
function paintWheel() {
  const p = s.spin;
  if (p) drawWheel($('wheel'), p.segs, spinAngle(p, now() - p.startedAt), s.look.palette);
  else drawWheel($('wheel'), C.usable(s.wheels.find((w) => w.id === $('wheelPick').value) || s.wheels[0]), -0.8, s.look.palette);
}
function frame() { if (s.spin && !s.spin.done) paintWheel(); requestAnimationFrame(frame); }
const NAMES = { twitch: 'Twitch', streamloots: 'Streamloots', streamelements: 'StreamElements', overlays: 'Overlays' };
function renderChips() {
  $('chips').innerHTML = Object.entries(NAMES).map(([k, n]) => `<button class="chipb" data-go="${k === 'overlays' ? 'overlays' : 'conn'}" title="${esc(status[k][1])}"><i class="dot ${status[k][0]}"></i>${n}${k === 'overlays' && status[k][0] !== 'error' ? `: ${esc(status[k][1])}` : ''}</button>`).join('');
}
function renderTop() { renderClock(); renderHistory(); renderWheelBox(); renderNow(); }

// --- Tabs. data-k is the path of the value in the state ---
const get = (path) => path.split('.').reduce((o, k) => o?.[k], s);
const set = (path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], s)[last] = v; };
const num = (k, label, attrs = 'min="0" step="any"') => `<label class="f" for="${k}"><span>${label}</span><input type="number" id="${k}" data-k="${k}" value="${get(k)}" ${attrs}></label>`;
const check = (k, label) => `<label class="f sw" for="${k}"><span>${label}</span><input type="checkbox" id="${k}" data-k="${k}" ${get(k) ? 'checked' : ''}></label>`;
const text = (k, label, max = 60) => `<label class="f wide" for="${k}"><span>${label}</span><input id="${k}" data-k="${k}" maxlength="${max}" value="${esc(get(k))}"></label>`;
const overlayUrl = (type) => `${location.href.split(/[?#]/)[0].replace(/[^/]*$/, '')}overlay.html?type=${type}&room=${priv.room}`;
const pct = (v) => `${Math.round(v * 10) / 10}%`;

const TABS = { times: 'Tiempos', wheels: 'Ruletas', polls: 'Encuestas', games: 'Juegos', goals: 'Metas y rankings', conn: 'Conexiones', overlays: 'Overlays', mods: 'Moderadores', sim: 'Simular' };
const VIEWS = {
  times: () => `<div class="cols">
<section><h3>Minutos por sub</h3>${num('rules.sub1', 'Sub Tier 1 o Prime')}${num('rules.sub2', 'Sub Tier 2')}${num('rules.sub3', 'Sub Tier 3')}${num('rules.gift1', 'Regalada Tier 1')}${num('rules.gift2', 'Regalada Tier 2')}${num('rules.gift3', 'Regalada Tier 3')}</section>
<section><h3>Bits, cofres y donaciones</h3>${num('rules.bitsPer', 'Cada tantos bits', 'min="1"')}${num('rules.bitsMin', 'suman estos minutos')}${num('rules.chestMin', 'Minutos por cofre de Streamloots')}
<h3>Donaciones por moneda</h3><div class="grid tip note"><span>Moneda</span><span>Cada</span><span>Minutos</span></div>
${s.rules.tips.map((t, i) => `<div class="grid tip"><input id="tc${i}" data-k="rules.tips.${i}.currency" maxlength="3" value="${esc(t.currency)}" aria-label="Moneda"><input id="tp${i}" type="number" min="0" step="any" data-k="rules.tips.${i}.per" value="${t.per}" aria-label="Cantidad"><input id="tm${i}" type="number" min="0" step="any" data-k="rules.tips.${i}.min" value="${t.min}" aria-label="Minutos"><button data-do="delTip" data-i="${i}" aria-label="Quitar moneda">×</button></div>`).join('')}
<button data-do="addTip">Añadir moneda</button>${check('rules.wholeBlocks', 'Contar solo bloques completos')}<p class="note">Si está apagado, 150 bits cuentan como bloque y medio.</p></section>
<section><h3>Duración</h3>${num('startHours', 'Horas al empezar', 'min="0" max="9999"')}${num('startMinutes', 'Minutos al empezar', 'min="0" max="59"')}${num('capHours', 'Tope total en horas (0 = sin límite)')}${check('rules.revive', 'Un evento revive la cuenta si llegó a 0')}
<button data-do="reset" class="danger">Empezar un extensible nuevo</button><p class="note">Pone el tiempo inicial y borra el historial. Conserva tus ajustes.</p></section></div>`,
  wheels: () => `<div class="cols">${s.wheels.map((w, wi) => { const c = C.chances(w); return `<section><h3>${esc(w.name) || 'Ruleta'}</h3>${text(`wheels.${wi}.name`, 'Nombre', 40)}
<label class="f wide" for="cards${wi}"><span>Cartas de Streamloots que la giran, separadas por punto y coma</span><input id="cards${wi}" data-cards="${wi}" value="${esc(w.cards.join('; '))}"></label>
<div class="row" data-seen="${wi}"></div>
<div class="grid seg note"><span>Minutos</span><span>Peso</span><span>Sale</span></div>
${w.segs.map((g, i) => `<div class="grid seg"><input id="m${wi}-${i}" type="number" step="any" data-k="wheels.${wi}.segs.${i}.min" data-w="${wi}" value="${g.min}" aria-label="Minutos"><input id="w${wi}-${i}" type="number" min="0" step="any" data-k="wheels.${wi}.segs.${i}.weight" data-w="${wi}" value="${g.weight}" aria-label="Peso"><output data-pct="${wi}-${i}">${pct(c[i])}</output><button data-do="delSeg" data-w="${wi}" data-i="${i}" aria-label="Quitar tiempo">×</button></div>`).join('')}
<button data-do="addSeg" data-w="${wi}">Añadir tiempo</button>${num(`wheels.${wi}.seconds`, 'Duración del giro (s)', 'min="1" max="30"')}
<div class="row"><button data-do="copyWheel" data-w="${wi}">Duplicar</button>${s.wheels.length > 1 ? `<button class="danger" data-do="delWheel" data-w="${wi}">Borrar ruleta</button>` : ''}</div></section>`; }).join('')}
<section><h3>Otra ruleta</h3><button data-do="addWheel">Añadir ruleta</button><p class="note">Los minutos negativos quitan tiempo. No importan las mayúsculas ni los acentos en el nombre de la carta. Los giros esperan en cola y se muestran de uno en uno.</p></section></div>`,
  polls: () => `<div class="cols"><section><h3>Pregunta</h3>${text('pollCfg.q', 'Texto', 100)}${num('pollCfg.seconds', 'Duración (s)', 'min="5" max="3600"')}<button class="main" data-do="startPoll">Iniciar encuesta</button><p class="note">El chat vota escribiendo solo el número. Cada persona tiene un voto y puede cambiarlo. Si hay empate, sale una al azar entre las empatadas.</p></section>
<section><h3>Opciones y lo que provoca cada una</h3>${s.pollCfg.opts.map((o, i) => `<div class="poll"><div class="grid opt"><input id="po${i}" data-k="pollCfg.opts.${i}.text" maxlength="50" value="${esc(o.text)}" aria-label="Opción ${i + 1}"><button data-do="delOpt" data-i="${i}" aria-label="Quitar opción" ${s.pollCfg.opts.length < 3 ? 'disabled' : ''}>×</button></div>
<div class="grid opt2"><select id="pa${i}" data-act="${i}" aria-label="Efecto">${[['', 'No cambia nada'], ['min', 'Suma minutos'], ['wheel', 'Gira una ruleta'], ['happy', 'Hora feliz']].map(([v, l]) => `<option value="${v}" ${o.act === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${o.act === 'min' ? `<input id="pm${i}" type="number" step="any" data-k="pollCfg.opts.${i}.min" data-signed value="${o.min}" aria-label="Minutos">` : ''}</div>${o.act === 'wheel' ? `<select id="pw${i}" data-k="pollCfg.opts.${i}.wheel" aria-label="Ruleta">${wheelOptions(o.wheel)}</select>` : ''}</div>`).join('')}<button data-do="addOpt" ${s.pollCfg.opts.length >= 9 ? 'disabled' : ''}>Añadir opción</button></section></div>`,
  games: () => { const g = (type, how, body) => `<section><h3>${P.GAMES[type]}</h3><p class="note">${how}</p>${body}<button class="main" data-do="startGame" data-type="${type}">Iniciar</button></section>`; const win = (t) => num(`gameCfg.${t}.win`, 'Minutos que suma ganar'); const time = (t, l = 'Tiempo límite en segundos') => num(`gameCfg.${t}.seconds`, l); return `<div class="cols">
${g('boss', 'El chat escribe !atacar y le quita entre 5 y 15 de vida. Uno de cada diez golpes hace el triple.', `${text('gameCfg.boss.name', 'Nombre del jefe', 30)}${num('gameCfg.boss.hp', 'Vida', 'min="1" max="10000000"')}${num('gameCfg.boss.cooldown', 'Segundos entre ataques de una persona')}${num('gameCfg.boss.perMin', 'Daño extra por minuto que suma un evento (0 = nada)')}${win('boss')}${time('boss', 'Tiempo límite en segundos (0 = sin límite)')}${num('gameCfg.boss.lose', 'Minutos que quita si escapa')}`)}
${g('teams', 'Cada persona elige bando con su primer mensaje y suma puntos.', `${text('gameCfg.teams.a', 'Primer equipo', 15)}${text('gameCfg.teams.b', 'Segundo equipo', 15)}${num('gameCfg.teams.cooldown', 'Segundos entre puntos de una persona')}${time('teams', 'Duración en segundos')}${win('teams')}`)}
${g('number', 'El chat escribe números y ve si es mayor o menor.', `${num('gameCfg.number.max', 'Número más alto', 'min="2" max="1000000"')}${time('number', 'Tiempo límite en segundos (0 = sin límite)')}${win('number')}`)}
${g('word', 'Gana quien la ordene primero. No importan los acentos.', `<label class="f wide" for="gameCfg.word.list"><span>Palabras, separadas por comas</span><textarea id="gameCfg.word.list" data-k="gameCfg.word.list">${esc(s.gameCfg.word.list)}</textarea></label>${time('word', 'Tiempo límite en segundos (0 = sin límite)')}${win('word')}`)}
${g('trivia', 'Gana quien responda primero. Las preguntas no se repiten hasta que salen todas.', `<label class="f wide" for="gameCfg.trivia.list"><span>Una por línea: pregunta | respuesta | otra respuesta válida</span><textarea id="gameCfg.trivia.list" data-k="gameCfg.trivia.list">${esc(s.gameCfg.trivia.list)}</textarea></label>${time('trivia', 'Tiempo límite en segundos (0 = sin límite)')}${win('trivia')}`)}</div>`; },
  goals: () => `<div class="cols"><section><h3>Hora feliz</h3>${num('happy.mult', 'Multiplicador de subs, bits, donaciones y cofres', 'min="1" max="20" step="any"')}${num('happy.minutes', 'Duración en minutos', 'min="1" max="1440"')}<button class="main" data-do="happy">Empezar hora feliz</button><p class="note">Si ya hay una, se alarga. No multiplica ruletas, juegos ni ajustes a mano.</p></section>
<section><h3>Metas</h3>${s.goals.map((g, i) => `<div class="poll"><div class="grid opt"><input id="gn${i}" data-k="goals.${i}.name" maxlength="40" value="${esc(g.name)}" aria-label="Nombre de la meta"><button data-do="delGoal" data-i="${i}" aria-label="Quitar meta">×</button></div>
<div class="grid opt2"><select id="gt${i}" data-gtype="${i}" aria-label="Qué cuenta">${[['subs', 'Subs'], ['bits', 'Bits'], ['money', 'Donaciones'], ['hours', 'Horas de extensible']].map(([v, l]) => `<option value="${v}" ${g.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select><input id="gg${i}" type="number" min="0" step="any" data-k="goals.${i}.target" value="${g.target}" aria-label="Objetivo"></div>
${g.type === 'money' ? `<label class="f" for="gc${i}"><span>Moneda</span><input id="gc${i}" data-k="goals.${i}.currency" maxlength="3" value="${esc(g.currency)}"></label>` : ''}
<select id="gr${i}" data-k="goals.${i}.reward" aria-label="Premio">${[['', 'Sin premio'], ['happy', 'Al cumplirla: hora feliz'], ['wheel', 'Al cumplirla: gira la primera ruleta']].map(([v, l]) => `<option value="${v}" ${g.reward === v ? 'selected' : ''}>${l}</option>`).join('')}</select><p class="note" data-goal="${i}"></p></div>`).join('')}<button data-do="addGoal">Añadir meta</button><p class="note">Las horas cuentan lo que ha durado más lo que queda.</p></section>
<section><h3>Quién ha sumado más tiempo</h3><div id="rankList"></div></section>
<section><h3>Quién comenta más</h3><div id="talkList"></div>${num('talkCfg.gap', 'Segundos entre mensajes que cuentan (0 = todos)')}${text('talkCfg.skip', 'No contar a, separados por comas', 300)}<p class="note">No cuentan los bots conocidos ni los mensajes que empiezan por «!».</p></section></div>`,
  conn: () => `<div class="cols">
<section><h3>Twitch</h3><p class="note">Subs, bits y comandos del chat. No hace falta iniciar sesión.</p>${conn('twitch', 'Nombre del canal', 'text')}</section>
<section><h3>Streamloots</h3><p class="note">En Streamloots, abre tu widget de alertas y copia su URL. Es privada: quien la tenga puede ver tus alertas.</p>${conn('streamloots', 'URL del widget de alertas', 'password')}</section>
<section><h3>StreamElements</h3><p class="note">Para las donaciones. En StreamElements, pulsa tu avatar, elige tu canal y copia el <b>Overlay Token</b>. También sirve el JWT, pero da más acceso a tu cuenta.</p>${conn('streamelements', 'Overlay Token', 'password')}</section></div>
<p class="note" style="margin-top:18px">El enlace y el token se guardan solo en este navegador, sin cifrar. No van a los overlays ni a ningún servidor nuestro. El panel tiene que quedarse abierto durante el directo: lo que ocurra con él cerrado no se cuenta.</p>`,
  overlays: () => `<h3>Enlaces para OBS</h3><div class="links">${[['timer', 'Cuenta atrás', '600 × 300'], ['elapsed', 'Tiempo transcurrido', '600 × 240'], ['wheel', 'Ruleta', '600 × 670'], ['feed', 'Últimos eventos', '600 × 230'], ['rank', 'Ranking de tiempo añadido', '600 × 420'], ['talk', 'Ranking de comentarios', '600 × 420'], ['hits', 'Daño al jefe en vivo', '600 × 760'], ['game', 'Juego en curso', '600 × 330'], ['poll', 'Encuesta', '600 × 420'], ['goals', 'Metas', '600 × 420']].map(([k, n, size]) => `<div><label for="ov-${k}">${n} <span class="note">(${size})</span></label><div class="link"><input id="ov-${k}" readonly value="${esc(overlayUrl(k))}"><button data-do="copy" data-id="ov-${k}">Copiar</button></div></div>`).join('')}</div>
<p class="note">En OBS: Fuentes, Añadir, Navegador, y pega el enlace con ese ancho y alto. La encuesta, el juego y el daño solo se ven mientras hay uno en marcha.</p><div class="cols" style="margin-top:20px"><section><h3>Seguridad</h3><button data-do="newRoom">Cambiar los enlaces</button><p class="note">Hazlo si alguien más los tiene. Los anteriores dejan de funcionar.</p></section>
<section><h3>Aspecto</h3><div class="sw7">${Object.entries(PALETTES).map(([k, p]) => `<button data-do="palette" data-p="${k}" aria-pressed="${s.look.palette === k}" aria-label="${p.name}" title="${p.name}" style="background:${p.accent}"></button>`).join('')}</div>${text('look.label', 'Texto debajo del reloj', 40)}${check('look.panel', 'Fondo oscuro detrás del texto')}${check('look.autoHideWheel', 'Mostrar la ruleta solo al girar')}</section><section><h3>Cuánto se muestra</h3>${check('look.showRan', 'Añadir el tiempo transcurrido bajo la cuenta atrás')}${text('look.ranLabel', 'Texto del tiempo transcurrido', 30)}${num('look.feedCount', 'Últimos eventos', 'min="1" max="10"')}${num('look.rankCount', 'Puestos en los rankings', 'min="1" max="10"')}${num('look.hitCount', 'Golpes al jefe en la lista', 'min="1" max="15"')}</section></div>`,
  mods: () => { const p = esc(s.mods.prefix); return `<div class="cols"><section><h3>Quién puede usarlos</h3>${check('mods.on', 'Aceptar comandos desde el chat')}${check('mods.allMods', 'Todos los moderadores del canal')}${text('mods.names', 'Otras personas, separadas por comas', 300)}${text('mods.prefix', 'Comando', 15)}${num('mods.maxMin', 'Máximo por comando, en minutos (0 = sin límite)')}<p class="note">El dueño del canal siempre puede y no tiene máximo. Nightbot, Botrix, StreamElements y otros bots no pueden, aunque sean moderadores.</p></section>
<section><h3>Comandos</h3><dl><dt><code>${p} +5</code></dt><dd>Suma 5 minutos. También <code>-5</code>, <code>+30s</code> o <code>+1h30m</code></dd><dt><code>${p} pausa</code></dt><dd>Pausa la cuenta</dd><dt><code>${p} sigue</code></dt><dd>La reanuda</dd><dt><code>${p} girar</code></dt><dd>Gira la primera ruleta, o la que escribas después</dd><dt><code>${p} deshacer</code></dt><dd>Deshace el último cambio</dd><dt><code>${p} feliz 10</code></dt><dd>Hora feliz de 10 minutos. <code>${p} feliz fin</code> la termina</dd><dt><code>${p} encuesta</code></dt><dd>Inicia la encuesta preparada</dd><dt><code>${p} jefe</code></dt><dd>Inicia ese juego. También <code>equipos</code>, <code>numero</code>, <code>palabra</code> y <code>trivia</code></dd><dt><code>${p} parar</code></dt><dd>Quita la encuesta y el juego sin aplicar nada</dd></dl></section></div>`; },
  sim: () => `<div class="cols"><section><h3>Un evento de prueba</h3><label class="f wide" for="simWho"><span>Nombre</span><input id="simWho" value="Espectador" maxlength="25"></label><div class="row">
<button data-sim="sub1">Sub Tier 1</button><button data-sim="sub2">Sub Tier 2</button><button data-sim="sub3">Sub Tier 3</button><button data-sim="gift">5 subs regaladas</button><button data-sim="bits">500 bits</button><button data-sim="chest">3 cofres</button></div></section>
<section><h3>Carta de Streamloots</h3><label class="f wide" for="simCard"><span>Nombre de la carta</span><input id="simCard" value="${esc(s.wheels[0].cards[0] || '')}"></label><button class="main" data-sim="card">Usar la carta</button><button data-sim="card3">Usarla 3 veces seguidas</button></section>
<section><h3>Donación</h3><div class="row"><input id="simAmount" type="number" value="100" min="0" step="any" aria-label="Cantidad" style="width:120px"><input id="simCur" value="${esc(s.rules.tips[0]?.currency || 'USD')}" maxlength="3" aria-label="Moneda" style="width:90px"><button data-sim="tip">Donar</button></div>
</section><section><h3>Chat</h3><button data-do="fakeChat" class="${fakeTimer ? 'main' : ''}">${fakeTimer ? 'Parar chat de prueba' : 'Iniciar chat de prueba'}</button><p class="note">Espectadores inventados que comentan, votan y juegan. Inicia el reloj, una encuesta o un juego para verlo.</p><h3>Al terminar</h3><button data-do="undoTests">Borrar todas las pruebas</button><p class="note">Las pruebas cambian el reloj de verdad y salen en los overlays. Este botón quita su tiempo y las borra del historial.</p></section></div>`,
};
function conn(k, label, type) {
  return `<form data-conn="${k}" class="grid"><label for="c-${k}">${label}</label><input id="c-${k}" type="${type}" autocomplete="off" spellcheck="false" value="${esc(priv[k])}"><div class="row"><button class="main" style="padding:8px 14px">Conectar</button><button type="button" data-do="off" data-c="${k}" style="padding:8px 14px">Desconectar y olvidar</button></div><p class="note" id="st-${k}" role="status">${esc(status[k][1])}</p></form>`;
}
function renderTabs() {
  $('tabs').innerHTML = Object.entries(TABS).map(([k, v]) => `<button role="tab" id="tab-${k}" data-tab="${k}" aria-selected="${tab === k}">${v}</button>`).join('');
  $('view').innerHTML = VIEWS[tab]();
  renderSeen();
  renderNow();
}
// Cards that have already arrived, to link them with a click instead of typing the name
function renderSeen() {
  document.querySelectorAll('[data-seen]').forEach((box) => {
    const w = s.wheels[box.dataset.seen];
    const list = s.cards.filter((c) => !w.cards.some((x) => C.normName(x) === C.normName(c))).slice(0, 8);
    box.innerHTML = list.length ? `<span class="note">Cartas recibidas:</span>${list.map((c) => `<button data-do="linkCard" data-w="${box.dataset.seen}" data-name="${esc(c)}">+ ${esc(c)}</button>`).join('')}` : '';
  });
}
function applyLook() {
  const p = PALETTES[s.look.palette] || PALETTES.red;
  document.documentElement.style.setProperty('--accent', p.accent);
  document.documentElement.style.setProperty('--on', p.on);
}

// --- Simulator: builds the same raw messages that the services send ---
function simulate(kind) {
  const who = $('simWho').value.trim() || 'Espectador';
  const id = () => `sim-${C.uid()}`;
  const tag = (v) => v.replace(/\\/g, '\\\\').replace(/;/g, '\\:').replace(/ /g, '\\s');
  const notice = (msg, plan) => Src.readTwitch(`@display-name=${tag(who)};id=${id()};msg-id=${msg};msg-param-sub-plan=${plan} :tmi.twitch.tv USERNOTICE #x`).event;
  const loot = (data) => Src.readStreamloots(JSON.stringify({ type: 'alert', ack: { correlationId: id() }, data }));
  const field = (name, value) => ({ name, value: String(value) });
  const card = () => loot({ type: 'redemption', cardName: $('simCard').value, fields: [field('username', who)] });
  const make = {
    sub1: () => [notice('sub', 1000)], sub2: () => [notice('sub', 2000)], sub3: () => [notice('resub', 3000)],
    gift: () => Array.from({ length: 5 }, () => notice('subgift', 1000)),
    bits: () => [Src.readTwitch(`@display-name=${tag(who)};id=${id()};bits=500 :x!x@x PRIVMSG #x :Cheer500`).event],
    chest: () => [loot({ type: 'purchase', fields: [field('quantity', 3), field('username', who)] })],
    card: () => [card()], card3: () => [card(), card(), card()],
    tip: () => [Src.readTip({ type: 'message', topic: 'channel.tips', data: { _id: id(), status: 'success', donation: { user: { username: who }, amount: $('simAmount').value, currency: $('simCur').value } } })],
  }[kind]();
  make.filter(Boolean).forEach((ev) => onEvent({ ...ev, test: true }));
}

// A made-up audience. It knows the answers, but rarely gives them.
let fakeTimer = null;
const FAKE = ['NekoLuna', 'PixelTaco', 'Drako_77', 'MapacheGamer', 'SofiCraft', 'ElTioRandom', 'Kiwi_Zero', 'ValePlay', 'NachoByte', 'LunaRoja'];
const FAKE_TALK = ['jajaja', 'vamos por 24 horas', 'GG', 'otra ruleta', 'hoy no se duerme', 'qué buena'];
function fakeChat() {
  const any = (l) => l[Math.floor(Math.random() * l.length)];
  const name = any(FAKE.slice(0, 1 + Math.floor(Math.random() * FAKE.length))); // the first ones talk more
  const g = s.game && !s.game.over ? s.game : null;
  const lines = [any(FAKE_TALK)];
  if (s.poll && !s.poll.over) lines.push(String(1 + Math.floor(Math.random() * s.poll.opts.length)));
  if (g) {
    const right = Math.random() < 0.05;
    lines.push({ boss: () => '!atacar', teams: () => any([P.teamCommand(g.a), P.teamCommand(g.b)]), number: () => String(g.lo + Math.floor(Math.random() * (g.hi - g.lo + 1))), word: () => (right ? g.answer : g.shown.toLowerCase()), trivia: () => (right ? g.answers[0] : 'ni idea') }[g.type]());
  }
  onChat({ login: name.toLowerCase(), name, text: any(lines), test: true });
}

// --- What the buttons do ---
let armed = null;
function confirmTwice(b, label) { // no browser dialogs: the button itself asks
  if (armed === b) { armed = null; return true; }
  armed = b;
  const old = b.textContent;
  b.textContent = label;
  setTimeout(() => { if (armed === b) armed = null; b.textContent = old; }, 4000);
  return false;
}
const ACTIONS = {
  delTip: (d) => s.rules.tips.splice(d.i, 1),
  addTip: () => s.rules.tips.push({ currency: '', per: 1, min: 1 }),
  addSeg: (d) => s.wheels[d.w].segs.push({ min: 15, weight: 10 }),
  delSeg: (d) => s.wheels[d.w].segs.splice(d.i, 1),
  addWheel: () => s.wheels.push({ ...C.defaultWheel(`Ruleta ${s.wheels.length + 1}`), cards: [] }),
  copyWheel: (d) => { const w = structuredClone(s.wheels[d.w]); s.wheels.push({ ...w, id: C.uid(), name: `${w.name} (copia)`, cards: [] }); },
  delWheel: (d, b) => { if (!confirmTwice(b, '¿Seguro? Pulsa otra vez')) return false; s.wheels.splice(d.w, 1); return true; },
  linkCard: (d) => s.wheels[d.w].cards.push(d.name),
  reset: (d, b) => { if (!confirmTwice(b, '¿Seguro? Pulsa otra vez')) return false; C.resetRun(s, now()); return true; },
  undoTests: () => { clearInterval(fakeTimer); fakeTimer = null; C.undoTests(s, now()); },
  fakeChat: () => { if (fakeTimer) { clearInterval(fakeTimer); fakeTimer = null; } else fakeTimer = setInterval(fakeChat, 350); },
  addOpt: () => s.pollCfg.opts.push({ text: '', act: '', min: 5 }),
  delOpt: (d) => s.pollCfg.opts.splice(d.i, 1),
  addGoal: () => s.goals.push({ id: C.uid(), name: 'Nueva meta', type: 'subs', target: 100, currency: s.rules.tips[0]?.currency || 'USD', reward: '', done: false }),
  delGoal: (d) => s.goals.splice(d.i, 1),
  happy: () => { C.startHappy(s, now()); },
  startPoll: () => { if (s.poll && !s.poll.over) { toast('Ya hay una encuesta en marcha'); return false; } const e = P.startPoll(s, now()); if (e) toast(e); return !e; },
  startGame: (d) => { if (s.game && !s.game.over) { toast('Ya hay un juego en marcha'); return false; } const e = P.startGame(s, now(), d.type); if (e) toast(e); return !e; },
  palette: (d) => { s.look.palette = d.p; applyLook(); },
  off: (d) => { priv[d.c] = ''; savePrivate(); connect(d.c); },
  newRoom: (d, b) => { if (!confirmTwice(b, 'Tendrás que volver a pegarlos en OBS. Pulsa otra vez')) return false; priv.room = newRoom(); savePrivate(); openLink(); return true; },
  copy: (d) => { const i = $(d.id); navigator.clipboard.writeText(i.value).then(() => toast('Enlace copiado'), () => { i.select(); toast('Pulsa Ctrl+C para copiarlo'); }); return false; },
};
function bind() {
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; renderTabs(); $(`tab-${tab}`).focus({ preventScroll: true }); } });
  $('chips').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) { tab = b.dataset.go; renderTabs(); $('view').scrollIntoView({ block: 'nearest' }); } });
  $('view').addEventListener('input', (e) => {
    const t = e.target;
    const d = t.dataset;
    if (d.k) {
      const signed = d.signed !== undefined || (d.k.endsWith('.min') && d.w !== undefined);
      const max = t.max === '' ? 1e6 : Number(t.max);
      set(d.k, t.type === 'checkbox' ? t.checked : t.type === 'number' ? C.clampNum(t.value, signed ? -1e6 : Number(t.min || 0), max, 0) : t.value);
      if (d.w !== undefined) C.chances(s.wheels[d.w]).forEach((c, i) => { document.querySelector(`[data-pct="${d.w}-${i}"]`).textContent = pct(c); });
    } else if (d.cards !== undefined) {
      s.wheels[d.cards].cards = t.value.split(';').map((x) => x.trim()).filter(Boolean);
      renderSeen();
    } else if (d.act !== undefined) {
      const o = s.pollCfg.opts[d.act];
      o.act = t.value;
      if (o.act === 'wheel' && !o.wheel) o.wheel = s.wheels[0].id;
      renderTabs();
      $(t.id).focus();
    } else if (d.gtype !== undefined) {
      Object.assign(s.goals[d.gtype], { type: t.value, done: false });
      renderTabs();
      $(t.id).focus();
    } else return;
    // Raising a goal that was already reached opens it again
    if (d.k?.endsWith('.target')) s.goals.forEach((g) => { if (g.done && C.goalNow(s, g, now()) < g.target) g.done = false; });
    changed();
  });
  $('now').addEventListener('click', (e) => {
    const k = e.target.closest('[data-stop]')?.dataset.stop;
    if (!k) return;
    if (k === 'happy') C.stopHappy(s);
    if (k === 'game') s.game = null;
    if (k === 'poll') { if (s.poll.over) s.poll = null; else P.endPoll(s, now()); }
    step();
    changed();
  });
  $('view').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.sim) { simulate(b.dataset.sim); return; }
    const act = ACTIONS[b.dataset.do];
    if (!act || act(b.dataset, b) === false) return;
    renderTabs();
    changed();
  });
  $('view').addEventListener('submit', (e) => {
    e.preventDefault();
    const k = e.target.dataset.conn;
    if (!k) return;
    const raw = $(`c-${k}`).value;
    const v = { twitch: Src.cleanChannel, streamloots: Src.streamlootsId, streamelements: (x) => x.trim() }[k](raw);
    if (!v) { setStatus(k, 'error', k === 'streamloots' ? 'Pega la URL completa: https://widgets.streamloots.com/alerts/…' : 'Falta este dato'); return; }
    priv[k] = v;
    savePrivate();
    connect(k);
  });
  $('history').addEventListener('click', (e) => { const b = e.target.closest('[data-undo]'); if (b) { C.undo(s, now(), b.dataset.undo); changed(); } });
  $('undoLast').onclick = () => { C.undo(s, now()); changed(); };
  $('play').onclick = () => { if (s.clock.running) C.pause(s, now()); else C.start(s, now()); changed(); };
  const manual = (min) => { C.addTime(s, now(), min * 60, { why: 'Ajuste manual', kind: 'manual' }); changed(); };
  $('quick').innerHTML = [-15, -5, -1, 1, 5, 15].map((m) => `<button data-m="${m}">${m < 0 ? '−' : '+'}${Math.abs(m)}</button>`).join('');
  $('quick').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) manual(Number(b.dataset.m)); };
  $('custom').onsubmit = (e) => { e.preventDefault(); const v = Number($('customMin').value); if (v) manual(C.clampNum(v, -1e6, 1e6)); $('customMin').value = ''; };
  $('wheelPick').onchange = paintWheel;
  $('spinNow').onclick = () => {
    const w = s.wheels.find((x) => x.id === $('wheelPick').value) || s.wheels[0];
    if (!C.usable(w).length) { toast('Esa ruleta no tiene tiempos'); return; }
    C.enqueue(s, w.id, {});
    step();
    changed();
  };
  new ResizeObserver(paintWheel).observe($('wheel'));
  document.fonts?.ready.then(paintWheel);
}

function boot() {
  $('blocked').hidden = true;
  $('app').hidden = false;
  s = C.loadState(readJson(STATE_KEY));
  if (!readJson(STATE_KEY)) C.resetRun(s, now());
  priv = { ...priv, ...(readJson(PRIVATE_KEY) || {}) };
  if (!priv.room) { priv.room = newRoom(); savePrivate(); }
  applyLook();
  bind();
  Object.keys(status).forEach((k) => { status[k] = ['off', k === 'overlays' ? '0 en OBS' : 'Sin conectar']; });
  renderTabs();
  renderTop();
  renderChips();
  openLink();
  ['twitch', 'streamloots', 'streamelements'].forEach(connect);
  window.addEventListener('pagehide', () => { if (unsaved || chatDirty) save(); });
  const ticker = new Worker('js/ticker.js');
  ticker.onmessage = tick;
  requestAnimationFrame(frame);
}

// Only one panel per browser counts events: two would add everything twice
function claim() {
  if (!navigator.locks) { boot(); return; }
  navigator.locks.request('htz-ext-panel', { ifAvailable: true }, (lock) => {
    if (!lock) { $('blocked').hidden = false; return undefined; }
    boot();
    return new Promise(() => {});
  });
}
$('retry').onclick = claim;
claim();
