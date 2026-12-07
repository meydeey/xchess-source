import catalog from './appearance-catalog.json'
import { BOARD_THEMES, equippedBoardTheme } from './board-themes.js'

export const appearanceBoards = new Map(catalog.boards.map((board) => [board.id, board]))
export const appearanceSets = new Map(catalog.sets.map((set) => [set.id, set]))
export const appearancePresets = catalog.presets
export const appearanceDefaults = {
  board: null, pieces: 'standard', squares: null, tints: null, size: 100, textures: true, coords: true,
}

const validHex = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const palette = (value) => (validHex(value?.light) && validHex(value?.dark) ? { light: value.light, dark: value.dark } : null)

export function normalizeAppearance(value = {}, availableThemes = BOARD_THEMES) {
  const { board, pieces, squares, tints, size, textures, coords } = value ?? {}
  const legacy = typeof board === 'string' && board.startsWith('legacy:') && availableThemes.includes(board.slice(7))
  return {
    board: appearanceBoards.has(board) || legacy ? board : appearanceDefaults.board,
    pieces: appearanceSets.has(pieces) ? pieces : appearanceDefaults.pieces,
    squares: palette(squares),
    tints: palette(tints),
    size: Number.isInteger(size) && size >= 75 && size <= 105 ? size : appearanceDefaults.size,
    textures: textures !== false,
    coords: coords !== false,
  }
}

export function resolveAppearance(settings, availableThemes) {
  const appearance = normalizeAppearance(settings.boardAppearance, availableThemes)
  const legacy = appearance.board?.startsWith('legacy:') ? appearance.board.slice(7) : equippedBoardTheme(settings, availableThemes)
  return { ...appearance, legacy }
}

export function contrastInk(hex) {
  const luminance = [1, 3, 5].reduce((total, i, channel) => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255
    return total + (value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][channel]
  }, 0)
  return luminance > .179 ? '#111014' : '#fffaf0'
}
