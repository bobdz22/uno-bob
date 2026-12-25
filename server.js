import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { Client } from './client.js';
import { Rooms } from './rooms.js';

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url));
const FILES = new Set(['index.html', 'style.css', 'app.js', 'art.js', 'sound.js', 'staging.js', 'grandstander.woff2', 'icon.svg',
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
    const client = new Client(rooms, (text) => ws.readyState === ws.OPEN && ws.send(text));
    ws.alive = true;
    ws.on('pong', () => (ws.alive = true));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => client.gone());
    ws.on('message', (data) => client.take(data));
  });

  // Drop dead connections, and keep tunnels and hosts from closing quiet ones.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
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
