import { describe, expect, test } from 'bun:test'
import selection from '../catalog/selection.json'
import openings from '../catalog/openings.json'
import fullIndex from '../catalog/full-index.json'
import { openingsRedesignMessages } from '../src/i18n-redesign-openings.js'
import { buildIndex, filterOpenings, nextLines, reviewState, sortOpenings, styleOf } from '../src/core/opening-search.js'

const canonicalId = (id) => fullIndex.entries[id]?.alias ?? id
const index = buildIndex({ selection, openings, canonicalId })
const ids = (options) => filterOpenings(index, options).map((o) => o.id)

describe('opening search', () => {
  test('every catalogue opening is reachable once, under its canonical id', () => {
    const indexed = new Set(index.map((o) => o.id))
    expect(indexed.size).toBe(index.length)
    for (const o of openings) expect(indexed.has(canonicalId(o.id))).toBe(true)
    for (const o of selection) expect(indexed.has(o.id)).toBe(true)
  })
  test('finds a French name, a Lichess name, an ECO code and moves', () => {
    expect(ids({ q: 'defense slave' })).toContain('defense-slave')
    expect(ids({ q: 'London System' })).toContain('systeme-de-londres')
    expect(ids({ q: 'NAJDORF' })).toContain('sicilienne-najdorf')
    expect(ids({ q: 'l’éléphant' })).toContain('gambit-de-l-elephant')
    expect(ids({ q: 'Bogo-Indian' }).length).toBeGreaterThan(1)
    for (const id of ['B12', 'A00', 'E99']) expect(filterOpenings(index, { q: id }).length).toBeGreaterThan(0)
    const b12 = openings.filter((o) => o.eco === 'B12').map((o) => canonicalId(o.id))
    for (const id of b12) expect(ids({ q: 'B12' })).toContain(id)
    expect(ids({ q: 'e4 e5 Nf3 Nc6 Bc4 Bc5' })).toContain('partie-italienne')
  })
  test('the 3 situations split the selection without overlap', () => {
    const groups = ['white', 'e4', 'd4'].map((situation) => ids({ tier: 'selection', situation }))
    expect(groups.flat().length).toBe(selection.length)
    expect(new Set(groups.flat()).size).toBe(selection.length)
  })
  test('a gambit or an attack wins over the defence it belongs to', () => {
    expect(styleOf({ name: 'Caro-Kann Defense: Alien Gambit' })).toBe('gambit')
    expect(styleOf({ name: 'King\'s Gambit: Falkbeer Defense' })).toBe('gambit')
    expect(styleOf({ name: 'Caro-Kann Defense: Panov Attack' })).toBe('gambit')
    expect(styleOf({ name: 'Queen\'s Gambit Declined: Exchange Variation' })).toBe('classique')
    expect(styleOf({ name: 'French Defense' })).toBe('classique')
    expect(styleOf({ name: 'Amar Opening' })).toBe(null)
    for (const o of selection) expect(styleOf(o)).toBe(o.family)
  })
  test('lists, difficulty and family combine', () => {
    expect(ids({ ids: ['gambit-dame', 'defense-slave'], side: 'white' })).toEqual(['gambit-dame'])
    expect(ids({ tier: 'selection', family: 'exotique' }).length).toBe(7)
    expect(ids({ ids: ['gambit-dame', 'defense-slave'], difficulty: '2', difficultyOf: (o) => o.id === 'gambit-dame' ? 2 : null })).toEqual(['gambit-dame'])
  })
  test('missing values stay last in both directions', () => {
    const list = [{ v: null }, { v: 1 }, { v: 2 }]
    expect(sortOpenings(list, (o) => o.v, 1).map((o) => o.v)).toEqual([1, 2, null])
    expect(sortOpenings(list, (o) => o.v, -1).map((o) => o.v)).toEqual([2, 1, null])
  })
  test('filtering the full catalogue stays instant', () => {
    const start = performance.now()
    for (let i = 0; i < 20; i++) filterOpenings(index, { q: 'variation' })
    expect((performance.now() - start) / 20).toBeLessThan(20)
  })
})

describe('repertoire status', () => {
  test('follows real due dates', () => {
    expect(reviewState({}, 100)).toBe('fresh')
    expect(reviewState({ a: { due: 100 } }, 100)).toBe('due')
    expect(reviewState({ a: { due: 101 } }, 100)).toBe('ok')
    expect(reviewState({ gone: { due: 1 } }, 100, [{ id: 'a' }])).toBe('fresh')
  })
  test('announces the same next line as the trainer: due, then fresh, then upcoming', () => {
    const lines = [{ id: 'later', moves: ['e4'] }, { id: 'long', moves: ['e4', 'e5'] }, { id: 'short', moves: ['d4'] }, { id: 'due', moves: ['c4'] }]
    const progress = { later: { due: 900, lastErrors: 0 }, due: { due: 50, lastErrors: 0 } }
    expect(nextLines(lines, progress, 9, 100).map((l) => l.id)).toEqual(['due', 'short', 'long', 'later'])
  })
})

test('the 42 descriptions exist in every language', () => {
  const chosen = selection.filter((o) => openingsRedesignMessages.fr[`rd.openings.desc.${o.id}`])
  expect(chosen.length).toBe(42)
  for (const messages of Object.values(openingsRedesignMessages)) {
    expect(Object.keys(messages).filter((key) => key.startsWith('rd.openings.desc.')).length).toBe(42)
    for (const text of Object.values(messages)) expect(text).not.toContain('\u2014')
  }
})
