import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, chooseMove, makeDeck, makeNoMercyDeck, RuleError } from '../game.js';

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

let nextId = 1000;
/** card('red 5'), card('wild4') */
const card = (text) => {
  const [a, b] = text.split(' ');
  return { id: nextId++, color: b ? a : null, value: b ?? a };
};

/** A game with known hands, seat 0 to play. */
function setup(hands, top, rules = {}, extra = {}) {
  const clock = { t: 0 };
  const game = new Game({
    players: hands.map((_, i) => ({ id: `p${i}`, name: `P${i}` })),
    rules: { stacking: false, ...rules },
    rng: seeded(1),
    now: () => clock.t,
    ...extra,
  });
  game.players.forEach((p, i) => (p.hand = hands[i].map(card)));
  game.discard = [card(top)];
  game.color = game.top.color;
  game.turn = 0;
  game.takeEvents();
  return { game, clock, id: (seat, i) => game.players[seat].hand[i].id, sizes: () => game.players.map((p) => p.hand.length) };
}
const filler = ['blue 1', 'blue 2', 'blue 3'];

test('deck has the standard 108 cards', () => {
  const deck = makeDeck();
  assert.equal(deck.length, 108);
  assert.equal(new Set(deck.map((c) => c.id)).size, 108);
  assert.equal(deck.filter((c) => c.value === '0').length, 4);
  assert.equal(deck.filter((c) => c.color === null).length, 8);
});

test('matching by color, value and wild; mismatches and wrong turns are refused', () => {
  const { game, id } = setup([['red 1', 'green 5', 'blue 9', 'wild'], filler], 'red 5');
  assert.deepEqual(game.view(0).playable, [id(0, 0), id(0, 1), id(0, 3)]);
  assert.throws(() => game.play(0, id(0, 2)), RuleError);
  assert.throws(() => game.play(1, id(1, 0)), /not your turn/);
  assert.throws(() => game.play(0, id(0, 3)), /Pick a color/);
  assert.throws(() => game.play(0, id(0, 3), { color: 'pink' }), /Pick a color/);
  game.play(0, id(0, 3), { color: 'blue' });
  assert.equal(game.color, 'blue');
  assert.equal(game.turn, 1);
});

test('skip, reverse, and reverse with two players', () => {
  let s = setup([['red skip', 'red 1'], filler, filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.turn, 2);
  s = setup([['red reverse', 'red 1'], filler, filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.turn, 2);
  assert.equal(s.game.dir, -1);
  s = setup([['red reverse', 'red 1'], filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.turn, 0);
});

test('+2 and +4 without stacking hit the next player at once and skip them', () => {
  let s = setup([['red draw2', 'red 1'], ['blue draw2', 'red 1'], filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.deepEqual(s.sizes(), [1, 4, 3]);
  assert.equal(s.game.turn, 2);
  s = setup([['wild4', 'red 1'], filler, filler], 'red 5');
  s.game.play(0, s.id(0, 0), { color: 'green' });
  assert.deepEqual(s.sizes(), [1, 7, 3]);
  assert.equal(s.game.color, 'green');
});

test('stacking: +2 on +2 adds up, +4 does not go on +2', () => {
  const s = setup([['red draw2', 'red 1'], ['blue draw2', 'wild4', 'red 1'], filler], 'red 5', { stacking: true });
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.turn, 1);
  assert.equal(s.game.pending, 2);
  assert.deepEqual(s.game.view(1).playable, [s.id(1, 0)]);
  s.game.play(1, s.id(1, 0));
  assert.deepEqual(s.sizes(), [1, 2, 7]); // seat 2 cannot stack, takes 4
  assert.equal(s.game.turn, 0);
  assert.equal(s.game.pending, 0);
});

test('stacking: choosing to draw takes the whole penalty and ends the turn', () => {
  const s = setup([['red draw2', 'red 1'], ['blue draw2', 'red 1'], filler], 'red 5', { stacking: true });
  s.game.play(0, s.id(0, 0));
  s.game.draw(1);
  assert.deepEqual(s.sizes(), [1, 4, 3]);
  assert.equal(s.game.turn, 2);
});

test('drawing: unplayable card ends the turn, playable card can be played or kept', () => {
  let s = setup([['blue 1', 'blue 2'], filler], 'red 5');
  s.game.deck.push(card('green 7'));
  s.game.draw(0);
  assert.equal(s.game.turn, 1);

  s = setup([['blue 1', 'red 2'], filler], 'red 5');
  s.game.deck.push(card('red 7'));
  s.game.draw(0);
  assert.equal(s.game.turn, 0);
  assert.deepEqual(s.game.view(0).playable, [s.id(0, 2)]); // only the drawn card
  assert.throws(() => s.game.draw(0), RuleError);
  s.game.pass(0);
  assert.equal(s.game.turn, 1);
});

test('force play: a drawn playable card cannot be kept', () => {
  const s = setup([['blue 1', 'blue 2'], filler], 'red 5', { forcePlay: true });
  s.game.deck.push(card('red 7'));
  s.game.draw(0);
  assert.throws(() => s.game.pass(0), RuleError);
  s.game.play(0, s.id(0, 2));
  assert.equal(s.game.turn, 1);
});

test('draw to play: keeps drawing until something fits', () => {
  const s = setup([['blue 1'], filler], 'red 5', { drawToPlay: true });
  s.game.deck.push(card('red 7'), card('green 1'), card('blue 8'));
  s.game.draw(0);
  assert.equal(s.sizes()[0], 4);
  assert.equal(s.game.turn, 0);
  assert.equal(s.game.players[0].hand.at(-1).value, '7');
});

test('jump in: identical card out of turn, play continues from the jumper', () => {
  const hands = [['red 1', 'red 2'], filler, ['red 5', 'blue 5', 'red 9'], filler];
  let s = setup(hands, 'red 5');
  assert.throws(() => s.game.play(2, s.id(2, 0)), RuleError);
  s = setup(hands, 'red 5', { jumpIn: true });
  assert.throws(() => s.game.play(2, s.id(2, 1)), RuleError);
  s.game.play(2, s.id(2, 0));
  assert.equal(s.game.turn, 3);
});

test('7 swaps with a chosen player, 0 rotates hands in play direction', () => {
  let s = setup([['red 7', 'red 1'], filler, ['green 1', 'green 2', 'green 3', 'green 4']], 'red 5', { sevenZero: true });
  assert.throws(() => s.game.play(0, s.id(0, 0)), /swap/);
  assert.throws(() => s.game.play(0, s.id(0, 0), { target: 0 }), /swap/);
  s.game.play(0, s.id(0, 0), { target: 2 });
  assert.deepEqual(s.sizes(), [4, 3, 1]);
  assert.equal(s.game.canCatch(2), false);

  s = setup([['red 0', 'red 1'], filler, ['green 1', 'green 2', 'green 3', 'green 4']], 'red 5', { sevenZero: true });
  s.game.play(0, s.id(0, 0));
  assert.deepEqual(s.sizes(), [4, 1, 3]);
});

test('going out with a 7 wins without needing a swap', () => {
  const s = setup([['red 7'], filler], 'red 5', { sevenZero: true });
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.winner, 0);
});

test('UNO call and catching', () => {
  const s = setup([['red 1', 'red 2'], ['red 3', 'red 4', 'red 6'], filler], 'red 5');
  assert.throws(() => s.game.callUno(1), RuleError);
  s.game.play(0, s.id(0, 0));
  assert.throws(() => s.game.catchUno(1, 0), RuleError); // still within the grace period
  s.clock.t = 2000;
  s.game.catchUno(1, 0);
  assert.equal(s.sizes()[0], 3);

  const u = setup([['red 1', 'red 2'], filler], 'red 5');
  u.game.callUno(0); // calling just before playing counts
  u.game.play(0, u.id(0, 0));
  u.clock.t = 2000;
  assert.throws(() => u.game.catchUno(1, 0), RuleError);
});

test('discard pile is reshuffled when the deck runs out', () => {
  const s = setup([['blue 1'], filler], 'red 5');
  s.game.deck = [];
  s.game.discard = [card('green 1'), card('green 2'), card('red 5')];
  s.game.draw(0);
  assert.equal(s.sizes()[0], 2);
  assert.equal(s.game.discard.length, 1);
  assert.equal(s.game.top.value, '5');
});

test('teams: sizes are validated and seats alternate', () => {
  const four = [filler, filler, filler, filler];
  assert.throws(() => setup([filler, filler, filler], 'red 5', {}, { teamSize: 2 }), RuleError);
  assert.throws(() => setup([filler, filler], 'red 5', {}, { teamSize: 2 }), RuleError);
  assert.deepEqual(setup(four, 'red 5', {}, { teamSize: 2 }).game.players.map((p) => p.team), [0, 1, 0, 1]);
});

test('a view never leaks other hands', () => {
  const s = setup([['red 1', 'red 2'], filler], 'red 5');
  const text = JSON.stringify(s.game.view(0));
  for (const c of s.game.players[1].hand) assert.ok(!text.includes(`"id":${c.id}`));
  assert.deepEqual(s.game.view(-1).hand, []);
});

// ---------- No Mercy ----------

const mercy = (hands, top, rules) => setup(hands, top, rules, { mode: 'nomercy' });
const many = (n, text = 'blue 1') => Array(n).fill(text);

test('No Mercy deck has 168 cards', () => {
  const deck = makeNoMercyDeck();
  assert.equal(deck.length, 168);
  assert.equal(new Set(deck.map((c) => c.id)).size, 168);
});

test('No Mercy stacking: equal or higher, any color, never lower', () => {
  const s = mercy([['red draw4', 'red 1'], ['blue draw2', 'green draw4', 'draw6', 'rdraw4', 'red 1'], ['draw10', 'draw6', 'red 1'], ['draw6', 'red 1']], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.deepEqual(s.game.view(1).playable, [s.id(1, 1), s.id(1, 2), s.id(1, 3)]);
  assert.equal(s.game.view(1).stackFrom, 4);
  s.game.play(1, s.id(1, 2), { color: 'blue' });
  s.game.play(2, s.id(2, 0), { color: 'green' });
  // Seat 3 only has a +6, which cannot go on a +10: 4 + 6 + 10.
  assert.equal(s.sizes()[3], 22);
  assert.equal(s.game.turn, 0);
});

test('No Mercy discard all removes that color and can win', () => {
  let s = mercy([['red discard', 'red 1', 'blue 4', 'red skip'], filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.deepEqual(s.game.players[0].hand.map((c) => c.value), ['4']);
  assert.equal(s.game.top.value, 'discard');
  assert.equal(s.game.turn, 1);
  assert.equal(s.game.canCallUno(0), true);
  s = mercy([['red discard', 'red 1', 'red 9'], filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.winner, 0);
});

test('No Mercy skip everyone gives another turn', () => {
  const s = mercy([['red skipall', 'red 1', 'red 2'], filler, filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.turn, 0);
});

test('No Mercy wild reverse draw 4 hits the player on the other side, or yourself with two', () => {
  let s = mercy([['rdraw4', 'red 1'], filler, filler], 'red 5');
  s.game.play(0, s.id(0, 0), { color: 'red' });
  assert.deepEqual(s.sizes(), [1, 3, 7]);
  assert.equal(s.game.turn, 1);

  s = mercy([['rdraw4', 'red 1'], filler], 'red 5');
  s.game.play(0, s.id(0, 0), { color: 'red' });
  assert.deepEqual(s.sizes(), [5, 3]);
  assert.equal(s.game.turn, 1);

  s = mercy([['rdraw4', 'draw6', 'red 1'], filler], 'red 5');
  s.game.play(0, s.id(0, 0), { color: 'red' });
  assert.equal(s.game.turn, 0); // may send it back
  s.game.play(0, s.id(0, 0), { color: 'red' });
  assert.deepEqual(s.sizes(), [1, 13]);
});

test('No Mercy color roulette: the next player picks and draws until it shows, wilds do not count', () => {
  const s = mercy([['roulette', 'red 1'], filler, filler], 'red 5');
  s.game.play(0, s.id(0, 0));
  assert.equal(s.game.turn, 1);
  assert.deepEqual(s.game.view(1).playable, []);
  assert.throws(() => s.game.draw(1), RuleError);
  assert.throws(() => s.game.spin(0, 'blue'), RuleError);
  assert.throws(() => s.game.spin(1, 'pink'), RuleError);
  s.game.deck.push(card('blue 2'), card('draw6'), card('yellow 5'));
  s.game.spin(1, 'blue');
  assert.equal(s.sizes()[1], 6);
  assert.equal(s.game.color, 'blue');
  assert.equal(s.game.turn, 2);
});

test('No Mercy: 25 cards knocks you out, your hand returns at the reshuffle', () => {
  const s = mercy([['draw10', 'red 1'], many(15), filler], 'red 5');
  s.game.play(0, s.id(0, 0), { color: 'red' });
  assert.equal(s.game.players[1].out, true);
  assert.equal(s.game.over, false);
  assert.equal(s.game.turn, 2);
  assert.equal(s.game.aside.length, 25);
  s.game.deck = [];
  s.game.give(2, 1);
  assert.equal(s.game.aside.length, 0);
  assert.equal(s.game.seatAfter(0), 2); // turns pass over the empty seat
  assert.throws(() => s.game.catchUno(1, 0), RuleError);
});

test('No Mercy: 24 cards survives, last one standing wins', () => {
  let s = mercy([['draw10', 'red 1'], many(14)], 'red 5');
  s.game.play(0, s.id(0, 0), { color: 'red' });
  assert.equal(s.game.players[1].out, false);
  s = mercy([['draw10', 'red 1'], many(15)], 'red 5');
  s.game.play(0, s.id(0, 0), { color: 'red' });
  assert.equal(s.game.winner, 0);
});

test('No Mercy: 7 and 0 leave out knocked out players', () => {
  const s = mercy([['red 0', 'red 7', 'red 1'], [], filler], 'red 5');
  s.game.players[1].out = true;
  assert.throws(() => s.game.play(0, s.id(0, 1), { target: 1 }), RuleError);
  s.game.play(0, s.id(0, 0));
  assert.deepEqual(s.sizes(), [3, 0, 2]);
});

test('thousands of random games finish and never lose a card', () => {
  const flags = ['stacking', 'forcePlay', 'drawToPlay', 'jumpIn', 'sevenZero'];
  let games = 0;
  for (let mask = 0; mask < 32; mask++) {
    const rules = Object.fromEntries(flags.map((f, i) => [f, !!(mask & (1 << i))]));
    for (let count = 2; count <= 12; count++) {
      for (let seed = 0; seed < 8; seed++) {
        const rng = seeded(mask * 10000 + count * 100 + seed);
        const game = new Game({ players: Array.from({ length: count }, (_, i) => ({ id: i })), rules, rng });
        const total = count > 7 ? 216 : 108;
        let moves = 0;
        while (!game.over) {
          assert.ok(++moves < 20000, `stuck: ${JSON.stringify({ rules, count, seed })}`);
          let seat = game.turn;
          const jumper = game.players.findIndex((p, i) => i !== seat && p.hand.some((c) => game.canPlay(i, c)));
          if (jumper >= 0 && rng() < 0.5) seat = jumper;
          const m = chooseMove(game, seat);
          if (m.type === 'play') game.play(seat, m.cardId, m);
          else game[m.type](seat);
          const held = game.players.reduce((n, p) => n + p.hand.length, 0);
          assert.equal(held + game.deck.length + game.discard.length, total);
        }
        games++;
      }
    }
  }
  assert.equal(games, 32 * 11 * 8);
});

test('thousands of random No Mercy games finish and never lose a card', () => {
  const ends = { empty: 0, last: 0 };
  for (const teamSize of [1, 2, 3]) {
    for (let count = teamSize === 1 ? 2 : teamSize * 2; count <= 12; count += teamSize) {
      for (let seed = 0; seed < 150; seed++) {
        const rng = seeded(teamSize * 100000 + count * 1000 + seed);
        const game = new Game({ players: Array.from({ length: count }, (_, i) => ({ id: i })), mode: 'nomercy', rules: { jumpIn: seed % 2 === 0 }, teamSize, rng });
        const total = count > 6 ? 336 : 168;
        let moves = 0;
        while (!game.over) {
          assert.ok(++moves < 20000, `stuck: ${JSON.stringify({ count, seed })}`);
          let seat = game.turn;
          const jumper = game.players.findIndex((p, i) => i !== seat && p.hand.some((c) => game.canPlay(i, c)));
          if (jumper >= 0 && rng() < 0.5) seat = jumper;
          const m = chooseMove(game, seat);
          if (m.type === 'play') game.play(seat, m.cardId, m);
          else if (m.type === 'color') game.spin(seat, m.color);
          else game[m.type](seat);
          assert.ok(!game.players[game.turn].out || game.over, 'a knocked out player has the turn');
          assert.ok(game.players.every((p) => p.hand.length < 25));
          const held = game.players.reduce((n, p) => n + p.hand.length, 0);
          assert.equal(held + game.deck.length + game.discard.length + game.aside.length, total);
        }
        ends[game.players[game.winner].hand.length ? 'last' : 'empty']++;
      }
    }
  }
  assert.ok(ends.empty > 0 && ends.last > 0, JSON.stringify(ends));
});
