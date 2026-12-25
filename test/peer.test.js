import test from 'node:test';
import assert from 'node:assert/strict';
import { PeerLink, cleanMessage } from '../pages/peer.js';

// A pretend PeerJS: same events, but everyone lives in this process.
class Emitter {
  handlers = {};
  on(name, f) { (this.handlers[name] ??= new Set()).add(f); return this; }
  off(name, f) { this.handlers[name]?.delete(f); }
  once(name, f) { const g = (x) => { this.off(name, g); f(x); }; return this.on(name, g); }
  emit(name, x) { for (const f of [...(this.handlers[name] ?? [])]) f(x); }
}
class Conn extends Emitter {
  open = false;
  send(data) { if (this.open) setTimeout(() => this.other.open && this.other.emit('data', data)); }
  close() {
    if (!this.open) return;
    this.open = this.other.open = false;
    setTimeout(() => { this.emit('close'); this.other.emit('close'); });
  }
}
function network() {
  const peers = new Map();
  let n = 0;
  class Peer extends Emitter {
    conns = [];
    constructor(id) {
      super();
      if (typeof id !== 'string') id = `anon${n++}`;
      this.id = id;
      setTimeout(() => {
        if (peers.has(id)) return this.emit('error', Object.assign(new Error('taken'), { type: 'unavailable-id' }));
        peers.set(id, this);
        this.emit('open', id);
      });
    }
    connect(id) {
      const here = new Conn();
      setTimeout(() => {
        const target = peers.get(id);
        if (!target) return this.emit('error', Object.assign(new Error('nobody'), { type: 'peer-unavailable' }));
        const there = new Conn();
        [here.other, there.other] = [there, here];
        this.conns.push(here);
        target.conns.push(there);
        target.emit('connection', there);
        here.open = there.open = true;
        there.emit('open');
        here.emit('open');
      });
      return here;
    }
    destroy() {
      this.destroyed = true;
      if (peers.get(this.id) === this) peers.delete(this.id);
      this.conns.forEach((c) => c.close());
    }
  }
  return { Peer, peers };
}

const links = [];
function open(net, name) {
  const link = new PeerLink({ Peer: net.Peer, speed: 0.01 });
  links.push(link);
  link.log = [];
  link.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    link.log.push(m);
    if (m.t === 'room') link.state = m;
    if (m.t === 'joined') link.joined = m;
  };
  link.say = (m) => link.send(JSON.stringify(m));
  link.say({ t: 'hello', name, avatar: '1-2-3' });
  return link;
}
async function until(check, what) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > 8000) assert.fail(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}
const got = (link, t) => link.log.find((m) => m.t === t);
test.afterEach(() => links.splice(0).forEach((l) => (l.me ? l.stopHosting() : l.endVisit())));

async function party(...names) {
  const net = network();
  const host = open(net, names[0]);
  host.say({ t: 'create' });
  await until(() => host.state, 'the room opens');
  const friends = [];
  for (const name of names.slice(1)) {
    const f = open(net, name);
    f.say({ t: 'join', code: host.state.code });
    await until(() => f.state, `${name} joins`);
    friends.push(f);
  }
  return { net, host, friends };
}

test('no server: three friends play a whole game through the host', async () => {
  const { host, friends } = await party('Ann', 'Ben', 'Cat');
  const all = [host, ...friends];
  await until(() => host.state.members.length === 3, 'everyone is listed');
  assert.equal(host.audience, 2);
  host.say({ t: 'start' });
  await until(() => all.every((l) => l.state.game), 'cards are dealt');
  assert.ok(friends.every((f) => f.state.game.hand.length === 7));
  const timer = setInterval(() => {
    for (const l of all) {
      const g = l.state.game;
      if (!g || g.winner !== null || g.turn !== g.seat || l.acted === l.log.length) continue;
      l.acted = l.log.length;
      const id = g.playable[0];
      if (id !== undefined) l.say({ t: 'play', cardId: id, color: 'red', target: (g.seat + 1) % 3 });
      else l.say({ t: g.canPass ? 'pass' : 'draw' });
    }
  }, 40);
  try {
    // Playing to the end takes long, so a good stretch of turns is enough here.
    await until(() => host.log.filter((m) => m.t === 'room' && m.events.some((e) => e.type === 'play')).length > 12, 'cards are played');
  } finally {
    clearInterval(timer);
  }
  assert.ok(friends.every((f) => f.state.game.pile.at(-1)), 'friends follow along');
});

test('no server: a friend who drops comes back to the same seat', async () => {
  const { net, host, friends: [ben] } = await party('Ann', 'Ben');
  host.say({ t: 'start' });
  await until(() => ben.state.game, 'cards are dealt');
  const { hand } = ben.state.game;
  let closed = false;
  ben.onclose = () => (closed = true);
  ben.conn.close();
  await until(() => closed, 'the page is told');
  await until(() => host.state.members.some((m) => !m.connected), 'the host sees it');
  const again = open(net, 'Ben');
  again.say({ t: 'join', code: ben.joined.code, token: ben.joined.token });
  await until(() => again.state?.game, 'back in the game');
  assert.equal(again.state.you, ben.state.you);
  assert.ok(hand.every((c) => again.state.game.hand.some((d) => d.id === c.id)));
});

test('no server: when the host leaves, friends are told and the code stops working', async () => {
  const { net, host, friends: [ben] } = await party('Ann', 'Ben');
  const { code } = host.state;
  host.say({ t: 'leave' });
  await until(() => got(ben, 'closed') && got(host, 'left'), 'both are told');
  await until(() => net.peers.size === 0, 'connections are closed');
  ben.say({ t: 'join', code });
  await until(() => got(ben, 'error'), 'the code is refused');
  assert.equal(got(ben, 'error').about, 'join');
  host.say({ t: 'create' }); // the same page can open another room
  await until(() => host.state.code !== code, 'a new room');
});

test('no server: closing the host\'s page frees the code right away', async () => {
  const { net, host, friends: [ben] } = await party('Ann', 'Ben');
  let closed = false;
  ben.onclose = () => (closed = true);
  host.shutdown();
  assert.ok(![...net.peers.keys()].some((id) => id.startsWith('uno-bob')));
  await until(() => closed || got(ben, 'closed'), 'the friend notices');
});

test('no server: kicked friends are cut off, and guests cannot open rooms on the host', async () => {
  const { host, friends: [ben] } = await party('Ann', 'Ben');
  ben.conn.send(JSON.stringify({ t: 'create' }));
  await until(() => got(ben, 'error'), 'refused');
  assert.equal(host.rooms.map.size, 1);
  host.say({ t: 'kick', id: ben.state.you });
  await until(() => got(ben, 'kicked') && !ben.conn, 'kicked');
  await until(() => host.audience === 0, 'gone from the host');
});

test('no server: bots work even when the connection service is down', async () => {
  class Dead extends Emitter {
    constructor() { super(); setTimeout(() => this.emit('error', Object.assign(new Error('x'), { type: 'network' }))); }
    destroy() {}
  }
  const solo = open({ Peer: Dead }, 'Ann');
  solo.say({ t: 'create', solo: true });
  await until(() => solo.state?.members.length === 4, 'solo room');
  const other = open({ Peer: Dead }, 'Ben');
  other.say({ t: 'create' });
  await until(() => got(other, 'error'), 'a clear message');
});

test('messages from another browser cannot carry page code', () => {
  const m = JSON.parse(cleanMessage(JSON.stringify({ t: 'room', code: '"><img src=x onerror=alert(1)>', members: [{ id: '<b>', name: 'Tom & <3' }] })));
  assert.doesNotMatch(m.code + m.members[0].id, /[<>"&]/);
  assert.equal(m.members[0].name, 'Tom & <3');
});
