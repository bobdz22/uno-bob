// Makes the website for GitHub Pages in _site/. It is the normal page plus the game rules, with no server.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const site = new URL('_site/', root);
await rm(site, { recursive: true, force: true });
await mkdir(site);
await cp(new URL('public/', root), site, { recursive: true });
for (const file of ['game.js', 'rooms.js', 'client.js', 'pages/peer.js', 'pages/peerjs.min.js', 'pages/PEERJS-LICENSE.txt']) {
  const text = await readFile(new URL(file, root), 'utf8');
  // Everything sits in one folder on the website.
  await writeFile(new URL(file.split('/').pop(), site), file === 'pages/peer.js' ? text.replaceAll("'../", "'./") : text);
}
const page = await readFile(new URL('index.html', site), 'utf8');
if (!page.includes('<body data-color="red">')) throw new Error('index.html changed: could not mark it as serverless.');
await writeFile(new URL('index.html', site), page.replace('<body data-color="red">', '<body data-color="red" data-host="browser">'));
await writeFile(new URL('.nojekyll', site), '');
console.log('The website is ready in _site');
