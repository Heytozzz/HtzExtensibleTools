// Where events come from. Each connect*() keeps itself connected and returns { close }.
// onStatus(state, text): state is off | wait | on | error.

const backoff = (n) => Math.min(30000, 1000 * 2 ** n);

// --- Twitch: anonymous chat, read only ---
const IRC_ESC = { s: ' ', ':': ';', r: '\r', n: '\n' };
export function parseIrc(line) {
  let rest = line;
  const tags = {};
  if (rest.startsWith('@')) {
    const i = rest.indexOf(' ');
    rest.slice(1, i).split(';').forEach((p) => {
      const e = p.indexOf('=');
      tags[e < 0 ? p : p.slice(0, e)] = e < 0 ? '' : p.slice(e + 1).replace(/\\(.)/g, (_, c) => IRC_ESC[c] ?? c);
    });
    rest = rest.slice(i + 1);
  }
  let nick = '';
  if (rest.startsWith(':')) {
    const i = rest.indexOf(' ');
    nick = rest.slice(1, i).split('!')[0].toLowerCase();
    rest = rest.slice(i + 1);
  }
  const t = rest.indexOf(' :');
  const [command, channel = ''] = (t < 0 ? rest : rest.slice(0, t)).trim().split(' ');
  return { tags, nick, command, channel, text: t < 0 ? '' : rest.slice(t + 2) };
}

const PLAN = { 1000: 1, 2000: 2, 3000: 3, Prime: 1 };
// Returns { chat } and/or { event }
export function readTwitch(line) {
  const m = parseIrc(line);
  const { tags } = m;
  const name = tags['display-name'] || tags.login || m.nick;
  if (m.command === 'PRIVMSG') {
    // In a shared chat, messages of the other channels carry their own room id
    if (tags['source-room-id'] && tags['source-room-id'] !== tags['room-id']) return {};
    const badges = tags.badges || '';
    const out = { chat: { login: m.nick, name, text: m.text, broadcaster: /(^|,)broadcaster\//.test(badges), mod: tags.mod === '1' || /(^|,)moderator\//.test(badges) } };
    const bits = Number(tags.bits);
    if (bits > 0) out.event = { type: 'bits', who: name, n: bits, id: tags.id && `tw:${tags.id}` };
    return out;
  }
  if (m.command === 'USERNOTICE') {
    const id = tags.id && `tw:${tags.id}`;
    const plan = tags['msg-param-sub-plan'];
    const tier = PLAN[plan] || 1;
    // 'submysterygift' only announces a gift bomb. Each of its subs comes as a 'subgift', and those are
    // the ones counted, so nothing is counted twice. Notices of other channels ('sharedchatnotice') are skipped.
    if (tags['msg-id'] === 'sub' || tags['msg-id'] === 'resub') return { event: { type: 'sub', who: name, tier, prime: plan === 'Prime', id } };
    if (tags['msg-id'] === 'subgift') return { event: { type: 'gift', who: tags.login === 'ananonymousgifter' ? 'Anónimo' : name, tier, n: 1, id } };
  }
  return {};
}

export const cleanChannel = (v) => v.trim().replace(/^(https?:\/\/)?(www\.)?twitch\.tv\//i, '').replace(/^[#@]/, '').split(/[/?]/)[0].toLowerCase();

export function connectTwitch(channel, { onEvent, onChat, onStatus }) {
  let ws; let timer; let watchdog; let tries = 0; let closed = false;
  const open = () => {
    onStatus('wait', 'Conectando…');
    ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    const alive = () => { clearTimeout(watchdog); watchdog = setTimeout(() => ws.close(), 6 * 60000); }; // Twitch pings about every 5 min
    ws.onopen = () => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      ws.send(`JOIN #${channel}`);
      alive();
    };
    ws.onmessage = (e) => {
      alive();
      String(e.data).split('\r\n').filter(Boolean).forEach((line) => {
        if (line.startsWith('PING')) { ws.send(line.replace('PING', 'PONG')); return; }
        const { command } = parseIrc(line);
        // ROOMSTATE only arrives when the channel exists
        if (command === 'ROOMSTATE') { tries = 0; onStatus('on', `Conectado a ${channel}`); }
        if (command === 'RECONNECT') { ws.close(); return; }
        const r = readTwitch(line);
        if (r.event) onEvent(r.event);
        if (r.chat) onChat(r.chat);
      });
    };
    ws.onclose = () => {
      clearTimeout(watchdog);
      if (closed) return;
      onStatus('error', 'Se cortó, reintentando…');
      timer = setTimeout(open, backoff(tries++));
    };
  };
  open();
  return { close() { closed = true; clearTimeout(timer); clearTimeout(watchdog); ws.close(); } };
}

// --- Streamloots: the stream that its own alerts widget listens to ---
// It is not a documented API. If Streamloots changes it, this is the only part to fix.
export function streamlootsId(input) {
  const v = input.trim();
  const m = /^(?:https:\/\/widgets\.streamloots\.com\/alerts\/)?([A-Za-z0-9-]{10,80})(?:[/?#].*)?$/.exec(v);
  return m ? m[1] : '';
}
export function readStreamloots(json) {
  let a;
  try { a = JSON.parse(json); } catch (e) { return null; }
  const d = a?.data;
  if (!d || typeof d !== 'object') return null;
  const fields = Object.fromEntries((Array.isArray(d.fields) ? d.fields : []).map((f) => [f.name, f.value]));
  const ref = a.ack?.correlationId;
  const id = ref ? `sl:${ref}` : undefined;
  const who = String(fields.username || 'Anónimo');
  if (d.type === 'redemption') return { type: 'card', who, card: d.cardName, id };
  if (d.type === 'purchase') return { type: 'chest', who, n: Math.max(1, parseInt(fields.quantity, 10) || 1), giftee: fields.giftee || '', id };
  return null;
}
export function connectStreamloots(id, { onEvent, onStatus }) {
  let es; let timer; let tries = 0; let closed = false;
  const open = () => {
    // The server may not answer until there is something to send, so 'wait' can last until the first alert
    onStatus('wait', 'Escuchando. Se confirma con la primera alerta');
    es = new EventSource(`https://widgets.streamloots.com/alerts/${id}/media-stream`);
    es.onopen = () => { tries = 0; onStatus('on', 'Conectado'); };
    es.onmessage = (e) => {
      tries = 0;
      onStatus('on', 'Conectado');
      const ev = readStreamloots(e.data);
      if (ev) onEvent(ev);
    };
    es.onerror = () => {
      if (closed) return;
      es.close();
      onStatus('error', 'Streamloots no responde, reintentando…');
      timer = setTimeout(open, backoff(tries++));
    };
  };
  open();
  return { close() { closed = true; clearTimeout(timer); es.close(); } };
}

// --- StreamElements tips (Astro WebSocket) ---
export function readTip(msg) {
  if (msg?.type !== 'message' || msg.topic !== 'channel.tips') return null;
  const d = msg.data || {};
  const t = d.donation || {};
  const amount = Number(t.amount);
  if (!(amount > 0) || (d.status && d.status !== 'success')) return null;
  return { type: 'tip', who: String(t.user?.username || 'Anónimo'), amount, currency: t.currency, id: `se:${d._id || msg.id}` };
}
export function connectStreamElements(token, { onEvent, onStatus }) {
  let ws; let timer; let tries = 0; let closed = false; let resume = '';
  const open = () => {
    onStatus('wait', 'Conectando…');
    const resuming = resume;
    resume = '';
    ws = new WebSocket(`wss://astro.streamelements.com/${resuming ? `?reconnect_token=${encodeURIComponent(resuming)}` : ''}`);
    let refused = false;
    ws.onopen = () => {
      if (resuming) return; // the server restores the subscription
      ws.send(JSON.stringify({ type: 'subscribe', nonce: 'tips', data: { topic: 'channel.tips', token, token_type: token.startsWith('eyJ') ? 'jwt' : 'apikey' } }));
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.type === 'welcome' && resuming) { tries = 0; onStatus('on', 'Conectado'); }
      if (m.type === 'response') {
        if (m.error) {
          refused = m.error === 'err_unauthorized';
          onStatus('error', refused ? 'StreamElements no aceptó el token' : `Error de StreamElements (${m.error})`);
          ws.close();
        } else { tries = 0; onStatus('on', 'Conectado'); }
      }
      if (m.type === 'reconnect') { resume = m.data?.reconnect_token || ''; ws.close(); }
      const ev = readTip(m);
      if (ev) onEvent(ev);
    };
    ws.onclose = () => {
      if (closed || refused) return;
      if (!resume) onStatus('error', 'Se cortó, reintentando…');
      timer = setTimeout(open, resume ? 200 : backoff(tries++));
    };
  };
  open();
  return { close() { closed = true; clearTimeout(timer); ws.close(); } };
}
