// Which coach speaks for an opening, and when a voice clip may be heard. Pure logic: the board owns
// the moves and the streaks, src/ui/coach-voice.js owns the audio.
export const COACHES = ['lina', 'volt', 'basalte', 'nox', 'silex']
const CLASSICS = ['systeme-de-londres', 'partie-italienne', 'partie-ecossaise']

export function coachFor(id, category) {
  if (!id || CLASSICS.includes(id)) return 'lina'
  if (id.includes('gambit')) return 'volt'
  if (category === 'defense') return 'basalte'
  if (category === 'attack') return 'nox'
  return 'silex'
}

// Clip selection: at most 1 clip per reason and session, never queued.
const cues = {
  intro: ['intro-1'],
  three: ['streak-3a', 'streak-3b'],
  seven: ['streak-7a', 'streak-7b'],
  clean: ['clean-1', 'clean-2'],
  setback: ['setback-1'],
  recovery: ['recovery-1'],
}
const pauseMs = 22_000
const windowMs = 120_000

function reason(event) {
  if (event.start && event.explicit) return 'intro'
  const learnerMove = !event.opponent && !event.hint && !event.guided
  if (learnerMove && event.correct && event.streak === 7) return 'seven'
  if (event.savedCleanRecall) return 'clean'
  if (!learnerMove) return null
  if (event.correct) {
    if (event.streak === 3 && event.recovering) return 'recovery'
    if (event.streak === 3) return 'three'
  }
  if (event.mistake && (event.attemptsOnPosition === 2 || event.brokenStreak >= 5)) return 'setback'
  return null
}

export function createCoachVoicePolicy() {
  let startedAt = []
  const sessionReasons = new Set()
  const nextVariant = new Map()

  return {
    // Pace survives a new session and a manual replay, while each session gets fresh cue reasons.
    beginSession() {
      sessionReasons.clear()
    },
    select(event, { now, available, enabled = true, visible = true, unlocked = true, busy = false }) {
      if (!enabled || !visible || !unlocked || busy) return null
      startedAt = startedAt.filter((at) => now - at < windowMs)
      const last = startedAt.at(-1) ?? -Infinity
      if (now - last < pauseMs || startedAt.length >= 3) return null

      const why = reason(event)
      if (!why || sessionReasons.has(why)) return null
      const key = `${event.locale}/${event.coach}/${why}`
      const pool = cues[why]
      const index = nextVariant.get(key) ?? 0
      const rotated = [...pool.slice(index), ...pool.slice(0, index)]
      const cue = rotated.find((candidate) => available.has(`${event.locale}/${event.coach}/${candidate}`))
      if (!cue) return null

      sessionReasons.add(why)
      startedAt.push(now)
      nextVariant.set(key, (pool.indexOf(cue) + 1) % pool.length)
      return { reason: why, id: `${event.locale}/${event.coach}/${cue}` }
    },
  }
}
