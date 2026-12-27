// Pure game rules. No timers and no networking, so it can be tested on its own.

export const COLORS = ['red', 'yellow', 'green', 'blue'];
export const DARK_COLORS = ['pink', 'teal', 'orange', 'purple']; // the other side of the Flip cards
export const DEFAULT_RULES = {
  stacking: true,
  forcePlay: false,
  drawToPlay: false,
  jumpIn: false,
  sevenZero: false,
};
export const MODES = ['classic', 'nomercy', 'flip'];
// No Mercy always plays with these. Jump in stays optional.
const NO_MERCY_RULES = { stacking: true, sevenZero: true, drawToPlay: true, forcePlay: true };
export const MERCY_LIMIT = 25; // this many cards and you are out
/** How many cards each draw card is worth. */
const DRAWS = { draw1: 1, wild2: 2, draw5: 5, draw2: 2, draw4: 4, wild4: 4, rdraw4: 4, draw6: 6, draw10: 10 };
export const CATCH_GRACE_MS = 1500;
const HAND_SIZE = 7;

export class RuleError extends Error {}

export function makeDeck(copies = 1) {
  const deck = [];
  let id = 1;
  const add = (color, value) => deck.push({ id: id++, color, value });
  for (let c = 0; c < copies; c++) {
    for (const color of COLORS) {
      add(color, '0');
      for (let n = 0; n < 2; n++) {
        for (let v = 1; v <= 9; v++) add(color, String(v));
        add(color, 'skip');
        add(color, 'reverse');
        add(color, 'draw2');
      }
    }
    for (let n = 0; n < 4; n++) {
      add(null, 'wild');
      add(null, 'wild4');
    }
  }
  return deck;
}

/** 168 cards. Mattel does not publish the split, so this is a close match that adds up. */
export function makeNoMercyDeck(copies = 1) {
  const deck = [];
  let id = 1;
  const add = (count, color, value) => {
    for (let n = 0; n < count; n++) deck.push({ id: id++, color, value });
  };
  for (let c = 0; c < copies; c++) {
    for (const color of COLORS) {
      for (let v = 0; v <= 9; v++) add(2, color, String(v));
      add(3, color, 'skip');
      add(4, color, 'reverse');
      add(2, color, 'draw2');
      add(2, color, 'draw4');
      add(3, color, 'discard');
      add(2, color, 'skipall');
    }
    add(8, null, 'rdraw4');
    add(4, null, 'draw6');
    add(4, null, 'draw10');
    add(8, null, 'roulette');
  }
  return deck;
}

/**
 * 112 two-sided cards. A card has the side in play (color, value) and its other side (back).
 * Mattel does not publish which sides belong together, so they are paired at random for every game.
 */
export function makeFlipDeck(copies = 1, shuffle = (cards) => cards) {
  const side = (colors, actions, wilds) => {
    const faces = [];
    for (let n = 0; n < 2 * copies; n++) {
      for (const color of colors) {
        for (let v = 1; v <= 9; v++) faces.push({ color, value: String(v) });
        for (const value of actions) faces.push({ color, value });
      }
      for (const value of wilds) faces.push({ color: null, value }, { color: null, value });
    }
    return shuffle(faces);
  };
  const light = side(COLORS, ['draw1', 'skip', 'reverse', 'flip'], ['wild', 'wild2']);
  const dark = side(DARK_COLORS, ['draw5', 'skipall', 'reverse', 'flip'], ['wild', 'wildcolor']);
  // Numbered after shuffling, so an id says nothing about the hidden side.
  return light.map((face, i) => ({ id: i + 1, ...face, back: dark[i] }));
}

export class Game {
  /**
   * players: [{ id, name, avatar }] in seat order
   * mode: 'classic', 'nomercy' or 'flip'
   * teamSize: 1, 2 or 3. Seats alternate between teams, and teammates see each other's cards.
   */
  constructor({ players, mode = 'classic', rules = {}, teamSize = 1, rng = Math.random, now = Date.now }) {
    if (players.length < 2) throw new RuleError('You need at least 2 players.');
    if (teamSize > 1 && (players.length % teamSize !== 0 || players.length / teamSize < 2)) {
      throw new RuleError(`Teams of ${teamSize} need ${teamSize * 2}, ${teamSize * 3} or more players in equal teams.`);
    }
    this.rng = rng;
    this.now = now;
    this.mode = mode;
    this.noMercy = mode === 'nomercy';
    this.twoSided = mode === 'flip';
    this.dark = false; // which side of the Flip cards is in play
    this.rules = { ...DEFAULT_RULES, ...rules, ...(this.noMercy ? NO_MERCY_RULES : {}), ...(this.twoSided ? { sevenZero: false } : {}) };
    this.teamSize = teamSize;
    const teams = players.length / teamSize;
    this.players = players.map((p, i) => ({
      ...p,
      team: i % teams,
      hand: [],
      uno: false,
      oneSince: 0,
      out: false, // knocked out by the Mercy rule
    }));
    const copies = players.length > (this.noMercy ? 6 : 7) ? 2 : 1;
    this.deck = this.shuffle(
      this.twoSided ? makeFlipDeck(copies, (cards) => this.shuffle(cards)) : this.noMercy ? makeNoMercyDeck(copies) : makeDeck(copies),
    );
    this.discard = [];
    this.aside = []; // hands of knocked out players, back in play at the next reshuffle
    this.roulette = false; // the current player has to pick a color and draw until they find it
    this.dir = 1;
    this.pending = 0; // cards waiting to be drawn from stacked +2 / +4
    this.drawn = null; // id of a card just drawn that may still be played
    this.turnNo = 1;
    this.winner = null;
    this.events = [];

    for (let n = 0; n < HAND_SIZE; n++) for (const p of this.players) p.hand.push(this.deck.pop());
    // Start on a plain number so nobody is punished before their first turn.
    const first = this.deck.findLastIndex((c) => /^\d$/.test(c.value));
    this.discard.push(this.deck.splice(first, 1)[0]);
    this.color = this.top.color;
    this.turn = Math.floor(this.rng() * this.players.length);
    this.emit('deal', {});
  }

  get top() {
    return this.discard[this.discard.length - 1];
  }

  /** The colors you can pick now. */
  get colors() {
    return this.dark ? DARK_COLORS : COLORS;
  }

  /** The side of a card that is in play, without giving away the other one. */
  face({ id, color, value }) {
    return this.dark ? { id, color, value, dark: true } : { id, color, value };
  }

  /** The other side of a card. In Flip everyone sees it, except the player holding the card. */
  backOf(card) {
    return this.dark ? card.back : { ...card.back, dark: true };
  }

  get over() {
    return this.winner !== null;
  }

  emit(type, data) {
    this.events.push({ type, ...data });
  }

  takeEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  shuffle(cards) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  seatAfter(seat, steps = 1) {
    const n = this.players.length;
    for (let i = 0; i < steps; i++) {
      do seat = (seat + this.dir + n) % n;
      while (this.players[seat].out);
    }
    return seat;
  }

  get active() {
    return this.players.filter((p) => !p.out);
  }

  matches(card) {
    return card.color === null || card.color === this.color || card.value === this.top.value;
  }

  canStack(card) {
    if (this.noMercy) return DRAWS[card.value] >= DRAWS[this.top.value];
    return this.rules.stacking && card.value === this.top.value;
  }

  isJumpIn(seat, card) {
    return (
      this.rules.jumpIn &&
      seat !== this.turn &&
      card.color !== null &&
      card.color === this.top.color &&
      card.value === this.top.value
    );
  }

  canPlay(seat, card) {
    if (this.over || this.roulette) return false;
    if (seat !== this.turn) return this.isJumpIn(seat, card);
    if (this.pending) return this.canStack(card);
    if (this.drawn !== null) return card.id === this.drawn;
    return this.matches(card);
  }

  canDraw(seat) {
    return !this.over && !this.roulette && seat === this.turn && this.drawn === null;
  }

  canPass(seat) {
    return !this.over && seat === this.turn && this.drawn !== null && !this.rules.forcePlay;
  }

  canCallUno(seat) {
    const p = this.players[seat];
    if (this.over || p.uno) return false;
    return p.hand.length === 1 || (p.hand.length === 2 && p.hand.some((c) => this.canPlay(seat, c)));
  }

  canCatch(seat) {
    const p = this.players[seat];
    return !this.over && p.hand.length === 1 && !p.uno && this.now() - p.oneSince >= CATCH_GRACE_MS;
  }

  // Roulette is the one wild where the next player picks the color.
  needsColor(card) {
    return card.color === null && card.value !== 'roulette';
  }

  needsTarget(seat, card) {
    return this.rules.sevenZero && card.value === '7' && this.players[seat].hand.length > 1;
  }

  play(seat, cardId, { color, target } = {}) {
    if (this.over) throw new RuleError('The game is over.');
    const player = this.players[seat];
    const index = player.hand.findIndex((c) => c.id === cardId);
    if (index < 0) throw new RuleError('That card is not in your hand.');
    const card = player.hand[index];
    if (!this.canPlay(seat, card)) {
      throw new RuleError(seat === this.turn ? 'That card does not match.' : 'It is not your turn.');
    }
    if (this.needsColor(card) && !this.colors.includes(color)) throw new RuleError('Pick a color.');
    const swapping = this.needsTarget(seat, card);
    if (swapping && (!Number.isInteger(target) || target === seat || !this.players[target] || this.players[target].out)) {
      throw new RuleError('Pick a player to swap hands with.');
    }

    const jumped = seat !== this.turn;
    player.hand.splice(index, 1);
    this.discard.push(card);
    if (card.value !== 'roulette') this.color = card.color ?? color;
    this.turn = seat;
    this.drawn = null;
    this.emit('play', { seat, card: this.face(card), at: index, color: this.color, jumped });
    if (card.value === 'discard') {
      const extra = player.hand.filter((c) => c.color === card.color);
      player.hand = player.hand.filter((c) => c.color !== card.color);
      this.discard.splice(-1, 0, ...extra); // they go under the Discard All card
      this.emit('discard', { seat, count: extra.length, color: card.color });
    }
    if (player.hand.length === 1) player.oneSince = this.now();

    if (player.hand.length === 0) {
      this.winner = seat;
      this.pending = 0;
      this.emit('win', { seat });
      return;
    }

    let steps = 1;
    if (card.value === 'skip') {
      this.emit('skip', { seat: this.seatAfter(seat) });
      steps = 2;
    } else if (card.value === 'reverse') {
      this.dir *= -1;
      this.emit('reverse', { dir: this.dir });
      if (this.active.length === 2) steps = 2;
    } else if (card.value === 'skipall') {
      this.emit('skipall', { seat });
      steps = 0;
    } else if (card.value === 'rdraw4') {
      this.dir *= -1;
      this.emit('reverse', { dir: this.dir });
      this.pending += 4;
      if (this.active.length === 2) steps = 2; // with two players it comes back to you
    } else if (card.value === 'flip') {
      this.turnOver(seat);
    } else if (card.value === 'wildcolor') {
      const victim = this.seatAfter(seat);
      this.emit('penalty', { seat: victim, count: this.giveUntil(victim, this.color).length });
      steps = 2;
    } else if (DRAWS[card.value]) {
      this.pending += DRAWS[card.value];
    } else if (card.value === 'roulette') {
      this.roulette = true;
    } else if (swapping) {
      const other = this.players[target];
      [player.hand, other.hand] = [other.hand, player.hand];
      this.afterHandsMoved();
      this.emit('swap', { seat, target });
    } else if (this.rules.sevenZero && card.value === '0') {
      const hands = this.players.map((p) => p.hand);
      hands.forEach((hand, i) => {
        if (!this.players[i].out) this.players[this.seatAfter(i)].hand = hand;
      });
      this.afterHandsMoved();
      this.emit('rotate', { dir: this.dir });
    }
    this.advance(steps);
  }

  /** A Flip card was played: the pile, the deck and every hand turn over. */
  turnOver(seat) {
    this.dark = !this.dark;
    for (const c of [...this.deck, ...this.discard, ...this.players.flatMap((p) => p.hand)]) {
      const { color, value } = c;
      Object.assign(c, c.back);
      c.back = { color, value };
    }
    // Turning over a stack puts its bottom card on top.
    this.deck.reverse();
    this.discard.reverse();
    // Nobody picked a color for a wild that turns up, so go on with the next card that has one.
    const colored = this.discard.findLastIndex((c) => c.color !== null);
    if (colored >= 0) this.discard.push(...this.discard.splice(colored, 1));
    this.color = this.top.color ?? this.colors[Math.floor(this.rng() * 4)];
    this.emit('flip', { seat, dark: this.dark });
  }

  // Being handed a single card by a 7 or 0 is not something you can call in time.
  afterHandsMoved() {
    for (const p of this.players) p.uno = p.hand.length === 1;
  }

  advance(steps = 1) {
    if (this.over) return;
    this.turn = this.seatAfter(this.turn, steps);
    this.drawn = null;
    this.turnNo++;
    for (const p of this.players) if (p.hand.length > 1) p.uno = false;
    if (this.pending && !this.players[this.turn].hand.some((c) => this.canStack(c))) this.takePenalty();
  }

  takePenalty() {
    const seat = this.turn;
    const count = this.give(seat, this.pending).length;
    this.pending = 0;
    this.emit('penalty', { seat, count });
    this.checkMercy(seat);
    this.advance();
  }

  /** Knocks a player out if they hold too many cards. Returns true if they are out. */
  checkMercy(seat) {
    const p = this.players[seat];
    if (!this.noMercy || p.hand.length < MERCY_LIMIT) return false;
    p.out = true;
    p.uno = false;
    this.aside.push(...p.hand);
    p.hand = [];
    this.emit('out', { seat });
    if (new Set(this.active.map((q) => q.team)).size === 1) {
      this.winner = this.players.findIndex((q) => !q.out);
      this.pending = 0;
      this.emit('win', { seat: this.winner });
    }
    return true;
  }

  /** The player hit by Color Roulette names a color, then draws until it shows up. */
  spin(seat, color) {
    if (this.over || !this.roulette || seat !== this.turn) throw new RuleError('You cannot pick a color right now.');
    if (!COLORS.includes(color)) throw new RuleError('Pick a color.');
    this.roulette = false;
    this.color = color;
    this.emit('roulette', { seat, color, cards: this.giveUntil(seat, color) });
    this.checkMercy(seat);
    this.advance();
  }

  /** Draws until the color shows up. Wilds don't count. */
  giveUntil(seat, color) {
    const cards = [];
    let card;
    do {
      [card] = this.give(seat, 1);
      if (card) cards.push(card);
    } while (card && card.color !== color);
    return cards;
  }

  give(seat, count) {
    const got = [];
    const p = this.players[seat];
    // In No Mercy nobody draws past the limit, they are already out.
    while (got.length < count && !(this.noMercy && p.hand.length >= MERCY_LIMIT)) {
      if (!this.deck.length) {
        const top = this.discard.pop();
        this.deck = this.shuffle([...this.discard, ...this.aside]);
        this.discard = [top];
        this.aside = [];
        if (!this.deck.length) break;
        this.emit('shuffle', {});
      }
      const card = this.deck.pop();
      got.push(card);
      p.hand.push(card);
    }
    if (p.hand.length > 1) p.uno = false;
    return got;
  }

  draw(seat) {
    if (!this.canDraw(seat)) throw new RuleError('You cannot draw right now.');
    if (this.pending) return this.takePenalty();

    let count = 0;
    let card;
    do {
      [card] = this.give(seat, 1);
      if (card) count++;
    } while (card && this.rules.drawToPlay && !this.matches(card));

    this.emit('draw', { seat, count });
    if (this.checkMercy(seat)) return this.advance();
    if (card && this.matches(card)) this.drawn = card.id;
    else this.advance();
  }

  pass(seat) {
    if (!this.canPass(seat)) throw new RuleError('You cannot pass right now.');
    this.emit('pass', { seat });
    this.advance();
  }

  callUno(seat) {
    if (!this.canCallUno(seat)) throw new RuleError('You can only call UNO with one card left.');
    this.players[seat].uno = true;
    this.emit('uno', { seat });
  }

  catchUno(seat, target) {
    if (seat === target || this.players[seat].out || !this.players[target] || !this.canCatch(target)) {
      throw new RuleError('Too late, nobody to catch.');
    }
    const count = this.give(target, 2).length;
    this.emit('caught', { seat: target, by: seat, count });
  }

  /** What one seat is allowed to know. Pass -1 for a spectator. */
  view(seat) {
    const me = this.players[seat];
    return {
      seat,
      mode: this.mode,
      limit: this.noMercy ? MERCY_LIMIT : null,
      players: this.players.map((p, i) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        team: p.team,
        count: p.hand.length,
        out: p.out,
        uno: p.uno && p.hand.length === 1,
        catchable: i !== seat && this.canCatch(i),
        // `backs` is what this player sees of the cards: a teammate's cards are open, and in Flip there is always another side.
        ...(me && i !== seat && p.team === me.team ? { open: true, backs: p.hand.map((c) => this.face(c)) }
          : this.twoSided && i !== seat && { backs: p.hand.map((c) => this.backOf(c)) }),
      })),
      hand: me ? me.hand.map((c) => this.face(c)) : [],
      playable: me ? me.hand.filter((c) => this.canPlay(seat, c)).map((c) => c.id) : [],
      needsTarget: me ? me.hand.filter((c) => this.needsTarget(seat, c)).map((c) => c.id) : [],
      canDraw: !!me && this.canDraw(seat),
      canPass: !!me && this.canPass(seat),
      canUno: !!me && this.canCallUno(seat),
      pile: this.discard.slice(-4).map((c) => this.face(c)),
      deck: this.deck.length,
      dark: this.dark,
      deckBack: this.twoSided && this.deck.length ? this.backOf(this.deck.at(-1)) : null,
      color: this.color,
      turn: this.turn,
      dir: this.dir,
      pending: this.pending,
      stackFrom: this.noMercy && this.pending ? DRAWS[this.top.value] : null,
      roulette: this.roulette,
      drawn: seat === this.turn ? this.drawn : null,
      teamSize: this.teamSize,
      winner: this.winner,
      // Everyone's cards are shown once the game is over.
      reveal: this.over ? this.players.map((p) => p.hand.map((c) => this.face(c))) : null,
    };
  }
}

/** Pick a sensible move for a bot or an absent player. */
export function chooseMove(game, seat) {
  const me = game.players[seat];
  const held = (color) => me.hand.filter((c) => c.color === color).length;
  const bestColor = () => game.colors.reduce((a, b) => (held(b) > held(a) ? b : a));
  if (game.roulette && seat === game.turn) return { type: 'color', color: bestColor() };
  const options = me.hand.filter((c) => game.canPlay(seat, c));
  if (!options.length) return { type: game.canPass(seat) ? 'pass' : 'draw' };

  const next = game.players[game.seatAfter(seat)];
  const danger = next.team !== me.team && next.hand.length <= 2;
  const score = (c) => {
    if (c.value === 'rdraw4' && game.active.length === 2) return me.hand.some((o) => o !== c && DRAWS[o.value] >= 4) ? 1 : -1;
    if (c.color === null) return c.value === 'wild' ? 1 : danger ? 9 : 0;
    if (c.value === 'discard') return 3 + held(c.color) * 1.5;
    const action = !/^\d$/.test(c.value);
    return (action ? (danger ? 10 : 4) : 3) + held(c.color) * 0.3 + game.rng() * 0.5;
  };
  const card = options.reduce((a, b) => (score(b) > score(a) ? b : a));
  const move = { type: 'play', cardId: card.id };
  if (game.needsColor(card)) move.color = bestColor();
  if (game.needsTarget(seat, card)) {
    move.target = game.players
      .map((p, i) => ({ i, n: p.hand.length }))
      .filter((p) => p.i !== seat && !game.players[p.i].out)
      .reduce((a, b) => (b.n < a.n ? b : a)).i;
  }
  return move;
}
