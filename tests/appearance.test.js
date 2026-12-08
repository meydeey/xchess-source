import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import {
  appearanceBoards, appearanceDefaults, appearanceName, appearanceSets, BOARD_GROUPS, boardImageUrl, normalizeAppearance,
  PIECE_GROUPS, PIECE_KEYS, pieceImageUrl, resolveAppearance,
} from '../src/core/appearance.js'
import { makeEvent, replayJournal } from '../src/core/journal.js'
import { LOCALES } from '../src/i18n.js'

const publicFile = (url) => new URL(`../public${url}`, import.meta.url)

describe('board appearance', () => {
  test('the catalogue ships 40 boards and 20 piece sets with every asset', () => {
    expect(appearanceBoards.size).toBe(40)
    expect(appearanceSets.size).toBe(20)
    for (const board of appearanceBoards.values()) {
      expect(BOARD_GROUPS).toContain(board.source)
      expect(board.light).toMatch(/^#[0-9a-f]{6}$/)
      expect(board.dark).toMatch(/^#[0-9a-f]{6}$/)
      expect(board.licence).toBeTruthy()
      for (const locale of LOCALES) expect(appearanceName(board, locale)).toBeTruthy()
      if (board.image) expect(existsSync(publicFile(boardImageUrl(board)))).toBe(true)
    }
    for (const set of appearanceSets.values()) {
      expect(PIECE_GROUPS).toContain(set.group)
      expect(set.licence).toBeTruthy()
      for (const locale of LOCALES) expect(appearanceName(set, locale)).toBeTruthy()
      for (const key of PIECE_KEYS) expect(existsSync(publicFile(pieceImageUrl(set.id, key)))).toBe(true)
    }
  })

  test('no shipped set carries a non-commercial licence', () => {
    for (const { licence } of [...appearanceBoards.values(), ...appearanceSets.values()]) expect(licence).not.toMatch(/NC/)
  })

  test('the offline web app precaches every board image and piece', () => {
    const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
    for (const board of appearanceBoards.values()) if (board.image) expect(worker).toContain(`'${board.id}.${board.image}'`)
    for (const set of appearanceSets.keys()) expect(worker).toContain(`'${set}'`)
  })

  test('retired identifiers, legacy themes and colour overrides fall back to the defaults', () => {
    expect(appearanceDefaults).toEqual({ board: 'wood4', pieces: 'cburnett', size: 92, coords: true, shadow: false })
    expect(resolveAppearance({ boardTheme: 'club' })).toEqual(appearanceDefaults)
    expect(normalizeAppearance({ board: 'legacy:passage', pieces: 'standard' })).toEqual(appearanceDefaults)
    expect(normalizeAppearance({
      board: 'venato', pieces: 'neon', size: 106, textures: false,
      squares: { light: '#ffffff', dark: '#000000' }, tints: { light: '#123456', dark: '#654321' },
    })).toEqual(appearanceDefaults)
    expect(normalizeAppearance(null)).toEqual(appearanceDefaults)
  })

  test('journal replay keeps the chosen board, pieces and display options', () => {
    const style = { board: 'xc-carrare', pieces: 'xc-relief', size: 82, coords: false, shadow: true }
    const saved = makeEvent('setting', { key: 'boardAppearance', value: style }, 'device')
    const { settings } = replayJournal([saved])
    expect(resolveAppearance(settings)).toEqual(style)
  })
})
