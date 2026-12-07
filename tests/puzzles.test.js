import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { MATE_LEVEL_MINIMUMS, mateLevelOf, mateMoves, playUci, puzzleStart, selectPuzzle } from '../src/core/puzzles.js'

const mate = { id: 'mate', fen: '3q1k2/pp6/2p1B1Qp/2Pp4/3b4/7P/P4PP1/6K1 b - - 1 32', moves: ['d8e7', 'g6g8'], themes: ['mateIn1'], cat: 'attack', rating: 900 }
const control = { id: 'control', fen: '8/p6R/kp6/8/1PK2n2/7p/7r/8 b - - 5 45', moves: ['h2e2', 'b4b5', 'a6a5', 'h7a7'], themes: ['mateIn2'], cat: 'attack', rating: 899, control: true }

describe('exercices', () => {
  test('le pack livré respecte son index et couvre les catégories', () => {
    const index = JSON.parse(readFileSync(new URL('../public/packs/index.json', import.meta.url)))
    expect(index.packs).toHaveLength(6)
    const ids = new Set()
    const sourceIds = new Set()
    for (const manifest of index.packs) {
      const content = readFileSync(new URL(`../public/packs/${manifest.file}`, import.meta.url))
      const pack = JSON.parse(content)
      expect(content.length).toBe(manifest.bytes)
      expect(createHash('sha256').update(content).digest('hex')).toBe(manifest.sha256)
      expect(pack.puzzles.length).toBe(manifest.count)
      for (const puzzle of pack.puzzles) {
        expect(ids.has(puzzle.id)).toBe(false)
        ids.add(puzzle.id)
        const sourceId = puzzle.id.split('@')[0]
        if (manifest.mode || manifest.minRating === 2800) expect(sourceIds.has(sourceId)).toBe(false)
        sourceIds.add(sourceId)
      }
      if (manifest.mode === 'mate1') {
        expect(pack.puzzles).toHaveLength(7200)
      } else if (manifest.mode === 'general') {
        expect(pack.puzzles.length).toBeGreaterThanOrEqual(20000)
        expect(pack.puzzles.every((p) => p.rating >= 400 && p.rating <= 3000 && !p.themes.includes('mateIn1'))).toBe(true)
      } else if (manifest.minRating === 2800) {
        expect(pack.puzzles).toHaveLength(1600)
        expect(pack.puzzles.every((p) => p.rating >= 2800 && p.rating <= 3000)).toBe(true)
        for (const cat of ['attack', 'defense', 'technique', 'tactics']) {
          expect(pack.puzzles.some((p) => p.cat === cat && p.rating === 3000)).toBe(true)
        }
      } else if (manifest.minRating) {
        expect(pack.puzzles.every((p) => p.rating >= 1700 && p.rating < 2800)).toBe(true)
        expect(Object.values(pack.header.coverage).every((count) => count >= 100)).toBe(true)
      } else if (manifest.file === 'puzzles-2026-09.json') {
        expect(pack.puzzles).toHaveLength(10537)
        expect(pack.puzzles.every((p) => p.id.endsWith('@2026-09'))).toBe(true)
        expect(Object.values(pack.header.coverage).every((count) => count >= 2000)).toBe(true)
      } else {
        expect(pack.puzzles.length).toBeGreaterThanOrEqual(2583)
      }
    }
    expect(ids.size).toBeGreaterThanOrEqual(16000)
    const themes = ['fork', 'pin', 'hangingPiece', 'defensiveMove', 'mateIn1', 'mateIn2', 'promotion', 'endgame', 'skewer', 'discoveredAttack']
    const all = index.packs.flatMap((manifest) => JSON.parse(readFileSync(new URL(`../public/packs/${manifest.file}`, import.meta.url))).puzzles)
    for (const theme of themes) expect(all.filter((p) => p.themes.includes(theme)).length).toBeGreaterThanOrEqual(500)
    for (const puzzle of all.filter((p) => p.themes.includes('mateIn1'))) {
      const chess = new Chess(puzzleStart(puzzle).fen)
      expect(playUci(chess, puzzle.moves[1])).toBeTruthy()
      expect(chess.isCheckmate()).toBe(true)
    }
  })
  test('new exercise boards are legal, distinct and expand coverage near beginner and expert ratings', () => {
    const { packs } = JSON.parse(readFileSync(new URL('../public/packs/index.json', import.meta.url)))
    const positions = new Set()
    for (const { file, mode } of packs) {
      const { puzzles } = JSON.parse(readFileSync(new URL(`../public/packs/${file}`, import.meta.url)))
      for (const puzzle of puzzles) {
        const chess = new Chess(puzzle.fen)
        const start = playUci(chess, puzzle.moves[0])
        if (mode === 'general') expect(start).toBeTruthy()
        if (!start) continue
        const position = chess.fen().split(' ', 4).join(' ')
        if (mode === 'general') {
          expect(positions.has(position)).toBe(false)
          for (const uci of puzzle.moves.slice(1)) expect(playUci(chess, uci)).toBeTruthy()
        }
        positions.add(position)
      }
    }
    const { puzzles } = JSON.parse(readFileSync(new URL('../public/packs/puzzles-coverage-2026-12.json', import.meta.url)))
    const beginner = puzzles.filter(({ rating }) => rating >= 540 && rating <= 660)
    expect(beginner.filter(({ cat }) => cat === 'defense').length).toBeGreaterThanOrEqual(125)
    expect(beginner.filter(({ themes }) => themes.includes('pin')).length).toBeGreaterThanOrEqual(120)
    const expert = puzzles.filter(({ rating }) => rating >= 2940)
    expect(expert.filter(({ themes }) => themes.includes('fork')).length).toBeGreaterThanOrEqual(35)
    expect(expert.filter(({ themes }) => themes.includes('pin')).length).toBeGreaterThanOrEqual(35)
  }, 20000)
  test('all new mate boards are distinct and equally distributed by rating band and color', () => {
    const packs = JSON.parse(readFileSync(new URL('../public/packs/index.json', import.meta.url))).packs
    const positions = new Set()
    const coverage = new Map()
    for (const { file, mode } of packs) {
      const { puzzles } = JSON.parse(readFileSync(new URL(`../public/packs/${file}`, import.meta.url)))
      for (const puzzle of puzzles.filter((item) => item.themes.includes('mateIn1'))) {
        const { fen, side } = puzzleStart(puzzle)
        const key = fen.split(' ', 4).join(' ')
        if (mode === 'mate1') {
          expect(positions.has(key)).toBe(false)
          expect(puzzle.moves).toHaveLength(2)
          const band = `${mateLevelOf(puzzle.rating)}:${side}`
          coverage.set(band, (coverage.get(band) ?? 0) + 1)
        }
        positions.add(key)
      }
    }
    expect(coverage.size).toBe(MATE_LEVEL_MINIMUMS.length * 2)
    expect([...coverage.values()].every((count) => count === 600)).toBe(true)
  })
  test('le coup adverse est joué avant que le joueur réponde', () => {
    const start = puzzleStart(mate)
    expect(start.side).toBe('white')
    expect(start.lastMove).toEqual(['d8', 'e7'])
  })
  test('les nouvelles positions conservent des coups légaux', () => {
    const pack = JSON.parse(readFileSync(new URL('../public/packs/puzzles-motifs-2026-10.json', import.meta.url)))
    for (const puzzle of pack.puzzles) {
      const chess = new Chess(puzzle.fen)
      for (const uci of puzzle.moves) {
        expect(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })).toBeTruthy()
      }
    }
  })
  test('tirage par catégorie, proche de la cote, sans répétition récente', () => {
    const pool = [mate, { ...mate, id: 'other', rating: 1300 }, { ...mate, id: 'def', cat: 'defense' }]
    expect(selectPuzzle(pool, { mode: 'attack', target: 900, recent: ['mate'], random: () => 0 }).id).toBe('other')
    expect(selectPuzzle(pool, { mode: 'defense', random: () => 0 }).id).toBe('def')
  })
  test('le tirage explore largement les positions adaptées au niveau', () => {
    const pool = Array.from({ length: 300 }, (_, i) => ({ ...mate, id: `variety-${i}`, rating: i < 30 ? 800 : 950 }))
    expect(selectPuzzle(pool, { mode: 'attack', target: 800, random: () => 0.9 }).rating).toBe(950)
    const recent = pool.slice(0, 299).map((item) => item.id)
    expect(selectPuzzle(pool, { mode: 'attack', target: 800, recent, random: () => 0 })?.id).toBe('variety-299')
  })
  test('Mat en 1 ne propose jamais un contrôle ni une solution qui ne mate pas', () => {
    const wrongTag = { ...control, id: 'wrong-tag', themes: ['mateIn1'], control: false }
    const wrongSolution = { ...mate, id: 'wrong-solution', moves: ['d8e7', 'g6g7'] }
    const pool = [control, wrongTag, wrongSolution, mate]
    expect(mateMoves(puzzleStart(control).fen)).toEqual([])
    for (const turn of [0, 4, 9]) {
      expect(selectPuzzle(pool, { mode: 'mate1', target: 899, turn, random: () => 0 })?.id).toBe('mate')
    }
    expect(selectPuzzle(pool, { mode: 'mate1', recent: ['mate'], random: () => 0 })?.id).toBe('mate')
    expect(selectPuzzle([control, wrongTag, wrongSolution], { mode: 'mate1', random: () => 0 })).toBeNull()
  })
  test('mat en 1 détecté par tous les coups légaux', () => {
    const chess = new Chess()
    for (const san of ['f3', 'e5', 'g4']) chess.move(san)
    expect(mateMoves(chess.fen())).toContain('d8h4')
  })
})
