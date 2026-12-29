# How the ratings were set

From 1320 up, Stockfish limits itself with its own `UCI_Elo` setting. Below that, our engine looks one move ahead (plus captures) and random noise is added to its scores.

Each noise step was measured by matches from random openings, chained down from Stockfish set to 1320:

| Match | Games | First player's score |
|---|---|---|
| Stockfish 1320 v noise 0 | 40 | 24 |
| Noise 0 v 60 | 150 | 99.5 |
| Noise 60 v 120 | 150 | 109.5 |
| Noise 120 v 200 | 150 | 103 |
| Noise 200 v 320 | 150 | 108.5 |
| Noise 320 v 500 | 150 | 112.5 |
| Noise 500 v 800 | 150 | 117.5 |

These are computer against computer, so treat the numbers as approximate, the lowest ones most of all.
