import { expect, test } from 'bun:test'
import { OPENING_GUIDES, openingCategory, suggestedOpening } from '../src/core/opening-practice.js'
import selection from '../catalog/selection.json'

test('classifies named themes and lets the specific variation take precedence', () => {
  expect(openingCategory({ name: 'Caro-Kann Defense: Alien Gambit' })).toBe('attack')
  expect(openingCategory({ name: 'Italian Game: Two Knights Defense, Fried Liver Attack' })).toBe('attack')
  expect(openingCategory({ name: "Queen's Gambit Declined: Exchange Variation" })).toBe('defense')
  expect(openingCategory({ name: 'Sicilienne Dragon', lichessName: 'Sicilian Defense: Dragon Variation' })).toBe('defense')
  expect(openingCategory({ name: 'Attaque Jobava-Londres', lichessName: 'Rapport-Jobava System' })).toBe('attack')
  expect(openingCategory({ name: 'Italian Game: Giuoco Piano', side: 'black' })).toBe('other')
})

test('the style shortcuts contain playable picks from the matching categories', () => {
  const pick = (id) => selection.find((opening) => opening.id === id)
  for (const id of OPENING_GUIDES.attack) expect(openingCategory(pick(id))).toBe('attack')
  const defenses = OPENING_GUIDES.solidBlack.map(pick)
  for (const opening of defenses) {
    expect(opening.side).toBe('black')
    expect(openingCategory(opening)).toBe('defense')
  }
  expect(new Set(defenses.map(({ moves }) => moves[0]))).toEqual(new Set(['e4', 'd4']))
})

test('the shortlist has four well-known openings per side', () => {
  const picks = OPENING_GUIDES.classics.map((id) => selection.find((opening) => opening.id === id))
  expect(new Set(picks).size).toBe(8)
  expect(picks.filter(({ side }) => side === 'white')).toHaveLength(4)
  expect(picks.filter(({ side }) => side === 'black')).toHaveLength(4)
})

test('rotates among unplayed openings suited to the rating, with a fallback', () => {
  const selection = [
    { id: 'italian', provisionalLevel: 'debutant', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'] },
    { id: 'london', provisionalLevel: 'debutant', moves: ['d4', 'd5', 'Bf4'] },
    { id: 'scandinavian', provisionalLevel: 'debutant', moves: ['e4', 'd5'] },
    { id: 'scotch', provisionalLevel: 'intermediaire', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'] },
  ]
  const available = { selection, band: 'debutant', progress: {}, repertoire: [] }
  const first = suggestedOpening({ ...available, day: '2026-11-28' })
  const next = suggestedOpening({ ...available, day: '2026-11-29' })
  expect(first.id).not.toBe(next.id)
  expect(first.provisionalLevel).toBe('debutant')
  const progress = { italian: { e4: { runs: 54 } } }
  expect(suggestedOpening({ ...available, progress, repertoire: ['london'], day: '2026-11-28' }).id).toBe('scandinavian')
  expect(suggestedOpening({ ...available, progress, repertoire: ['london', 'scandinavian'] }).id).toBe('scotch')
  expect(suggestedOpening({ ...available, repertoire: selection.map(({ id }) => id) })).toBeNull()
})
