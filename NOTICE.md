# XChess notices

XChess application source is licensed under GPL-3.0-only. The full license text is in `LICENSE`.

The application contains these third-party components:

| Component | Version | License | Source |
| --- | --- | --- | --- |
| chessground | 9.2.1 | GPL-3.0-or-later | https://github.com/lichess-org/chessground |
| Stockfish.js | 19.0.0 | GPL-3.0 | https://github.com/nmrugg/stockfish.js |
| Stockfish | 19 | GPL-3.0 | https://github.com/official-stockfish/Stockfish |
| chess.js | 1.4.0 | BSD-2-Clause | https://github.com/jhlywa/chess.js |

The public source snapshot for each XChess release includes the exact source archives of chessground, Stockfish.js and Stockfish, with checksums in `THIRD_PARTY_SOURCES.md`. Opening and puzzle data from Lichess are CC0.

The 225 coach voice clips in `public/voices/v1` were synthesised for XChess with Gemini 2.5 Flash TTS through OpenRouter, from text lines written for the app. They are audio assets separate from the XChess code.
