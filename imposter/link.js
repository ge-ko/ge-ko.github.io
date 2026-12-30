/* The links between the phones in a room. The host's phone has one channel to
 * every guest; guests never talk to each other. Nothing here knows the game.
 *
 * PeerJS's free public server only introduces the phones. After that they talk
 * directly over WebRTC data channels, with no relay.
 *
 * on.status(s): host: opening | open | offline; guest: joining | connected | lost
 * on.fail(why): a guest gives up joining: missing | blocked | offline
 */
(function () {
  'use strict';

  const PREFIX = 'ge-ko-imposter-';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0 or 1
  const LENGTH = 6;
  const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }; // no TURN
  const PING = 3000, SILENT = 10000, DIAL = 15000, SLOWEST = 15000, GIVE_UP = 25000, CROWD = 30;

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
    let peer = null, peerAt = 0;   // our line to the introduction server
    let startedAt = 0;
    let next = 0, pause = 0, timer = 0, pinged = 0;
    let settled = false;           // the host's code has been ours, so never swap it
    const guests = new Map();      // host: channel -> { id, heard }; id once the game knows who it is
    let conn = null, connAt = 0, live = false, met = false, heard = 0; // guest: the channel to the host

    function show(s) {
      if (s === status) return;
      status = s;
      on.status(s);
    }
    const later = () => { pause = Math.min(SLOWEST, pause ? pause * 1.5 : 1500); next = Date.now() + pause; };

    function start(newRole, newCode, known) {
      stop();
      role = newRole;
      code = newCode || randomText(LENGTH);
      settled = met = !!known;
      pause = next = 0;
      startedAt = Date.now();
      show(role === 'host' ? 'opening' : met ? 'lost' : 'joining');
      openPeer();
      timer = setInterval(tend, 1000);
    }

    function stop() {
      clearInterval(timer);
      const p = peer;
      role = peer = conn = null;
      live = false;
      status = '';
      guests.clear();
      if (p) p.destroy();
    }

    function fail(why) {
      stop();
      on.fail(why);
    }

    function openPeer() {
      const old = peer;
      peer = null;
      if (old) old.destroy();
      const p = peer = new window.Peer(PREFIX + (role === 'host' ? code : 'guest-' + randomText(16)), { config: ICE, debug: 0 });
      peerAt = Date.now();
      later();
      p.on('open', () => {
        if (p !== peer) return;
        settled = true;
        if (role === 'host') { pause = 0; show('open'); }
        else if (!live && !conn) dial();
      });
      p.on('connection', c => { if (p === peer && role === 'host') answer(c); });
      p.on('disconnected', () => { if (p === peer && role === 'host') show('offline'); });
      p.on('error', e => {
        if (p !== peer) return;
        if (e.type === 'unavailable-id' && role === 'host' && !settled) {
          code = randomText(LENGTH);
          openPeer();
        } else if (e.type === 'peer-unavailable') {
          if (role === 'host' || live) return;
          conn = null;
          if (!met) fail('missing');
        } else if (role === 'host' && !p.open) show('offline');
      });
    }

    /* ---------- Host ---------- */

    function answer(c) {
      c.on('open', () => {
        if (role !== 'host' || guests.size >= CROWD) return c.close();
        guests.set(c, { id: null, heard: Date.now() });
      });
      c.on('data', d => {
        const g = guests.get(c);
        if (!g || !d || typeof d !== 'object') return;
        g.heard = Date.now();
        if (d.t !== 'ping') on.message(d, g.id, c);
      });
      c.on('close', () => lose(c));
      c.on('error', () => lose(c));
    }

    function lose(c) {
      const g = guests.get(c);
      if (!g) return;
      guests.delete(c);
      c.close();
      if (g.id !== null && !online(g.id)) on.gone(g.id);
    }

    // From now on this channel speaks for player `id`; an older one is let go.
    function bind(c, id) {
      for (const [old, g] of guests) {
        if (old !== c && g.id === id) { guests.delete(old); old.close(); }
      }
      if (guests.has(c)) guests.get(c).id = id;
    }

    const online = id => [...guests.values()].some(g => g.id === id);

    function push(c, data) {
      if (!c || !c.open) return false;
      try { c.send(data); return true; } catch (e) { return false; }
    }
    function sendTo(id, data) { for (const [c, g] of guests) if (g.id === id) push(c, data); }

    // Say a last word, if there is one, then hang up.
    function dismiss(c, data) {
      if (data) push(c, data);
      guests.delete(c);
      setTimeout(() => c.close(), 1000);
    }
    function dismissPlayer(id, data) { for (const [c, g] of [...guests]) if (g.id === id) dismiss(c, data); }

    /* ---------- Guest ---------- */

    function dial() {
      const c = conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      connAt = Date.now();
      later();
      if (!c) return;
      c.on('open', () => {
        if (c !== conn) return;
        live = met = true;
        heard = Date.now();
        pause = 0;
        show('connected');
        on.open();
      });
      c.on('data', d => {
        if (c !== conn || !d || typeof d !== 'object') return;
        heard = Date.now();
        if (d.t !== 'ping') on.message(d);
      });
      c.on('close', () => { if (c === conn) drop(); });
      c.on('error', () => { if (c === conn) drop(); });
    }

    function drop() {
      const c = conn;
      conn = null;
      if (c) c.close();
      if (!live) {
        if (!met) fail('blocked');
        return;
      }
      live = false;
      pause = next = 0;
      show('lost');
    }

    /* ---------- Both ---------- */

    // Once a second: notice silence, and rebuild whatever has gone.
    function tend() {
      const now = Date.now(), beat = now - pinged >= PING;
      if (beat) pinged = now;
      if (role === 'host') {
        for (const [c, g] of [...guests]) {
          if (now - g.heard > SILENT) lose(c);
          else if (beat) push(c, { t: 'ping' });
        }
      } else if (live) {
        if (now - heard > SILENT) drop();
        else if (beat) push(conn, { t: 'ping' });
      } else if (conn && now - connAt > DIAL) {
        drop();
        if (!role) return; // given up
      } else if (!met && !conn && now - startedAt > GIVE_UP) {
        return fail('offline');
      }
      if (now < next) return;
      if (peer.destroyed || (!peer.open && !peer.disconnected && now - peerAt > DIAL)) {
        openPeer();
      } else if (peer.disconnected) {
        peerAt = now;
        later();
        peer.reconnect();
      } else if (role === 'guest' && peer.open && !conn) {
        dial();
      }
    }

    function retry() { if (role && !live) pause = next = 0; }

    // Asked for by a player: start afresh with the same code.
    function reconnect() {
      if (!role || live) return;
      conn = null;
      pause = next = 0;
      openPeer();
    }

    // Let go at once when the page closes, so the others are told right away.
    window.addEventListener('pagehide', () => { if (peer) peer.destroy(); });
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) retry(); });

    return {
      host: (c, known) => start('host', c, known),
      join: (c, known) => start('guest', c, known),
      leave: stop, reconnect, bind, online, push, sendTo, dismiss, dismissPlayer,
      send: data => live && push(conn, data),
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

  window.RoomLink = {
    create, qr, tidy, isCode, randomText, LENGTH,
    load: () => window.RTCPeerConnection
      ? load('peerjs-1.5.5.min.js', () => !!window.Peer)
      : Promise.reject(new Error('No WebRTC')),
    loadQr: () => load('qrcode-2.0.4.js', () => !!window.qrcode)
  };
})();
