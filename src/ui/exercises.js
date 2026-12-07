import { Chessground } from 'chessground'
import { Chess } from 'chess.js'
import 'chessground/assets/chessground.base.css'
import 'chessground/assets/chessground.cburnett.css'
import '../visual-exercises.css'
import { PUZZLE_MODES, playUci, puzzleIdentity } from '../core/puzzles.js'
import { chooseTrainingPuzzle, deriveMateTraining, derivePuzzleTraining, needsPuzzleGuidance, trainingTarget } from '../core/puzzle-training.js'
import { CHALLENGE_STAGES } from '../core/challenges.js'
import * as sound from './sound.js'
import { showPromotion } from './promotion.js'
import { scene } from './kit.js'

const THEMES = ['fork', 'pin', 'hangingPiece', 'defensiveMove', 'mateIn1', 'mateIn2', 'promotion', 'endgame', 'skewer', 'discoveredAttack']
const EXTRA_MODES = ['mate1-series', 'mate1-timed']
const SKILL_MODES = ['mixed', 'attack', 'tactics', 'defense', 'technique']
const ART = {
  mixed: 'mixed', attack: 'attack', tactics: 'tactics', defense: 'defense', technique: 'technique', themes: 'motifs',
  mate1: 'mate1', 'mate1-series': 'series', 'mate1-timed': 'timed', rush: 'rush', arena: 'arena',
}
// 1 colour per choice, kept on its game screen.
const HUE = {
  mixed: 'amber', attack: 'coral', tactics: 'violet', defense: 'blue', technique: 'green', themes: 'amber',
  mate1: 'violet', 'mate1-series': 'coral', 'mate1-timed': 'blue', rush: 'green', arena: 'violet',
}

function mountHub(host, { t, game, state, setActions }) {
  const solved = game?.derive().counters.puzzlesSolved ?? 0
  const count = new Intl.NumberFormat(state.settings.locale).format(solved)
  function card(key, { href = `#/exercises/${key}`, title = t(`mode.${key}`), summary = t(`mode.${key}.summary`) } = {}) {
    return `<a class="exercise-tile" data-hue="${HUE[key]}" href="${href}">
      ${scene(ART[key], 'exercise-tile-art')}
      <span class="exercise-tile-copy"><strong>${title}</strong><small>${summary}</small></span>
    </a>`
  }
  host.innerHTML = `
    <div class="exercise-choices x-stack">
      <h1 class="x-visually-hidden">${t('exercises.title')}</h1>
      <section class="exercise-warm" data-hue="violet" aria-labelledby="exercise-warmup">
        ${scene(ART.mate1, 'exercise-warm-art')}
        <h2 id="exercise-warmup">${t('mode.mate1')}</h2>
        <p>${t('rd.progress.warmup')}</p>
        <a class="x-btn x-btn-primary x-btn-big" href="#/exercises/mate1">${t('exercises.playOne')}</a>
      </section>
      <section aria-labelledby="exercise-skills">
        <header class="x-head"><h2 class="x-title" id="exercise-skills">${t('rd.progress.skills')}</h2><span class="x-note x-num">${t(solved === 1 || (solved === 0 && state.settings.locale === 'fr') ? 'rd.progress.solvedOne' : 'rd.progress.solved', { count })}</span></header>
        <div class="exercise-tiles exercise-skills">
          ${SKILL_MODES.map((key) => card(key)).join('')}
          ${card('themes', { title: t('exercises.patterns'), summary: t('rd.progress.motifs', { count: THEMES.length }) })}
        </div>
      </section>
      <section aria-labelledby="exercise-challenges">
        <h2 class="x-title" id="exercise-challenges">${t('rd.progress.timed')}</h2>
        <div class="exercise-tiles exercise-challenges">
          ${EXTRA_MODES.map((key) => card(key)).join('')}
          ${card('rush', { href: '#/rush', title: 'XChess Rush', summary: t('exercises.rushSummary') })}
          ${card('arena', { href: '#/arena', title: t('arena.title'), summary: t('rd.progress.arena') })}
        </div>
      </section>
      <p class="exercise-credit">${t('exercises.source')}</p>
    </div>
  `
  setActions({})
  return { destroy() {} }
}

function mountThemes(host, { t, setActions }) {
  host.innerHTML = `
    <div class="exercise-motifs x-stack" data-hue="amber">
      <header><h1 class="x-title">${t('exercises.patterns')}</h1><p class="x-note">${t('exercises.patternsSummary')}</p></header>
      <div class="exercise-motifs-grid">
        ${THEMES.map((key) => `<a href="#/exercises/theme/${key}"><strong>${t(`theme.${key}`)}</strong><small>${t(`themeHint.${key}`)}</small></a>`).join('')}
      </div>
    </div>
  `
  setActions({})
  return { destroy() {} }
}

function primaryTheme(puzzle) {
  return [...THEMES, 'mateIn1', 'mateIn2', 'promotion', 'endgame', 'skewer', 'discoveredAttack'].find((theme) => puzzle.themes.includes(theme)) || null
}

function solutionLine(puzzle) {
  const chess = new Chess(puzzle.fen)
  if (!playUci(chess, puzzle.moves[0])) return ''
  return puzzle.moves.slice(1).map((uci) => playUci(chess, uci)?.san).filter(Boolean).join(' ')
}

const packPromises = new Map()
async function loadPack(includeMate1 = false) {
  const key = includeMate1 ? 'mate1' : 'general'
  if (!packPromises.has(key)) packPromises.set(key, (async () => {
    const indexResponse = await fetch(new URL('packs/index.json', document.baseURI))
    if (!indexResponse.ok) throw new Error('exercises.indexUnavailable')
    const index = await indexResponse.json()
    const manifests = index.packs?.filter((pack) => includeMate1 ? (pack.minRating ?? 0) < 2800 : !pack.mode)
    if (!Array.isArray(manifests) || !manifests.length) throw new Error('exercises.indexInvalid')
    const puzzles = new Map()
    for (const manifest of manifests) {
      if (!/^puzzles(?:-advanced|-expert|-mate1|-motifs)?-[\d-]+\.json$/.test(manifest?.file)) throw new Error('exercises.indexInvalid')
      const response = await fetch(new URL(`packs/${manifest.file}`, document.baseURI))
      if (!response.ok) throw new Error('exercises.packUnavailable')
      const bytes = await response.arrayBuffer()
      if (bytes.byteLength !== manifest.bytes) throw new Error('exercises.packIncomplete')
      if (crypto.subtle) {
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
        if (hash !== manifest.sha256) throw new Error('exercises.packAltered')
      }
      const pack = JSON.parse(new TextDecoder().decode(bytes))
      if (!Array.isArray(pack.puzzles) || pack.puzzles.length !== manifest.count) throw new Error('exercises.packInvalid')
      for (const puzzle of pack.puzzles) {
        if (includeMate1 && !puzzle.themes.includes('mateIn1')) continue
        const id = puzzleIdentity(puzzle.id)
        if (!puzzles.has(id)) puzzles.set(id, puzzle)
      }
    }
    return { version: index.version, puzzles: [...puzzles.values()] }
  })())
  try { return await packPromises.get(key) } catch (error) { packPromises.delete(key); throw error }
}

function destsOf(chess) {
  const dests = new Map()
  for (const move of chess.moves({ verbose: true })) {
    if (!dests.has(move.from)) dests.set(move.from, [])
    dests.get(move.from).push(move.to)
  }
  return dests
}

export async function mount(host, ctx) {
  const mode = ctx.params?.mode
  const theme = ctx.params?.theme
  const challengeStage = mode === 'mixed' ? CHALLENGE_STAGES.find((stage) => stage.id === theme) : null
  const { t } = ctx
  if (!mode) return mountHub(host, ctx)
  if (mode === 'themes' && !theme) return mountThemes(host, ctx)
  if (!PUZZLE_MODES.includes(mode) && !EXTRA_MODES.includes(mode) && !(mode === 'theme' && THEMES.includes(theme))) {
    host.innerHTML = `<p class="empty">${t('exercises.unknown')} <a href="#/exercises">${t('exercises.back')}</a></p>`
    ctx.setActions({})
    return { destroy() {} }
  }
  host.innerHTML = `<p class="empty">${t('exercises.loading')}</p>`
  const attempts = await ctx.getPuzzleAttempts()
  const selectionMode = mode.startsWith('mate1') || theme === 'mateIn1' ? 'mate1' : mode === 'theme' ? 'mixed' : mode
  const isMate = selectionMode === 'mate1'
  const isRun = EXTRA_MODES.includes(mode)
  const ratingSettings = { elo: ctx.state.settings.elo, source: ctx.state.settings.eloSource }
  let puzzlesPack
  try { puzzlesPack = await loadPack(isMate) } catch (error) {
    host.innerHTML = `
      <h1>${t('exercises.title')}</h1>
      <p class="empty" role="status"></p>
      <div class="actions">
        <button type="button" class="cta primary">${t('exercises.retry')}</button>
        <a class="cta" href="#/exercises">${t('exercises.back')}</a>
      </div>
    `
    host.querySelector('[role=status]').textContent = t(error.message.startsWith('exercises.') ? error.message : 'exercises.loadError')
    host.querySelector('button').addEventListener('click', () => ctx.navigate(location.hash))
    ctx.setActions({})
    return { destroy() {} }
  }
  const { state, game, savePuzzleAttempt, setActions } = ctx
  const mateMaxRating = isMate ? Math.max(...puzzlesPack.puzzles.map((puzzle) => puzzle.rating)) : undefined
  const mateSettings = { ...ratingSettings, maxRating: mateMaxRating }
  let runAttempts = []
  let training = isMate ? null : derivePuzzleTraining(attempts, ratingSettings)
  let mateTraining = isMate ? deriveMateTraining(isRun ? runAttempts : attempts, mateSettings) : null
  const modeKey = mode === 'theme' ? (selectionMode === 'mate1' ? 'mate1' : 'themes') : mode
  const challengePool = challengeStage ? puzzlesPack.puzzles.filter((puzzle) => puzzle.rating >= challengeStage.min && puzzle.rating <= challengeStage.max) : puzzlesPack.puzzles
  let guided = false
  host.classList.add('board-screen', 'exercise-screen')
  host.innerHTML = `
    <div class="exercise-page" data-hue="${HUE[modeKey]}">
      <header class="exercise-head exercise-toolbar">
        <div class="exercise-identity"><h1 class="exercise-title">${mode === 'theme' ? t(`theme.${theme}`) : challengeStage ? `${t(`mode.${mode}`)} · ${t(`path.stage.${challengeStage.id}`)}` : t(`mode.${mode}`)}</h1></div>
        <div class="exercise-run-meta"><span class="exercise-record" ${isRun ? '' : 'hidden'}>${t('exercises.bestRecord', { count: state.settings[mode === 'mate1-series' ? 'mate1SeriesBest' : 'mate1TimedBest'] || 0 })}</span><span class="exercise-timer mono" ${mode === 'mate1-timed' ? '' : 'hidden'}>3:00</span><p class="exercise-score mono" aria-live="polite"></p></div>
      </header>
      <div class="drill-host exercise-stage">
        <section class="board-col">
          <div class="board-frame"><div class="cg-wrap board"></div><div class="promotion-choices" role="dialog" aria-modal="true" hidden aria-label="${t('exercises.promotion')}"></div></div>
        </section>
        <section class="drill-info exercise-info">
          ${scene(ART[modeKey], 'exercise-session-art')}
          <p class="exercise-rating exercise-detail"></p>
          <h2 class="exercise-prompt"></h2>
          <p class="feedback" data-tone="neutral" role="status">${t('exercises.yourTurn')}</p>
          <div class="exercise-explanation" hidden></div>
          <div class="actions exercise-actions">
            <button type="button" class="btn-hint">${t('exercises.hint')}</button>
            <button type="button" class="btn-next primary" hidden>${t('exercises.next')}</button>
          </div>
          <label class="exercise-auto-next"><input type="checkbox" ${state.settings.autoNextPuzzle ? 'checked' : ''}> ${t('exercises.autoNext')}</label>
          <p class="exercise-source">${t('exercises.source')}</p>
        </section>
      </div>
    </div>
  `
  const boardEl = host.querySelector('.board')
  const frame = host.querySelector('.board-frame')
  const ratingEl = host.querySelector('.exercise-rating')
  const promptEl = host.querySelector('.exercise-prompt')
  const feedbackEl = host.querySelector('.feedback')
  const scoreEl = host.querySelector('.exercise-score')
  const recordEl = host.querySelector('.exercise-record')
  const timerEl = host.querySelector('.exercise-timer')
  const hintEl = host.querySelector('.btn-hint')
  const explanationEl = host.querySelector('.exercise-explanation')
  const nextEl = host.querySelector('.btn-next')
  const autoNextEl = host.querySelector('.exercise-auto-next input')
  const promotionEl = host.querySelector('.promotion-choices')
  const st = {
    puzzle: null, chess: null, orientation: 'white', index: 1, recent: [], turn: 0, played: 0, solved: 0,
    xp: 0, cleanStreak: 0, seriesMistakes: 0, runStartedAt: 0, runEnded: false, errors: 0, hints: 0,
    startedAt: 0, complete: false, busy: false, timer: null, clock: null, pendingPromotion: null, saving: false, destroyed: false,
  }
  const cg = Chessground(boardEl, {
    coordinates: true,
    animation: { enabled: true, duration: 100 },
    highlight: { lastMove: true, check: true },
    premovable: { enabled: false },
    draggable: { showGhost: true },
    drawable: { enabled: true, visible: true },
    movable: { free: false, showDests: true, events: { after: onBoardMove } },
  })
  const ro = new ResizeObserver((entries) => {
    if (entries[0]?.contentRect.width > 0) cg.redrawAll()
  })
  ro.observe(frame)

  function feedback(tone, text) {
    feedbackEl.dataset.tone = tone
    feedbackEl.textContent = text
  }
  function currentMotif() {
    if (isMate) return 'mateIn1'
    return mode === 'theme' ? theme : primaryTheme(st.puzzle)
  }
  function updateRating() {
    const estimate = mateTraining ?? training[st.puzzle.cat]
    guided = needsPuzzleGuidance(estimate)
    ratingEl.textContent = `${t('exercises.difficulty', { rating: st.puzzle.rating })} · ${t('exercises.trainingRating', { rating: trainingTarget(estimate) })}`
  }
  function updateScore() {
    scoreEl.textContent = `${t('exercises.score', { solved: st.solved, played: st.played })} · ${st.xp} XP`
  }
  function playMoveSound(move) {
    sound.playMove(move, { playerColor: st.orientation[0], sounds: state.settings.sounds })
  }
  function boardState(lastMove) {
    cg.set({
      fen: st.chess.fen(), turnColor: st.chess.turn() === 'w' ? 'white' : 'black',
      check: st.chess.inCheck(), lastMove,
      movable: { color: st.complete || st.busy ? undefined : st.chess.turn() === 'w' ? 'white' : 'black', dests: st.complete || st.busy ? new Map() : destsOf(st.chess) },
    })
  }
  function endRun(key) {
    if (st.runEnded) return
    st.runEnded = true
    st.complete = true
    clearTimeout(st.timer)
    clearInterval(st.clock)
    boardState()
    hintEl.hidden = true
    nextEl.hidden = false
    nextEl.textContent = t('exercises.restartRun')
    feedback('good', t(key, { solved: st.solved }))
    if (mode === 'mate1-series' && st.solved > (state.settings.mate1SeriesBest || 0)) {
      ctx.saveSettings({ mate1SeriesBest: st.solved })
      recordEl.textContent = t('exercises.bestRecord', { count: st.solved })
    }
    if (mode === 'mate1-timed' && st.solved > (state.settings.mate1TimedBest || 0)) {
      ctx.saveSettings({ mate1TimedBest: st.solved })
      recordEl.textContent = t('exercises.bestRecord', { count: st.solved })
    }
  }
  function tick() {
    const remaining = Math.max(0, 180 - Math.floor((Date.now() - st.runStartedAt) / 1000))
    timerEl.textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
    if (remaining === 0) endRun('exercises.timeEnd')
  }
  function next() {
    if (st.saving || st.destroyed) return
    if (!st.complete) st.cleanStreak = 0
    clearTimeout(st.timer)
    if (st.runEnded) {
      st.runEnded = false
      st.played = 0
      st.solved = 0
      st.xp = 0
      st.cleanStreak = 0
      st.seriesMistakes = 0
      st.runStartedAt = 0
      if (isRun) {
        runAttempts = []
        mateTraining = deriveMateTraining(runAttempts, mateSettings)
      }
      updateScore()
    }
    if (mode === 'mate1-timed' && !st.runStartedAt) {
      st.runStartedAt = Date.now()
      st.clock = setInterval(tick, 1000)
      tick()
    }
    nextEl.textContent = t('exercises.next')
    st.puzzle = chooseTrainingPuzzle(challengePool, {
      mode: selectionMode, theme: mode === 'theme' ? theme : null, attempts, recent: st.recent, turn: st.turn,
      training, mateTraining, ...ratingSettings,
    })
    if (!st.puzzle) {
      clearInterval(st.clock)
      feedback('bad', t('exercises.none'))
      return
    }
    st.recent.push(st.puzzle.id)
    st.turn++
    st.chess = new Chess(st.puzzle.fen)
    const last = playUci(st.chess, st.puzzle.moves[0])
    st.index = 1
    st.errors = 0
    st.hints = 0
    st.startedAt = Date.now()
    st.complete = false
    st.busy = false
    st.pendingPromotion = null
    promotionEl.hidden = true
    explanationEl.hidden = true
    hintEl.hidden = false
    nextEl.hidden = true
    st.orientation = st.chess.turn() === 'w' ? 'white' : 'black'
    cg.set({ orientation: st.orientation })
    boardState([last.from, last.to])
    cg.setAutoShapes([])
    updateRating()
    promptEl.textContent = t(isMate ? 'exercises.mateQuestion' : guided ? 'exercises.guidedQuestion' : 'exercises.moveQuestion')
    feedback('neutral', t('exercises.yourTurn'))
  }
  async function finish(solved, message, move) {
    if (st.complete) return
    const finishedPuzzle = st.puzzle
    st.complete = true
    st.busy = false
    st.played++
    if (solved) st.solved++
    boardState(move && [move.from, move.to])
    if (solved) cg.setAutoShapes([])
    hintEl.hidden = true
    nextEl.hidden = false
    promotionEl.hidden = true
    feedback(solved ? 'good' : 'bad', message)
    const motif = currentMotif()
    const solution = solved && isMate ? st.chess.history().at(-1) : solutionLine(st.puzzle)
    explanationEl.textContent = t('exercises.explanation', { motif: motif ? t(`theme.${motif}`) : t(`mode.${st.puzzle.cat}`), solution })
    explanationEl.hidden = false
    const result = solved ? 'solved' : 'failed'
    const attempt = {
      id: finishedPuzzle.id, mode, result, errors: st.errors, ms: Date.now() - st.startedAt,
      rating: finishedPuzzle.rating, cat: finishedPuzzle.cat, aided: st.hints > 0, theme: motif,
      packVersion: finishedPuzzle.id.split('@')[1] || puzzlesPack.version,
    }
    if (solved) playMoveSound(move)
    else sound.play('error', { sounds: state.settings.sounds })
    if (mode === 'mate1-series') {
      st.seriesMistakes += attempt.errors
      if (st.seriesMistakes >= 3) endRun('exercises.seriesEnd')
    }
    st.saving = true
    nextEl.disabled = true
    let saved = false
    try {
      const res = game?.recordPuzzle?.(attempt, (activity, allActivity) => savePuzzleAttempt(attempt, activity, allActivity))
      saved = await (res?.saved ?? savePuzzleAttempt(attempt))
      if (saved) {
        st.xp += res?.xp ?? 0
        const entry = { ...attempt, ref: attempt.id, at: Date.now() }
        attempts.push(entry)
        if (isRun) runAttempts.push(entry)
        if (isMate) mateTraining = deriveMateTraining(isRun ? runAttempts : attempts, mateSettings)
        else training = derivePuzzleTraining(attempts, ratingSettings)
      }
    } catch {
      saved = false
    }
    st.saving = false
    if (st.destroyed) return
    nextEl.disabled = false
    updateScore()
    if (saved) {
      updateRating()
      st.cleanStreak = solved && !attempt.errors && !attempt.aided ? st.cleanStreak + 1 : 0
      if (st.cleanStreak && st.cleanStreak % 5 === 0) game?.celebratePuzzleStreak?.(st.cleanStreak)
    } else st.cleanStreak = 0
    if (!saved && st.puzzle === finishedPuzzle) feedback('bad', t('exercises.saveError'))
    if (solved && saved && st.puzzle === finishedPuzzle && !st.runEnded && autoNextEl.checked) {
      st.timer = setTimeout(() => {
        if (st.complete && st.puzzle === finishedPuzzle && !st.runEnded && autoNextEl.checked) next()
      }, 350)
    }
  }
  function mistake() {
    st.errors++
    st.chess.undo()
    boardState()
    if (st.errors < 3) sound.play('error', { sounds: state.settings.sounds })
    if (st.errors >= 3) {
      const expected = st.puzzle.moves[st.index]
      cg.setAutoShapes([{ orig: expected.slice(0, 2), dest: expected.slice(2, 4), brush: 'green' }])
      finish(false, t('exercises.reveal'))
    } else {
      const motif = currentMotif()
      feedback('bad', guided && st.errors === 1 && motif ? t('exercises.guidedRetry', { hint: t(`themeHint.${motif}`) }) : t(st.errors === 1 ? 'exercises.tryAgain' : 'exercises.oneMore'))
    }
  }
  function handleMove(orig, dest, promotion) {
    if (st.complete || st.busy) return
    const move = playUci(st.chess, orig + dest + (promotion || ''))
    if (!move) { boardState(); return }
    const uci = move.from + move.to + (move.promotion || '')
    const expected = st.puzzle.moves[st.index]
    const lastMove = [move.from, move.to]
    if (isMate) {
      if (st.chess.isCheckmate()) finish(true, t(st.errors || st.hints ? 'exercises.mateHelp' : 'exercises.mate', { move: move.san }), move)
      else mistake()
      return
    }
    if (uci !== expected) { mistake(); return }
    st.index++
    if (st.index >= st.puzzle.moves.length || st.chess.isGameOver()) {
      finish(true, t(st.errors === 0 ? 'exercises.good' : 'exercises.goodHelp', { move: move.san }), move)
      return
    }
    st.busy = true
    boardState(lastMove)
    playMoveSound(move)
    feedback('good', t('exercises.reply', { move: move.san }))
    st.timer = setTimeout(() => {
      const reply = playUci(st.chess, st.puzzle.moves[st.index])
      if (!reply) { finish(false, t('exercises.invalid')); return }
      st.index++
      st.busy = false
      boardState([reply.from, reply.to])
      playMoveSound(reply)
      feedback('neutral', t('exercises.followup'))
    }, 180)
  }
  function onBoardMove(orig, dest) {
    if (st.complete || st.busy) return
    sound.unlock()
    const piece = st.chess.get(orig)
    if (piece?.type === 'p' && (dest[1] === '1' || dest[1] === '8')) {
      st.pendingPromotion = { orig, dest }
      showPromotion(promotionEl, { dest, color: piece.color, orientation: st.orientation, t })
      return
    }
    handleMove(orig, dest)
  }
  promotionEl.addEventListener('click', (event) => {
    const code = event.target.closest('button')?.dataset.piece
    if (!st.pendingPromotion) return
    if (!code) { st.pendingPromotion = null; promotionEl.hidden = true; boardState(); return }
    const { orig, dest } = st.pendingPromotion
    st.pendingPromotion = null
    promotionEl.hidden = true
    handleMove(orig, dest, code)
  })
  promotionEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !st.pendingPromotion) return
    st.pendingPromotion = null
    promotionEl.hidden = true
    boardState()
  })
  hintEl.addEventListener('click', () => {
    if (st.complete || st.busy) return
    st.hints++
    if (isMate) {
      const expected = st.puzzle.moves[1]
      const orig = expected.slice(0, 2)
      cg.setAutoShapes([st.hints === 1 ? { orig, brush: 'blue' } : { orig, dest: expected.slice(2, 4), brush: 'green' }])
      feedback('neutral', t(st.hints === 1 ? 'exercises.mateHintPiece' : 'exercises.mateReveal'))
      return
    }
    const motif = currentMotif()
    feedback('neutral', motif ? t('exercises.hintText', { hint: t(`themeHint.${motif}`) }) : t('exercises.generalHint'))
  })
  nextEl.addEventListener('click', next)
  autoNextEl.addEventListener('change', () => ctx.saveSettings({ autoNextPuzzle: autoNextEl.checked }))
  setActions({ next })
  updateScore()
  next()
  return { destroy() { st.destroyed = true; clearTimeout(st.timer); clearInterval(st.clock); ro.disconnect(); cg.destroy() } }
}

// Finite campaign preparations share the verified packs and factual solution rendering.
export { loadPack, solutionLine, primaryTheme }
