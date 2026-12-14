# Wolves and the Goat / Волки и козёл

A two-sided board game on the dark squares of an 8×8 board. One goat tries to get past four wolves.

## Play

**Online:** https://wolvesandgoat.uz/

Or open `index.html` in a browser. No build step or install. Online play needs the published page.

- Two players online with an invite link, two on one screen, or one against the computer.
- Three computer strengths: Easy, Medium, Perfect.
- English and Russian interface, move list, undo.
- An animated result popup, and a score for the games played in the current browser tab.
- A table of everyone's finished games, by mode, counted anonymously.

## Rules

- The wolves start on row 8. The goat picks a dark square on row 1 and moves first. A "First move" option lets the wolves start instead.
- Every piece moves one square diagonally onto a free square. No jumping or capturing.
- The goat moves forward and back; wolves only forward, one wolf per turn.
- The goat wins by reaching row 8, or by getting level with the rearmost wolf (no wolf can catch it after that).
- The wolves win when the goat has no move. If the wolves have no move, the goat wins.

With perfect play the wolves always win, so a goat player cannot beat the Perfect level.

## Online play

Choose **Online**, then send the invite link to your opponent. The two browsers connect directly using [PeerJS](https://peerjs.com) and its free public server. The player who made the link must keep the page open.

Some networks block this connection, including ones that reset encrypted (ECH) connections to Cloudflare, where the PeerJS server sits. If a game stays on "Connecting…", try another network.

## Code

| File | Purpose |
| --- | --- |
| `js/rules.js` | Board and rules |
| `js/match.js` | A game as a list of moves |
| `js/ai.js` | Computer opponent |
| `js/online.js` | Online play |
| `js/stats.js` | Results of the session's games |
| `js/victory.js` | Animated scenes in the result popup |
| `js/world.js` | Sends finished games and reads the totals |
| `worker/` | Cloudflare Worker and D1 database behind `/api/stats` |
| `js/ui.js` | Board, controls, game flow |
| `assets/` | Woodcut artwork and animations; `sprites/` holds move strips cut from the GIFs |
| `js/i18n.js` | English and Russian text |

Tests: `node --test`

## All-players table

GitHub Pages only serves files, so the totals live in a Cloudflare Worker on the same domain. The Worker replays each reported game with `js/rules.js`, so only complete, legal games count. A determined person could still send made-up legal games.

To set it up or update it, from `worker/`:

```
npx wrangler login
npx wrangler d1 create wolves-goat-stats    # once; put the id in wrangler.toml
npx wrangler d1 execute wolves-goat-stats --remote --file schema.sql
npx wrangler deploy
```

Deploy again after changing the rules.
