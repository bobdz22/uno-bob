// Turns one message from the room into small steps, so cards come off the deck one at a time.
// The page shows the steps one after another. The last one is always exactly what the room sent.
import { PACE, WHEEL_TIME } from './art.js';

/** How long a "+4" takes to fly to a hand and rest there, in milliseconds. */
export const SLAM_TIME = 1150;
const GAINS = ['draw', 'penalty', 'caught', 'roulette'];
const isWild = (e) => e.type === 'play' && e.card.color === null && e.card.value !== 'roulette';

/** The game as it looks while cards are still moving: nobody can act yet. */
const waiting = (g, changes) => ({
  ...g, playable: [], needsTarget: [], canDraw: false, canPass: false, canUno: false,
  pending: 0, roulette: false, drawn: null, winner: null, reveal: null, ...changes,
});

/**
 * @param message what the room sent
 * @param before the game as it was in the message before that
 * @returns a list of { message, wait }, where wait is the time until the next step
 */
export function stage(message, before) {
  const { game: g, events } = message;
  const whole = [{ message, wait: 0 }];
  if (!g || !events.length) return whole;
  const deal = events.find((e) => e.type === 'deal');
  if (deal) return stageDeal(message, deal);
  if (!events.some((e) => GAINS.includes(e.type))) return whole;
  if (!before || before.seat !== g.seat || before.players.length !== g.players.length) return whole;
  if (events.some((e) => e.type === 'swap' || e.type === 'rotate')) return whole;

  const me = g.seat;
  const had = new Set(before.hand.map((c) => c.id));
  const now = new Map(g.hand.map((c) => [c.id, c]));
  const out = events.some((e) => e.type === 'out' && e.seat === me); // then nobody tells us which cards we drew
  let hand = out ? before.hand : before.hand.filter((c) => now.has(c.id)).map((c) => now.get(c.id));
  const news = g.hand.filter((c) => !had.has(c.id));
  for (const e of events) {
    if (e.type !== 'play' || e.seat !== me) continue;
    if (!had.has(e.card.id)) news.push(e.card); // drawn and played in one go
    hand = hand.filter((c) => c.id !== e.card.id);
  }

  const counts = before.players.map((p) => p.count);
  let left = events.reduce((sum, e) => sum + (GAINS.includes(e.type) ? e.count ?? e.cards.length : 0), 0);
  let back = before.deckBack; // Flip: the side of the deck everyone sees
  const show = (seat, changes) => waiting(g, {
    hand, turn: seat, deck: g.deck + left, deckBack: back,
    players: g.players.map((p, i) => ({
      ...p, count: counts[i], out: before.players[i].out, uno: p.uno && counts[i] === 1, catchable: false,
      // Someone who gets knocked out has no cards any more, so keep showing the ones from before.
      ...(p.backs && { backs: ((p.out && before.players[i].backs) || p.backs).slice(0, counts[i]) }),
    })),
    ...changes,
  });

  const steps = [];
  const add = (game, list, wait) => steps.push({ message: { ...message, events: list, game }, wait });
  let queue = [];
  for (const e of events) {
    if (!GAINS.includes(e.type)) {
      if (e.type === 'play') counts[e.seat]--;
      if (e.type === 'discard') counts[e.seat] -= e.count;
      queue.push(e);
      continue;
    }
    const count = e.count ?? e.cards.length;
    const mine = e.seat === me;
    const name = mine ? 'You' : g.players[e.seat].name;
    const { open } = g.players[e.seat];
    const heavy = e.type !== 'draw';
    let lead = 0;
    if (queue.some((q) => q.type === 'play')) lead += 430 * PACE;
    const wild = queue.find(isWild);
    if (wild) lead += (wild.seat === me ? 250 : WHEEL_TIME) * PACE;
    if (e.type === 'roulette') {
      queue.push({ type: 'spin', seat: e.seat, color: e.color });
      lead += (mine ? 250 : WHEEL_TIME) * PACE;
    } else if (heavy) {
      queue.push({ type: 'slam', seat: e.seat, count, caught: e.type === 'caught' });
      lead += SLAM_TIME;
    }
    if (lead) {
      const note = e.type === 'roulette' ? `Looking for ${e.color}...` : heavy ? `${name} ${mine ? 'take' : 'takes'} ${count} ${count === 1 ? 'card' : 'cards'}` : `${name} ${mine ? 'draw' : 'draws'}`;
      add(show(e.seat, { staged: note }), queue, lead);
      queue = [];
    }
    if (mine && out) {
      left -= count;
      continue;
    }
    const full = e.pace ?? 1000;
    const pace = mine ? full : e.watch ?? full;
    for (let nth = 1; nth <= count; nth++) {
      // A teammate's cards are open, so you see what they draw.
      const card = mine ? news.shift() : e.cards?.[nth - 1] ?? (open ? g.players[e.seat].backs[counts[e.seat]] : null) ?? null;
      if (mine && !card) return whole;
      const last = nth === count;
      if (mine) hand = [...hand, card];
      counts[e.seat]++;
      left--;
      back = left ? (mine || open ? null : g.players[e.seat].backs?.[counts[e.seat]] ?? null) : g.deckBack;
      // A card you can play stays in front of you, between Play and Keep.
      const held = mine && last && g.drawn === card.id;
      const note = e.type === 'roulette' ? `Looking for ${e.color}...` : heavy ? `${mine ? 'Card' : `${name}: card`} ${nth} of ${count}` : `${name} ${mine ? 'draw' : 'draws'}${nth > 1 ? ' again' : ''}...`;
      const result = e.type === 'roulette' ? (last && card?.color === e.color ? `There it is: ${e.color}!` : '')
        : heavy || !mine ? '' : held || g.playable.includes(card.id) ? 'You can play it!' : 'No match';
      add(show(e.seat, { staged: note, ...(held && { drawn: card.id }) }), [{ type: 'card', seat: e.seat, card: mine ? null : card, nth, count, pace, held, result }], held ? pace * 0.62 : pace);
    }
  }
  if (news.length || g.players.some((p, i) => !p.out && p.count !== counts[i])) return whole;
  steps.push({ message: { ...message, events: queue }, wait: 0 });
  return steps;
}

/** One card for everyone, then the next, like a real dealer. The first card of the pile comes last. */
function stageDeal(message, deal) {
  const { game: g, events } = message;
  const rounds = Math.max(...g.players.map((p) => p.count));
  const pace = deal.pace ?? 500;
  const steps = [];
  for (let r = 1; r <= rounds; r++) {
    const game = waiting(g, {
      staged: 'Dealing...', dealing: true, turn: -1, pile: [], hand: g.hand.slice(0, r),
      deck: g.deck + 1 + g.players.reduce((sum, p) => sum + Math.max(0, p.count - r), 0),
      players: g.players.map((p) => ({ ...p, count: Math.min(p.count, r), ...(p.backs && { backs: p.backs.slice(0, r) }) })),
    });
    steps.push({ message: { ...message, game, events: [r === 1 ? { ...deal, pace, first: true } : { type: 'round', pace }] }, wait: pace + (r === 1 ? 700 : 0) });
  }
  steps.at(-1).wait += 350;
  steps.push({ message: { ...message, events: [{ type: 'turnup' }, ...events.filter((e) => e !== deal)] }, wait: 0 });
  return steps;
}
