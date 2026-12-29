/* The link between two browsers for "Play with a friend". It knows about room
 * codes, connecting and reconnecting, but nothing about backgammon.
 *
 * PeerJS's free public server only introduces the two browsers to each other.
 * After that they talk directly over a WebRTC data channel, with no relay.
 *
 * Statuses passed to onStatus:
 *   opening | waiting | joining | connected | lost | offline
 * onFail gets a reason when joining is given up:
 *   missing | blocked | full | crowded
 *
 * Spectators connect to the host as well, each on a channel of their own. The
 * host only ever sends on those; whatever arrives on them is thrown away.
 */
(function () {
  'use strict';

  const PREFIX = 'ge-ko-backgammon-';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0 or 1
  const LENGTH = 6;
  const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }; // no TURN
  const MAX_WATCHERS = 10;
  const PING = 3000, SILENT = 10000, DIAL = 15000, SLOWEST = 15000;

  const scripts = {};
  function load(src, test) {
    if (test()) return Promise.resolve();
    return scripts[src] = scripts[src] || new Promise((ok, fail) => {
      const s = document.createElement('script');
      const give = () => { delete scripts[src]; s.remove(); fail(new Error('Could not load ' + src)); };
      s.src = src;
      s.onload = () => (test() ? ok() : give());
      s.onerror = give;
      document.head.appendChild(s);
    });
  }

  function randomText(n) {
    let out = '';
    const a = new Uint8Array(1), limit = 256 - (256 % LETTERS.length);
    while (out.length < n) {
      crypto.getRandomValues(a);
      if (a[0] < limit) out += LETTERS[a[0] % LETTERS.length];
    }
    return out;
  }

  const tidy = text => String(text).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const isCode = text => text.length === LENGTH && [...text].every(c => LETTERS.includes(c));

  function create(on) {
    let role = null, code = '', status = '';
    let peer = null, peerAt = 0;  // our line to the introduction server
    let conn = null, connAt = 0;  // the channel to the friend
    let live = false;             // that channel is open
    const watchers = new Map();   // for the host: a spectator's channel -> { token, heard }
    let watchPinged = 0;
    let met = false;              // the two have been connected before
    let settled = false;          // this code has been ours, so never swap it
    let token = '', friendToken = '';
    let heard = 0, pinged = 0, next = 0, pause = 0, timer = 0;

    function show(s) {
      if (s === status) return;
      status = s;
      on.status(s);
    }
    const resting = () => (met ? 'lost' : role === 'host' ? 'waiting' : 'joining');
    const later = () => { pause = Math.min(SLOWEST, pause ? pause * 1.5 : 1500); next = Date.now() + pause; };

    function start(newRole, newCode, known) {
      stop();
      role = newRole;
      code = newCode || randomText(LENGTH);
      met = settled = !!known;
      token = randomText(16);
      pause = next = 0;
      show(met ? 'lost' : role === 'host' ? 'opening' : 'joining');
      openPeer();
      timer = setInterval(tend, 1000);
    }

    function stop() {
      clearInterval(timer);
      const p = peer;
      role = peer = conn = null;
      live = false;
      friendToken = status = '';
      watchers.clear();
      if (p) p.destroy();
    }

    function fail(reason) {
      stop();
      on.fail(reason);
    }

    function openPeer() {
      const old = peer;
      peer = null;
      if (old) old.destroy();
      const id = PREFIX + (role === 'host' ? code : 'guest-' + randomText(16));
      const p = peer = new window.Peer(id, { config: ICE, debug: 0 });
      peerAt = Date.now();
      later();
      p.on('open', () => {
        if (p !== peer) return;
        settled = true;
        if (live) return;
        show(resting());
        if (role !== 'host' && !conn) dial();
      });
      p.on('connection', c => { if (p === peer && role === 'host') answer(c); });
      p.on('error', e => {
        if (p !== peer) return;
        if (e.type === 'unavailable-id' && role === 'host' && !settled) {
          code = randomText(LENGTH);
          openPeer();
        } else if (e.type === 'peer-unavailable') {
          if (live) return;
          conn = null;
          if (!met) fail('missing');
        } else if (e.type !== 'unavailable-id' && !live) {
          show(met ? 'lost' : 'offline');
        }
      });
    }

    function dial() {
      const c = conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json', metadata: { token, watch: role === 'watch' } });
      connAt = Date.now();
      later();
      if (!c) return;
      c.on('open', () => { if (c === conn) adopt(c); });
      listen(c);
    }

    function answer(c) {
      if (c.metadata && c.metadata.watch) return seat(c);
      const who = String((c.metadata && c.metadata.token) || '');
      c.on('open', () => {
        if (role !== 'host') return;
        if (live && who !== friendToken) { // the seat is taken
          c.send({ t: 'full' });
          setTimeout(() => c.close(), 1000);
          return;
        }
        const old = conn;
        conn = c;
        friendToken = who;
        if (old) old.close();
        listen(c);
        adopt(c);
      });
    }

    function seat(c) {
      const who = String(c.metadata.token || '');
      const gone = () => { if (watchers.delete(c)) on.watching(watchers.size); };
      c.on('open', () => {
        if (role !== 'host') return;
        for (const [old, w] of watchers) {
          if (w.token !== who) continue; // the same spectator, back again
          watchers.delete(old);
          old.close();
        }
        if (watchers.size >= MAX_WATCHERS) {
          c.send({ t: 'crowded' });
          setTimeout(() => c.close(), 1000);
          return;
        }
        watchers.set(c, { token: who, heard: Date.now() });
        on.watching(watchers.size);
      });
      // A sign of life is all that is taken from a spectator.
      c.on('data', () => { const w = watchers.get(c); if (w) w.heard = Date.now(); });
      c.on('close', gone);
      c.on('error', gone);
    }

    function broadcast(data) {
      for (const c of watchers.keys()) {
        if (c.open) try { c.send(data); } catch (e) { /* its silence will be noticed */ }
      }
    }

    function listen(c) {
      c.on('data', d => {
        if (c !== conn || !d || typeof d !== 'object') return;
        heard = Date.now();
        if (d.t === 'full' || d.t === 'crowded') fail(d.t);
        else if (d.t !== 'ping') on.message(d);
      });
      c.on('close', () => { if (c === conn) drop(); });
      c.on('error', () => { if (c === conn) drop(); });
    }

    function adopt() {
      live = met = true;
      heard = Date.now();
      pause = 0;
      show('connected');
      on.open();
    }

    function drop() {
      const c = conn;
      conn = null;
      if (c) c.close();
      if (!live) {
        if (role !== 'host' && !met) fail('blocked');
        return;
      }
      live = false;
      pause = next = 0;
      show('lost');
    }

    // Once a second: notice silence, and rebuild whatever has gone.
    function tend() {
      const now = Date.now();
      if (watchers.size && now - watchPinged >= PING) {
        watchPinged = now;
        broadcast({ t: 'ping' });
        for (const [c, w] of watchers) {
          if (now - w.heard <= SILENT) continue;
          watchers.delete(c);
          c.close();
          on.watching(watchers.size);
        }
      }
      if (live) {
        if (now - heard > SILENT) drop();
        else if (now - pinged >= PING) { pinged = now; send({ t: 'ping' }); }
      } else if (role !== 'host' && conn && now - connAt > DIAL) {
        drop();
        if (!role) return; // given up
      }
      if (now < next) return;
      if (peer.destroyed || (!peer.open && !peer.disconnected && now - peerAt > DIAL)) {
        openPeer();
      } else if (peer.disconnected) {
        peerAt = now;
        later();
        peer.reconnect();
      } else if (role !== 'host' && peer.open && !conn) {
        dial();
      }
    }

    function send(data) {
      if (!live || !conn || !conn.open) return false;
      try { conn.send(data); return true; } catch (e) { return false; }
    }

    // Let go at once when the page closes, so the friend is told right away
    // and the code is free again after a reload.
    window.addEventListener('pagehide', () => { if (peer) peer.destroy(); });
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) retry(); });
    function retry() { if (role && !live) pause = next = 0; }

    // Asked for by the player: start afresh with the same code.
    function reconnect() {
      if (!role || live) return;
      conn = null;
      pause = next = 0;
      openPeer();
    }

    return {
      host: (c, known) => start('host', c, known),
      join: (c, known) => start('guest', c, known),
      watch: (c, known) => start('watch', c, known),
      broadcast,
      leave: stop,
      send, reconnect,
      get role() { return role; },
      get code() { return code; },
      get status() { return status; }
    };
  }

  /* A QR code as an SVG element, black on white with the usual quiet border. */
  function qr(text, label) {
    const q = window.qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), ns = 'http://www.w3.org/2000/svg';
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    path.setAttribute('d', d);
    svg.appendChild(path);
    return svg;
  }

  window.FriendLink = {
    create, qr, tidy, isCode, LENGTH,
    load: () => window.RTCPeerConnection
      ? load('peerjs-1.5.5.min.js', () => !!window.Peer)
      : Promise.reject(new Error('No WebRTC')),
    loadQr: () => load('qrcode-2.0.4.js', () => !!window.qrcode)
  };
})();
