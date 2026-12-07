import { appearanceBoards, appearanceSets, contrastInk } from '../core/appearance.js'
import { BOARD_MATERIALS, BOARD_GRAIN, FLAT_ART, PIECE_IMAGES } from './appearance-art.js'

const roleNames = ['p', 'r', 'n', 'b', 'q', 'k']
const sides = ['w', 'b']

export function appearancePieceColors(appearance) {
  const [light, dark] = appearanceSets.get(appearance.pieces)?.colors ?? ['#fff8e8', '#1c1c1e']
  return appearance.tints ?? { light, dark }
}

export function applyAppearance(host, appearance) {
  const board = appearanceBoards.get(appearance.board)
  host.dataset.boardAppearance = ''
  host.dataset.boardTheme = appearance.legacy
  const colors = appearance.squares ?? board
  const light = colors?.light
  const dark = colors?.dark
  const [lightPhoto, darkPhoto] = board?.photos ?? []
  const textured = Boolean(board && appearance.textures)
  const values = {
    'sq-light': light,
    'sq-dark': dark,
    'board-rim': board?.edge,
    'board-rim-width': board ? '3px' : null,
    'board-grain': textured ? BOARD_MATERIALS[darkPhoto] : board ? 'none' : null,
    'appearance-tiles': textured ? '""' : 'none',
    'appearance-grain': textured ? BOARD_GRAIN[board.surface] || 'none' : 'none',
    'appearance-light-photo': textured ? BOARD_MATERIALS[lightPhoto] || 'none' : 'none',
    'appearance-dark-photo': textured ? BOARD_MATERIALS[darkPhoto] || 'none' : 'none',
    'appearance-coord-light': light ? contrastInk(light) : null,
    'appearance-coord-dark': dark ? contrastInk(dark) : null,
    'appearance-coords': appearance.coords ? 'flex' : 'none',
    'appearance-piece-size': appearance.size + '%',
  }
  const flat = FLAT_ART[appearance.pieces]
  const images = PIECE_IMAGES[appearance.pieces]
  const tints = appearancePieceColors(appearance)

  for (const side of sides) {
    const tint = side === 'w' ? tints.light : tints.dark
    values['appearance-' + side + '-tint'] = appearance.tints && !flat ? tint : 'transparent'
    values['appearance-' + side + '-overlay'] = appearance.tints && !flat ? '""' : 'none'
    for (const role of roleNames) {
      const id = side + role
      const source = flat
        ? flat[id].replace(/var\(--piece-(paint|ink),([^)]+)\)/g, (_, kind, fallback) =>
          appearance.tints ? (kind === 'paint' ? tint : contrastInk(tint)) : fallback)
        : null
      const url = source
        ? 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' + source + '</svg>')
        : images[id]
      values['appearance-' + id] = 'url("' + url + '")'
    }
  }
  for (const [name, value] of Object.entries(values)) {
    if (value == null) host.style.removeProperty('--' + name)
    else host.style.setProperty('--' + name, value)
  }
}
