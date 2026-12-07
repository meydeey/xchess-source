// Cote d'entraînement interne. Les résultats sont rejoués depuis le journal, sans modifier l'Elo
// déclaré par le joueur. Les répétitions d'une même position servent la mémoire, pas la cote.
import { puzzleIdentity, selectPuzzle } from './puzzles.js'

const CATEGORIES = ['attack', 'tactics', 'defense', 'technique']
const SCALE = 173.7178
const TAU = 0.5
const START = { rating: 1000, rd: 350, volatility: 0.06, count: 0 }
export const MAX_TRAINING_RATING = 3000
const BASE_WEIGHTS = { attack: 40, tactics: 25, defense: 20, technique: 15 }
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

// Un puzzle est l'adversaire Glicko-2, avec une déviation fixe modérée. Cette cote reste une
// estimation pédagogique, indépendante des cotes officielles de partie et de l'XP.
export function glickoPuzzleResult(player, puzzleRating, won) {
  const mu = (player.rating - 1500) / SCALE
  const phi = player.rd / SCALE
  const sigma = player.volatility
  const opponentMu = (puzzleRating - 1500) / SCALE
  const opponentPhi = 80 / SCALE
  const g = 1 / Math.sqrt(1 + 3 * opponentPhi ** 2 / Math.PI ** 2)
  const expected = 1 / (1 + Math.exp(-g * (mu - opponentMu)))
  const variance = 1 / (g ** 2 * expected * (1 - expected))
  const delta = variance * g * ((won ? 1 : 0) - expected)
  const a = Math.log(sigma ** 2)
  const f = (x) => {
    const e = Math.exp(x)
    const p = phi ** 2 + variance + e
    return e * (delta ** 2 - phi ** 2 - variance - e) / (2 * p ** 2) - (x - a) / TAU ** 2
  }
  let A = a
  let B
  if (delta ** 2 > phi ** 2 + variance) B = Math.log(delta ** 2 - phi ** 2 - variance)
  else {
    let k = 1
    while (f(a - k * TAU) < 0 && k < 100) k++
    B = a - k * TAU
  }
  let fA = f(A)
  let fB = f(B)
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + (A - B) * fA / (fB - fA)
    const fC = f(C)
    if (fC * fB <= 0) { A = B; fA = fB } else fA /= 2
    B = C
    fB = fC
  }
  const nextSigma = Math.exp(A / 2)
  const phiStar = Math.sqrt(phi ** 2 + nextSigma ** 2)
  const nextPhi = 1 / Math.sqrt(1 / phiStar ** 2 + 1 / variance)
  const nextMu = mu + nextPhi ** 2 * g * ((won ? 1 : 0) - expected)
  return { rating: clamp(nextMu * SCALE + 1500, 400, MAX_TRAINING_RATING), rd: clamp(nextPhi * SCALE, 30, 350), volatility: nextSigma, count: (player.count || 0) + 1 }
}

function orderedAttempts(attempts) {
  return [...attempts].filter((entry) => entry?.ref).sort((a, b) => (a.at || 0) - (b.at || 0) || String(a.id || '').localeCompare(String(b.id || '')))
}

function rateAttempt(player, attempt) {
  return glickoPuzzleResult(player, attempt.rating, attempt.result === 'solved' && !(attempt.errors > 0))
}

function ratedAttempts(attempts) {
  const seen = new Set()
  return orderedAttempts(attempts).filter((attempt) => {
    const id = puzzleIdentity(attempt.ref)
    if (seen.has(id) || attempt.aided || !Number.isFinite(attempt.rating)) return false
    seen.add(id)
    return true
  })
}

export function deriveMateTraining(attempts = [], { elo = 400, source = 'chesscom', maxRating = MAX_TRAINING_RATING } = {}) {
  const relevant = attempts.filter((attempt) => ['mate1', 'mate1-series', 'mate1-timed'].includes(attempt?.mode) ||
    (attempt?.mode === 'theme' && attempt.theme === 'mateIn1'))
  const start = { ...START, rating: clamp(initialTarget(elo, source) - 100, 500, Math.min(maxRating, 1900)), rd: 125 }
  return ratedAttempts(relevant).reduce((player, attempt) => {
    const next = rateAttempt(player, attempt)
    return { ...next, rating: Math.min(next.rating, maxRating) }
  }, start)
}

export function deriveThemeTraining(attempts = [], { theme, elo = 400, source = 'chesscom', maxRating = MAX_TRAINING_RATING } = {}) {
  const relevant = attempts.filter((attempt) => attempt?.mode === 'theme' && attempt.theme === theme)
  const start = { ...START, rating: Math.min(initialTarget(elo, source), maxRating), rd: 125 }
  return ratedAttempts(relevant).reduce((player, attempt) => {
    const next = rateAttempt(player, attempt)
    return { ...next, rating: Math.min(next.rating, maxRating) }
  }, start)
}

export function derivePuzzleTraining(attempts = [], { elo, source = 'chesscom' } = {}) {
  const start = elo == null ? START : { ...START, rating: initialTarget(elo, source), rd: 125 }
  const result = Object.fromEntries(CATEGORIES.map((cat) => [cat, { ...start }]))
  for (const attempt of ratedAttempts(attempts.filter((item) => CATEGORIES.includes(item?.cat)))) {
    result[attempt.cat] = rateAttempt(result[attempt.cat], attempt)
  }
  return result
}

function initialTarget(elo, source) {
  return clamp(Math.round((Number(elo) || 400) + (source === 'lichess' ? 100 : 200)), 550, MAX_TRAINING_RATING)
}

export function trainingTarget(category, elo = 400, source = 'chesscom') {
  return Math.round(category?.rating ?? initialTarget(elo, source))
}

export function needsPuzzleGuidance(category, elo = 400, source = 'chesscom') {
  return trainingTarget(category, elo, source) < 1100
}

function dueRetry(puzzles, attempts, recent) {
  const sorted = orderedAttempts(attempts)
  const latest = new Map()
  sorted.forEach((attempt, index) => latest.set(puzzleIdentity(attempt.ref), { attempt, index }))
  const byId = new Map(puzzles.map((item) => [puzzleIdentity(item.id), item]))
  const recentIds = new Set(recent.map(puzzleIdentity))
  return [...latest]
    .filter(([id, { attempt, index }]) =>
      (attempt.result !== 'solved' || attempt.errors > 0) && sorted.length - index - 1 >= 3 && !recentIds.has(id) && byId.has(id))
    .sort((a, b) => a[1].index - b[1].index)
    .map(([id]) => byId.get(id))
}

export function chooseTrainingPuzzle(puzzles, {
  mode: requestedMode = 'mixed', theme = null, attempts = [], recent = [], turn = 0,
  elo = 400, source = 'chesscom', random = Math.random, mateTraining, themeTraining, training,
} = {}) {
  const mode = theme === 'mateIn1' ? 'mate1' : requestedMode
  const ratingWindow = 60
  const seen = new Set(attempts.filter((attempt) => attempt?.ref).map((attempt) => puzzleIdentity(attempt.ref)))
  if (mode === 'mate1') return selectPuzzle(puzzles, {
    mode, target: trainingTarget(mateTraining ?? deriveMateTraining(attempts, { elo, source })),
    ratingWindow, recent, seen, random,
  })
  if (theme) {
    const pool = puzzles.filter((item) => item.themes.includes(theme))
    const estimate = themeTraining ?? deriveThemeTraining(attempts, { elo, source, theme })
    return selectPuzzle(pool, { mode: 'mixed', target: trainingTarget(estimate), ratingWindow, recent, seen, random })
  }
  training ??= derivePuzzleTraining(attempts, { elo, source })
  const pool = puzzles
  if (!pool.length) return null
  if (mode === 'mixed' && turn % 4 === 3) {
    const due = dueRetry(pool, attempts, recent)
      .filter((item) => Math.abs(item.rating - trainingTarget(training[item.cat], elo, source)) <= 150)
    if (due.length) return due[0]
  }
  let category = mode
  if (mode === 'mixed') {
    const available = CATEGORIES.filter((cat) => pool.some((item) => item.cat === cat))
    if (!available.length) return null
    if (turn % 7 === 6) category = [...available].sort((a, b) => training[a].count - training[b].count)[0]
    else {
      const weights = available.map((cat) => BASE_WEIGHTS[cat] * clamp(1000 / training[cat].rating, 0.7, 1.5))
      let draw = random() * weights.reduce((sum, weight) => sum + weight, 0)
      category = available[available.length - 1]
      for (let i = 0; i < available.length; i++) {
        draw -= weights[i]
        if (draw < 0) { category = available[i]; break }
      }
    }
  }
  const target = trainingTarget(training[category], elo, source)
  return selectPuzzle(pool, { mode: category, target, recent, random, seen, ratingWindow })
}
