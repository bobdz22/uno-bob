import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, chooseMove, MODES } from '../game.js';
import { addPace, cardPace, Room } from '../rooms.js';
import { stage } from '../public/staging.js';

const GAINS = ['draw', 'penalty', 'caught', 'roulette'];

/** Plays whole games with bots and hands over every message as each player would get it. */
function playThrough(options, see) {
  const game = new Game({ players: Array.from({ length: options.players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), ...options.game });
  const last = [];
  // How long the bots wait after this move, when only the first player is a person.
  const showTime = (events) => Room.prototype.showTime.call({ game, isAuto: (seat) => seat !== 0 }, events);
  const send = () => {
    const events = game.takeEvents();
    addPace(events, options.players);
    for (let seat = -1; seat < options.players; seat++) {
      const view = game.view(seat);
      see({ t: 'room', msLeft: 0, events, game: view }, last[seat + 1], showTime(events));
      last[seat + 1] = view;
    }
  };
  send();
  for (let i = 0; i < 600 && !game.over; i++) {
    const seat = game.turn;
    const move = chooseMove(game, seat);
    if (move.type === 'play') game.play(seat, move.cardId, move);
    else if (move.type === 'pass') game.pass(seat);
    else if (move.type === 'color') game.spin(seat, move.color);
    else game.draw(seat);
    send();
  }
}

for (const mode of MODES) {
  test(`${mode}: every drawn card gets its own step, and the last step is the real game`, () => {
    let shown = 0;
    for (let round = 0; round < 25; round++) {
      const rules = { stacking: round % 2 > 0, drawToPlay: round % 3 > 0, sevenZero: round % 5 === 0 };
      const teamSize = round % 4 === 3 ? 2 : 1; // teammates see each other's cards
      playThrough({ players: teamSize === 2 ? 4 : 2 + (round % 5), game: { mode, rules, teamSize } }, (message, before) => {
        const steps = stage(message, before);
        assert.equal(steps.at(-1).message.game, message.game);
        assert.equal(steps.at(-1).wait, 0);
        const cards = steps.flatMap((s) => s.message.events).filter((e) => e.type === 'card');
        const taken = message.events.filter((e) => GAINS.includes(e.type));
        const out = message.events.some((e) => e.type === 'out');
        if (steps.length > 1 && before && !out) assert.equal(cards.length, taken.reduce((sum, e) => sum + (e.count ?? e.cards.length), 0));
        if (steps.length === 1 && before && taken.length) assert.ok(message.events.some((e) => e.type === 'swap' || e.type === 'rotate' || (e.type === 'out' && e.seat === message.game.seat)), 'only swaps and knocking yourself out are shown in one go');
        shown += cards.length;
        let counts = before?.players.map((p) => p.count);
        for (const { message: m, wait } of steps.slice(0, -1)) {
          assert.ok(wait > 0 && wait < 6000);
          const { game } = m;
          assert.equal(new Set(game.hand.map((c) => c.id)).size, game.hand.length);
          if (game.seat >= 0) assert.equal(game.hand.length, game.players[game.seat].count);
          assert.deepEqual([game.playable, game.canDraw, game.canPass, game.winner], [[], false, false, null]);
          const card = m.events.find((e) => e.type === 'card');
          if (card) assert.equal(game.players[card.seat].count, counts[card.seat] + 1, 'one card at a time');
          for (const p of game.players) if (p.backs && !out) assert.equal(p.backs.length, p.count);
          counts = game.players.map((p) => p.count);
        }
      });
    }
    assert.ok(shown > 100);
  });
}

test('bots wait until everyone has seen the cards', () => {
  for (const mode of MODES) {
    for (let round = 0; round < 12; round++) {
      playThrough({ players: 2 + (round % 5), game: { mode, rules: { stacking: true, drawToPlay: true } } }, (message, before, time) => {
        if (message.game.seat > 0) return; // bots don't look at a screen
        const total = stage(message, before).reduce((sum, s) => sum + s.wait, 0);
        assert.ok(total <= time + 1000, `${total} ms to show ${message.events.map((e) => e.type)}, but the bots start after ${time}`);
      });
    }
  }
});

test('a big penalty never takes forever, and a small one is slow', () => {
  assert.ok(cardPace(1) >= 1200 && cardPace(4) >= 1000);
  for (let n = 1; n < 30; n++) assert.ok(n * cardPace(n) < 16_000 && cardPace(n + 1) <= cardPace(n));
});
