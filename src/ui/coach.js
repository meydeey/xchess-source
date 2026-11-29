// The coach beside the board: portrait, bubble and streak. 1 coach per screen, kept from line to
// line, so that the streak survives a change of variation.
import { coachFor } from '../core/coach-voice.js'
import { categoryForOpening, canonicalOpeningId } from '../data.js'
import { createVoice } from './coach-voice.js'
import '../coach.css'

const NAMES = { lina: 'Lina', volt: 'Volt', basalte: 'Basalte', nox: 'Nox', silex: 'Silex' }
const MOODS = ['focused', 'frustrated', 'pleased', 'celebration']
const portraitUrl = (coach, mood) => `/art/coaches/${coach}-${mood}.webp`

// The bubble receives the feedback line and the explanation card of the board as they are.
export function coachMarkup(content, { streak = true } = {}) {
  return `
    <section class="coach-panel" data-mood="focused">
      <img class="coach-portrait" alt="" width="224" height="224" decoding="async">
      <div class="coach-bubble">
        <p class="coach-meta"></p>
        <p class="coach-title" aria-live="polite"></p>
        ${content}
      </div>
      ${streak ? '<p class="coach-streak"><span></span><i aria-hidden="true"></i><i aria-hidden="true"></i><i aria-hidden="true"></i></p>' : ''}
    </section>`
}

export function createCoach({ getSettings, t, music }) {
  let coach = 'lina'
  let panel = null
  let streak = 0 // what the player sees, guided moves included
  let unaided = 0 // what the voice reacts to
  let recovering = false
  let pending = null // last move of a line, announced with the result of its save
  const voice = createVoice({
    getSettings,
    music,
    onLine: (text) => { if (panel) panel.querySelector('.coach-title').textContent = text },
  })

  function paint(mood, title) {
    if (!panel) return
    panel.dataset.mood = mood
    panel.querySelector('.coach-bubble').scrollTop = 0
    const portrait = panel.querySelector('.coach-portrait')
    if (portrait.getAttribute('src') !== portraitUrl(coach, mood)) portrait.src = portraitUrl(coach, mood)
    panel.querySelector('.coach-meta').textContent = `${NAMES[coach]} · ${t(`rd.play.mood.${mood}`)}`
    panel.querySelector('.coach-title').textContent = title ?? t(`rd.play.${coach}.${mood}`, { count: streak })
    const strip = panel.querySelector('.coach-streak')
    if (!strip) return
    strip.querySelector('span').textContent = t('rd.play.streak', { count: streak })
    strip.querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('lit', i < streak))
  }

  return {
    setOpening(opening) {
      const next = coachFor(canonicalOpeningId(opening.id), categoryForOpening(opening))
      if (next !== coach) voice.stop()
      coach = next
      for (const mood of MOODS) new Image().src = portraitUrl(coach, mood)
    },
    attach(root) {
      panel = root.querySelector('.coach-panel')
      panel.dataset.coach = coach
      paint('focused')
    },
    start() { voice.intro(coach) },
    focus(title) { paint('focused', title) },
    show: paint,
    // `counted` is false for a move repeated after an error or a hint.
    good({ guided, counted, last }) {
      pending = null
      if (counted) streak++
      paint(counted && (streak === 3 || streak === 7) ? 'celebration' : 'pleased')
      if (guided) return
      if (!counted) { pending = last ? {} : null; return }
      unaided++
      const event = { correct: true, streak: unaided, recovering }
      if (unaided === 3) recovering = false
      if (last) pending = event
      else voice.react(event, coach)
    },
    bad({ guided, tries }) {
      const broken = unaided
      streak = 0
      unaided = 0
      paint('frustrated')
      if (guided) return
      const event = { mistake: true, attemptsOnPosition: tries, brokenStreak: broken }
      if (tries === 2 || broken >= 5) recovering = true
      voice.react(event, coach)
    },
    hint() {
      streak = 0
      unaided = 0
      paint('focused', t('rd.play.hint'))
    },
    finished({ saved, clean }) {
      const event = pending ?? { opponent: true }
      pending = null
      if (clean) paint('celebration', t('rd.play.clean'))
      else paint('pleased', t('rd.play.finished'))
      voice.react({ ...event, savedCleanRecall: Boolean(saved && clean) }, coach)
    },
    discard() { pending = null },
    destroy() {
      voice.destroy()
      panel = null
    },
  }
}
