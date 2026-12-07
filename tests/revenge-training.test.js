import { expect, test } from 'bun:test'
import { createRevengeTraining, restoreRevengeCheckpoint } from '../src/core/revenge-training.js'

const DAY = 86400000
const position = (id, cat = 'tactics', theme = 'pin', rating = 600) => ({ id, cat, rating, themes: [theme], moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] })
const attempt = (puzzle, clean, at, extra = {}) => ({
  ref: puzzle.id, cat: puzzle.cat, rating: puzzle.rating, theme: puzzle.themes[0],
  result: clean ? 'solved' : 'failed', errors: clean ? 0 : 3, at, ...extra,
})
const chooseFirst = { random: () => 0 }

test('a fresh success raises the focus rating, a first failure lowers it, and help or repeats do neither', () => {
  const a = position('a')
  const b = position('b')
  const c = position('c')
  const training = createRevengeTraining([a, b, c])
  expect(training.target(a, 'pin')).toBe(600)
  training.record(attempt(a, false, DAY))
  const afterError = training.target(a, 'pin')
  expect(afterError).toBeLessThan(600)
  training.record(attempt(a, true, DAY + 1))
  training.record(attempt(b, true, DAY + 2, { aided: true }))
  expect(training.target(a, 'pin')).toBe(afterError)
  training.record(attempt(c, true, DAY + 3))
  expect(training.target(a, 'pin')).toBeGreaterThan(afterError)
})

test('repeated mistakes focus fresh boards and three of four clean novel attempts free the focus', () => {
  const pins = Array.from({ length: 12 }, (_, i) => position('pin-' + i))
  const forks = Array.from({ length: 8 }, (_, i) => position('fork-' + i, 'tactics', 'fork'))
  const defense = position('defense', 'defense', 'defensiveMove')
  const training = createRevengeTraining([...forks, ...pins, defense], [
    attempt(forks[0], false, 1), attempt(forks[1], false, 2),
    attempt(pins[0], false, 3), attempt(pins[1], false, 4), attempt(pins[2], false, 5),
  ])
  const focused = training.choose({ turn: 1, now: DAY, ...chooseFirst })
  expect(focused.skill).toBe('pin')
  expect(focused.puzzle).toBe(pins[3])
  for (let i = 3; i <= 5; i++) training.record(attempt(pins[i], true, DAY + i))
  expect(training.choose({ turn: 2, now: DAY * 2, ...chooseFirst }).skill).toBe('fork')
})

test('reviews are due after 1, 3 and 7 days, restart after a mistake, then retire', () => {
  const a = position('a')
  const pool = [a, position('b'), position('c')]
  const training = createRevengeTraining(pool, [attempt(a, false, DAY)])
  const draw = (now) => training.choose({ turn: 3, now, ...chooseFirst }).puzzle.id
  expect(draw(DAY * 2 - 1)).not.toBe('a')
  expect(draw(DAY * 2)).toBe('a')
  training.record(attempt(a, true, DAY * 2))
  expect(draw(DAY * 5 - 1)).not.toBe('a')
  expect(draw(DAY * 5)).toBe('a')
  training.record(attempt(a, false, DAY * 5))
  expect(draw(DAY * 6)).toBe('a')
  training.record(attempt(a, true, DAY * 6))
  training.record(attempt(a, true, DAY * 9))
  expect(draw(DAY * 16 - 1)).not.toBe('a')
  expect(draw(DAY * 16)).toBe('a')
  training.record(attempt(a, true, DAY * 16))
  expect(draw(DAY * 50)).not.toBe('a')
})

test('the loop survives exhaustion and only recycles the oldest when there are no fresh boards', () => {
  const pool = Array.from({ length: 53 }, (_, i) => position('id-' + i, 'defense', 'defensiveMove'))
  const training = createRevengeTraining(pool)
  const seen = new Set()
  let previous = null
  for (let turn = 0; turn < 120; turn++) {
    const next = training.choose({ turn, previous, now: DAY + turn, ...chooseFirst }).puzzle
    expect(next.id).not.toBe(previous)
    if (turn < 53) expect(seen.has(next.id)).toBe(false)
    seen.add(next.id)
    training.record(attempt(next, true, DAY + turn))
    previous = next.id
  }
  expect(seen.size).toBe(53)
})

test('a saved board resumes exactly once, at a valid player turn', () => {
  const puzzle = position('a')
  const checkpoint = { puzzleId: 'a', attemptId: 'session-a', skill: 'pin', index: 3, errors: 2, hints: 1, startedAt: DAY }
  expect(restoreRevengeCheckpoint([puzzle], [], checkpoint)).toEqual({ ...checkpoint, puzzle })
  expect(restoreRevengeCheckpoint([puzzle], [{ revengeAttempt: 'session-a' }], checkpoint)).toBeNull()
  expect(restoreRevengeCheckpoint([puzzle], [], { ...checkpoint, index: 2 })).toBeNull()
  expect(restoreRevengeCheckpoint([puzzle], [], { ...checkpoint, puzzleId: 'deleted' })).toBeNull()
})
