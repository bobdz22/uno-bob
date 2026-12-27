# Uno Bob

An Uno-style card game to play in the browser with friends. No accounts. Up to 12 players, with bots to fill empty seats.

## Play

**Friends in other places:** double-click `Play Online.bat`. It opens your game at a public address. Create a room and send the invite link.

**Everyone on the same Wi-Fi:** double-click `Play on Wi-Fi.bat`, create a room and send the invite link. If Windows asks about the firewall, allow private networks.

Your PC runs the game, so keep the window open while you play. `Play Online` goes through the free [localhost.run](https://localhost.run) service. The address is new each time and can also change during a long session. If it does, the window shows the new one to send out.

## Game modes

Pick one in the lobby. **Classic** has house rules you can switch on and off. **No Mercy** follows the rules of UNO Show 'Em No Mercy: draw cards up to +10 that stack on equal or lower ones, Discard All, Skip Everyone, Color Roulette, and 25 cards knocks you out. Mattel does not publish how many of each card its 168-card deck has, so the split in `game.js` (`makeNoMercyDeck`) is a close match. The optional points scoring is not included.

With **teams** on, everyone picks a team in the lobby: join a free place or swap places with someone. Teammates see each other's cards during the game.

**Flip** follows the rules of UNO Flip!: 112 cards with a light and a dark side, and a Flip card that turns over the pile, the deck and every hand. You see the other side of everyone's cards except your own. If a wild card ends up on top after a flip, play goes on with the next colored card, because the printed rules don't cover that. Challenging a wild draw card is not included, as in Classic. The card art is drawn for this game.

## 3D table

The table is drawn in 3D with WebGL. If a device can't do that, or you turn off **3D table** in Settings, the game uses the flat table instead. **Full motion** in Settings controls the moving camera, spinning arrows, shaking and bursts of light. Cards always fly and turn over, and drawn cards always come off the deck one at a time. It starts off on devices where animations are turned off in the system settings.

## The website on GitHub Pages

`npm run pages` builds a version in `_site/` that needs no server. The room runs in the browser of the player who creates it, and friends connect to that browser directly (WebRTC). The free [PeerJS](https://peerjs.com) service helps them find each other. The website is the `gh-pages` branch.

- The host has to keep the page open. If the host closes or refreshes it, the game ends.
- There is no list of public rooms. Friends join with the link or the code.
- There is no relay server, so two players on very strict networks may not be able to connect. Trying another network usually helps.
- The host's browser knows everyone's cards, so play with people you trust.

## A permanent address with a server

`render.yaml` holds the settings for [Render](https://render.com): choose **New > Blueprint** and pick this repository. Any other host that runs Node.js with WebSockets works too: build with `npm ci --omit=dev`, start with `npm start`. Rooms live in memory, so a restart ends running games. Run only one instance.

## Files

| File | What it does |
| --- | --- |
| `game.js` | The rules and the bot's choices |
| `rooms.js` | Rooms, turn timer, bots, chat |
| `client.js` | One player's connection to the rooms |
| `server.js` | Web server and connections |
| `online.js` | Public address for `Play Online.bat` |
| `public/` | The page, artwork, sounds and styles |
| `public/table3d.js` | The 3D table |
| `pages/` | The version without a server, for GitHub Pages |
| `test/` | Run with `npm test` |

The font is Grandstander (SIL Open Font License, see `public/FONT-LICENSE.txt`). The numbers on the cards are drawn from Cabin (SIL Open Font License, see `public/CABIN-LICENSE.txt`). The 3D library is a trimmed copy of three.js 0.188.0 (MIT License, see `public/THREE-LICENSE.txt`). Direct connections use PeerJS 1.5.5 (MIT License, see `pages/PEERJS-LICENSE.txt`).
