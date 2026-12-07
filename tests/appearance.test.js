import { describe, expect, test } from 'bun:test'
import { appearanceBoards, appearanceDefaults, appearancePresets, appearanceSets, normalizeAppearance, resolveAppearance } from '../src/core/appearance.js'
import { makeEvent, replayJournal } from '../src/core/journal.js'
import { FLAT_ART, PIECE_IMAGES } from '../src/ui/appearance-art.js'

describe('board appearance', () => {
  const available = ['current', 'club']

  test('presets and pieces have the assets shipped with the approved catalog', () => {
    expect(appearanceBoards.size).toBe(20)
    expect(appearanceSets.size).toBe(16)
    expect(appearancePresets.length).toBe(12)
    for (const { board, pieces } of appearancePresets) {
      expect(appearanceBoards.has(board)).toBe(true)
      expect(appearanceSets.has(pieces)).toBe(true)
    }
    for (const id of appearanceSets.keys()) {
      for (const side of 'wb') {
        for (const role of 'prnbqk') expect((FLAT_ART[id] ?? PIECE_IMAGES[id])[side + role]).toBeTruthy()
      }
    }
  })

  test('legacy settings and locked rewards keep their original behavior', () => {
    expect(resolveAppearance({ boardTheme: 'club' }, available)).toEqual({ ...appearanceDefaults, legacy: 'club' })
    expect(resolveAppearance({ boardTheme: 'passage' }, available).legacy).toBe('current')
    expect(normalizeAppearance({ board: 'legacy:passage' }, available).board).toBeNull()
    expect(normalizeAppearance({ board: 'legacy:passage' }, [...available, 'passage']).board).toBe('legacy:passage')
    expect(normalizeAppearance({ board: 'club' }, available).board).toBe('club')
  })

  test('invalid colors and unrecognized selections fall back safely', () => {
    expect(normalizeAppearance({
      board: 'missing', pieces: 'missing', size: 106,
      squares: { light: '#FFFFFF', dark: 'var(--x)' }, tints: { light: 'red', dark: '#123456' },
    }, available)).toEqual(appearanceDefaults)
  })

  test('journal replay keeps the full appearance in a single setting', () => {
    const style = {
      board: 'ultraviolet', pieces: 'venato', size: 82, textures: false, coords: false,
      squares: { light: '#ffb0c0', dark: '#324690' }, tints: { light: '#afa978', dark: '#004090' },
    }
    const saved = makeEvent('setting', { key: 'boardAppearance', value: style }, 'device')
    const { settings } = replayJournal([saved])
    expect(resolveAppearance(settings, available)).toEqual({ ...style, legacy: 'current' })
  })
})
