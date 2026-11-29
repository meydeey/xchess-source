// Plays coach clips through the shared audio context. The pace (src/core/coach-voice.js) lives as
// long as the app; each board gets its own player, stopped when the board leaves the screen.
import { createCoachVoicePolicy } from '../core/coach-voice.js'
import { resolveLocale } from '../i18n.js'
import * as sound from './sound.js'

const policy = createCoachVoicePolicy()
const packs = new Map() // locale -> clips, kept once loaded
const LATE_MS = 1500 // a clip that is not ready by then no longer matches the move

const enabledIn = (settings) => Boolean(settings.sounds && settings.coachVoices)
const packUrl = (locale, file) => `/voices/v1/${locale}/${file}`

async function loadPack(locale) {
  if (packs.has(locale)) return
  try {
    const response = await fetch(packUrl(locale, 'index.json'))
    if (response.ok) packs.set(locale, (await response.json()).clips)
  } catch { /* Without a pack the coach keeps its written lines. */ }
}

// Web: the service worker keeps the active language for offline play. Nothing is downloaded for a
// player who turned sounds or voices off.
export function installVoicePack(settings) {
  if (!enabledIn(settings) || window.__TAURI_INTERNALS__ || !('serviceWorker' in navigator)) return
  const locale = resolveLocale(settings.locale)
  navigator.serviceWorker.ready.then(({ active }) => active?.postMessage({ type: 'voices', locale })).catch(() => {})
}

export function createVoice({ getSettings, music, onLine }) {
  let current = null
  let destroyed = false
  policy.beginSession()
  const enabled = () => enabledIn(getSettings())
  const locale = () => resolveLocale(getSettings().locale)
  installVoicePack(getSettings())
  const ready = enabled() ? loadPack(locale()) : Promise.resolve()

  function stop() {
    if (!current) return
    const { node, timers, abort } = current
    current = null
    abort.abort()
    timers.forEach(clearInterval)
    if (node) {
      node.onended = null
      try { node.stop() } catch { /* never started */ }
      node.disconnect()
    }
    music?.duck(false)
  }

  async function play(clip, lang) {
    const job = { node: null, timers: [], abort: new AbortController() }
    current = job
    job.timers.push(setTimeout(() => { if (!job.node && current === job) stop() }, LATE_MS))
    try {
      const [context, bytes] = await Promise.all([
        sound.openVoiceAudio(),
        fetch(packUrl(lang, clip.file), { signal: job.abort.signal }).then((response) => {
          if (!response.ok) throw new Error('Voice unavailable')
          return response.arrayBuffer()
        }),
      ])
      if (current !== job) return
      const buffer = await context.decodeAudioData(bytes)
      if (current !== job) return
      if (!enabled() || document.hidden) return stop()
      const node = context.createBufferSource()
      node.buffer = buffer
      node.connect(context.destination)
      job.node = node
      node.onended = () => { if (current === job) stop() }
      music?.duck(true)
      node.start()
      onLine(clip.text)
      // A suspended context never ends its nodes, and a mute in the top bar sends no event.
      job.timers.push(setTimeout(() => { if (current === job) stop() }, buffer.duration * 1000 + 600))
      job.timers.push(setInterval(() => { if (current === job && (!enabled() || context.state !== 'running')) stop() }, 150))
    } catch {
      if (current === job) stop()
    }
  }

  function react(event, coach) {
    if (destroyed) return
    const lang = locale()
    const clips = packs.get(lang)
    if (!clips) {
      if (enabled()) loadPack(lang) // sounds turned on during the game: ready for a later move
      return
    }
    const choice = policy.select({ ...event, locale: lang, coach }, {
      now: Date.now(),
      available: { has: (id) => id.slice(lang.length + 1) in clips },
      enabled: enabled(),
      visible: !document.hidden,
      unlocked: sound.isUnlocked(),
      busy: current !== null,
    })
    if (choice) play(clips[choice.id.slice(lang.length + 1)], lang)
  }

  function onVisibility() {
    if (document.hidden) stop()
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', stop)

  return {
    react,
    async intro(coach) {
      // Arriving on a board by a tap counts as the gesture that opens the audio context.
      if (enabled() && navigator.userActivation?.isActive) sound.unlock()
      const asked = Date.now()
      await ready
      if (Date.now() - asked < LATE_MS) react({ start: true, explicit: true }, coach)
    },
    stop,
    destroy() {
      destroyed = true
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', stop)
    },
  }
}
