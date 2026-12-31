// Sends the state from the panel to the overlays, as HtzRoulette does: BroadcastChannel in the same
// browser and WebRTC (PeerJS) for OBS. The panel never obeys anything that comes from an overlay.
/* global Peer */
const peerId = (room) => `htzext-${room}`;
const channelName = (room) => `htzext-${room}`;

export function newRoom() {
  return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function hostLink(room, getState, onCount) {
  const conns = new Set();
  let channel = null;
  let peer = null;
  let closed = false;
  try {
    channel = new BroadcastChannel(channelName(room));
    channel.onmessage = (e) => { if (e.data?.t === 'hello') channel.postMessage(getState()); };
  } catch (e) { /* not available */ }
  const count = (err) => onCount(conns.size, err || '');
  const open = () => {
    if (closed) return;
    if (!window.Peer) { count('PeerJS no cargó'); return; }
    peer = new Peer(peerId(room));
    const mine = peer;
    peer.on('open', () => count());
    peer.on('connection', (c) => {
      c.on('open', () => { conns.add(c); c.send(getState()); count(); });
      const drop = () => { conns.delete(c); count(); };
      c.on('close', drop);
      c.on('error', drop);
    });
    peer.on('disconnected', () => setTimeout(() => { if (!closed && !mine.destroyed) mine.reconnect(); }, 3000));
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') { // the previous registration has not expired yet
        mine.destroy();
        count('esperando a que se libere el enlace');
        setTimeout(open, 5000);
      } else count(err.type);
    });
  };
  open();
  // Leaving cleanly frees the link at once, so that the overlays find the panel again after a reload
  window.addEventListener('pagehide', () => peer?.destroy());
  return {
    send() {
      const m = getState();
      channel?.postMessage(m);
      conns.forEach((c) => { if (c.open) c.send(m); });
    },
    close() { closed = true; channel?.close(); peer?.destroy(); },
  };
}

export function overlayLink(room, onState) {
  try {
    const channel = new BroadcastChannel(channelName(room));
    channel.onmessage = (e) => { if (e.data?.t === 'state') onState(e.data); };
    channel.postMessage({ t: 'hello' });
  } catch (e) { /* not available */ }
  let timer = null;
  const start = () => {
    if (!window.Peer) return;
    const peer = new Peer();
    let conn = null;
    let last = 0;
    const again = (ms = 2500) => { clearTimeout(timer); timer = setTimeout(connect, ms); };
    function connect() {
      if (peer.destroyed) return;
      if (peer.disconnected) { peer.reconnect(); again(); return; }
      conn?.close();
      const c = peer.connect(peerId(room), { reliable: true });
      conn = c;
      last = Date.now();
      c.on('data', (m) => { last = Date.now(); if (m?.t === 'state') onState(m); });
      c.on('close', () => { if (c === conn) again(); });
      c.on('error', () => { if (c === conn) again(); });
    }
    peer.on('open', connect);
    peer.on('disconnected', () => again(3000));
    peer.on('error', (e) => { if (e.type === 'peer-unavailable' || e.type === 'network') again(); });
    // The panel sends something every 5 s: a long silence means that the connection died unnoticed
    setInterval(() => { if (last && Date.now() - last > 20000) connect(); }, 5000);
  };
  start();
}
