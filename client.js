// One player's connection to the rooms. Works the same on a server and in the host's browser.
import { RuleError } from './game.js';
import { cleanAvatar, cleanText } from './rooms.js';

export class Client {
  /** `post` delivers one line of text to this player. */
  constructor(rooms, post) {
    this.rooms = rooms;
    this.post = post;
    this.name = 'Player';
    this.avatar = cleanAvatar();
    this.room = null;
    this.member = null;
    this.tokens = 30; // simple flood limit: 30 messages, refilled at 15 per second
    this.refilled = Date.now();
  }

  send(msg) {
    this.post(JSON.stringify(msg));
  }

  leaveQuietly(t) {
    this.room = this.member = null;
    this.send({ t });
  }

  kicked() {
    this.leaveQuietly('kicked');
  }

  replaced() {
    this.leaveQuietly('replaced');
  }

  allowed() {
    const now = Date.now();
    this.tokens = Math.min(30, this.tokens + ((now - this.refilled) / 1000) * 15);
    this.refilled = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }

  enter(room, token, onlyIfAway) {
    this.leave();
    this.member = room.join(this, token, onlyIfAway);
    this.room = room;
    this.send({ t: 'joined', code: room.code, token: this.member.token, chat: room.chat });
    room.arrived(this.member);
  }

  leave() {
    const { room, member } = this;
    this.room = this.member = null;
    if (room && member) {
      member.client = null;
      room.remove(member);
    }
  }

  /** The connection dropped. The seat stays reserved. */
  gone() {
    const { room, member } = this;
    this.room = this.member = null;
    if (room && member) room.disconnected(member, this);
  }

  /** One line of text arrived from this player. */
  take(text) {
    if (!this.allowed()) return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    try {
      this.receive(msg);
    } catch (err) {
      if (err instanceof RuleError) return this.send({ t: 'error', message: err.message, about: msg.t });
      console.error(err);
      this.send({ t: 'error', message: 'Something went wrong in the game.' });
    }
  }

  receive(msg) {
    switch (msg.t) {
      case 'hello':
        this.name = cleanText(msg.name, 14) || 'Player';
        this.avatar = cleanAvatar(msg.avatar);
        return;
      case 'create': {
        const room = this.rooms.create({ isPublic: msg.isPublic === true });
        try {
          if (msg.solo) for (let i = 0; i < 3; i++) room.addBot();
          this.enter(room);
        } catch (err) {
          room.close();
          throw err;
        }
        return;
      }
      case 'join':
        return this.enter(this.rooms.get(msg.code), typeof msg.token === 'string' ? msg.token : null, msg.soft === true);
      case 'list':
        return this.send({ t: 'list', rooms: this.rooms.publicList() });
      case 'leave':
        this.leave();
        return this.send({ t: 'left' });
      default:
        if (this.room && this.member) this.room.handle(this.member, msg);
    }
  }
}
