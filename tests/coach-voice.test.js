import { readFileSync, statSync, readdirSync } from 'node:fs'
import { COACHES, coachFor } from '../src/core/coach-voice.js'
import { LOCALES } from '../src/i18n.js'
import { openingCategory } from '../src/core/opening-practice.js'
import selection from '../catalog/selection.json'
import { expect, test } from 'bun:test'
import { createCoachVoicePolicy } from '../src/core/coach-voice.js'

const prefix = 'fr/lina/'
const available = new Set([
  'intro-1', 'streak-3a', 'streak-3b', 'streak-7a', 'streak-7b',
  'clean-1', 'clean-2', 'setback-1', 'recovery-1',
].map((cue) => prefix + cue))

function driver() {
  const policy = createCoachVoicePolicy()
  return {
    policy,
    event(now, data, context) {
      return policy.select({ locale: 'fr', coach: 'lina', ...data }, { now, available, ...context })
    },
  }
}

test('quiet on regular moves, opponent moves, guided moves and hints', () => {
  const { event } = driver()
  expect(event(0, { correct: true, streak: 1 })).toBeNull()
  expect(event(0, { correct: true, streak: 3, opponent: true })).toBeNull()
  expect(event(0, { correct: true, streak: 3, guided: true })).toBeNull()
  expect(event(0, { correct: true, streak: 3, hint: true })).toBeNull()
  expect(event(0, { correct: true, streak: 3 })?.id).toBe(prefix + 'streak-3a')
  expect(event(30_000, { correct: true, streak: 3 })).toBeNull()
})

test('applies the cooldown and rolling window across sessions', () => {
  const { policy, event } = driver()
  expect(event(0, { start: true, explicit: true })?.reason).toBe('intro')
  expect(event(21_999, { correct: true, streak: 3 })).toBeNull()
  expect(event(22_000, { correct: true, streak: 3 })?.reason).toBe('three')
  expect(event(44_000, { correct: true, streak: 7 })?.reason).toBe('seven')
  policy.beginSession()
  expect(event(119_999, { start: true, explicit: true })).toBeNull()
  expect(event(120_000, { start: true, explicit: true })?.reason).toBe('intro')
})

test('rotates lines across sessions and skips an unavailable translation', () => {
  const { policy, event } = driver()
  expect(event(0, { correct: true, streak: 3, locale: 'en' })).toBeNull()
  expect(event(0, { correct: true, streak: 3 })?.id).toBe(prefix + 'streak-3a')
  policy.beginSession()
  expect(event(22_000, { correct: true, streak: 3 })?.id).toBe(prefix + 'streak-3b')
})

test('keeps a clean recall and a seven move streak above coincident milestones', () => {
  const { event } = driver()
  expect(event(0, { correct: true, streak: 3, savedCleanRecall: true })?.reason).toBe('clean')
  expect(event(22_000, { correct: true, streak: 7, savedCleanRecall: true })?.reason).toBe('seven')
})

test('responds once to an important setback and a later recovery', () => {
  const { event } = driver()
  expect(event(0, { mistake: true, attemptsOnPosition: 1 })).toBeNull()
  expect(event(0, { mistake: true, attemptsOnPosition: 2 })?.reason).toBe('setback')
  expect(event(22_000, { mistake: true, brokenStreak: 5 })).toBeNull()
  expect(event(22_000, { correct: true, streak: 3, recovering: true })?.reason).toBe('recovery')
})

test('honours mute, visibility, gesture readiness and an active clip', () => {
  const { event } = driver()
  const cue = { correct: true, streak: 3 }
  expect(event(0, cue, { enabled: false })).toBeNull()
  expect(event(0, cue, { visible: false })).toBeNull()
  expect(event(0, cue, { unlocked: false })).toBeNull()
  expect(event(0, cue, { busy: true })).toBeNull()
  expect(event(0, cue)?.reason).toBe('three')
})

test('announces a durable clean recall even if the opponent played the last move', () => {
  const { event } = driver()
  expect(event(0, { opponent: true })).toBeNull()
  expect(event(0, { opponent: true, savedCleanRecall: true })?.reason).toBe('clean')
})

test('allows 3 clips in any 2 minute window', () => {
  const policy = createCoachVoicePolicy()
  const start = (now) => {
    policy.beginSession()
    return policy.select({ locale: 'fr', coach: 'lina', start: true, explicit: true }, { now, available })
  }
  for (const now of [0, 30_000, 60_000]) expect(start(now)?.reason).toBe('intro')
  expect(start(119_999)).toBeNull()
  expect(start(120_000)?.reason).toBe('intro')
  expect(start(149_999)).toBeNull()
})

test('an ignored event is never replayed later', () => {
  const { event } = driver()
  expect(event(0, { start: true, explicit: true })?.reason).toBe('intro')
  expect(event(5_000, { correct: true, streak: 7 })).toBeNull()
  expect(event(40_000, { correct: true, streak: 8 })).toBeNull()
  expect(event(50_000, { opponent: true })).toBeNull()
})

test('an automatic transition is silent and a broken long streak counts as a setback', () => {
  expect(driver().event(0, { start: true, explicit: false })).toBeNull()
  expect(driver().event(0, { mistake: true, attemptsOnPosition: 1, brokenStreak: 4 })).toBeNull()
  expect(driver().event(0, { mistake: true, attemptsOnPosition: 1, brokenStreak: 5 })?.reason).toBe('setback')
})

test('a recovery outranks the 3 move streak', () => {
  expect(driver().event(0, { correct: true, streak: 3, recovering: true })?.reason).toBe('recovery')
  expect(driver().event(0, { correct: true, streak: 3, recovering: true, savedCleanRecall: true })?.reason).toBe('clean')
})

test('each family has its coach', () => {
  const coach = (id) => {
    const opening = selection.find((entry) => entry.id === id)
    return coachFor(id, openingCategory(opening))
  }
  expect(coach('systeme-de-londres')).toBe('lina')
  expect(coach('partie-italienne')).toBe('lina')
  expect(coach('gambit-danois')).toBe('volt')
  expect(coach('defense-caro-kann')).toBe('basalte')
  expect(coach('attaque-jobava-londres')).toBe('nox')
  expect(coach('ouverture-anglaise')).toBe('silex')
  expect(coachFor()).toBe('lina')
})

const publicUrl = (path) => new URL(`../public/${path}`, import.meta.url)
test('every language ships 45 indexed clips and nothing else', () => {
  for (const locale of LOCALES) {
    const index = JSON.parse(readFileSync(publicUrl(`voices/v1/${locale}/index.json`), 'utf8'))
    expect(index.locale).toBe(locale)
    expect(Object.keys(index.clips)).toHaveLength(45)
    for (const [id, clip] of Object.entries(index.clips)) {
      expect(COACHES).toContain(id.split('/')[0])
      expect(clip.file).toBe(`${id}.mp3`)
      expect(clip.text.length).toBeGreaterThan(2)
      expect(statSync(publicUrl(`voices/v1/${locale}/${clip.file}`)).size).toBe(clip.bytes)
    }
    const files = readdirSync(publicUrl(`voices/v1/${locale}`), { recursive: true }).filter((name) => /\.\w+$/.test(name))
    expect(files).toHaveLength(46)
  }
})

test('every coach has a light portrait for the 4 moods', () => {
  for (const coach of COACHES) for (const mood of ['focused', 'frustrated', 'pleased', 'celebration']) {
    expect(statSync(publicUrl(`art/coaches/${coach}-${mood}.webp`)).size).toBeLessThan(30_000)
  }
})
