import { cardSvg, backSvg, symbolSvg, cardLabel, avatarSvg, randomAvatar, iconSvg, ringSvg, setLook, HEX, DARK, wheelColors, PACE, WHEEL_TIME, drawGap } from './art.js';
import { stage, SLAM_TIME } from './staging.js';
import { sound, getVolume, setVolume } from './sound.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Calm play: cards still fly and turn over, because that shows what happens, but the table and the camera stay still.
// Follows the device's own setting until the player picks one here.
const wantsCalm = matchMedia('(prefers-reduced-motion: reduce)');
const calm = {
  get matches() {
    const choice = localStorage.getItem('wonky:motion');
    return choice ? choice === 'off' : wantsCalm.matches;
  },
};
const showMotion = () => {
  document.body.classList.toggle('calm', calm.matches);
  $('#motion').checked = !calm.matches;
  // Many people don't know that their device has animations turned off, so tell them once.
  $('#motion-tip').hidden = !!localStorage.getItem('wonky:motion') || !wantsCalm.matches;
};
showMotion();
wantsCalm.addEventListener('change', showMotion);
const EMOTES = ['😂', '😭', '😡', '😎', '👀', '🔥', '🤡', '👏'];
const MODES = {
  classic: ['Classic', 'The game everyone knows, with the house rules you like.'],
  nomercy: ['No Mercy', 'Brutal cards up to +10. Stack them. Hold 25 cards and you\'re out.'],
  flip: ['Flip', 'Two-sided cards. A Flip card turns everything over to the dark side.'],
};
const RULES = {
  stacking: ['Stacking', 'Answer a +2 with a +2, or a +4 with a +4, to pass the total on.'],
  jumpIn: ['Jump in', 'Play an identical card at any time, even when it isn\'t your turn.'],
  sevenZero: ['7-0', 'A 7 swaps your hand with someone. A 0 passes every hand along.'],
  drawToPlay: ['Draw to play', 'Keep drawing until you get a card you can play.'],
  forcePlay: ['Force play', 'If you draw a card you can play, you have to play it.'],
};

const me = {
  name: localStorage.getItem('wonky:name') ?? '',
  avatar: localStorage.getItem('wonky:avatar') ?? randomAvatar(),
};
let state = null; // the room message on screen
let latest = null; // the newest one, which may still be waiting for its turn
let chat = [];
let unread = 0;
let session = JSON.parse(sessionStorage.getItem('wonky:seat') ?? 'null'); // { code, token }
let info = {};

// ---------- 3D table ----------

let table = null; // stays null when 3D is off or not supported, and the flat table is used
let loading3d = false;
let handSlots = [];
let showSpot = { x: 0, y: 0, w: 0 }; // where a card you drew is shown

// Fetch the 3D files right away, so they are ready by the time a game starts, even on a slow connection.
if (localStorage.getItem('wonky:3d') !== 'off') {
  for (const href of ['./table3d.js', './three.min.js']) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href }));
}

async function start3d() {
  if (table || loading3d || localStorage.getItem('wonky:3d') === 'off') return;
  loading3d = true;
  try {
    const { createTable } = await import('./table3d.js');
    table = createTable({
      canvas: $('#stage'),
      moved: () => refit(),
      calm: () => calm.matches,
      find: { pile: () => $('#pile'), deck: () => $('#deck'), seat: (i) => $(`.seat[data-seat="${i}"]`), fan: (i) => $(`.seat[data-seat="${i}"] .fan`), show: () => showSpot },
    });
    document.body.classList.add('three');
    if (state?.game) {
      state.events = [];
      renderGame();
    }
  } catch (err) {
    console.warn('3D is not available, using the flat table.', err);
  }
  loading3d = false;
}

const sync3d = (events) => table?.update(state.game, events, handSlots);

// ---------- connection ----------

// On GitHub Pages there is no server: the room runs in the host's browser (see pages/peer.js).
const serverless = document.body.dataset.host === 'browser';
let PeerLink;
let ws;
let retry = 0;
let queue = [];
const hello = () => ({ t: 'hello', name: me.name || 'Player', avatar: me.avatar });

function connect() {
  ws = serverless ? new PeerLink() : new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    retry = 0;
    if (!serverless) $('#offline').hidden = true; // without a server, opening doesn't mean we reached the host
    ws.send(JSON.stringify(hello()));
    if (session) ws.send(JSON.stringify({ t: 'join', ...session }));
    for (const m of queue.splice(0)) ws.send(JSON.stringify(m));
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    receive[m.t]?.(m);
  };
  ws.onclose = () => {
    if (state) $('#offline').hidden = false;
    setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
  };
}

function send(msg) {
  if (serverless && ['create', 'join'].includes(msg.t) && !msg.solo) toast('Connecting...');
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  else if (['create', 'join', 'list'].includes(msg.t)) queue.push(msg);
}

// ---------- showing what happened, step by step ----------

const script = []; // steps still to be shown, see staging.js
let curtain = 0; // timer until the next one

function show(m) {
  const before = state;
  const from = m.events.length ? seatPoints(before) : null;
  state = { ...m, msLeft: Math.max(0, m.msLeft - (performance.now() - m.at)) };
  render(before);
  if (from) playEvents(m, from);
}

function perform() {
  curtain = 0;
  while (script.length) {
    const { message, wait } = script.shift();
    show(message);
    if (!wait) continue;
    // Someone may play faster than the cards can be shown. Then hurry up a little.
    const behind = script.filter((s) => s.first).length;
    curtain = setTimeout(perform, behind > 1 ? wait * 0.4 : wait);
    return;
  }
}

/** Jump to the end of the show, for example when the page was in the background. */
function finishShow() {
  clearTimeout(curtain);
  curtain = 0;
  const end = script.at(-1)?.message;
  if (script.some((s) => s.message.events.some((e) => e.type === 'deal'))) table?.forget();
  script.length = 0;
  if (end) show({ ...end, events: [] });
}
document.addEventListener('visibilitychange', () => document.hidden && finishShow());

function dropShow() {
  clearTimeout(curtain);
  curtain = 0;
  script.length = 0;
  latest = null;
}

const receive = {
  joined(m) {
    $('#offline').hidden = true;
    if (serverless && $('#toast').matches(':popover-open')) $('#toast').hidePopover();
    session = { code: m.code, token: m.token };
    sessionStorage.setItem('wonky:seat', JSON.stringify(session));
    localStorage.setItem('wonky:last', JSON.stringify(session));
    history.replaceState(null, '', `?room=${m.code}`);
    chat = m.chat;
    unread = 0;
    renderChat();
    $$('dialog[open]').forEach((d) => d.close());
  },
  room(m) {
    m.at = performance.now();
    if (m.events.some((e) => e.type === 'deal')) finishShow();
    const steps = document.hidden ? [{ message: m, wait: 0 }] : stage(m, latest?.game);
    steps[0].first = true;
    latest = m;
    script.push(...steps);
    table?.prepare(steps.flatMap((s) => s.message.events.filter((e) => e.type === 'card').map((e) => e.card ?? s.message.game.hand.at(-1))).filter(Boolean), [null, state?.game?.deckBack ?? null]);
    if (!curtain) perform();
  },
  chat({ line }) {
    chat.push(line);
    if (line.id && line.id !== state?.you && !$('#game').hidden && $('#drawer').hidden) {
      unread++;
      sound('pop');
      const i = state.game?.players.findIndex((p) => p.id === line.id) ?? -1;
      if (i >= 0) shout(seatEl(i), line.text.length > 26 ? `${line.text.slice(0, 25)}…` : line.text, { size: 1.15, hold: 2600 });
    }
    renderChat();
  },
  emote({ id, emote }) {
    const i = state?.game?.players.findIndex((p) => p.id === id) ?? -1;
    if (i < 0) return;
    sound('pop');
    floatEmote(seatEl(i), emote);
  },
  list: ({ rooms }) => renderPublic(rooms),
  error(m) {
    if (m.about === 'join' && state) return goHome('That room has closed.'); // the server restarted
    if (m.about === 'join') showMenu();
    if (m.about === 'play') table?.takeBack();
    toast(m.message);
  },
  left: () => goHome(),
  closed: () => goHome('The host closed the room.'),
  kicked: () => goHome('The host removed you from the room.'),
  replaced: () => goHome('This room is now open in another tab.'),
};

function forget() {
  session = null;
  sessionStorage.removeItem('wonky:seat');
  history.replaceState(null, '', location.pathname);
}

/** Drop any invite or old seat and offer the normal menu. */
function showMenu() {
  forget();
  $('#invited').hidden = true;
  $('#menu').hidden = false;
}

function goHome(message) {
  $('#offline').hidden = true;
  showMenu();
  dropShow();
  state = null;
  chat = [];
  $$('dialog[open]').forEach((d) => d.close());
  render();
  if (message) toast(message);
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  if (el.matches(':popover-open')) el.hidePopover();
  el.showPopover(); // popovers sit above open dialogs
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.hidePopover(), 3800);
}

// ---------- screens ----------

function render(before) {
  const screen = !state ? 'home' : state.game ? 'game' : 'lobby';
  for (const s of ['home', 'lobby', 'game']) $(`#${s}`).hidden = s !== screen;
  const live = screen === 'game' && state.game.winner === null;
  document.body.dataset.color = screen === 'game' ? state.game.color : 'red';
  dressTable(screen === 'home' ? 'classic' : state.game?.mode ?? state.mode);
  $('#end-game').hidden = !(live && isHost());
  if (screen === 'lobby') renderLobby();
  if (screen !== 'home') start3d();
  if (screen === 'game') renderGame(before);
  else {
    table?.forget();
    $('#drawer').hidden = true;
    document.title = state ? `Room ${state.code} | Uno Bob` : 'Uno Bob';
    for (const el of $$('.card', $('#hand'))) el.remove();
  }
}

/** Swap the deck art and the background when the game mode changes. */
function dressTable(mode) {
  if (document.body.dataset.mode === mode) return;
  document.body.dataset.mode = mode;
  setLook(mode);
  $('#deck').innerHTML = backSvg();
  for (const el of $$('.card', $('#hand'))) el.remove();
}

const isHost = () => state.members.find((m) => m.id === state.you)?.host;

const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const inviteBase = () => info.publicUrl ?? (isLocal ? info.lanUrl : null) ?? (location.origin + location.pathname).replace(/\/(index\.html)?$/, '');
const inviteLink = () => `${inviteBase()}/?room=${state.code}`;

function renderLobby() {
  const host = isHost();
  const { members, rules, teamSize } = state;
  const boss = members.find((m) => m.host);
  $('#lobby-title').textContent = `${boss?.name ?? 'Your'}'s room`;
  $('#code').textContent = state.code;
  $('#count').textContent = `${members.length} of ${state.max}`;
  const wifiOnly = !serverless && /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|localhost|127\.)/.test(inviteBase());
  $('#invite-hint').textContent = wifiOnly
    ? 'This link works on your Wi-Fi only. To play with friends in other places, start the game with "Play Online" instead.'
    : `Send the link to your friends. It opens this room straight away.${serverless && host ? ' Keep this page open: the game runs in your browser.' : ''}`;

  const present = members.filter((m) => m.connected).length;
  const teams = present / teamSize;
  const inTeams = teamSize > 1;
  const myTeam = members.find((m) => m.id === state.you)?.team;
  const person = (m) => {
        const note = [m.id === state.you && 'You', m.host && 'Host', m.bot && 'Bot', !m.connected && 'Away', m.wins && `${m.wins} ${m.wins === 1 ? 'win' : 'wins'}`].filter(Boolean).join(', ');
        const kick = host && m.id !== state.you ? `<button class="kick" data-kick="${m.id}" aria-label="Remove ${esc(m.name)}">&times;</button>` : '';
        const swap = inTeams && m.team !== null && m.team !== myTeam ? `<button class="swap" data-swap="${m.id}" aria-label="Swap places with ${esc(m.name)}">Swap places</button>` : '';
        return `<li class="${m.connected ? '' : 'away'}"><div class="face">${avatarSvg(m.avatar)}</div>${esc(m.name)}<small>${note}</small>${swap}${kick}</li>`;
  };
  const teamBox = (_, t) => {
    const inside = members.filter((m) => m.team === t);
    const free = Array.from({ length: Math.max(0, teamSize - inside.length) }, () =>
      t === myTeam ? '<li class="free"><i></i><small>Free place</small></li>' : `<li class="free"><button data-join-team="${t}">Join</button><small>Free place</small></li>`);
    return `<li class="team-box ${t === myTeam ? 'mine' : ''}"><h3>Team ${'ABCDEF'[t]}${t === myTeam ? '<small>Your team</small>' : ''}</h3><ul>${inside.map(person).join('')}${free.join('')}</ul></li>`;
  };
  $('#people').className = inTeams ? 'in-teams' : '';
  $('#people').innerHTML =
    (inTeams ? Array.from({ length: Math.max(2, Math.ceil(teams)) }, teamBox).join('') + members.filter((m) => m.team === null).map(person).join('') : members.map(person).join('')) +
    (host && members.length < state.max ? '<li><button class="add-bot" id="add-bot" aria-label="Add a bot">+</button><small>Add a bot</small></li>' : '');

  const off = host ? '' : 'disabled';
  const focused = document.activeElement?.dataset?.key;
  const brutal = state.mode === 'nomercy';
  $('#modes').innerHTML = Object.entries(MODES)
    .map(([key, [name, text]]) => `<button data-key="mode-${key}" data-mode="${key}" aria-pressed="${state.mode === key}" ${off}><span class="mini">${backSvg(key)}</span><b>${name}</b><small>${text}</small></button>`)
    .join('');
  $('#rules').innerHTML =
    `<div class="teams" role="group" aria-label="Teams">${['Solo', 'Teams of 2', 'Teams of 3'].map((t, i) => `<button data-key="t${i}" data-team="${i + 1}" aria-pressed="${teamSize === i + 1}" ${off}>${t}</button>`).join('')}</div>` +
    Object.entries(RULES)
      .filter(([key]) => (brutal ? key === 'jumpIn' : state.mode !== 'flip' || key !== 'sevenZero'))
      .map(([key, [name, text]]) => `<label class="rule"><b>${name}</b><small>${text}</small><input type="checkbox" role="switch" data-key="${key}" data-rule="${key}" ${rules[key] ? 'checked' : ''} ${off}></label>`)
      .join('') +
    (brutal ? '<div class="rule fixed"><b>Always on</b><small>Stacking any draw card of equal or higher value, 7-0, draw to play and force play.</small></div>' : '') +
    `<label class="rule needs-server"><b>Public room</b><small>Anyone can find and join it, not only people with the code.</small><input type="checkbox" role="switch" data-key="public" id="is-public" ${state.isPublic ? 'checked' : ''} ${off}></label>`;
  if (focused) $(`#lobby [data-key="${focused}"]`)?.focus();

  const problem =
    present < 2 ? 'Invite a friend or add a bot to start.'
    : teamSize > 1 && (!Number.isInteger(teams) || teams < 2) ? `Teams of ${teamSize} need ${teamSize * 2}, ${teamSize * 3} or ${teamSize * 4} players. You have ${present}.`
    : '';
  $('#start').hidden = !host;
  $('#start').disabled = !!problem;
  $('#start-hint').textContent = problem || (host ? '' : `Waiting for ${boss?.name ?? 'the host'} to start.`);
}

function renderPublic(rooms) {
  $('#public-list').innerHTML = rooms.length
    ? rooms.map((r) => `<li><button data-room="${r.code}"><span>${esc(r.host)}'s room${r.playing ? ' (playing)' : ''}<small>${MODES[r.mode][0]}</small></span><span>${r.players} of ${r.max}</span></button></li>`).join('')
    : '<li>No public rooms are open right now. Create one and others can find it here.</li>';
}

function renderChat() {
  for (const log of $$('.chat-log')) {
    log.innerHTML = chat.map((l) => (l.from ? `<p><b>${esc(l.from)}</b> ${esc(l.text)}</p>` : `<p class="note">${esc(l.text)}</p>`)).join('');
    log.scrollTop = log.scrollHeight;
  }
  $('#chat-toggle .badge')?.remove();
  if (unread) $('#chat-toggle').insertAdjacentHTML('beforeend', `<span class="badge">${unread}</span>`);
}

// ---------- the table ----------

const seatEl = (i) => (i === state.game.seat ? $('#me') : $(`.seat[data-seat="${i}"]`));
const teamName = (p) => (state.game.teamSize > 1 ? `<span class="team">Team ${'ABCDEF'[p.team]}</span>` : '');

/** In No Mercy the count turns red as someone gets close to the limit. */
function countBox(p) {
  const { limit } = state.game;
  const near = limit && p.count >= limit - 7;
  return `<div class="count ${near ? 'near' : ''}" aria-label="${p.count} cards${limit ? `, out at ${limit}` : ''}">${p.count}</div>`;
}

function timerBar(i) {
  const g = state.game;
  const m = state.members.find((x) => x.id === g.players[i].id);
  if (g.turn !== i || g.winner !== null || g.staged || !m || m.bot || !m.connected) return '';
  return `<span class="timer" style="--t:${state.turnMs}ms;animation-duration:${state.turnMs}ms;animation-delay:${state.msLeft - state.turnMs}ms"></span>`;
}

function renderGame(before) {
  const g = state.game;
  const { players, seat } = g;
  const n = players.length;
  const over = g.winner !== null;
  const myTurn = g.turn === seat && !over && !g.staged;
  const awayIds = new Set(players.map((p) => p.id));
  for (const m of state.members) if (m.connected) awayIds.delete(m.id);
  $('#game').classList.toggle('over', over);

  // Opponents sit around the table in turn order, starting on my left.
  const others = Array.from({ length: seat < 0 ? n : n - 1 }, (_, i) => (Math.max(seat, -1) + 1 + i) % n);
  const crowd = others.length > 6;
  $('#seats').className = crowd ? 'crowd' : others.length > 3 ? 'many' : '';
  $('#seats').innerHTML = others
    .map((i, k) => {
      const p = players[i];
      const angle = Math.PI * (others.length === 1 ? 0.5 : 1 - k / (others.length - 1));
      const x = 50 + 41 * Math.cos(angle);
      const y = crowd ? 56 - 43 * Math.sin(angle) : 46 - 30 * Math.sin(angle);
      // 3D: names go around the outside, the standing cards further in.
      const sin = Math.sin(angle);
      const px = 50 + 43 * Math.cos(angle);
      const fx = 50 + (crowd ? 31 : 35.5) * Math.cos(angle);
      const plateY = crowd ? 57 - 49 * sin : 31 - 22.5 * sin;
      const fanY = crowd ? 65 - 36 * sin : 59 - 31 * sin;
      const shown = Math.min(p.count, p.open ? 14 : 9);
      const fan = Array.from({ length: shown }, (_, c) => {
        const off = c - (shown - 1) / 2;
        return `<i style="--r:${off * 5}deg;--dy:${off * off * 0.9}px">${p.backs?.[c] ? cardSvg(p.backs[c]) : backSvg()}</i>`;
      }).join('');
      return `<div class="seat ${g.turn === i && !over ? 'turn' : ''} ${awayIds.has(p.id) ? 'away' : ''} ${p.out ? 'out' : ''} ${p.open ? 'mate' : ''}" data-seat="${i}" style="--x:${x}%;--y:${y}%;--px:${px}%;--py:${plateY}%;--fs:${(1 - 0.24 * sin).toFixed(2)};--fx:${(fx - px).toFixed(2)}vw;--fy:${(fanY - plateY).toFixed(2)}dvh">
        <div class="who"><div class="plate">${teamName(p)}${esc(p.name)}${timerBar(i)}</div>
        <div class="face">${avatarSvg(p.avatar)}${p.uno ? '<span class="tag">UNO</span>' : ''}${p.out ? '<span class="tag">OUT</span>' : ''}${p.catchable && seat >= 0 ? `<button class="catch" data-catch="${i}">Catch!</button>` : ''}</div>
        ${countBox(p)}${p.open && !p.out ? `<button class="peek" data-mates aria-expanded="${matesOpen}" aria-label="See ${esc(p.name)}'s cards">${iconSvg('eye')}</button>` : ''}</div><div class="fan">${fan}</div></div>`;
    })
    .join('');

  const mine = players[seat];
  $('#me').hidden = !mine;
  if (mine) {
    const open = !!$('#emotes');
    $('#me').className = `${myTurn ? 'turn' : ''} ${mine.out ? 'out' : ''}`;
    $('#me').innerHTML = `<div class="who"><div class="plate">${teamName(mine)}${esc(mine.name)}${timerBar(seat)}</div>
      <div class="face">${avatarSvg(mine.avatar)}${mine.uno ? '<span class="tag">UNO</span>' : ''}${mine.out ? '<span class="tag">OUT</span>' : ''}</div>
      <div class="side">${countBox(mine)}<button id="emote" aria-label="Send an emote" aria-expanded="${open}">😂</button></div></div>`;
    if (open) openEmotes();
  }

  // Centre
  $('#ring').style.setProperty('--dir', g.dir);
  const justPlayed = state.events.some((e) => e.type === 'play');
  $('#pile').innerHTML = g.pile
    .map((c, i) => {
      const top = i === g.pile.length - 1;
      const spin = ((c.id * 47) % 34) - 17;
      return `<i class="${top && justPlayed ? 'landing' : ''}" style="--r:${spin}deg;--dx:${(c.id * 13) % 9 - 4}px;--dy:${(c.id * 29) % 9 - 4}px">${cardSvg(c, top ? g.color : null)}</i>`;
    })
    .join('');
  const top = g.pile.at(-1);
  $('#pile').setAttribute('role', 'img');
  $('#pile').setAttribute('aria-label', top ? `Top card: ${cardLabel(top)}. Color is ${g.color}.` : 'No card yet');
  if (g.mode === 'flip') $('#deck').innerHTML = g.deckBack ? cardSvg(g.deckBack) : backSvg();
  const total = g.pending ? `+${g.pending}` : '';
  if ($('#pending').textContent !== total) {
    $('#pending').textContent = total;
    if (total) $('#pending').animate([{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.35)', opacity: 1, offset: 0.55 }, { transform: 'none' }], { duration: 420, delay: justPlayed ? 520 : 0, fill: 'backwards' });
  }
  const deck = $('#deck');
  deck.disabled = !g.canDraw;
  deck.classList.toggle('hot', g.canDraw && !g.playable.length);
  deck.setAttribute('aria-label', g.pending ? `Take ${g.pending} cards` : 'Draw a card');

  // Status line
  let status = '';
  if (over) status = '';
  else if (g.staged) status = g.staged;
  else if (!myTurn) status = `${players[g.turn].name}'s turn`;
  else if (g.roulette) status = 'Color Roulette! Pick a color';
  else if (g.pending && g.stackFrom) status = `Stack a +${g.stackFrom} or higher, or take ${g.pending} cards`;
  else if (g.pending) status = `Stack another, or take ${g.pending} cards`;
  else if (g.drawn !== null) status = g.canPass ? 'Play the card you drew, or keep it' : 'You have to play the card you drew';
  else status = g.playable.length ? 'Your turn' : 'No match. Draw a card';
  if ($('#status').textContent !== status) $('#status').textContent = status;
  if (myTurn && g.roulette) pickRoulette();
  $('#status').className = myTurn || (g.staged && g.turn === seat) ? 'mine' : '';
  document.title = `${myTurn ? 'Your turn!' : over ? 'Game over' : g.staged ?? `${players[g.turn].name}'s turn`} | Uno Bob`;
  const wasMine = before?.game && before.game.turn === before.game.seat && before.game.winner === null;
  if (myTurn && !wasMine) sound('turn');
  if (!myTurn) for (const d of ['color', 'target']) if (!jumping) $(`#${d}-dialog`).close();

  // A card you drew and can play waits between Play and Keep
  const choosing = g.drawn !== null && myTurn && !over;
  $('#game').classList.toggle('choosing', choosing);
  $('#drawn').hidden = !choosing;
  $('#pass').hidden = !g.canPass;
  $('#uno').hidden = !g.canUno;
  renderHand();
  renderMates();
  sync3d(state.events);
  renderResults();
}

/** All cards of your teammates, big enough to read on a phone. */
let matesOpen = false;
function renderMates() {
  const mates = state.game.players.filter((p) => p.open && !p.out);
  const box = $('#mates');
  box.hidden = !matesOpen || !mates.length;
  box.innerHTML = box.hidden ? '' : `<button class="shut" data-mates aria-label="Close">&times;</button>${mates
    .map((p) => `<h3>${esc(p.name)}'s cards</h3><div class="row" role="img" aria-label="${p.backs.map((c) => cardLabel(c)).join(', ')}">${sorted(p.backs).map((c) => `<i>${cardSvg(c)}</i>`).join('')}</div>`)
    .join('')}`;
}

const ORDER = { red: 0, blue: 1, green: 2, yellow: 3, pink: 0, purple: 1, teal: 2, orange: 3, null: 4 };
const sorted = (cards) => [...cards].sort((a, b) => ORDER[a.color] - ORDER[b.color] || a.value.localeCompare(b.value) || a.id - b.id);
function renderHand() {
  const g = state.game;
  const box = $('#hand');
  $('.watching', box)?.remove();
  const note = g.seat < 0 ? "You're watching. You'll be dealt in next game."
    : g.players[g.seat].out && g.winner === null ? `You hit ${g.limit} cards, so you're out. No mercy! You can still chat and watch.` : '';
  if (note) box.insertAdjacentHTML('beforeend', `<p class="watching">${note}</p>`);

  const cards = sorted(g.hand).sort((a, b) => (a.id === g.drawn) - (b.id === g.drawn));
  const held = cards.length && cards.at(-1).id === g.drawn ? 1 : 0; // shown in front of you, not in the fan
  const inFan = cards.length - held;
  const ids = new Set(cards.map((c) => c.id));
  for (const el of $$('.card', box)) if (!ids.has(Number(el.dataset.id))) el.remove();

  const cw = parseFloat(getComputedStyle($('#deck')).width);
  const width = box.clientWidth;
  const perRow = Math.max(1, Math.floor((width - cw) / Math.max(24, cw * 0.34)) + 1);
  const rows = Math.min(3, Math.ceil(inFan / perRow)) || 1;
  const inRow = Math.ceil(inFan / rows) || 1;
  const rise = cw * 0.62;
  $('#game').style.setProperty('--hand', `${cw * 1.5 + (rows - 1) * rise}px`);
  const frame = box.getBoundingClientRect();
  handSlots = [];
  const rest = frame.bottom - cw * 0.75;
  showSpot = { x: frame.left + width / 2, y: rest - cw * (innerWidth < innerHeight ? 2 : 1.75) - (rows - 1) * rise, w: cw * 1.15 };
  $('#game').style.setProperty('--show-y', `${showSpot.y}px`);

  cards.forEach((c, i) => {
    let el = $(`.card[data-id="${c.id}"]`, box);
    if (!el) {
      el = document.createElement('button');
      el.className = 'card';
      el.dataset.id = c.id;
    }
    const face = `${c.color} ${c.value} ${!!c.dark}`;
    if (el.dataset.face !== face) {
      el.dataset.face = face;
      el.innerHTML = cardSvg(c);
      el.setAttribute('aria-label', cardLabel(c));
    }
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null); // keeps Tab order left to right
    const can = g.playable.includes(c.id);
    el.classList.toggle('can', can);
    el.classList.toggle('fresh', c.id === g.drawn);
    el.setAttribute('aria-disabled', !can);
    el.style.zIndex = i + 1;
    if (i >= inFan) {
      el.style.setProperty('--tx', '0px');
      el.style.setProperty('--ty', `${showSpot.y - rest}px`);
      el.style.setProperty('--r', '6deg');
      handSlots.push({ id: c.id, card: c, order: 60, can, held: true, angle: 6, ...showSpot });
      return;
    }
    const row = Math.floor(i / inRow);
    const count = Math.min(inRow, inFan - row * inRow);
    const col = i - row * inRow;
    const step = count > 1 ? Math.min(cw * 0.88, (width - cw) / (count - 1)) : 0;
    const off = col - (count - 1) / 2;
    const bend = Math.min(2.2, 16 / count);
    el.style.setProperty('--tx', `${off * step}px`);
    el.style.setProperty('--ty', `${-(rows - 1 - row) * rise + off * off * bend * 0.55}px`);
    el.style.setProperty('--r', `${off * bend}deg`);
    handSlots.push({
      id: c.id, card: c, order: i, can, held: false, w: cw, angle: off * bend,
      x: frame.left + width / 2 + off * step,
      y: frame.bottom - cw * 0.75 - (rows - 1 - row) * rise + off * off * bend * 0.55,
    });
  });
}

function renderResults() {
  const g = state.game;
  const box = $('#results');
  if (g.winner === null) {
    box.hidden = true;
    return;
  }
  const winner = g.players[g.winner];
  const wonTeam = (p) => p.team === winner.team;
  const iWon = g.seat >= 0 && wonTeam(g.players[g.seat]);
  const title = g.teamSize > 1 ? `Team ${'ABCDEF'[winner.team]} wins!` : iWon ? 'You win!' : `${esc(winner.name)} wins!`;
  const list = [...g.players].sort((a, b) => wonTeam(b) - wonTeam(a) || a.out - b.out || a.count - b.count);
  const host = isHost();
  box.innerHTML = `<h2>${title}</h2><ol>${list
    .map((p) => {
      const wins = state.members.find((m) => m.id === p.id)?.wins ?? 0;
      return `<li><div class="face">${avatarSvg(p.avatar)}</div><div>${teamName(p)}${esc(p.name)}<small>${wins} ${wins === 1 ? 'win' : 'wins'}</small></div><b>${p.out ? 'Knocked out' : p.count ? `${p.count} left` : 'No cards left!'}</b></li>`;
    })
    .join('')}</ol><div class="row">${
    host ? '<button class="btn go big" id="again">Play again</button><button class="btn quiet" id="to-lobby">Back to lobby</button>' : `<p>Waiting for ${esc(state.members.find((m) => m.host)?.name ?? 'the host')} to start the next game.</p>`
  }</div>`;
  box.hidden = false;
}

// ---------- animation ----------

const middle = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** Where cards are before the screen updates, so they can fly from there. */
function seatPoints(before) {
  if (!before?.game || $('#game').hidden) return { cards: new Map() };
  return { cards: new Map($$('.card', $('#hand')).map((el) => [Number(el.dataset.id), middle(el)])) };
}

function fly(a, b, svg, { delay = 0, flip = false, time = 270 } = {}) {
  delay *= PACE;
  time *= PACE;
  if (table || document.hidden) return;
  const el = document.createElement('div');
  el.className = 'flying';
  el.innerHTML = svg;
  $('#fx').append(el);
  const { width, height } = el.getBoundingClientRect();
  const at = (p, extra) => `translate(${p.x - width / 2}px, ${p.y - height / 2}px) ${extra}`;
  el.animate(
    [{ transform: at(a, `scale(.75) rotate(${flip ? -40 : 0}deg)`), opacity: 1 }, { transform: at(b, 'scale(1) rotate(6deg)'), opacity: 1 }],
    { duration: time, delay, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'backwards' },
  ).finished.finally(() => el.remove());
  if (delay) el.animate([{ visibility: 'hidden' }, { visibility: 'hidden' }], { duration: delay });
}

function shout(target, text, { delay = 0, color = '#fff', size = 2.1, hold = 1000 } = {}) {
  delay *= PACE;
  hold *= PACE;
  if (!target) return;
  const p = target.x === undefined ? middle(target) : target;
  const el = document.createElement('div');
  el.className = 'shout';
  el.textContent = text;
  el.style.cssText = `left:${p.x}px;top:${p.y}px;color:${color};font-size:${size}rem`;
  $('#fx').append(el);
  const half = el.offsetWidth / 2 + 10;
  el.style.left = `${Math.max(half, Math.min(innerWidth - half, p.x))}px`;
  el.animate(
    [
      { opacity: 0, transform: 'scale(.3) rotate(-14deg)' },
      { opacity: 1, transform: 'scale(1.2) rotate(-5deg)', offset: 0.14 },
      { opacity: 1, transform: 'scale(1) rotate(-5deg)', offset: 0.25 },
      { opacity: 1, transform: 'translateY(-14px) rotate(-5deg)', offset: 0.8 },
      { opacity: 0, transform: 'translateY(-34px) rotate(-5deg)' },
    ],
    { duration: hold + 300, delay, fill: 'both' },
  ).finished.finally(() => el.remove());
}

// The color wheel: four thick slices, tilted like the table. Order: top, right, bottom, left.
const wheelHtml = (tag, dark) => `<div class="disc">${wheelColors(dark)
  .map((c) => `<${tag} class="slice" data-pick="${c}" ${tag === 'button' ? `aria-label="${c[0].toUpperCase()}${c.slice(1)}"` : ''}>${Array.from({ length: 15 }, (_, z) => `<i style="--z:${z * 2}px"></i>`).join('')}<b></b></${tag}>`).join('')}</div>`;

/** Put a wheel over the pile, but never outside the screen. */
function placeWheel(el) {
  if (el.id === 'color-dialog') $('#wheel').innerHTML = wheelHtml('button', state.game.dark);
  const p = middle($('#pile'));
  el.style.left = `${p.x}px`;
  el.style.top = `${Math.max(110, p.y - 46)}px`;
}

/** Show everyone which color was picked: the slice flies out and the others vanish. */
function showWheel(color, { delay = 0, spin = false } = {}) {
  if (document.hidden) return;
  const el = document.createElement('div');
  el.className = 'wheel';
  el.innerHTML = wheelHtml('span', DARK.includes(color));
  $('#fx').append(el);
  placeWheel(el);
  delay *= PACE;
  const open = spin ? WHEEL_TIME * PACE * 0.45 : 0;
  const choose = delay + (spin ? WHEEL_TIME * PACE * 0.78 : 0);
  const rest = 'rotateX(46deg) rotateZ(45deg)';
  if (spin) {
    $('.disc', el).animate(
      [{ transform: `rotateX(46deg) rotateZ(${calm.matches ? 45 : -315}deg) scale(0)` }, { transform: `${rest} scale(1)` }],
      { duration: open, delay, easing: 'cubic-bezier(.2, .8, .3, 1.1)', fill: 'backwards' },
    );
    setTimeout(() => sound('reverse'), delay);
  }
  let last;
  for (const slice of $$('.slice', el)) {
    const x = Number(getComputedStyle(slice).getPropertyValue('--ox'));
    const y = Number(getComputedStyle(slice).getPropertyValue('--oy'));
    if (slice.dataset.pick === color) {
      last = slice.animate(
        [{ transform: 'none', opacity: 1 }, { transform: `translate3d(${x * 22}%, ${y * 22}%, 40px) scale(1.12)`, opacity: 1, offset: 0.4 }, { transform: `translate3d(${x * 75}%, ${y * 75}%, 90px) scale(1.2)`, opacity: 0 }],
        { duration: 650, delay: choose, easing: 'ease-in', fill: 'both' },
      );
    } else slice.animate([{ transform: 'none' }, { transform: `translate(${-x * 30}%, ${-y * 30}%) scale(0)` }], { duration: 320, delay: choose, easing: 'ease-in', fill: 'both' });
  }
  last.finished.finally(() => el.remove());
}

/** The middle of someone's cards. */
function handPoint(i) {
  if (i === state.game.seat) {
    const fan = handSlots.filter((s) => !s.held);
    return { x: fan.length ? fan.reduce((sum, s) => sum + s.x, 0) / fan.length : innerWidth / 2, y: handSlots[0]?.y ?? innerHeight - 90 };
  }
  const fan = $('.fan', seatEl(i));
  return fan?.offsetHeight ? middle(fan) : middle(seatEl(i));
}

/** A big "+4" or a skip sign appears over the table and lands on the hand it is meant for. */
function slam(i, content, { delay = 0 } = {}) {
  if (document.hidden) return;
  const p = handPoint(i);
  const c = middle($('#pile'));
  const el = document.createElement('div');
  el.className = 'slam';
  el.innerHTML = content;
  el.style.cssText = `left:${p.x}px;top:${p.y}px;--small:${i === state.game.seat ? 1 : 0.68}`;
  $('#fx').append(el);
  const away = `translate(${c.x - p.x}px, ${c.y - p.y - 30}px)`;
  el.animate(
    [
      { opacity: 0, transform: `${away} scale(3.4)` },
      { opacity: 0.75, transform: `${away} scale(2.3)`, offset: 0.14, easing: 'cubic-bezier(.6, 0, .9, .5)' },
      { opacity: 1, transform: 'scale(.86)', offset: 0.3 },
      { opacity: 1, transform: 'scale(1.08)', offset: 0.38 },
      { opacity: 1, transform: 'scale(1)', offset: 0.45 },
      { opacity: 1, transform: 'scale(1)', offset: 0.88 },
      { opacity: 0, transform: 'scale(.7)' },
    ],
    { duration: SLAM_TIME, delay: delay * PACE, fill: 'both' },
  ).finished.finally(() => el.remove());
}

/** The symbol of a strong card jumps up over the pile, solid like a toy, turns a little and drops back. */
function popSymbol(card, p, { delay = 0 } = {}) {
  const svg = symbolSvg(card);
  if (!svg || document.hidden) return;
  // The thickness is the same shape in a darker color. (A CSS filter here makes browsers lose the front layer.)
  const side = svg.replace(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi, (_, hex) => {
    const parts = hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g);
    return `rgb(${parts.map((c) => Math.round(parseInt(c, 16) * 0.55))})`;
  });
  const el = document.createElement('div');
  el.className = 'solid';
  el.style.cssText = `left:${p.x}px;top:${p.y}px`;
  el.innerHTML = `<div>${Array.from({ length: 9 }, (_, z) => `<i style="--z:${z * 2.4}px">${z === 8 ? svg : side}</i>`).join('')}</div>`;
  $('#fx').append(el);
  const pose = (y, scale, up = -34) => `translateY(${up}%) rotateX(16deg) rotateY(${y}deg) scale(${scale})`;
  $('div', el).animate(
    [
      { opacity: 0, transform: pose(-80, 0.3, 0) },
      { opacity: 1, transform: pose(24, 1.2), offset: 0.24 },
      { opacity: 1, transform: pose(-20, 1), offset: 0.42 },
      { opacity: 1, transform: pose(16, 1), offset: 0.76 },
      { opacity: 1, transform: pose(-10, 1.06), offset: 0.84 },
      { opacity: 0, transform: pose(80, 0.3, 0) },
    ],
    { duration: 1250, delay: delay * PACE, fill: 'both', easing: 'ease-in-out' },
  ).finished.finally(() => el.remove());
}

/** The flat table: a drawn card stops in front of you before it joins your hand. */
function showDrawn({ seat: i, card, pace, held }, deck) {
  if (table || document.hidden) return;
  const mine = i === state.game.seat;
  const c = mine ? state.game.hand.at(-1) : card;
  const goal = mine ? handSlots.find((s) => s.id === c.id) ?? showSpot : handPoint(i);
  const stop = mine ? showSpot : middle($('#pile'));
  const el = document.createElement('div');
  el.className = 'flying';
  el.innerHTML = c ? cardSvg(c) : backSvg();
  $('#fx').append(el);
  const { width, height } = el.getBoundingClientRect();
  const at = (p, more) => `translate(${p.x - width / 2}px, ${p.y - height / 2}px) ${more}`;
  const wait = c && !held;
  el.animate(
    [
      { transform: at(deck, 'scale(.8) rotateY(90deg)') },
      { transform: at({ x: deck.x + 10, y: deck.y - 30 }, 'scale(.9) rotateY(50deg)'), offset: 0.15 },
      ...(wait ? [{ transform: at(stop, 'scale(1.25) rotate(4deg)'), offset: 0.52 }, { transform: at(stop, 'scale(1.25) rotate(4deg)'), offset: 0.77 }] : []),
      { transform: at(goal, `scale(${mine ? 1 : 0.6})`) },
    ],
    { duration: held ? pace * 0.55 : pace, easing: 'ease-in-out' },
  ).finished.finally(() => el.remove());
  if (mine) $(`#hand .card[data-id="${c.id}"]`)?.animate([{ visibility: 'hidden' }, { visibility: 'hidden' }], { duration: held ? pace * 0.55 : pace });
}

function floatEmote(target, emote) {
  if (!target) return;
  const p = middle(target);
  const el = document.createElement('div');
  el.className = 'emote';
  el.textContent = emote;
  el.style.cssText = `left:${p.x}px;top:${p.y}px`;
  $('#fx').append(el);
  el.animate(
    [{ transform: 'scale(.2)' }, { transform: 'scale(1.5) rotate(-12deg)', offset: 0.15 }, { transform: 'translateY(-20px) rotate(12deg) scale(1.2)', offset: 0.5 }, { transform: 'translateY(-90px)', opacity: 0 }],
    { duration: 1900 },
  ).finished.finally(() => el.remove());
}

function confetti() {
  if (calm.matches) return;
  const colors = Object.values(HEX);
  for (let i = 0; i < 60; i++) {
    const el = document.createElement('div');
    el.className = 'bit';
    el.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % 4]}`;
    $('#fx').append(el);
    const spin = Math.random() * 1400 - 700;
    el.animate([{ transform: 'none' }, { transform: `translate(${Math.random() * 160 - 80}px, ${innerHeight + 50}px) rotate(${spin}deg)` }], {
      duration: 1800 + Math.random() * 1600,
      delay: Math.random() * 900,
      easing: 'cubic-bezier(.3,.1,.7,1)',
      fill: 'backwards',
    }).finished.finally(() => el.remove());
  }
}

function playEvents({ events, game }, from) {
  if (!game) return;
  const deck = middle($('#deck'));
  const pile = middle($('#pile'));
  const later = (ms, fn) => setTimeout(fn, ms * PACE);
  let at = 0;
  for (const e of events) {
    const seat = e.seat !== undefined ? seatEl(e.seat) : null;
    if (e.type === 'play') {
      const start = from.cards.get(e.card.id) ?? (seat && middle(seat));
      if (start) fly(start, pile, cardSvg(e.card, e.color), { flip: true });
      sound('play');
      if (e.jumped) shout(seat, 'Jump in!', { color: '#ffc629' });
      at = 280;
      // Strong cards show their symbol over the pile. A plus card shows it on the hand it hits instead.
      const hits = game.pending || events.some((x) => x.type === 'slam');
      const special = !/^\d$/.test(e.card.value) || events.some((x) => x.type === 'swap' || x.type === 'rotate');
      if (special && !hits && game.winner === null) popSymbol(e.card, pile, { delay: at + 150 });
      if (e.card.color === null && e.card.value !== 'roulette' && e.seat !== game.seat && game.winner === null) {
        showWheel(e.color, { delay: at, spin: true });
        at += WHEEL_TIME;
      }
    } else if (['draw', 'penalty', 'caught'].includes(e.type)) {
      const target = seat && middle(seat);
      const bad = e.type !== 'draw';
      for (let i = 0; target && i < Math.min(e.count, 8); i++) {
        fly(deck, target, backSvg(), { delay: at + i * drawGap(e.count) });
        later(at + i * drawGap(e.count), () => sound('draw'));
      }
      if (bad || e.count > 1) shout(seat, `${e.type === 'caught' ? 'Caught! ' : ''}+${e.count}`, { delay: at, color: bad ? '#ff8a7a' : '#fff' });
      if (bad) later(at, () => sound('bad'));
    } else if (e.type === 'slam') {
      if (at) at += 150; // once the card has landed
      slam(e.seat, `+${e.count}`, { delay: at });
      if (e.caught) shout(seat, 'Caught!', { delay: at, color: '#ff8a7a' });
      later(at + 200, () => sound('slam'));
    } else if (e.type === 'spin') {
      if (e.seat !== game.seat) showWheel(e.color, { delay: at, spin: true });
    } else if (e.type === 'card') {
      sound('card', e.nth);
      showDrawn(e, deck);
      // Only say what it means once the card has turned over.
      if (e.result) setTimeout(() => state?.game?.staged && ($('#status').textContent = e.result), e.pace * 0.5);
    } else if (e.type === 'round') {
      sound('draw');
    } else if (e.type === 'turnup') {
      later(330, () => sound('play'));
    } else if (e.type === 'skip') {
      slam(e.seat, symbolSvg({ color: null, value: 'skip' }), { delay: at + 720 });
      later(at + 600, () => sound('slam'));
    } else if (e.type === 'reverse') {
      later(at, () => sound('reverse'));
    } else if (e.type === 'skipall') {
      shout(pile, 'Skip everyone!', { delay: at + 500 });
    } else if (e.type === 'discard') {
      for (let i = 0; seat && i < Math.min(e.count, 7); i++) fly(middle(seat), pile, cardSvg({ color: e.color, value: 'discard' }), { delay: 60 + i * 60 });
      if (e.count) shout(seat, `Dumped ${e.count} ${e.color}!`, { delay: at });
    } else if (e.type === 'roulette') {
      // Everyone gets to see what was turned over.
      const shown = e.cards.slice(-10);
      const gap = drawGap(shown.length);
      if (e.seat !== game.seat) {
        showWheel(e.color, { delay: at, spin: true });
        at += WHEEL_TIME;
      }
      const start = at;
      shown.forEach((c, i) => {
        if (seat) fly(deck, middle(seat), cardSvg(c), { delay: start + i * gap, time: 420 });
        later(start + i * gap, () => sound('draw'));
      });
      at = start + shown.length * gap + 200;
      shout(seat, `${e.color[0].toUpperCase()}${e.color.slice(1)}! +${e.cards.length}`, { delay: at, color: '#ff8a7a' });
      later(at, () => sound('bad'));
    } else if (e.type === 'out') {
      shout(seat, 'Knocked out!', { delay: at + 500, color: '#ff5a48', size: 2.8, hold: 1900 });
      later(at + 500, () => sound('lose'));
    } else if (e.type === 'flip') {
      shout(pile, e.dark ? 'Dark side!' : 'Light side!', { delay: at + 150, size: 3, color: e.dark ? '#d58bff' : '#ffe95c', hold: 1100 });
      later(at + 100, () => sound('flip'));
    } else if (e.type === 'uno') {
      shout(seat, 'UNO!', { color: '#ffc629', size: 3 });
      sound('uno');
    } else if (e.type === 'swap') {
      const a = middle(seatEl(e.seat));
      const b = middle(seatEl(e.target));
      for (let i = 0; i < 4; i++) {
        fly(a, b, backSvg(), { delay: at + i * 70, time: 520 });
        fly(b, a, backSvg(), { delay: at + i * 70, time: 520 });
      }
      shout(pile, 'Swap!', { delay: at });
      later(at, () => sound('reverse'));
    } else if (e.type === 'rotate') {
      const n = game.players.length;
      for (let i = 0; i < n; i++) {
        if (game.players[i].out) continue;
        let to = i;
        do to = (to + e.dir + n) % n;
        while (game.players[to].out);
        fly(middle(seatEl(i)), middle(seatEl(to)), backSvg(), { delay: at, time: 600 });
      }
      shout(pile, 'Pass them on!', { delay: at });
      later(at, () => sound('reverse'));
    } else if (e.type === 'deal') {
      game.players.forEach((_, i) => {
        for (let c = 0; c < 3; c++) fly(deck, middle(seatEl(i)), backSvg(), { delay: i * 50 + c * 130 });
      });
      sound('draw');
    } else if (e.type === 'win') {
      const won = game.seat >= 0 && game.players[game.seat].team === game.players[e.seat].team;
      later(450, () => sound(won ? 'win' : 'lose'));
      if (won) later(450, confetti);
    }
  }
}

// ---------- playing ----------

let jumping = false;

/** Opens a dialog and gives back the chosen value, or null if it was closed. */
function ask(dialog, attribute) {
  return new Promise((resolve) => {
    const listening = new AbortController();
    const finish = (value) => {
      listening.abort();
      resolve(value);
    };
    dialog.addEventListener('click', (e) => {
      const b = e.target.closest(`[${attribute}]`);
      if (!b) return;
      // Answer right away: background tabs can hold back the close event.
      finish(b.getAttribute(attribute));
      dialog.close();
    }, listening);
    dialog.addEventListener('close', () => finish(null), listening);
    dialog.showModal();
  });
}

/** The next player picks the color for a roulette, and cannot back out of it. */
async function pickRoulette() {
  const dialog = $('#color-dialog');
  if (dialog.open) return;
  placeWheel(dialog);
  const mustPick = (on) => {
    $('#color-title').textContent = on ? 'Color Roulette!' : 'Pick a color';
    dialog.classList.toggle('must', on);
    $('#color-text').hidden = !on;
    $('#color-cancel').hidden = on;
  };
  mustPick(true);
  const color = await ask(dialog, 'data-pick');
  mustPick(false);
  if (color) {
    showWheel(color);
    return send({ t: 'color', color });
  }
  const g = state?.game;
  if (g?.roulette && g.turn === g.seat && g.winner === null) pickRoulette(); // closed with Esc
}

async function playCard(id, el) {
  const g = state.game;
  if (!g.playable.includes(id)) {
    table?.refuse(id);
    el.classList.remove('nope');
    void el.offsetWidth;
    el.classList.add('nope');
    return;
  }
  const card = g.hand.find((c) => c.id === id);
  const move = { t: 'play', cardId: id };
  jumping = g.turn !== g.seat;
  try {
    if (card.value === 'roulette') {
      // the next player picks
    } else if (card.color === null && g.hand.length > 1) {
      table?.offer(id);
      placeWheel($('#color-dialog'));
      move.color = await ask($('#color-dialog'), 'data-pick');
      if (!move.color) return table?.takeBack();
      showWheel(move.color);
    } else if (card.color === null) {
      move.color = wheelColors(g.dark)[0]; // last card, the color no longer matters
    }
    if (g.needsTarget.includes(id)) {
      $('#targets').innerHTML = g.players
        .map((p, i) => (i === g.seat || p.out ? '' : `<button data-target="${i}"><span class="face">${avatarSvg(p.avatar)}</span>${esc(p.name)}<small>${p.count} ${p.count === 1 ? 'card' : 'cards'}</small></button>`))
        .join('');
      const target = await ask($('#target-dialog'), 'data-target');
      if (target === null) return table?.takeBack();
      move.target = Number(target);
    }
  } finally {
    jumping = false;
  }
  send(move);
}

function openEmotes() {
  $('#emotes')?.remove();
  $('#me').insertAdjacentHTML('beforeend', `<div id="emotes">${EMOTES.map((e) => `<button data-emote="${e}">${e}</button>`).join('')}</div>`);
  $('#emote').setAttribute('aria-expanded', true);
}
function closeEmotes() {
  $('#emotes')?.remove();
  $('#emote')?.setAttribute('aria-expanded', false);
}

// ---------- help ----------

const HELP = {
  classic: {
    intro: "Be the first to get rid of all your cards. On your turn, play a card that matches the top card by color or by number. Can't? Draw one.",
    cards: [
      ['red skip', 'The next player misses their turn.'],
      ['blue reverse', 'Play changes direction. With two players it works like a skip.'],
      ['green draw2', 'The next player draws 2 and misses their turn.'],
      ['wild', 'Play it on anything and pick the color.'],
      ['wild4', 'Pick the color, and the next player draws 4.'],
    ],
  },
  nomercy: {
    intro: "Get rid of all your cards, or be the last one standing. Hold 25 cards and you're out. Can't play? Keep drawing until you can, then play that card. Hit by a draw card? Stack one of equal or higher value and the next player takes the lot.",
    cards: [
      ['red draw4', 'The next player draws 4 and misses their turn. There are +2 cards too.'],
      ['blue discard', 'Throw away every card you hold in this color.'],
      ['green skipall', 'Everyone else is skipped. Take another turn.'],
      ['rdraw4', 'Play changes direction, and the player on that side draws 4. With two players that is you!'],
      ['draw6', 'Pick the color, and the next player draws 6.'],
      ['draw10', 'Pick the color, and the next player draws 10.'],
      ['roulette', 'The next player picks a color and draws until it shows up.'],
      ['yellow 7', 'Swap hands with someone.'],
      ['red 0', 'Everyone passes their hand along.'],
    ],
  },
  flip: {
    intro: "Every card has a light side and a dark side. You start on the light side. Get rid of all your cards like in Classic. You see the other side of your friends' cards and of the deck, but not of your own cards!",
    cards: [
      ['blue flip', 'Everything turns over: the pile, the deck and all hands. Play goes on with the other side until the next Flip.'],
      ['green draw1', 'Light side. The next player draws 1 and misses their turn.'],
      ['red skip', 'Light side. The next player misses their turn.'],
      ['wild2', 'Light side. Pick the color, and the next player draws 2.'],
      ['teal draw5', 'Dark side. The next player draws 5 and misses their turn.'],
      ['purple skipall', 'Dark side. Everyone else is skipped. Take another turn.'],
      ['orange reverse', 'Both sides. Play changes direction.'],
      ['dark wildcolor', 'Dark side. Pick a color. The next player draws until that color shows up.'],
    ],
  },
};

function renderHelp(mode) {
  for (const b of $$('[data-help]')) b.setAttribute('aria-pressed', b.dataset.help === mode);
  $('#help-intro').textContent = HELP[mode].intro;
  $('#help-cards').innerHTML = HELP[mode].cards
    .map(([name, text]) => {
      const [a, b] = name.split(' ');
      const dark = a === 'dark' || DARK.includes(a); // 'dark wild' is a wild on the dark side
      return `<dt>${cardSvg({ color: b && a !== 'dark' ? a : null, value: b ?? a, dark }, null, mode)}</dt><dd>${text}</dd>`;
    })
    .join('');
}

// ---------- wiring ----------

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard access needs https, which a Wi-Fi address does not have.
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    if (!ok) return toast(text);
  }
  const label = button.dataset.label ?? (button.dataset.label = button.textContent);
  button.textContent = 'Copied!';
  setTimeout(() => (button.textContent = label), 1500);
}

function saveProfile() {
  me.name = $('#name').value.trim();
  localStorage.setItem('wonky:name', me.name);
  localStorage.setItem('wonky:avatar', me.avatar);
  send(hello());
}

function join(code) {
  saveProfile();
  // Coming back to a room after closing the tab gives you your old seat.
  const last = JSON.parse(localStorage.getItem('wonky:last') ?? 'null');
  send({ t: 'join', code, ...(last?.code === code.toUpperCase() ? { token: last.token, soft: true } : {}) });
}

const menu = {
  solo() { saveProfile(); send({ t: 'create', solo: true }); },
  create() { saveProfile(); send({ t: 'create' }); },
  join() { $('#join-code').value = ''; $('#join-dialog').showModal(); },
  public() { send({ t: 'list' }); $('#public-dialog').showModal(); },
};

document.addEventListener('click', (e) => {
  const hit = (sel) => e.target.closest(sel);
  let b;
  if (!hit('#emotes') && !hit('#emote')) closeEmotes();
  if ((b = hit('[data-open]'))) {
    if (b.dataset.open === 'help') renderHelp(state?.game?.mode ?? state?.mode ?? 'classic');
    $(`#${b.dataset.open}-dialog`).showModal();
  } else if ((b = hit('[data-help]'))) renderHelp(b.dataset.help);
  else if ((b = hit('#modes [data-mode]'))) send({ t: 'rules', mode: b.dataset.mode });
  else if ((b = hit('[data-menu]'))) menu[b.dataset.menu]();
  else if ((b = hit('[data-act=leave]'))) {
    const live = state?.game && state.game.winner === null && state.game.seat >= 0;
    const hosting = ws?.audience > 0;
    if (hosting ? confirm('You are the host. If you leave, the game ends for everyone. Leave?') : !live || confirm('Leave this game? A bot will play your cards.')) send({ t: 'leave' });
  } else if ((b = hit('[data-kick]'))) send({ t: 'kick', id: b.dataset.kick });
  else if (hit('#add-bot')) send({ t: 'addBot' });
  else if ((b = hit('[data-swap]'))) send({ t: 'team', swap: b.dataset.swap });
  else if ((b = hit('[data-join-team]'))) send({ t: 'team', team: Number(b.dataset.joinTeam) });
  else if (hit('[data-mates]')) {
    matesOpen = !matesOpen;
    renderMates();
    $$('.peek').forEach((el) => el.setAttribute('aria-expanded', matesOpen));
  } else if ((b = hit('[data-team]'))) send({ t: 'rules', teamSize: Number(b.dataset.team) });
  else if (hit('#start') || hit('#again')) send({ t: 'start' });
  else if (hit('#to-lobby')) send({ t: 'lobby' });
  else if (hit('#end-game')) {
    if (confirm('End this game for everyone and go back to the lobby?')) {
      send({ t: 'lobby' });
      $('#settings-dialog').close();
    }
  } else if ((b = hit('#copy-link'))) copy(inviteLink(), b);
  else if ((b = hit('#copy-code'))) copy(state.code, b);
  else if ((b = hit('[data-room]'))) join(b.dataset.room);
  else if (hit('#public-create')) { saveProfile(); send({ t: 'create', isPublic: true }); }
  else if (hit('#invited-join')) join($('#invited-code').textContent);
  else if (hit('#invited-skip')) showMenu();
  else if (hit('#shuffle')) { me.avatar = randomAvatar(); $('#shuffle').innerHTML = avatarSvg(me.avatar); saveProfile(); }
  else if ((b = hit('#hand .card'))) playCard(Number(b.dataset.id), b);
  else if (hit('#deck')) send({ t: 'draw' });
  else if (hit('#play-drawn')) playCard(state.game.drawn, $('#hand .fresh'));
  else if (hit('#pass')) send({ t: 'pass' });
  else if (hit('#uno')) send({ t: 'uno' });
  else if ((b = hit('[data-catch]'))) send({ t: 'catch', target: Number(b.dataset.catch) });
  else if (hit('#emote')) $('#emotes') ? closeEmotes() : openEmotes();
  else if ((b = hit('[data-emote]'))) { send({ t: 'emote', emote: b.dataset.emote }); closeEmotes(); }
  else if (hit('#chat-toggle')) {
    const drawer = $('#drawer');
    drawer.hidden = !drawer.hidden;
    $('#chat-toggle').setAttribute('aria-expanded', !drawer.hidden);
    unread = 0;
    renderChat();
    if (!drawer.hidden) $('input', drawer).focus();
  }
});

$('#rules').addEventListener('change', (e) => {
  if (e.target.id === 'is-public') send({ t: 'rules', isPublic: e.target.checked });
  else if (e.target.dataset.rule) send({ t: 'rules', rules: { [e.target.dataset.rule]: e.target.checked } });
});
$('#join-form').addEventListener('submit', (e) => {
  if (e.submitter?.value === 'cancel') return;
  e.preventDefault(); // stay open until the room lets us in
  const code = $('#join-code').value.trim();
  if (code) join(code);
});
$('#profile').addEventListener('submit', (e) => { e.preventDefault(); $('#name').blur(); });
$('#name').addEventListener('change', saveProfile);
$('#volume').addEventListener('input', (e) => setVolume(Number(e.target.value)));
$('#volume').addEventListener('change', () => sound('turn'));
const refit = () => {
  if (!state?.game) return;
  renderHand();
  sync3d([]);
};
new ResizeObserver(refit).observe($('#seats'));
new ResizeObserver(refit).observe($('#deck'));
addEventListener('resize', refit);

// Tell the 3D table which of your cards is being pointed at.
for (const [on, off] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
  $('#hand').addEventListener(on, (e) => {
    const el = e.target.closest('.card');
    if (el && e.pointerType !== 'touch') table?.hover(Number(el.dataset.id));
  });
  $('#hand').addEventListener(off, () => table?.hover(null));
}
for (const b of $$('[data-motion]')) {
  b.addEventListener('click', () => {
    localStorage.setItem('wonky:motion', b.dataset.motion);
    showMotion();
  });
}
$('#motion').addEventListener('change', (e) => {
  localStorage.setItem('wonky:motion', e.target.checked ? 'on' : 'off');
  showMotion();
});
$('#use-3d').checked = localStorage.getItem('wonky:3d') !== 'off';
$('#use-3d').addEventListener('change', (e) => {
  localStorage.setItem('wonky:3d', e.target.checked ? 'on' : 'off');
  if (e.target.checked) return state && start3d();
  table?.dispose();
  table = null;
  document.body.classList.remove('three');
  $('#stage').replaceWith(Object.assign(document.createElement('canvas'), { id: 'stage', ariaHidden: 'true' }));
  if (state?.game) {
    state.events = [];
    renderGame();
  }
});

for (const el of $$('[data-icon]')) el.innerHTML = iconSvg(el.dataset.icon);
for (const el of $$('[data-chat]')) {
  el.insertAdjacentHTML('beforeend', '<div class="chat-log"></div><form class="chat-form"><input maxlength="200" aria-label="Message" placeholder="Say something" autocomplete="off"><button class="btn quiet">Send</button></form>');
  $('form', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('input', el);
    if (input.value.trim()) send({ t: 'chat', text: input.value });
    input.value = '';
  });
}
$('#ring').innerHTML = ringSvg;
$('#color-dialog').addEventListener('click', (e) => {
  // Clicking next to the wheel puts the card back
  if (e.target.id === 'color-dialog' && !e.target.classList.contains('must')) e.target.close();
});
$('#volume').value = getVolume();
$('#name').value = me.name;
$('#name').placeholder = 'Player';
$('#shuffle').innerHTML = avatarSvg(me.avatar);
dressTable('classic');

const invited = new URLSearchParams(location.search).get('room')?.toUpperCase();
if (invited && !/^[A-Z]{4}$/.test(invited)) forget();
else if (invited && session?.code !== invited) {
  session = null;
  $('#invited-code').textContent = invited;
  $('#invited').hidden = false;
  $('#menu').hidden = true;
}
if (serverless) {
  ({ PeerLink } = await import('./peer.js'));
  addEventListener('beforeunload', (e) => ws.audience > 0 && e.preventDefault());
  addEventListener('pagehide', () => ws.shutdown());
} else fetch('/api/info').then((r) => r.json()).then((i) => {
  info = i;
  if (state && !state.game) renderLobby();
}).catch(() => {});
connect();
