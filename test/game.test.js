import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, chooseMove, makeDeck, makeNoMercyDeck, makeFlipDeck, RuleError } from '../game.js';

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

test('teammates see each other\'s cards, opponents and spectators do not', () => {
  for (const mode of ['classic', 'nomercy', 'flip']) {
    const game = new Game({ players: [0, 1, 2, 3].map((id) => ({ id })), mode, teamSize: 2, rng: seeded(5) });
    const { players } = game.view(0);
    assert.deepEqual(players[2].backs, game.players[2].hand.map((c) => game.face(c)));
    assert.deepEqual(players.map((p) => !!p.open), [false, false, true, false]);
    assert.ok(game.view(-1).players.every((p) => !p.open));
    if (mode !== 'flip') for (const i of [1, 3]) assert.equal(players[i].backs, undefined);
  }
  const solo = new Game({ players: [0, 1].map((id) => ({ id })), rng: seeded(5) });
  assert.ok(solo.view(0).players.every((p) => !p.open));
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

// ---------- Flip ----------

/** 'red 5/pink 3' is a card with both sides. Without a slash the other side is a teal 1. */
const flipCard = (text) => {
  const [front, back = 'teal 1'] = text.split('/');
  const { color, value } = card(back);
  return { ...card(front), back: { color, value } };
};
function flipGame(hands, pile, rules) {
  const s = setup(hands.map(() => ['red 1']), 'red 1', rules, { mode: 'flip' });
  s.game.players.forEach((p, i) => (p.hand = hands[i].map(flipCard)));
  s.game.discard = pile.map(flipCard);
  s.game.color = s.game.top.color;
  return s;
}

test('Flip deck: 112 two-sided cards, 26 of each color on both sides', () => {
  const deck = makeFlipDeck();
  assert.equal(deck.length, 112);
  for (const color of ['red', 'yellow', 'green', 'blue']) assert.equal(deck.filter((c) => c.color === color).length, 26);
  for (const color of ['pink', 'teal', 'orange', 'purple']) assert.equal(deck.filter((c) => c.back.color === color).length, 26);
  assert.equal(deck.filter((c) => c.value === 'wild2').length, 4);
  assert.equal(deck.filter((c) => c.back.value === 'wildcolor').length, 4);
});

test('a Flip card turns everything over, and the bottom of the pile comes up', () => {
  const { game, id } = flipGame([['red flip/pink 2', 'blue 3/orange 7', 'blue 4/purple 8'], ['green 1/teal 6', 'green 2/pink 9']], ['green 9/orange 5', 'red 4/purple 1']);
  const before = game.deck.map((c) => c.back);
  game.play(0, id(0, 0));
  assert.equal(game.dark, true);
  assert.deepEqual([game.top.color, game.top.value, game.color], ['orange', '5', 'orange']);
  assert.deepEqual([game.discard[0].color, game.discard[0].value], ['pink', '2'], 'the Flip card is at the bottom');
  assert.deepEqual(game.players[1].hand.map((c) => c.color), ['teal', 'pink']);
  assert.deepEqual(game.deck.map((c) => c.value), before.reverse().map((c) => c.value));
  const played = game.takeEvents().find((e) => e.type === 'play');
  assert.deepEqual([played.card.color, played.card.value, played.card.dark], ['red', 'flip', undefined]);
  assert.equal(game.turn, 1);
});

test('a wild that turns up after a flip makes way for a colored card', () => {
  const { game, id } = flipGame([['red flip/pink 2', 'blue 3'], filler], ['green 9/wild', 'red 4/purple 1']);
  game.play(0, id(0, 0));
  assert.deepEqual([game.top.value, game.color], ['1', 'purple']);
  const all = flipGame([['red flip/wildcolor', 'blue 3'], filler], ['red 9/wild']);
  all.game.play(0, all.id(0, 0));
  assert.ok(['pink', 'teal', 'orange', 'purple'].includes(all.game.color));
});

test('Flip action cards: plus 1, Wild plus 2, plus 5, skip everyone and Wild draw color', () => {
  const light = flipGame([['red draw1', 'wild2', 'blue 1', 'blue 2'], filler, filler], ['red 5']);
  light.game.play(0, light.id(0, 0));
  assert.deepEqual([light.sizes(), light.game.turn], [[3, 4, 3], 2]);
  light.game.turn = 0;
  light.game.play(0, light.id(0, 0), { color: 'green' });
  assert.deepEqual([light.sizes(), light.game.turn, light.game.color], [[2, 6, 3], 2, 'green']);

  const dark = flipGame([['pink draw5', 'pink skipall', 'wildcolor', 'pink 1', 'pink 2'], filler, filler], ['pink 5']);
  dark.game.dark = true;
  dark.game.play(0, dark.id(0, 0));
  assert.deepEqual([dark.sizes(), dark.game.turn], [[4, 8, 3], 2]);
  dark.game.turn = 0;
  dark.game.play(0, dark.id(0, 0));
  assert.equal(dark.game.turn, 0, 'skip everyone: you go again');
  assert.throws(() => dark.game.play(0, dark.id(0, 0), { color: 'red' }), /Pick a color/);
  dark.game.deck.push(...['teal 3', 'wild', 'orange 4'].map(flipCard));
  dark.game.play(0, dark.id(0, 0), { color: 'teal' });
  assert.deepEqual([dark.sizes(), dark.game.turn], [[2, 11, 3], 2], 'draws until teal shows up');
});

test('in Flip you see the other side of every card but your own', () => {
  const { game } = flipGame([['red 1/pink 2', 'blue 3/teal 4'], ['green 1/orange 6', 'green 2/purple 9']], ['green 9']);
  const view = game.view(0);
  assert.deepEqual(view.players[1].backs, [{ color: 'orange', value: '6', dark: true }, { color: 'purple', value: '9', dark: true }]);
  assert.equal(view.players[0].backs, undefined);
  assert.equal(JSON.stringify(view.hand).includes('pink'), false);
  assert.equal(JSON.stringify(view).includes('"back"'), false);
  assert.equal(view.deckBack.dark, true);
});

test('hundreds of random Flip games finish and never lose a card', () => {
  let flips = 0;
  for (let count = 2; count <= 12; count++) {
    for (let seed = 0; seed < 60; seed++) {
      const rng = seeded(count * 1000 + seed);
      const rules = { stacking: seed % 2 === 0, jumpIn: seed % 3 === 0, drawToPlay: seed % 5 === 0, forcePlay: seed % 7 === 0, sevenZero: true };
      const game = new Game({ players: Array.from({ length: count }, (_, i) => ({ id: i })), mode: 'flip', rules, rng });
      let moves = 0;
      while (!game.over) {
        assert.ok(++moves < 20000, `stuck: ${JSON.stringify({ count, seed })}`);
        let seat = game.turn;
        const jumper = game.players.findIndex((p, i) => i !== seat && p.hand.some((c) => game.canPlay(i, c)));
        if (jumper >= 0 && rng() < 0.5) seat = jumper;
        const m = chooseMove(game, seat);
        if (m.type === 'play') game.play(seat, m.cardId, m);
        else game[m.type](seat);
        flips += game.takeEvents().filter((e) => e.type === 'flip').length;
        const cards = [...game.deck, ...game.discard, ...game.players.flatMap((p) => p.hand)];
        assert.equal(new Set(cards.map((c) => c.id)).size, count > 7 ? 224 : 112);
        assert.ok(cards.every((c) => c.color === null || game.colors.includes(c.color)), 'every card shows the same side');
        assert.ok(game.colors.includes(game.color));
      }
    }
  }
  assert.ok(flips > 500);
});
