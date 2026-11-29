// Session du jour (spec section 7.4) : les lignes dues de tout le répertoire, ratées d'abord, puis
// les nouvelles jusqu'au plafond quotidien. Rejoue le plateau de trainer.js (mountLineDrill) ligne
// après ligne, à travers plusieurs ouvertures si besoin : c'est la seule différence avec l'écran
// d'entraînement d'une ouverture, qui lui reste dans une seule ouverture.
import { selection, openings } from '../data.js'
import { buildSession } from '../core/session.js'
import { statusOf, recordRun } from '../core/srs.js'
import { phasesFor, knownPrefixLength } from '../core/learn.js'
import { introducedTodayCount } from '../core/stats.js'
import { mountLineDrill, getExplanations, verdictText } from './trainer.js'
import { lineEnding } from '../core/lines.js'
import * as sound from './sound.js'
import { resolveOpening, getCachedLines, difficultyOf } from './shared.js'
import { mountHud } from './game.js'
import { createCoach } from './coach.js'
import { eloToBand } from '../core/metrics.js'
import { platform } from '../platform/index.js'
import { mountSessionSponsor } from './session-sponsor.js'

const SESSION_PENDING = 'practiceSessionPending'
let checkpointWrite = Promise.resolve()

function rememberSession(pending) {
  checkpointWrite = checkpointWrite.then(() => platform.store.set(SESSION_PENDING, pending)).catch(() => {})
}

export async function hasPendingSession() {
  await checkpointWrite
  return await platform.store.get(SESSION_PENDING).catch(() => false) === true
}

export async function mount(host, ctx) {
  const { state, saveProgress, setActions, game, music, t, params = {} } = ctx
  host.classList.add('board-screen', 'session-screen')
  host.innerHTML = `
    <header class="session-top board-screen-top">
      <div class="session-context">
        <a class="session-back" href="#/" aria-label="${t('today')}">‹</a>
        <h1 class="session-opening">${t('session.title')}</h1>
      </div>
      <div class="session-meta">
        <span class="session-side" hidden></span>
        <p class="session-summary">${t('session.preparing')}</p>
        <p class="session-difficulty" hidden></p>
      </div>
    </header>
    <div class="session-body"></div>
  `
  const openingEl = host.querySelector('.session-opening')
  const sideEl = host.querySelector('.session-side')
  const summaryEl = host.querySelector('.session-summary')
  const difficultyEl = host.querySelector('.session-difficulty')
  const bodyEl = host.querySelector('.session-body')

  if (!state.repertoire.length) {
    summaryEl.textContent = t('session.empty')
    bodyEl.innerHTML = `<div class="actions"><a class="cta primary" href="#/library">${t('nav.library')}</a></div>`
    setActions({})
    return { destroy() {} }
  }

  const linesByOpening = {}
  const explainByOpening = {}
  const difficultyByOpening = {}
  for (const openingId of state.repertoire) {
    const opening = resolveOpening(openingId, { selection, openings })
    const [{ lines, header }, explainData] = await Promise.all([getCachedLines(opening), getExplanations(openingId)])
    linesByOpening[openingId] = lines
    explainByOpening[openingId] = explainData
    difficultyByOpening[openingId] = difficultyOf(header)
  }
  const now = Date.now()
  const introducedToday = introducedTodayCount(state.progress, state.repertoire, now)
  const session = buildSession({
    repertoire: state.repertoire,
    linesByOpening,
    progress: state.progress,
    now,
    newPerDay: state.settings.newPerDay,
    introducedToday,
  })

  if (session.total) summaryEl.textContent = t('session.counts', { due: session.dueCount, fresh: session.newCount, total: session.total })
  else summaryEl.textContent = t('session.upToDate')
  if (!session.total) {
    rememberSession(false)
    bodyEl.innerHTML = `<div class="actions"><a class="cta primary" href="#/exercises">${t('today.tryPuzzle')}</a></div>`
    setActions({})
    return { destroy() {} }
  }

  bodyEl.innerHTML = `
    <button type="button" class="btn-start primary">${t('session.start', { count: session.total })}</button>
    <div class="drill-host" hidden></div>
    <div class="actions session-actions" hidden>
      <button type="button" class="btn-hint">${t('session.hint')}</button>
      <button type="button" class="btn-restart">${t('session.replay')}</button>
      <button type="button" class="btn-continue primary" disabled>${t('continue')}</button>
    </div>
  `
  const startBtn = bodyEl.querySelector('.btn-start')
  const drillHost = bodyEl.querySelector('.drill-host')
  const actionsEl = bodyEl.querySelector('.actions')
  const continueBtn = bodyEl.querySelector('.btn-continue')

  if (!host.isConnected) return { destroy() {} }
  const coach = createCoach({ getSettings: () => state.settings, t, music })
  let index = 0
  let drill = null
  let hud = null
  let sessionXp = 0
  let flawlessCount = 0
  let destroyed = false
  let earliestDue = Infinity
  let allSaved = true

  function playCurrent() {
    const item = session.queue[index]
    const opening = resolveOpening(item.openingId, { selection, openings })
    const sideEn = opening.side
    const lines = linesByOpening[item.openingId] || []
    const p = state.progress[item.openingId] || {}
    // learn (cycle Découvrir/Rappeler/Réviser, spec 15.1, chantier X2) : mêmes briques pures que
    // l'écran d'entraînement d'une ouverture (src/core/learn.js), recalculées ici par ouverture.
    const learn = {
      phases: phasesFor(statusOf(p, item.line.id)),
      knownPrefix: knownPrefixLength(item.line, lines, p),
      weak: p[item.line.id]?.weak || [],
      explain: explainByOpening[item.openingId],
    }
    drill?.destroy()
    coach.setOpening(opening)
    continueBtn.disabled = true
    drill = mountLineDrill(drillHost, {
      sideEn,
      t,
      coach,
      locale: state.settings.locale,
      guided: eloToBand(state.settings.elo, state.settings.eloSource) === 'debutant',
      getSounds: () => state.settings.sounds,
      getRuns: (lineId) => state.progress[item.openingId]?.[lineId]?.runs,
      onMoveResult: (ok) => (ok ? hud?.correct() : hud?.miss()),
      onFinish: (errors, { weak, aided, checkmate, own, ms } = {}) => {
        // weak (chantier X2) patché dans le RÉSULTAT de recordRun, jamais dans son entrée : voir le
        // commentaire de lineProgress() dans src/ui/trainer.js pour le bug que ça évite (entrée partielle
        // prise pour une entrée existante, runs -> NaN sur une ligne encore jamais jouée).
        const prevProgress = state.progress[item.openingId] || {}
        const wasMastered = statusOf(prevProgress, item.line.id) === 'mastered'
        const next = recordRun(prevProgress, item.line.id, errors, Date.now(), { aided })
        const patched = weak !== undefined ? { ...next, [item.line.id]: { ...next[item.line.id], weak } } : next
        const finishedDrill = drill
        const finishedHud = hud
        const res = game?.recordLine({
          openingId: item.openingId, lineId: item.line.id, phase: item.isNew ? 'new' : 'due', errors, aided, own, ms, checkmate,
          becameMastered: !wasMastered && statusOf(patched, item.line.id) === 'mastered',
          comboMax: finishedHud?.comboMax ?? 0, moveXp: finishedHud?.lineXp ?? 0,
        }, (activity, allActivity) => saveProgress(item.openingId, patched, activity, allActivity))
        const saving = res?.saved ?? saveProgress(item.openingId, patched)
        saving.then((saved) => {
          const verdict = verdictText(lineEnding({ evals: item.line.evals, moves: item.line.moves, side: sideEn, checkmate }), t)
          if (destroyed || drill !== finishedDrill) return
          drill.renderRuns()
          allSaved &&= saved
          if (saved) coach.finished({ saved, clean: errors === 0 && !aided })
          earliestDue = Math.min(earliestDue, patched[item.line.id].due)
          if (res) { hud?.lineEnd(res); sessionXp += res.xp }
          if (!errors) flawlessCount++
          const gain = res ? t('session.xp', { xp: res.xp }) : ''
          drill.setFeedback(errors ? 'warn' : 'good', errors
            ? t('session.finishedErrors', { errors, opening: state.settings.locale === 'fr' ? opening.name : opening.lichessName || opening.name, gain })
            : t('session.finishedPerfect', { opening: state.settings.locale === 'fr' ? opening.name : opening.lichessName || opening.name, verdict, gain }))
          continueBtn.disabled = false
          continueBtn.textContent = index + 1 < session.queue.length ? t('continue') : t('session.finish')
        })
      },
    })
    hud = game ? mountHud(drillHost, game, { getOpeningId: () => item.openingId, getLineId: () => item.line.id, getSounds: () => state.settings.sounds, getLocale: () => state.settings.locale }) : null
    // Déplacer le même nœud conserve ses écouteurs entre 2 lignes.
    drillHost.append(actionsEl)
    hud?.startLine()
    openingEl.textContent = state.settings.locale === 'fr' ? opening.name : opening.lichessName || opening.name
    openingEl.title = openingEl.textContent
    sideEl.hidden = false
    sideEl.textContent = t(`side.${sideEn}`)
    summaryEl.textContent = t('session.lineOf', { index: index + 1, total: session.queue.length })
    const difficulty = difficultyByOpening[item.openingId]
    difficultyEl.hidden = !difficulty
    difficultyEl.textContent = difficulty ? t('session.openingDifficulty', { difficulty }) : ''
    drill.setLine(item.line, { message: t(item.isNew ? 'session.newLine' : 'session.reviewLine'), learn })
  }
  function advance() {
    if (continueBtn.disabled) return
    index++
    if (index >= session.queue.length) {
      rememberSession(false)
      drill?.destroy()
      drill = null
      coach.destroy()
      host.classList.remove('is-playing', 'play-screen')
      host.classList.add('session-completed')
      drillHost.hidden = true
      actionsEl.hidden = true
      bodyEl.querySelector('.btn-start').hidden = true
      const n = session.queue.length
      openingEl.textContent = t('session.completeTitle')
      openingEl.removeAttribute('title')
      sideEl.hidden = true
      summaryEl.textContent = t('session.completeSummary', { lines: n, flawless: flawlessCount, xp: sessionXp })
      difficultyEl.hidden = true
      const nextReview = earliestDue <= Date.now()
        ? t('coach.reviewNow')
        : t('coach.reviewAt', { date: new Intl.DateTimeFormat(state.settings.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(earliestDue) })
      const summary = document.createElement('section')
      summary.className = 'session-end'
      summary.innerHTML = `
        <h2>${t('coach.reviewTitle')}</h2>
        <p class="coach-review"></p>
        <div class="actions">
          <a class="cta primary" href="#/">${t('coach.backToday')}</a>
          <a class="cta" href="#/progress">${t('coach.openProgress')}</a>
        </div>`
      summary.querySelector('.coach-review').textContent = allSaved ? nextReview : t('coach.finishError')
      bodyEl.append(summary)
      if (allSaved) mountSessionSponsor(summary, t)
      openingEl.tabIndex = -1
      openingEl.focus({ preventScroll: true })
      setActions({})
      return
    }
    playCurrent()
  }
  function start() {
    sound.unlock()
    rememberSession(true)
    host.classList.add('is-playing', 'play-screen')
    startBtn.hidden = true
    drillHost.hidden = false
    actionsEl.hidden = false
    playCurrent()
    coach.start()
    setActions({
      next: advance,
      hint: () => drill?.hint(),
      restart: () => drill?.restart(),
    })
  }
  startBtn.addEventListener('click', start)
  continueBtn.addEventListener('click', advance)
  bodyEl.querySelector('.btn-hint').addEventListener('click', () => drill?.hint())
  bodyEl.querySelector('.btn-restart').addEventListener('click', () => drill?.restart())

  setActions({})
  // #/session/go (bouton Commencer d'Aujourd'hui) : la séance démarre sans 2e geste.
  if (params.go) start()

  return {
    destroy() {
      destroyed = true
      coach.destroy()
      drill?.destroy()
    },
  }
}
