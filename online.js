// Starts the game and gives it a temporary public address, so friends anywhere can join.
// Uses the ssh program built into Windows and the free localhost.run service.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from './server.js';

/** The newest public address in what the service has printed so far, or null. */
export function findAddress(text) {
  const host = [...text.matchAll(/"address":\s*"([a-z0-9.-]+)"/g)].at(-1)?.[1] ?? [...text.matchAll(/https:\/\/([a-z0-9.-]+\.lhr\.life)/g)].at(-1)?.[1];
  return host ? `https://${host}` : null;
}


async function main() {
  const { port, setPublicUrl } = await startServer({ port: 0 });
  console.log('\n  Getting a public address for your game...');

  let opened = null;
  let ssh;
  let stopping = false;

  function openTunnel() {
    let output = '';
    ssh = spawn(
      'ssh',
      ['-T', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=30', '-o', 'ExitOnForwardFailure=yes',
        '-R', `80:localhost:${port}`, 'nokey@localhost.run', '--', '--output', 'json'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const read = (chunk) => {
      output += chunk;
      const url = findAddress(output);
      output = output.slice(-20000); // the service sends long messages, with a QR code in them
      if (!url || url === opened) return;
      const changed = opened !== null;
      opened = url;
      setPublicUrl(url);
      console.log(`\n  ${changed ? 'The address changed. Send your friends the new one:' : 'Your game is online:'}\n\n      ${url}\n\n  Create a room there and send the invite link to your friends.\n  Keep this window open while you play. Close it to stop.\n`);
      if (!changed && process.platform === 'win32') spawn('explorer', [url], { stdio: 'ignore' }).on('error', () => {});
    };
    ssh.stdout.on('data', read);
    ssh.stderr.on('data', read);
    ssh.on('error', () => {
      console.error('\n  Could not find the ssh program. In Windows, add "OpenSSH Client" under Settings > Optional features.');
      process.exit(1);
    });
    ssh.on('exit', () => {
      if (stopping) return;
      if (!opened) {
        console.error(`\n  Could not get a public address. Check your internet connection and try again.\n\n${output.trim()}\n`);
        process.exit(1);
      }
      console.log('  The connection dropped. Reconnecting...');
      setTimeout(openTunnel, 3000);
    });
  }
  openTunnel();

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      stopping = true;
      ssh.kill();
      process.exit(0);
    });
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
