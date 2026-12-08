import { appearanceBoards, boardImageUrl, PIECE_KEYS, pieceImageUrl } from '../core/appearance.js'

const FLAT = 'conic-gradient(var(--sq-dark) 0 90deg, var(--sq-light) 90deg 180deg, var(--sq-dark) 180deg 270deg, var(--sq-light) 270deg 360deg)'

// Sets the CSS variables read by src/appearance.css on `host` (the document, or a preview).
export function applyAppearance(host, appearance) {
  const board = appearanceBoards.get(appearance.board)
  const image = boardImageUrl(board)
  host.dataset.boardAppearance = ''
  if (appearance.shadow) host.dataset.pieceShadow = ''
  else delete host.dataset.pieceShadow
  const values = {
    'sq-light': board.light,
    'sq-dark': board.dark,
    'appearance-board-image': image ? `url("${image}")` : FLAT,
    'appearance-board-size': image ? '100% 100%' : '25% 25%',
    // Each coordinate takes the colour of the opposite square, as on Lichess.
    'appearance-coord-light': board.dark,
    'appearance-coord-dark': board.light,
    'appearance-coords': appearance.coords ? 'flex' : 'none',
    'appearance-piece-size': appearance.size + '%',
  }
  for (const key of PIECE_KEYS) values['appearance-' + key.toLowerCase()] = `url("${pieceImageUrl(appearance.pieces, key)}")`
  for (const [name, value] of Object.entries(values)) host.style.setProperty('--' + name, value)
}
