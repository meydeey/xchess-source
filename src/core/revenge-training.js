import { glickoPuzzleResult, trainingTarget } from './puzzle-training.js'
import { PUZZLE_THEMES, puzzleIdentity } from './puzzles.js'

const DAY = 86400000
const REVIEW_DAYS = [1, 3, 7]
const CATEGORIES = new Set(['attack', 'tactics', 'defense', 'technique'])
const MOTIFS = new Set(PUZZLE_THEMES)
const isClean = (attempt) => attempt.result === 'solved' && !attempt.errors && !attempt.aided

export function restoreRevengeCheckpoint(puzzles, attempts, checkpoint) {
  if (!checkpoint || typeof checkpoint.puzzleId !== 'string' || typeof checkpoint.attemptId !== 'string') return null
  const puzzle = puzzles.find((item) => item.id === checkpoint.puzzleId)
  if (!puzzle || attempts.some((attempt) => attempt.revengeAttempt === checkpoint.attemptId)) return null
  const { index, errors, hints, startedAt, skill } = checkpoint
  if (!Number.isInteger(index) || index < 1 || index >= puzzle.moves.length || index % 2 !== 1 ||
      !Number.isInteger(errors) || errors < 0 || errors >= 3 || !Number.isInteger(hints) || hints < 0 ||
      !Number.isFinite(startedAt) || !(skill === puzzle.cat || puzzle.themes.includes(skill))) return null
  return { ...checkpoint, puzzle }
}

export function createRevengeTraining(puzzles, attempts = [], { elo = 400, source = 'chesscom' } = {}) {
  const byId = new Map(puzzles.map((puzzle) => [puzzleIdentity(puzzle.id), puzzle]))
  const bySkill = new Map()
  const history = new Map()
  const skills = new Map()
  const initial = { rating: trainingTarget(null, elo, source), rd: 125, volatility: 0.06, count: 0 }
  for (const puzzle of byId.values()) {
    for (const skill of new Set([puzzle.cat, ...puzzle.themes.filter((theme) => MOTIFS.has(theme))])) {
      if (!bySkill.has(skill)) bySkill.set(skill, [])
      bySkill.get(skill).push(puzzle)
    }
  }
  const target = (puzzle, skill = puzzle.cat) => trainingTarget(skills.get(skill)?.estimate ?? initial)

  function record(attempt) {
    if (!attempt?.ref || !['solved', 'failed'].includes(attempt.result)) return
    const id = puzzleIdentity(attempt.ref)
    const puzzle = byId.get(id)
    if (!puzzle) return
    const previous = history.get(id)
    const at = attempt.at || 0
    const clean = isClean(attempt)
    let level = previous?.level ?? 0
    let due = previous?.due ?? 0
    if (!clean && (due || attempt.errors > 0 || attempt.result === 'failed')) {
      level = 0
      due = at + DAY
    } else if (clean && due && at >= due) {
      level++
      due = level < REVIEW_DAYS.length ? at + REVIEW_DAYS[level] * DAY : 0
    }
    history.set(id, { at, level, due })
    if (previous || attempt.aided) return

    const theme = MOTIFS.has(attempt.theme) && puzzle.themes.includes(attempt.theme)
      ? attempt.theme : PUZZLE_THEMES.find((motif) => puzzle.themes.includes(motif))
    for (const key of [puzzle.cat, theme].filter(Boolean)) {
      const skill = skills.get(key) ?? { estimate: initial, results: [] }
      const rating = Number.isFinite(attempt.rating) ? attempt.rating : puzzle.rating
      if (Math.abs(rating - skill.estimate.rating) <= 250) skill.results = [...skill.results.slice(-3), clean]
      skill.estimate = glickoPuzzleResult(skill.estimate, rating, clean)
      skills.set(key, skill)
    }
  }

  for (const attempt of [...attempts].sort((a, b) => (a.at || 0) - (b.at || 0))) record(attempt)

  function priority(knownSkills) {
    let focus = null
    let best = 0
    for (const [key, { results }] of skills) {
      if (!knownSkills.has(key)) continue
      const losses = results.filter((clean) => !clean).length
      const weight = losses >= 2 ? losses / (results.length + 2) : 0
      if (weight > best) { focus = key; best = weight }
    }
    return focus
  }

  function choose({ turn = 0, previous = null, now = Date.now(), random = Math.random } = {}) {
    if (!byId.size) return null
    const previousId = previous && puzzleIdentity(previous)
    const slot = turn % 5
    if (slot === 3) {
      let oldestDue = Infinity
      let review
      for (const [id, item] of history) {
        if (id !== previousId && item.due && item.due <= now && item.due < oldestDue) {
          review = byId.get(id)
          oldestDue = item.due
        }
      }
      if (review) return { puzzle: review, skill: review.cat, kind: 'review' }
    }

    function fresh(pool, skill, maxDistance = Infinity) {
      const eligible = []
      let nearest = Infinity
      for (const puzzle of pool) {
        const id = puzzleIdentity(puzzle.id)
        if (id === previousId || history.has(id)) continue
        const distance = Math.abs(puzzle.rating - target(puzzle, skill))
        if (distance > maxDistance) continue
        nearest = Math.min(nearest, distance)
        eligible.push({ puzzle, distance })
      }
      const nearby = eligible.filter(({ distance }) => distance <= Math.max(60, nearest + 15))
      if (!nearby.length) return null
      const { puzzle } = nearby[Math.min(nearby.length - 1, Math.floor(random() * nearby.length))]
      return { puzzle, skill: skill ?? puzzle.cat, kind: 'fresh' }
    }

    const focus = slot === 0 || slot === 3 ? null : priority(MOTIFS) ?? priority(CATEGORIES)
    const focused = focus && fresh(bySkill.get(focus), focus, 240)
    if (focused) return focused
    const next = fresh(byId.values())
    if (next) return next

    let oldest = Infinity
    let recycled
    for (const [id, puzzle] of byId) {
      if (id === previousId && byId.size > 1) continue
      const lastSeen = history.get(id)?.at ?? 0
      if (lastSeen < oldest) { oldest = lastSeen; recycled = puzzle }
    }
    return { puzzle: recycled, skill: recycled.cat, kind: 'repeat' }
  }

  return { choose, record, target }
}
