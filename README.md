# Uno Bob

An Uno-style card game to play in the browser with friends. No accounts. Up to 12 players, with bots to fill empty seats.

## Play

**Friends in other places:** double-click `Play Online.bat`. It opens your game at a public address. Create a room and send the invite link.

**Everyone on the same Wi-Fi:** double-click `Play on Wi-Fi.bat`, create a room and send the invite link. If Windows asks about the firewall, allow private networks.

Your PC runs the game, so keep the window open while you play. `Play Online` goes through the free [localhost.run](https://localhost.run) service. The address is new each time and can also change during a long session. If it does, the window shows the new one to send out.

## Game modes

Pick one in the lobby. **Classic** has house rules you can switch on and off. **No Mercy** follows the rules of UNO Show 'Em No Mercy: draw cards up to +10 that stack on equal or lower ones, Discard All, Skip Everyone, Color Roulette, and 25 cards knocks you out. Mattel does not publish how many of each card its 168-card deck has, so the split in `game.js` (`makeNoMercyDeck`) is a close match. The optional points scoring is not included.

## 3D table

The table is drawn in 3D with WebGL. If a device can't do that, or you turn off **3D table** in Settings, the game uses the flat table instead. **Full motion** in Settings controls the moving camera, spinning arrows and shaking. It starts off on devices where animations are turned off in the system settings.

## A permanent address

With this the game stays online when your PC is off. It is free, and you need an account on GitHub and one on Render.

1. On [GitHub](https://github.com/new), create a repository. Upload everything in this folder except `node_modules`, `.claude` and `Capture.PNG`.
2. On [Render](https://dashboard.render.com), choose **New > Blueprint** and pick that repository. `render.yaml` holds all the settings.
3. Open the `onrender.com` address it gives you and share it.

On the free plan the game goes to sleep when nobody uses it, so the first visit after a break takes about a minute. Rooms live in memory, so a restart ends running games. Run only one instance. Any other host that runs Node.js with WebSockets works too: build with `npm ci --omit=dev`, start with `npm start`.

## Files

| File | What it does |
| --- | --- |
| `game.js` | The rules and the bot's choices |
| `rooms.js` | Rooms, turn timer, bots, chat |
| `server.js` | Web server and connections |
| `online.js` | Public address for `Play Online.bat` |
| `public/` | The page, artwork, sounds and styles |
| `public/table3d.js` | The 3D table |
| `test/` | Run with `npm test` |

The font is Grandstander (SIL Open Font License, see `public/FONT-LICENSE.txt`). The numbers on the cards are drawn from Cabin (SIL Open Font License, see `public/CABIN-LICENSE.txt`). The 3D library is a trimmed copy of three.js 0.188.0 (MIT License, see `public/THREE-LICENSE.txt`).
