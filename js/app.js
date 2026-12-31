import * as C from './core.js';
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

// --- Events and connections ---
function onEvent(ev) {
  const r = C.ingest(s, now(), ev);
  if (!r) return;
  if (r.card) {
    if (!r.wheels) toast(`Carta «${r.card}» de ${ev.who}: ninguna ruleta la usa`);
    renderSeen();
  }
  step();
  changed();
}
function onChat(m) {
  if (C.command(s, now(), m)) { step(); changed(); }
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
  link = hostLink(priv.room, () => C.snapshot(s, now()), (n, err) => setStatus('overlays', err ? 'error' : n ? 'on' : 'off', err ? `Overlays: ${err}` : `${n} en OBS`));
}

// --- Main loop ---
function step() {
  const t = now();
  let any = C.checkEnd(s, t);
  any = !!C.finishSpin(s, t) || any;
  any = C.clearSpin(s, t) || any;
  any = !!C.nextSpin(s, t) || any;
  return any;
}
let beat = 0;
function tick() {
  if (step()) changed();
  else if (++beat % 20 === 0) link?.send(); // every 5 s, so that the overlays know the panel is alive
  renderClock();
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
const hhmm = (t) => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
function renderHistory() {
  $('history').innerHTML = s.history.slice(0, 100).map((h) => `<div class="li ${h.undone ? 'undone' : ''}"><span>${esc(h.why)}${h.test ? ' <span class="tag">prueba</span>' : ''}<br><span class="note">${hhmm(h.at)}${h.undone ? ' · deshecho' : ''}${h.note ? ` · ${esc(h.note)}` : ''}</span></span><span class="row">${h.kind === 'end' ? '' : `<b class="${h.sec < 0 ? 'neg' : h.sec ? 'pos' : ''}">${h.sec ? C.deltaText(h.sec) : 'sin tiempo'}</b>`}${h.sec && !h.undone ? `<button data-undo="${h.id}">Deshacer</button>` : ''}</span></div>`).join('')
    || '<p class="note">Aquí aparece cada cambio de tiempo. Puedes probar con la pestaña «Simular».</p>';
  $('undoLast').disabled = !s.history.some((h) => h.sec && !h.undone);
}
function renderWheelBox() {
  const pick = $('wheelPick');
  const cur = pick.value;
  pick.innerHTML = s.wheels.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('');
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
function renderTop() { renderClock(); renderHistory(); renderWheelBox(); }

// --- Tabs. data-k is the path of the value in the state ---
const get = (path) => path.split('.').reduce((o, k) => o?.[k], s);
const set = (path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], s)[last] = v; };
const num = (k, label, attrs = 'min="0" step="any"') => `<label class="f" for="${k}"><span>${label}</span><input type="number" id="${k}" data-k="${k}" value="${get(k)}" ${attrs}></label>`;
const check = (k, label) => `<label class="f sw" for="${k}"><span>${label}</span><input type="checkbox" id="${k}" data-k="${k}" ${get(k) ? 'checked' : ''}></label>`;
const text = (k, label, max = 60) => `<label class="f wide" for="${k}"><span>${label}</span><input id="${k}" data-k="${k}" maxlength="${max}" value="${esc(get(k))}"></label>`;
const overlayUrl = (type) => `${location.href.split(/[?#]/)[0].replace(/[^/]*$/, '')}overlay.html?type=${type}&room=${priv.room}`;
const pct = (v) => `${Math.round(v * 10) / 10}%`;

const TABS = { times: 'Tiempos', wheels: 'Ruletas', conn: 'Conexiones', overlays: 'Overlays', mods: 'Moderadores', sim: 'Simular' };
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
  conn: () => `<div class="cols">
<section><h3>Twitch</h3><p class="note">Subs, bits y comandos del chat. No hace falta iniciar sesión.</p>${conn('twitch', 'Nombre del canal', 'text')}</section>
<section><h3>Streamloots</h3><p class="note">En Streamloots, abre tu widget de alertas y copia su URL. Es privada: quien la tenga puede ver tus alertas.</p>${conn('streamloots', 'URL del widget de alertas', 'password')}</section>
<section><h3>StreamElements</h3><p class="note">Para las donaciones. En StreamElements, pulsa tu avatar, elige tu canal y copia el <b>Overlay Token</b>. También sirve el JWT, pero da más acceso a tu cuenta.</p>${conn('streamelements', 'Overlay Token', 'password')}</section></div>
<p class="note" style="margin-top:18px">El enlace y el token se guardan solo en este navegador, sin cifrar. No van a los overlays ni a ningún servidor nuestro. El panel tiene que quedarse abierto durante el directo: lo que ocurra con él cerrado no se cuenta.</p>`,
  overlays: () => `<div class="cols"><section><h3>Enlaces para OBS</h3>${[['timer', 'Cuenta atrás', '600 × 300'], ['wheel', 'Ruleta', '600 × 670'], ['feed', 'Últimos eventos', '600 × 230']].map(([k, n, size]) => `<div><label for="ov-${k}">${n} <span class="note">(${size})</span></label><div class="link"><input id="ov-${k}" readonly value="${esc(overlayUrl(k))}"><button data-do="copy" data-id="ov-${k}">Copiar</button></div></div>`).join('')}
<p class="note">En OBS: Fuentes, Añadir, Navegador, y pega el enlace con ese ancho y alto.</p><button data-do="newRoom">Cambiar los enlaces</button><p class="note">Hazlo si alguien más los tiene. Los anteriores dejan de funcionar.</p></section>
<section><h3>Aspecto</h3><div class="sw7">${Object.entries(PALETTES).map(([k, p]) => `<button data-do="palette" data-p="${k}" aria-pressed="${s.look.palette === k}" aria-label="${p.name}" title="${p.name}" style="background:${p.accent}"></button>`).join('')}</div>${text('look.label', 'Texto debajo del reloj', 40)}${check('look.panel', 'Fondo oscuro detrás del texto')}${check('look.autoHideWheel', 'Mostrar la ruleta solo al girar')}${num('look.feedCount', 'Eventos en la lista', 'min="1" max="10"')}</section></div>`,
  mods: () => { const p = esc(s.mods.prefix); return `<div class="cols"><section><h3>Quién puede usarlos</h3>${check('mods.on', 'Aceptar comandos desde el chat')}${check('mods.allMods', 'Todos los moderadores del canal')}${text('mods.names', 'Otras personas, separadas por comas', 300)}${text('mods.prefix', 'Comando', 15)}${num('mods.maxMin', 'Máximo por comando, en minutos (0 = sin límite)')}<p class="note">El dueño del canal siempre puede y no tiene máximo. Nightbot, Botrix, StreamElements y otros bots no pueden, aunque sean moderadores.</p></section>
<section><h3>Comandos</h3><dl><dt><code>${p} +5</code></dt><dd>Suma 5 minutos. También <code>-5</code>, <code>+30s</code> o <code>+1h30m</code></dd><dt><code>${p} pausa</code></dt><dd>Pausa la cuenta</dd><dt><code>${p} sigue</code></dt><dd>La reanuda</dd><dt><code>${p} girar</code></dt><dd>Gira la primera ruleta, o la que escribas después</dd><dt><code>${p} deshacer</code></dt><dd>Deshace el último cambio</dd></dl></section></div>`; },
  sim: () => `<div class="cols"><section><h3>Un evento de prueba</h3><label class="f wide" for="simWho"><span>Nombre</span><input id="simWho" value="Espectador" maxlength="25"></label><div class="row">
<button data-sim="sub1">Sub Tier 1</button><button data-sim="sub2">Sub Tier 2</button><button data-sim="sub3">Sub Tier 3</button><button data-sim="gift">5 subs regaladas</button><button data-sim="bits">500 bits</button><button data-sim="chest">3 cofres</button></div></section>
<section><h3>Carta de Streamloots</h3><label class="f wide" for="simCard"><span>Nombre de la carta</span><input id="simCard" value="${esc(s.wheels[0].cards[0] || '')}"></label><button class="main" data-sim="card">Usar la carta</button><button data-sim="card3">Usarla 3 veces seguidas</button></section>
<section><h3>Donación</h3><div class="row"><input id="simAmount" type="number" value="100" min="0" step="any" aria-label="Cantidad" style="width:120px"><input id="simCur" value="${esc(s.rules.tips[0]?.currency || 'USD')}" maxlength="3" aria-label="Moneda" style="width:90px"><button data-sim="tip">Donar</button></div>
<h3>Al terminar</h3><button data-do="undoTests">Borrar todas las pruebas</button><p class="note">Las pruebas cambian el reloj de verdad y salen en los overlays. Este botón quita su tiempo y las borra del historial.</p></section></div>`,
};
function conn(k, label, type) {
  return `<form data-conn="${k}" class="grid"><label for="c-${k}">${label}</label><input id="c-${k}" type="${type}" autocomplete="off" spellcheck="false" value="${esc(priv[k])}"><div class="row"><button class="main" style="padding:8px 14px">Conectar</button><button type="button" data-do="off" data-c="${k}" style="padding:8px 14px">Desconectar y olvidar</button></div><p class="note" id="st-${k}" role="status">${esc(status[k][1])}</p></form>`;
}
function renderTabs() {
  $('tabs').innerHTML = Object.entries(TABS).map(([k, v]) => `<button role="tab" id="tab-${k}" data-tab="${k}" aria-selected="${tab === k}">${v}</button>`).join('');
  $('view').innerHTML = VIEWS[tab]();
  renderSeen();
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
  undoTests: () => C.undoTests(s, now()),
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
      const signed = d.k.endsWith('.min') && d.w !== undefined;
      const max = t.max === '' ? 1e6 : Number(t.max);
      set(d.k, t.type === 'checkbox' ? t.checked : t.type === 'number' ? C.clampNum(t.value, signed ? -1e6 : Number(t.min || 0), max, 0) : t.value);
      if (d.w !== undefined) C.chances(s.wheels[d.w]).forEach((c, i) => { document.querySelector(`[data-pct="${d.w}-${i}"]`).textContent = pct(c); });
    } else if (d.cards !== undefined) {
      s.wheels[d.cards].cards = t.value.split(';').map((x) => x.trim()).filter(Boolean);
      renderSeen();
    } else return;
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
