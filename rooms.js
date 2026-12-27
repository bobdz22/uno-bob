// Rooms: who is here, lobby settings, turn timers, bots and what each browser gets sent.
import { Game, RuleError, DEFAULT_RULES, MODES, CATCH_GRACE_MS, chooseMove } from './game.js';

export const MAX_PLAYERS = 12;
const TURN_MS = 30_000;
const HOST_AWAY_MS = 15_000;
const EMPTY_ROOM_MS = 3 * 60_000;
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const BOT_NAMES = ['Pickle', 'Waffles', 'Noodle', 'Turnip', 'Biscuit', 'Mango', 'Pretzel', 'Radish', 'Muffin', 'Gizmo', 'Tofu', 'Sprout', 'Bean'];
const GAINS = ['draw', 'penalty', 'caught', 'roulette'];
/** Drawn cards come off the deck one at a time, with time to look at each. Milliseconds per card. */
export const cardPace = (count) => Math.round(Math.max(520, 1300 * Math.min(1, (3 / count) ** 0.4)));
/** Tell every page how fast to show the cards, so all of them and the bots keep the same time. */
export function addPace(events, players) {
  for (const e of events) {
    if (e.type === 'deal') e.pace = Math.min(700, Math.max(320, players * 125));
    if (!GAINS.includes(e.type)) continue;
    e.pace = cardPace(e.count ?? e.cards.length);
    e.watch = Math.round(e.pace * 0.55); // the others see it go a bit faster
  }
}
export const EMOTES = ['😂', '😭', '😡', '😎', '👀', '🔥', '🤡', '👏'];

// Works in Node and in browsers.
const randomInt = (n) => Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * n);
const randomId = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
export const newCode = () => Array.from({ length: 4 }, () => pick(CODE_LETTERS)).join('');
const pick = (list) => list[randomInt(list.length)];

export function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === '\u200d' ? c : ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

export function cleanAvatar(value) {
  return /^[0-7]-[0-7]-[0-7]$/.test(value) ? value : [0, 0, 0].map(() => randomInt(8)).join('-');
}

export class Room {
  constructor({ code, isPublic = false, onEmpty, speed = 1 }) {
    this.code = code;
    this.isPublic = isPublic;
    this.onEmpty = onEmpty;
    this.speed = speed; // tests run bots faster
    this.members = new Map();
    this.hostId = null;
    this.mode = 'classic';
    this.rules = { ...DEFAULT_RULES };
    this.teamSize = 1;
    this.game = null;
    this.chat = [];
    this.timers = {};
    this.turnKey = null;
    this.deadline = 0;
    this.closed = false;
  }

  // ---------- people ----------

  get humansOnline() {
    return [...this.members.values()].filter((m) => !m.bot && m.connected);
  }

  get playing() {
    return !!this.game && !this.game.over;
  }

  /** Seats a browser. Call arrived() once it knows its token. */
  join(client, token, onlyIfAway = false) {
    const known = token && [...this.members.values()].find((m) => !m.bot && m.token === token);
    if (known && !(onlyIfAway && known.connected)) {
      if (known.client && known.client !== client) known.client.replaced();
      known.client = client;
      known.connected = true;
      known.name = client.name;
      known.avatar = client.avatar;
      return known;
    }
    if (this.members.size >= MAX_PLAYERS) throw new RuleError('That room is full.');
    const member = {
      id: randomId(6),
      token: randomId(16),
      name: this.uniqueName(client.name),
      avatar: client.avatar,
      bot: false,
      connected: true,
      wins: 0,
      client,
    };
    this.members.set(member.id, member);
    return member;
  }

  arrived(member) {
    clearTimeout(this.timers.empty);
    if (!member.greeted) {
      member.greeted = true;
      this.say(`${member.name} joined`);
    }
    if (!this.members.has(this.hostId)) this.hostId = member.id;
    if (!this.members.get(this.hostId).connected && this.humansOnline.length === 1) this.passHost();
    this.sync();
  }

  uniqueName(name) {
    const taken = new Set([...this.members.values()].map((m) => m.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    let n = 2;
    while (taken.has(`${name} ${n}`.toLowerCase())) n++;
    return `${name} ${n}`;
  }

  disconnected(member, client) {
    if (member.client !== client) return; // an older tab, already replaced
    member.client = null;
    member.connected = false;
    this.afterDeparture(member);
  }

  remove(member) {
    this.members.delete(member.id);
    this.say(`${member.name} left`);
    this.afterDeparture(member);
  }

  afterDeparture(member) {
    if (this.closed) return;
    if (member.id === this.hostId) {
      if (this.members.has(member.id)) {
        // Probably just a page refresh, so give the host a moment to come back.
        clearTimeout(this.timers.host);
        this.timers.host = setTimeout(() => this.passHost() && this.sync(), HOST_AWAY_MS * this.speed);
      } else this.passHost();
    }
    if (!this.humansOnline.length) {
      clearTimeout(this.timers.empty);
      const anyoneToWaitFor = [...this.members.values()].some((m) => !m.bot);
      if (!anyoneToWaitFor) return this.close();
      this.timers.empty = setTimeout(() => this.close(), EMPTY_ROOM_MS);
    }
    this.sync();
  }

  /** Hand the room to someone who is here, if the host is not. */
  passHost() {
    const next = this.humansOnline[0];
    if (!next || this.members.get(this.hostId)?.connected) return false;
    this.hostId = next.id;
    this.say(`${next.name} is now the host`);
    return true;
  }

  close() {
    this.closed = true;
    for (const t of Object.values(this.timers)) clearTimeout(t);
    this.onEmpty?.(this);
  }

  // ---------- lobby ----------

  requireHost(member) {
    if (member.id !== this.hostId) throw new RuleError('Only the host can do that.');
  }

  requireLobby() {
    if (this.playing) throw new RuleError('Finish this game first.');
  }

  addBot() {
    if (this.members.size >= MAX_PLAYERS) throw new RuleError('The room is full.');
    const used = new Set([...this.members.values()].map((m) => m.name));
    const free = BOT_NAMES.filter((n) => !used.has(n));
    const id = randomId(6);
    this.members.set(id, {
      id,
      name: free.length ? pick(free) : this.uniqueName('Bot'),
      avatar: cleanAvatar(),
      bot: true,
      connected: true,
      wins: 0,
      client: null,
    });
  }

  /** Everyone keeps the team they chose while it has room. The others get a place in the emptiest team. */
  arrangeTeams() {
    if (this.teamSize < 2 || this.playing) return;
    const here = [...this.members.values()].filter((m) => m.connected).sort((a, b) => a.bot - b.bot);
    const sizes = Array(Math.max(2, Math.ceil(here.length / this.teamSize))).fill(0);
    const lost = here.filter((m) => !(sizes[m.team] < this.teamSize && ++sizes[m.team]));
    for (const m of lost) {
      m.team = sizes.indexOf(Math.min(...sizes));
      sizes[m.team]++;
    }
  }

  /** Move to a team with a free place, or swap places with somebody. */
  changeTeam(member, { team, swap }) {
    this.requireLobby();
    if (this.teamSize < 2) throw new RuleError('Switch teams on first.');
    this.arrangeTeams();
    const here = [...this.members.values()].filter((m) => m.connected);
    const other = here.find((m) => m.id === swap);
    if (other) {
      if (other.team === member.team) return;
      [member.team, other.team] = [other.team, member.team];
      this.say(`${member.name} and ${other.name} swapped teams`);
      return;
    }
    if (!Number.isInteger(team) || team < 0 || team >= Math.max(2, Math.ceil(here.length / this.teamSize)) || team === member.team) return;
    if (here.filter((m) => m.team === team).length >= this.teamSize) throw new RuleError('That team is full. Swap places with someone.');
    member.team = team;
  }

  start() {
    this.requireLobby();
    this.arrangeTeams();
    let players = [...this.members.values()].filter((m) => m.connected);
    if (this.teamSize > 1) {
      // Seats go round the teams: A, B, A, B.
      const place = new Map(players.map((m) => [m, players.filter((o) => o.team === m.team).indexOf(m)]));
      players = players.sort((a, b) => place.get(a) - place.get(b) || a.team - b.team);
    }
    this.game = new Game({
      players: players.map(({ id, name, avatar }) => ({ id, name, avatar })),
      mode: this.mode,
      rules: this.rules,
      teamSize: this.teamSize,
      rng: () => randomInt(2 ** 32) / 2 ** 32,
    });
    this.turnKey = null;
  }

  say(text, from = null) {
    const line = { from: from?.name ?? null, id: from?.id ?? null, text };
    this.chat.push(line);
    if (this.chat.length > 60) this.chat.shift();
    this.toAll({ t: 'chat', line });
  }

  // ---------- messages from a browser ----------

  handle(member, msg) {
    const game = this.game;
    const seat = game ? game.players.findIndex((p) => p.id === member.id) : -1;
    const seated = () => {
      if (!game || seat < 0) throw new RuleError('You are watching this game. You can play in the next one.');
    };
    switch (msg.t) {
      case 'rules':
        this.requireHost(member);
        this.requireLobby();
        for (const key of Object.keys(DEFAULT_RULES)) {
          if (typeof msg.rules?.[key] === 'boolean') this.rules[key] = msg.rules[key];
        }
        if (MODES.includes(msg.mode)) this.mode = msg.mode;
        if (typeof msg.isPublic === 'boolean') this.isPublic = msg.isPublic;
        if ([1, 2, 3].includes(msg.teamSize)) this.teamSize = msg.teamSize;
        break;
      case 'team':
        this.changeTeam(member, msg);
        break;
      case 'addBot':
        this.requireHost(member);
        this.requireLobby();
        this.addBot();
        break;
      case 'kick': {
        this.requireHost(member);
        const other = this.members.get(msg.id);
        if (!other || other === member) return;
        other.client?.kicked();
        this.members.delete(other.id);
        if (!other.bot) this.say(`${other.name} was removed`);
        break;
      }
      case 'start':
        this.requireHost(member);
        this.start();
        break;
      case 'lobby':
        this.requireHost(member);
        this.game = null;
        break;
      case 'chat': {
        const text = cleanText(msg.text, 200);
        if (text) this.say(text, member);
        return;
      }
      case 'emote':
        if (EMOTES.includes(msg.emote)) this.toAll({ t: 'emote', id: member.id, emote: msg.emote });
        return;
      case 'play':
        seated();
        game.play(seat, msg.cardId, { color: msg.color, target: msg.target });
        break;
      case 'draw':
        seated();
        game.draw(seat);
        break;
      case 'color':
        seated();
        game.spin(seat, msg.color);
        break;
      case 'pass':
        seated();
        game.pass(seat);
        break;
      case 'uno':
        seated();
        game.callUno(seat);
        break;
      case 'catch':
        seated();
        game.catchUno(seat, msg.target);
        break;
      default:
        return;
    }
    this.sync();
  }

  // ---------- running the game ----------

  /** Send everyone the new state, then set up whatever should happen next. */
  sync() {
    if (this.closed) return;
    this.arrangeTeams();
    const events = this.game ? this.game.takeEvents() : [];
    if (events.length) addPace(events, this.game.players.length);
    const win = events.find((e) => e.type === 'win');
    if (win) {
      const team = this.game.players[win.seat].team;
      for (const p of this.game.players) {
        const m = this.members.get(p.id);
        if (p.team === team && m) m.wins++;
      }
    }
    this.schedule(events);
    this.broadcast(events);
  }

  /** How long the pages need to show what just happened. */
  showTime(events) {
    let ms = 0;
    for (const e of events) {
      if (GAINS.includes(e.type)) ms += (e.count ?? e.cards.length) * (this.isAuto(e.seat) ? e.watch : e.pace) + (e.type === 'draw' ? 0 : 1200);
      else if (e.type === 'deal') ms += 1300 + this.game.players[0].hand.length * e.pace;
      else if (e.type === 'play' && e.card.color === null && e.card.value !== 'roulette') ms += 1300; // the color wheel
      else if (['swap', 'rotate', 'out', 'flip'].includes(e.type)) ms += 1500;
    }
    return ms;
  }

  isAuto(seat) {
    const m = this.members.get(this.game.players[seat].id);
    return !m || m.bot || !m.connected;
  }

  schedule(events) {
    const { timers } = this;
    if (!this.playing) {
      for (const t of ['turn', 'grace', 'jump', 'botUno', 'botCatch']) clearTimeout(timers[t]);
      this.turnKey = null;
      return;
    }
    const game = this.game;
    const auto = this.isAuto(game.turn);
    const key = `${game.turnNo}:${game.drawn}:${auto}`;

    if (key !== this.turnKey) {
      this.turnKey = key;
      clearTimeout(timers.turn);
      // Give people time to see what just happened before a bot answers.
      const busy = this.showTime(events);
      // Someone who lost their connection gets a moment to come back before a bot plays for them.
      const away = this.members.get(game.players[game.turn].id)?.bot === false;
      const botWait = away ? 6000 : 1700 + randomInt(900) + busy;
      const wait = auto ? botWait * this.speed : TURN_MS + busy;
      this.deadline = Date.now() + wait;
      timers.turn = setTimeout(() => this.autoTurn(), wait);
    }

    const played = events.filter((e) => e.type === 'play').at(-1);
    if (!played) return;

    // Bots may jump in with an identical card.
    clearTimeout(timers.jump);
    const jumper = game.players.findIndex((p, i) => i !== game.turn && this.isAuto(i) && p.hand.some((c) => game.canPlay(i, c)));
    if (jumper >= 0 && randomInt(100) < 60) {
      const jump = () => {
        if (game.turn !== jumper) this.applyMove(jumper, chooseMove(game, jumper));
      };
      timers.jump = setTimeout(() => this.attempt(jump, game), (900 + randomInt(600) + this.showTime(events)) * this.speed);
    }

    const p = game.players[played.seat];
    if (p.hand.length !== 1 || p.uno) return;
    if (this.isAuto(played.seat) && randomInt(100) < 85) {
      clearTimeout(timers.botUno);
      timers.botUno = setTimeout(() => this.attempt(() => game.callUno(played.seat), game), (300 + randomInt(900)) * this.speed);
    }
    clearTimeout(timers.grace);
    timers.grace = setTimeout(() => this.broadcast([]), CATCH_GRACE_MS + 30);
    const catcher = game.players.findIndex((q, i) => i !== played.seat && !q.out && this.isAuto(i));
    if (catcher >= 0 && randomInt(100) < 55) {
      clearTimeout(timers.botCatch);
      timers.botCatch = setTimeout(
        () => this.attempt(() => game.catchUno(catcher, played.seat), game),
        CATCH_GRACE_MS + 900 + randomInt(1800),
      );
    }
  }

  // Bot reactions race with real players, so a move that is no longer allowed is simply dropped.
  attempt(action, game) {
    if (this.closed || this.game !== game || game.over) return;
    try {
      action();
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
      return;
    }
    this.sync();
  }

  applyMove(seat, move) {
    if (move.type === 'play') this.game.play(seat, move.cardId, move);
    else if (move.type === 'pass') this.game.pass(seat);
    else if (move.type === 'color') this.game.spin(seat, move.color);
    else this.game.draw(seat);
  }

  /** The current player is a bot, has disconnected, or ran out of time. */
  autoTurn() {
    if (this.closed || !this.playing) return;
    const { game } = this;
    const seat = game.turn;
    if (this.isAuto(seat) || game.roulette) {
      this.applyMove(seat, chooseMove(game, seat));
    } else if (game.drawn === null) {
      game.draw(seat);
      if (game.canPass(seat)) game.pass(seat);
      else if (!game.over && game.turn === seat && game.drawn !== null) this.applyMove(seat, chooseMove(game, seat));
    } else {
      this.applyMove(seat, game.canPass(seat) ? { type: 'pass' } : chooseMove(game, seat));
    }
    this.sync();
  }

  // ---------- output ----------

  toAll(msg) {
    for (const m of this.members.values()) m.client?.send(msg);
  }

  broadcast(events) {
    const members = [...this.members.values()].map((m) => ({
      id: m.id,
      name: m.name,
      avatar: m.avatar,
      bot: m.bot,
      connected: m.connected,
      wins: m.wins,
      host: m.id === this.hostId,
      team: this.teamSize > 1 && m.connected ? m.team ?? null : null,
    }));
    const base = {
      t: 'room',
      code: this.code,
      isPublic: this.isPublic,
      mode: this.mode,
      rules: this.rules,
      teamSize: this.teamSize,
      max: MAX_PLAYERS,
      members,
      events,
      msLeft: this.playing ? Math.max(0, this.deadline - Date.now()) : 0,
      turnMs: TURN_MS,
    };
    for (const m of this.members.values()) {
      if (!m.client) continue;
      const seat = this.game ? this.game.players.findIndex((p) => p.id === m.id) : -1;
      m.client.send({ ...base, you: m.id, game: this.game ? this.game.view(seat) : null });
    }
  }
}

export class Rooms {
  constructor({ limit = 500, speed = 1, nextCode = newCode } = {}) {
    this.map = new Map();
    this.limit = limit;
    this.nextCode = nextCode;
    this.speed = speed;
  }

  create({ isPublic }) {
    if (this.map.size >= this.limit) throw new RuleError('The server is full right now. Try again in a bit.');
    let code;
    do code = this.nextCode();
    while (this.map.has(code));
    const room = new Room({ code, isPublic, speed: this.speed, onEmpty: () => this.map.delete(code) });
    this.map.set(code, room);
    return room;
  }

  get(code) {
    const room = this.map.get(String(code ?? '').trim().toUpperCase());
    if (!room) throw new RuleError('No room has that code. Check it with your friend.');
    return room;
  }

  publicList() {
    return [...this.map.values()]
      .filter((r) => r.isPublic && r.humansOnline.length)
      .slice(0, 50)
      .map((r) => ({
        code: r.code,
        host: r.members.get(r.hostId)?.name ?? '?',
        players: r.members.size,
        max: MAX_PLAYERS,
        mode: r.mode,
        playing: r.playing,
      }));
  }
}
