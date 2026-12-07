import { describe, expect, test } from 'bun:test'
import { deriveMateTraining, derivePuzzleTraining, deriveThemeTraining, glickoPuzzleResult, trainingTarget, chooseTrainingPuzzle, needsPuzzleGuidance } from '../src/core/puzzle-training.js'

const event = (ref, cat, rating, result, errors = 0, at = 0, aided = false) => ({ ref, cat, rating, result, errors, at, aided })
const puzzle = (id, cat, rating) => ({ id, cat, rating, themes: ['fork'] })

describe('adaptive puzzle training', () => {
  test('a first clean success raises the category rating; a first error lowers it', () => {
    const start = { rating: 1000, rd: 350, volatility: 0.06 }
    expect(glickoPuzzleResult(start, 1000, true).rating).toBeGreaterThan(1000)
    expect(glickoPuzzleResult(start, 1000, false).rating).toBeLessThan(1000)
  })

  test('helped and repeated positions never change the training rating', () => {
    const attempts = [
      event('a', 'tactics', 900, 'solved', 0, 1),
      event('a', 'tactics', 900, 'failed', 3, 2),
      event('b', 'tactics', 900, 'solved', 0, 3, true),
    ]
    const result = derivePuzzleTraining(attempts)
    expect(result.tactics.count).toBe(1)
    expect(result.tactics.rating).toBeGreaterThan(1000)
  })

  test('a wrong first move counts as failure even when the player later solves the position', () => {
    const result = derivePuzzleTraining([event('a', 'defense', 1000, 'solved', 1, 1)])
    expect(result.defense.rating).toBeLessThan(1000)
  })

  test('starts at the declared level and adjusts in both directions from the first rated result', () => {
    const settings = { elo: 400, source: 'chesscom' }
    const start = derivePuzzleTraining([], settings)
    expect(trainingTarget(start.tactics)).toBe(600)
    const win = derivePuzzleTraining([event('win', 'tactics', 600, 'solved')], settings)
    expect(trainingTarget(win.tactics)).toBeGreaterThan(600)
    expect(win.defense.rating).toBe(600)
    const loss = derivePuzzleTraining([event('loss', 'tactics', 600, 'solved', 1)], settings)
    expect(trainingTarget(loss.tactics)).toBeLessThan(600)
  })

  test('returns a failed position after 3 other attempts in mixed practice', () => {
    const attempts = [
      event('miss', 'tactics', 800, 'failed', 3, 1),
      event('one', 'attack', 800, 'solved', 0, 2),
      event('two', 'defense', 800, 'solved', 0, 3),
      event('three', 'technique', 800, 'solved', 0, 4),
    ]
    const puzzles = [puzzle('miss', 'tactics', 800), puzzle('fresh', 'tactics', 800)]
    const choice = chooseTrainingPuzzle(puzzles, { mode: 'mixed', attempts, turn: 3, recent: [], elo: 600, source: 'chesscom', random: () => 0 })
    expect(choice?.id).toBe('miss')
  })

  test('the mate-in-one theme skips mislabeled positions and failed-position retries without a mate', () => {
    const mate = {
      ...puzzle('mate', 'attack', 900), themes: ['mateIn1'],
      fen: '3q1k2/pp6/2p1B1Qp/2Pp4/3b4/7P/P4PP1/6K1 b - - 1 32', moves: ['d8e7', 'g6g8'],
    }
    const miss = {
      ...puzzle('miss', 'attack', 899), themes: ['mateIn1'],
      fen: '8/p6R/kp6/8/1PK2n2/7p/7r/8 b - - 5 45', moves: ['h2e2', 'b4b5', 'a6a5', 'h7a7'],
    }
    const attempts = [event('miss', 'attack', 899, 'failed', 3, 1),
      event('one', 'attack', 900, 'solved', 0, 2),
      event('two', 'defense', 900, 'solved', 0, 3),
      event('three', 'technique', 900, 'solved', 0, 4)]
    expect(chooseTrainingPuzzle([miss, mate], { theme: 'mateIn1', attempts, turn: 3, random: () => 0 })?.id).toBe('mate')
    expect(chooseTrainingPuzzle([miss, mate], { theme: 'mateIn1', attempts: [event('mate', 'attack', 900, 'solved')], random: () => 0 })?.id).toBe('mate')
    const mateInTwo = { ...miss, id: 'mate-in-two', themes: ['mateIn2'], control: true }
    expect(chooseTrainingPuzzle([mate, mateInTwo], { theme: 'mateIn2', random: () => 0 })?.id).toBe('mate-in-two')
  })

  test('mate rating is separate, changes with results, and ignores hints and repeats', () => {
    const win = { ...event('a', 'attack', 500, 'solved', 0, 1), mode: 'mate1' }
    const loss = { ...event('b', 'attack', 500, 'failed', 3, 2), mode: 'theme', theme: 'mateIn1' }
    const unrelated = { ...win, ref: 'other', mode: 'mixed', theme: 'mateIn1', rating: 1800 }
    const start = deriveMateTraining()
    expect(start.rating).toBe(500)
    const improved = deriveMateTraining([win, win, { ...loss, aided: true }, unrelated])
    expect(improved.count).toBe(1)
    expect(improved.rating).toBeGreaterThan(start.rating)
    expect(deriveMateTraining([win, loss]).rating).toBeLessThan(improved.rating)
    expect(deriveMateTraining([win], { maxRating: 520 }).rating).toBe(520)
  })

  test('a motif has one rating across categories, based on distinct unassisted attempts', () => {
    const options = { theme: 'fork', elo: 400 }
    const win = { ...event('win', 'tactics', 600, 'solved', 0, 1), mode: 'theme', theme: 'fork' }
    const loss = { ...event('loss', 'defense', 650, 'solved', 1, 2), mode: 'theme', theme: 'fork' }
    const improved = deriveThemeTraining([win, win, { ...loss, aided: true }, { ...loss, theme: 'pin' }], options)
    expect(improved.count).toBe(1)
    expect(improved.rating).toBeGreaterThan(600)
    expect(deriveThemeTraining([win, loss], options).rating).toBeLessThan(improved.rating)
    expect(deriveThemeTraining([win], { ...options, maxRating: 610 }).rating).toBe(610)
  })

  test('a motif draws near its own rating even when another category has an easier position', () => {
    const pool = [puzzle('easy', 'attack', 600), puzzle('hard', 'defense', 2800), puzzle('expert', 'technique', 2998)]
    const options = { theme: 'fork', random: () => 0 }
    expect(chooseTrainingPuzzle(pool, options)?.id).toBe('easy')
    expect(chooseTrainingPuzzle(pool, { ...options, themeTraining: { rating: 3000 } })?.id).toBe('expert')
  })

  test('progressive mates prefer fresh boards near the target and avoid session repeats', () => {
    const item = (id, rating, moves = ['d8e7', 'g6g8']) => ({
      ...puzzle(id, 'attack', rating), themes: ['mateIn1'], moves,
      fen: '3q1k2/pp6/2p1B1Qp/2Pp4/3b4/7P/P4PP1/6K1 b - - 1 32',
    })
    const pool = [item('easy', 650), item('seen', 800), item('fresh', 820), item('hard', 1100),
      item('invalid', 815, ['d8e7', 'g6g7'])]
    const options = { mode: 'mate1', mateTraining: { rating: 800 }, attempts: [event('seen', 'attack', 800, 'solved')], random: () => 0 }
    expect(chooseTrainingPuzzle(pool, options)?.id).toBe('fresh')
    expect(chooseTrainingPuzzle(pool, { ...options, recent: ['fresh'] })?.id).toBe('seen')
    expect(chooseTrainingPuzzle(pool, { ...options, recent: ['fresh', 'seen'] })?.id).toBe('easy')
  })

  test('guidance follows training skill after calibration and returns if skill falls', () => {
    expect(needsPuzzleGuidance({ count: 0 }, 400)).toBe(true)
    expect(needsPuzzleGuidance({ count: 0 }, 1600)).toBe(false)
    expect(needsPuzzleGuidance({ count: 10, rating: 1200 }, 400)).toBe(false)
    expect(needsPuzzleGuidance({ count: 11, rating: 1000 }, 1600)).toBe(true)
  })

  test('advanced players can be placed above the former 1800 ceiling', () => {
    expect(trainingTarget(null, 2200, 'chesscom')).toBe(2400)
    const improved = glickoPuzzleResult({ rating: 2200, rd: 200, volatility: 0.06, count: 15 }, 2500, true)
    expect(improved.rating).toBeGreaterThan(2200)
  })

  test('an established expert can reach 3000 and draw exercises close to it', () => {
    const high = { rating: 2980, rd: 125, volatility: 0.06, count: 15 }
    const improved = glickoPuzzleResult(high, 2995, true)
    expect(improved.rating).toBe(3000)
    expect(glickoPuzzleResult(improved, 2980, false).rating).toBeLessThan(3000)
    const options = { mode: 'defense', training: { defense: improved }, random: () => 0 }
    const pool = [puzzle('beginner', 'defense', 600), puzzle('expert', 'defense', 2999)]
    expect(chooseTrainingPuzzle(pool, options).id).toBe('expert')
  })
})
