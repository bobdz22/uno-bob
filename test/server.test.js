import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server.js';
import { findAddress } from '../online.js';

/** A tiny scripted player. */
class Friend {
  static async connect(port, name) {
    const f = new Friend();
    f.ws = new WebSocket(`ws://localhost:${port}/ws`);
    f.log = [];
    f.waiters = [];
    f.ws.on('message', (d) => {
      const m = JSON.parse(d);
      f.log.push(m);
      if (m.t === 'room') f.state = m;
      if (m.t === 'joined') f.joined = m;
      f.waiters = f.waiters.filter((w) => !w(m));
    });
    await new Promise((r) => f.ws.once('open', r));
    f.send({ t: 'hello', name, avatar: '1-2-3' });
    return f;
  }
  send(m) {
    this.ws.send(JSON.stringify(m));
  }
  until(check) {
    if (this.state && check(this.state)) return Promise.resolve(this.state);
    return this.message((m) => m.t === 'room' && check(m));
  }
  message(check) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for a message')), 8000);
      this.waiters.push((m) => check(m) && (clearTimeout(timer), resolve(m), true));
    });
  }
}

async function withServer(run) {
  const server = await startServer({ port: 0, speed: 0.01 });
  try {
    await run(server);
  } finally {
    await server.close();
  }
}

test('friends create, join by code, chat and play a whole game', () =>
  withServer(async ({ port }) => {
    const ann = await Friend.connect(port, 'Ann');
    ann.send({ t: 'create' });
    const { code } = await ann.until((s) => s.code);
    const bob = await Friend.connect(port, 'Bob');
    bob.send({ t: 'join', code: code.toLowerCase() });
    await ann.until((s) => s.members.length === 2);

    const refused = bob.message((m) => m.t === 'error');
    bob.send({ t: 'start' });
    assert.match((await refused).message, /host/);

    const heard = ann.message((m) => m.t === 'chat' && m.line.from === 'Bob');
    bob.send({ t: 'chat', text: '<b>hi</b>' });
    assert.equal((await heard).line.text, '<b>hi</b>');

    ann.send({ t: 'start' });
    const over = Promise.all([ann, bob].map((f) => f.until((s) => s.game?.winner != null)));
    for (const f of [ann, bob]) {
      f.ws.on('message', () => {
        const g = f.state?.game;
        if (!g || g.winner !== null || g.turn !== g.seat) return;
        const key = JSON.stringify([g.hand.length, g.drawn, g.pile.at(-1).id, g.turn]);
        if (f.acted === key) return;
        f.acted = key;
        if (g.playable.length) f.send({ t: 'play', cardId: g.playable[0], color: 'red' });
        else f.send({ t: g.canPass ? 'pass' : 'draw' });
      });
    }
    ann.send({ t: 'emote', emote: '😂' });
    const kick = setInterval(() => [ann, bob].forEach((f) => (f.acted = null, f.ws.emit('message', JSON.stringify(f.state)))), 100);
    const [a] = await over.finally(() => clearInterval(kick));
    assert.equal(a.members.reduce((n, m) => n + m.wins, 0), 1);
  }));

test('solo room with bots runs; leaving hands the seat to a bot', () =>
  withServer(async ({ port, rooms }) => {
    const ann = await Friend.connect(port, 'Ann');
    ann.send({ t: 'create', solo: true });
    await ann.until((s) => s.members.length === 4);
    const code = ann.state.code;
    const watcher = await Friend.connect(port, 'Wes');
    ann.send({ t: 'start' });
    await ann.until((s) => s.game);
    watcher.send({ t: 'join', code });
    const seen = await watcher.until((s) => s.game);
    assert.equal(seen.game.seat, -1);
    assert.deepEqual(seen.game.hand, []);
    ann.send({ t: 'leave' });
    const end = await watcher.until((s) => s.game?.winner != null);
    assert.equal(end.members.find((m) => m.host).name, 'Wes');
    watcher.send({ t: 'leave' });
    await watcher.message((m) => m.t === 'left');
    assert.equal(rooms.map.size, 0);
  }));

test('a No Mercy room plays through to a winner', () =>
  withServer(async ({ port }) => {
    const ann = await Friend.connect(port, 'Ann');
    ann.send({ t: 'create', solo: true });
    await ann.until((s) => s.members.length === 4);
    ann.send({ t: 'rules', mode: 'nomercy' });
    await ann.until((s) => s.mode === 'nomercy');
    ann.send({ t: 'rules', mode: 'nonsense' });
    ann.send({ t: 'start' });
    const s = await ann.until((m) => m.game);
    assert.equal(s.game.mode, 'nomercy');
    const watcher = await Friend.connect(port, 'Wes');
    watcher.send({ t: 'join', code: s.code });
    await watcher.until((m) => m.game);
    ann.send({ t: 'leave' });
    await watcher.until((m) => m.game?.winner != null);
  }));

test('a dropped player gets the same seat and cards back', () =>
  withServer(async ({ port }) => {
    const ann = await Friend.connect(port, 'Ann');
    ann.send({ t: 'create' });
    const { code } = await ann.until((s) => s.code);
    const bob = await Friend.connect(port, 'Bob');
    bob.send({ t: 'join', code });
    await bob.until((s) => s.members.length === 2);
    ann.send({ t: 'start' });
    const before = await bob.until((s) => s.game);
    // Reconnecting while the old connection is still open is the harder case.
    const again = await Friend.connect(port, 'Bob');
    const told = bob.message((m) => m.t === 'replaced');
    again.send({ t: 'join', code, token: bob.joined.token });
    const after = await again.until((s) => s.game);
    await told;
    assert.equal(after.you, before.you);
    assert.equal(after.members.length, 2);
    assert.deepEqual(after.game.hand.slice(0, 7).map((c) => c.id), before.game.hand.map((c) => c.id));
  }));

test('a refresh keeps the host; staying away hands it over', () =>
  withServer(async ({ port }) => {
    const ann = await Friend.connect(port, 'Ann');
    ann.send({ t: 'create' });
    const { code } = await ann.until((s) => s.code);
    const bob = await Friend.connect(port, 'Bob');
    bob.send({ t: 'join', code });
    await bob.until((s) => s.members.length === 2);
    const hostIs = (name) => (s) => s.members.find((m) => m.host).name === name && s.members[0].connected === (name === 'Ann');
    ann.ws.close();
    await bob.until((s) => !s.members[0].connected);
    assert.equal(bob.state.members.find((m) => m.host).name, 'Ann');
    const again = await Friend.connect(port, 'Ann');
    again.send({ t: 'join', code, token: ann.joined.token });
    await bob.until(hostIs('Ann'));
    again.ws.close();
    await bob.until(hostIs('Bob'));
  }));

test('kick, public list, full room, bad codes and junk input', () =>
  withServer(async ({ port }) => {
    const ann = await Friend.connect(port, 'Ann');
    ann.send({ t: 'create', isPublic: true });
    const { code } = await ann.until((s) => s.code);
    const bob = await Friend.connect(port, 'Bob');
    let reply = bob.message((m) => m.t === 'list');
    bob.send({ t: 'list' });
    assert.deepEqual((await reply).rooms.map((r) => r.code), [code]);
    reply = bob.message((m) => m.t === 'error');
    bob.send({ t: 'join', code: 'ZZZZZ' });
    assert.match((await reply).message, /No room/);
    bob.send({ t: 'join', code });
    await ann.until((s) => s.members.length === 2);
    reply = bob.message((m) => m.t === 'kicked');
    ann.send({ t: 'kick', id: ann.state.members[1].id });
    await reply;
    for (let i = 0; i < 11; i++) ann.send({ t: 'addBot' });
    await ann.until((s) => s.members.length === 12);
    reply = bob.message((m) => m.t === 'error');
    bob.send({ t: 'join', code });
    assert.match((await reply).message, /full/);
    for (const junk of ['nope', 'null', '[]', '{"t":"play"}', '{"t":"kick","id":{}}', '{"t":"rules","rules":5}']) ann.ws.send(junk);
    ann.send({ t: 'rules', teamSize: 3, rules: { jumpIn: true, sevenZero: true } });
    await ann.until((s) => s.teamSize === 3 && s.rules.jumpIn);
    ann.send({ t: 'start' });
    const s = await ann.until((s) => s.game);
    assert.equal(new Set(s.game.players.map((p) => p.team)).size, 4);
  }));

test('players choose their team, and the game uses it', () =>
  withServer(async ({ port }) => {
    const ann = await Friend.connect(port, 'Ann');
    ann.send({ t: 'create' });
    const { code } = await ann.until((s) => s.code);
    const bob = await Friend.connect(port, 'Bob');
    bob.send({ t: 'join', code });
    await bob.until((s) => s.members.length === 2);
    ann.send({ t: 'addBot' });
    ann.send({ t: 'rules', teamSize: 2 });
    const team = (s, name) => s.members.find((m) => m.name === name).team;
    let s = await bob.until((s) => s.teamSize === 2 && s.members.length === 3);
    assert.notEqual(team(s, 'Ann'), team(s, 'Bob'));

    // Three players in two teams of two: one place is free, the other team is full.
    const full = [0, 1].find((t) => s.members.filter((m) => m.team === t).length === 2);
    const alone = s.members.find((m) => m.team !== full);
    const friend = alone.name === 'Ann' ? ann : bob;
    if (!alone.bot) {
      const refused = friend.message((m) => m.t === 'error');
      friend.send({ t: 'team', team: full });
      assert.match((await refused).message, /full/);
    }
    ann.send({ t: 'addBot' });
    s = await bob.until((s) => s.members.length === 4);

    // Bob takes the place of Ann's bot.
    const bot = s.members.find((m) => m.bot && m.team === team(s, 'Ann'));
    bob.send({ t: 'team', swap: bot.id });
    s = await ann.until((s) => team(s, 'Ann') === team(s, 'Bob'));
    for (const t of [0, 1]) assert.equal(s.members.filter((m) => m.team === t).length, 2);
    for (const junk of [{}, { team: 9 }, { team: 'x' }, { swap: {} }, { team: -1 }]) bob.send({ t: 'team', ...junk });

    ann.send({ t: 'start' });
    s = await ann.until((s) => s.game);
    const seat = (name) => s.game.players.findIndex((p) => p.name === name);
    assert.equal(s.game.players[seat('Ann')].team, s.game.players[seat('Bob')].team);
    assert.equal(Math.abs(seat('Ann') - seat('Bob')), 2, 'teammates sit opposite each other');
    assert.equal(s.game.players[seat('Bob')].backs.length, s.game.players[seat('Bob')].count);
  }));

test('only listed files are served', () =>
  withServer(async ({ port }) => {
    for (const p of ['/server.js', '/..%2fserver.js', '/package.json']) {
      assert.equal((await fetch(`http://localhost:${port}${p}`)).status, 404);
    }
  }));

test('every file the page needs is served, compressed when the browser allows it', () =>
  withServer(async ({ port }) => {
    for (const file of ['', 'style.css', 'app.js', 'art.js', 'sound.js', 'staging.js', 'table3d.js', 'three.min.js', 'icon.svg']) {
      const plain = await fetch(`http://localhost:${port}/${file}`, { headers: { 'accept-encoding': 'identity' } });
      const small = await fetch(`http://localhost:${port}/${file}`, { headers: { 'accept-encoding': 'gzip' } });
      assert.equal(plain.status, 200, file);
      assert.equal(plain.headers.get('content-encoding'), null, file);
      assert.equal(small.headers.get('content-encoding'), 'gzip', file);
      assert.equal(await small.text(), await plain.text(), file);
    }
  }));

test('the public address is found, even before a very long message, and the newest one wins', () => {
  const line = (host) => `{"data":{"address":"${host}","message":"${host} tunneled ${'x'.repeat(30000)}"}}\n`;
  assert.equal(findAddress('Welcome! See https://localhost.run/docs/'), null);
  assert.equal(findAddress(line('abc123.app.lhr.life')), 'https://abc123.app.lhr.life');
  assert.equal(findAddress(line('abc123.app.lhr.life') + line('def456.app.lhr.life')), 'https://def456.app.lhr.life');
});
