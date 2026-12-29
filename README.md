# CheckPete

Chess in the browser: play the computer at any rating from 400 to 2800, two players on one screen, or a friend by invite link. Coach mode talks you through the computer's moves, reviews yours and tells you what to play. Friends can chat during an online game. No accounts.

The board is 3D: tap or drag a piece to move it, drag anywhere else to move the camera, pinch or scroll to zoom.

There is no build step and no server. GitHub Pages serves the `main` branch as it is. To run it locally: `npm start`, then http://localhost:8080. Tests: `npm test`.

| File | Job |
|---|---|
| `index.html` | The board, menus and buttons |
| `js/engine.js` | Rules, notation and our own computer player |
| `js/brain.js` | Picks the computer's strength and runs Stockfish |
| `js/coach.js` | Works out what is happening and says why, from the board and Stockfish |
| `js/net.js` | Online games: each browser holds the whole game and checks the other's moves |
| `js/board3d.js` | The 3D board, the hand and the camera |
| `js/sound.js` | Plays the piece sounds and the coach's recorded phrases (`sounds/coach/`, made by `tools/voice.py`) |
| `js/relay.js` | Carries the encrypted messages through two free public message servers (from Mary Jam) |
| `models/`, `sounds/`, `lib/three/` | What the 3D board needs; see `CREDITS.md` |
| `lib/stockfish/` | Stockfish 19 Lite, unmodified, GPL version 3 |

`test/ratings.md` says how the ratings below 1320 were measured.

The Main menu button leaves a game; if it is still going, that is a resignation. Wins, losses and draws are kept on each device.

The first person to join with an invite link gets the seat. Each player should come back on the same device and browser, where the game is saved.
