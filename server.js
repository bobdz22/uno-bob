import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { RuleError } from './game.js';
import { Rooms, cleanAvatar, cleanText } from './rooms.js';

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url));
const FILES = new Set(['index.html', 'style.css', 'app.js', 'art.js', 'sound.js', 'grandstander.woff2', 'icon.svg',
  'table3d.js', 'three.min.js']);
const LIBRARY = /^three\.|\.woff2$/; // never edited, so browsers may keep them
const zipped = new Map();
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

export function lanAddress() {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    list.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, address: a.address })),
  );
  // Skip virtual adapters (WSL, VirtualBox, ...) when a real one exists.
  const real = all.filter((a) => !/virtual|vethernet|vmware|wsl|docker|loopback|vpn|tailscale/i.test(a.name));
  const list = real.length ? real : all;
  return (list.find((a) => a.address.startsWith('192.168.')) ?? list[0])?.address ?? null;
}

class Client {
  constructor(ws, rooms) {
    this.ws = ws;
    this.rooms = rooms;
    this.name = 'Player';
    this.avatar = cleanAvatar();
    this.room = null;
    this.member = null;
    this.alive = true;
    this.tokens = 30; // simple flood limit: 30 messages, refilled at 15 per second
    this.refilled = Date.now();
  }

  send(msg) {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(msg));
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

export function startServer({ port = 3000, speed = 1 } = {}) {
  const rooms = new Rooms({ speed });
  const info = { publicUrl: process.env.RENDER_EXTERNAL_URL ?? null };

  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/api/info') {
      const lan = lanAddress();
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      const { port: actual } = server.address();
      return res.end(JSON.stringify({ publicUrl: info.publicUrl, lanUrl: lan && `http://${lan}:${actual}` }));
    }
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!FILES.has(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    try {
      let body = zipped.get(file);
      const zip = !file.endsWith('.woff2') && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      if (!zip || !body) {
        body = await readFile(join(PUBLIC, file));
        if (zip) body = gzipSync(body);
        if (zip && LIBRARY.test(file)) zipped.set(file, body);
      }
      res.writeHead(200, {
        ...(zip ? { 'content-encoding': 'gzip' } : {}),
        vary: 'accept-encoding',
        'content-type': TYPES[extname(file)],
        'cache-control': LIBRARY.test(file) ? 'public, max-age=604800' : 'no-cache',
        'x-content-type-options': 'nosniff',
      });
      res.end(body);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  wss.on('connection', (ws) => {
    const client = new Client(ws, rooms);
    ws.client = client;
    ws.on('pong', () => (client.alive = true));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      const { room, member } = client;
      client.room = client.member = null;
      if (room && member) room.disconnected(member, client);
    });
    ws.on('message', (data) => {
      if (!client.allowed()) return;
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      try {
        client.receive(msg);
      } catch (err) {
        if (!(err instanceof RuleError)) {
          console.error(err);
          return client.send({ t: 'error', message: 'Something went wrong on the server.' });
        }
        client.send({ t: 'error', message: err.message, about: msg.t });
      }
    });
  });

  // Drop dead connections, and keep tunnels and hosts from closing quiet ones.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.client.alive) {
        ws.terminate();
        continue;
      }
      ws.client.alive = false;
      ws.ping();
    }
  }, 20_000);

  return new Promise((resolve, reject) => {
    wss.on('error', reject);
    server.listen(port, () => {
      resolve({
        port: server.address().port,
        rooms,
        setPublicUrl: (url) => (info.publicUrl = url),
        close: () => {
          clearInterval(heartbeat);
          for (const room of [...rooms.map.values()]) room.close();
          for (const ws of wss.clients) ws.terminate();
          return new Promise((done) => server.close(done));
        },
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  try {
    await startServer({ port });
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    console.error(`Port ${port} is already in use. Is the game already running? Try http://localhost:${port}`);
    process.exit(1);
  }
  const lan = lanAddress();
  console.log(`\n  Uno Bob is running.\n\n  On this PC:       http://localhost:${port}`);
  if (lan) console.log(`  On your Wi-Fi:    http://${lan}:${port}`);
  console.log('\n  Keep this window open while you play.\n');
}
