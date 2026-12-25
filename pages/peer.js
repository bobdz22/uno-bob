// Playing without a server. The room runs in the browser of whoever creates it, and friends connect to
// that browser directly (WebRTC). The free PeerJS service is only used to find each other.
// PeerLink has the same few members as a WebSocket, so the rest of the page doesn't notice.
import { Peer as PeerJs } from './peerjs.min.js';
import { Rooms, newCode } from '../rooms.js';
import { Client } from '../client.js';

const PREFIX = 'uno-bob-bobdz22-';
// These only tell a browser its own public address. There is no relay, so two very strict networks can't connect.
const CONFIG = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const BEAT_MS = 4000;
const SILENT_MS = 16_000;
const MAX_GUESTS = 24;
const OFFLINE = 'Could not reach the connection service. Check your internet and try again.';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Text from another player's browser: only these fields may hold free text, and the page escapes them. */
const FREE_TEXT = new Set(['name', 'text', 'from', 'message']);
export function cleanMessage(text) {
  return JSON.stringify(JSON.parse(text, (key, value) => (typeof value === 'string' && !FREE_TEXT.has(key) ? value.replace(/[<>&"'`]/g, '') : value)));
}

function openPeer(Peer, id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, { config: CONFIG }) : new Peer({ config: CONFIG });
    const timer = setTimeout(() => fail(new Error('timeout')), 12_000);
    const fail = (err) => {
      clearTimeout(timer);
      peer.destroy();
      reject(err);
    };
    peer.once('error', fail);
    peer.once('open', () => {
      clearTimeout(timer);
      peer.off('error', fail);
      resolve(peer);
    });
  });
}

/** Calls `check` regularly. After the browser was asleep, everyone gets a fresh start instead of being dropped. */
function heartbeat(check) {
  let last = Date.now();
  return setInterval(() => {
    const slept = Date.now() - last > BEAT_MS * 2.5;
    last = Date.now();
    check(slept);
  }, BEAT_MS);
}

export class PeerLink {
  constructor({ Peer = PeerJs, speed = 1 } = {}) {
    this.Peer = Peer;
    this.speed = speed;
    this.readyState = 0;
    this.guests = new Set();
    this.trip = 0; // counts attempts to join, so an old one can't interfere with a new one
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }

  /** How many friends would be cut off if this page closed. */
  get audience() {
    return this.me ? [...this.guests].filter((g) => g.client.member).length : 0;
  }

  send(text) {
    const msg = JSON.parse(text);
    if (msg.t === 'hello') this.hello = text;
    if (msg.t === 'create') return void this.host(text, msg);
    if (msg.t === 'join' && !(this.me && this.me.room?.code === msg.code)) return void this.visit(text, msg);
    if (msg.t === 'list') return this.deliver({ t: 'list', rooms: [] });
    if (this.me) {
      this.me.take(text);
      if (msg.t === 'leave') this.stopHosting();
    } else if (this.conn?.open) this.conn.send(text);
    else if (msg.t === 'leave') this.deliver({ t: 'left' });
  }

  deliver(msg) {
    const data = typeof msg === 'string' ? msg : JSON.stringify(msg);
    queueMicrotask(() => this.onmessage?.({ data }));
  }

  problem(about, message) {
    this.deliver({ t: 'error', about, message });
  }

  // ---------- running a room ----------

  async host(text, msg) {
    if (this.opening) return;
    this.opening = true;
    try {
      this.endVisit();
      if (msg.solo) {
        // Bots need nobody else, so start at once. Friends can still join when the connection is ready.
        const code = newCode();
        this.open(code, text);
        const { rooms } = this;
        openPeer(this.Peer, PREFIX + code).then((peer) => (this.rooms === rooms ? this.listen(peer) : peer.destroy()), () => {});
        return;
      }
      for (let tries = 0; ; tries++) {
        const code = newCode();
        try {
          const peer = await openPeer(this.Peer, PREFIX + code);
          this.open(code, text);
          this.listen(peer);
          return;
        } catch (err) {
          if (err.type !== 'unavailable-id' || tries > 4) throw err;
        }
      }
    } catch (err) {
      console.warn(err);
      this.problem('create', OFFLINE);
    } finally {
      this.opening = false;
    }
  }

  open(code, text) {
    this.rooms = new Rooms({ limit: 1, speed: this.speed, nextCode: () => code });
    this.me = new Client(this.rooms, (line) => this.deliver(line));
    if (this.hello) this.me.take(this.hello);
    this.me.take(text);
  }

  listen(peer) {
    this.peer = peer;
    peer.on('connection', (conn) => this.welcome(conn));
    peer.on('error', (err) => console.warn(err));
    // Losing the finding service doesn't affect the game, but new friends need it.
    peer.on('disconnected', () => setTimeout(() => peer.destroyed || !peer.disconnected || peer.reconnect(), 3000));
    this.beat = heartbeat((slept) => {
      for (const guest of this.guests) {
        if (slept) guest.seen = Date.now();
        if (Date.now() - guest.seen > SILENT_MS) this.dismiss(guest);
        else if (guest.conn.open) guest.conn.send('ping');
      }
    });
  }

  welcome(conn) {
    if (this.guests.size >= MAX_GUESTS) return conn.close();
    const client = new Client(this.rooms, (line) => conn.open && conn.send(line));
    const guest = { conn, client, seen: Date.now() };
    this.guests.add(guest);
    conn.on('data', (data) => {
      guest.seen = Date.now();
      if (typeof data === 'string' && data !== 'pong' && data.length <= 4096) client.take(data);
    });
    conn.on('close', () => this.dismiss(guest));
    conn.on('error', () => this.dismiss(guest));
  }

  dismiss(guest) {
    if (!this.guests.delete(guest)) return;
    guest.client.gone();
    guest.conn.close();
  }

  /** The page is closing. Don't leave friends waiting for a room that is gone. */
  shutdown() {
    const { peer } = this;
    if (this.me) this.stopHosting();
    peer?.destroy();
  }

  stopHosting() {
    const { peer, guests, rooms } = this;
    clearInterval(this.beat);
    for (const { client } of guests) client.leaveQuietly('closed');
    for (const room of [...rooms.map.values()]) room.close();
    this.me = this.rooms = this.peer = null;
    this.guests = new Set();
    setTimeout(() => peer?.destroy(), 500); // let the goodbye arrive first
  }

  // ---------- visiting a room ----------

  async visit(text, msg) {
    if (this.me) this.stopHosting();
    this.endVisit();
    const trip = this.trip;
    const code = String(msg.code ?? '').trim().toUpperCase();
    // Coming back after a lost connection is worth a few tries.
    const tries = msg.token && !msg.soft ? 4 : 1;
    let peer;
    let reason;
    for (let i = 0; i < tries; i++) {
      if (i) await wait(2500 * this.speed);
      try {
        peer ??= await openPeer(this.Peer);
        const conn = await this.reach(peer, code);
        if (trip !== this.trip) return peer.destroy();
        return this.settle(peer, conn, text);
      } catch (err) {
        reason = err;
        if (trip !== this.trip) return peer?.destroy();
      }
    }
    peer?.destroy();
    this.problem('join',
      reason.type === 'peer-unavailable' ? 'No room has that code. Check it, and make sure the host still has the game open.'
      : peer ? 'Found the room, but could not connect to it. Try another network, for example mobile data instead of Wi-Fi.'
      : OFFLINE);
  }

  reach(peer, code) {
    return new Promise((resolve, reject) => {
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'raw' });
      if (!conn) return reject(new Error('not connected'));
      const finish = (action, value) => {
        clearTimeout(timer);
        peer.off('error', failed);
        action(value);
      };
      const failed = (err) => finish(reject, err);
      const timer = setTimeout(() => {
        conn.close();
        failed(new Error('timeout'));
      }, 12_000);
      peer.on('error', failed);
      conn.on('error', failed);
      conn.on('open', () => finish(resolve, conn));
    });
  }

  settle(peer, conn, joinText) {
    this.peer = peer;
    this.conn = conn;
    let seen = Date.now();
    const lost = () => {
      if (this.conn !== conn) return;
      this.endVisit();
      this.readyState = 3;
      this.onclose?.();
    };
    conn.on('data', (data) => {
      if (this.conn !== conn || typeof data !== 'string') return;
      seen = Date.now();
      if (data === 'ping') return conn.send('pong');
      let line;
      try {
        line = cleanMessage(data);
      } catch {
        return;
      }
      this.deliver(line);
      if (['left', 'kicked', 'replaced', 'closed'].includes(JSON.parse(line).t)) this.endVisit();
    });
    conn.on('close', lost);
    peer.on('error', (err) => console.warn(err));
    this.beat = heartbeat((slept) => {
      if (slept) seen = Date.now();
      if (Date.now() - seen > SILENT_MS) lost();
    });
    if (this.hello) conn.send(this.hello);
    conn.send(joinText);
  }

  endVisit() {
    this.trip++;
    if (!this.conn) return;
    clearInterval(this.beat);
    const { peer } = this;
    this.conn = this.peer = null;
    setTimeout(() => peer.destroy(), 200);
  }
}
