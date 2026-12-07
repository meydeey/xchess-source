// Opening sheet: the next line move by move with its real explanations, the actions, my progress and
// who wins at each level. Local tree generation lives in generate.js, the engine game in play.js.
import { Chess } from 'chess.js'
import { selection, openings, stats, canonicalOpeningId, catalogMeta, getExplanations } from '../data.js'
import { statusOf } from '../core/srs.js'
import { practiceStats } from '../core/stats.js'
import { openingMemory } from '../core/game.js'
import { BANDS } from '../core/metrics.js'
import { MAIN_LINE_LABEL, moveLabel } from '../core/lines.js'
import { nextLines, styleOf } from '../core/opening-search.js'
import { platform } from '../platform/index.js'
import { runGeneration, mountGeneratePanel } from './generate.js'
import { mountPlay } from './play.js'
import * as sound from './sound.js'
import { bindHearts, heartButton, miniBoard } from './kit.js'
import { difficultyBadge } from './reward-art.js'
import { describe, winRate } from './library.js'
import { resolveOpening, getCachedLines, BAND_ORDER, difficultyOf, escapeHtml, movesText } from './shared.js'
import '../opening-complexity.css'
import '../visual-opening.css'

const NEXT = 3
const TAGS = new Set(['capture', 'check', 'mate', 'castle', 'sacrifice', 'fork', 'development', 'center', 'best-defense', 'mistake', 'frequent', 'threat'])

// Historical entry point of the local generation. { ok: false, reason: 'no-engine' } without an
// engine, never an exception.
export async function onGenerate(opening, { band, onProgress } = {}) {
  return runGeneration(opening, { band, onProgress })
}

function segmentsOf(rec, side) {
  if (!rec?.games) return null
  const [win, loss] = side === 'black' ? [rec.black, rec.white] : [rec.white, rec.black]
  return { games: rec.games, win: win / rec.games, draw: rec.draws / rec.games, loss: loss / rec.games }
}

export async function mount(host, ctx) {
  const { params, state, band, navigate, game, setActions, t } = ctx
  const tr = (key, values) => t(`rd.openings.${key}`, values)
  const locale = state.settings.locale
  const number = new Intl.NumberFormat(locale)
  const percent = (value) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(value)
  const opening = resolveOpening(params.id, { selection, openings })
  if (!opening) {
    host.innerHTML = `<p class="empty">${t('opening.missing')} <a href="#/library">${t('opening.back')}</a>.</p>`
    return { destroy() {} }
  }
  const openingId = canonicalOpeningId(opening.id)
  const canonical = resolveOpening(openingId, { selection, openings }) ?? opening
  const name = locale === 'fr' ? opening.name : opening.lichessName || opening.name
  const indexedDifficulty = catalogMeta(opening.id)?.difficulty
  const style = styleOf(canonical)
  const practice = practiceStats(state.progress[openingId])
  const progress = state.progress[openingId] || {}
  const description = describe(openingId, t)
  const movesCount = (line) => {
    const n = Math.ceil(line.moves.length / 2)
    return n === 1 ? tr('oneMove') : tr('moves', { n: number.format(n) })
  }
  const lineName = (line) => line.name === MAIN_LINE_LABEL ? t('train.mainLine') : line.name
  const tag = (text) => `<span class="x-pill">${escapeHtml(text)}</span>`

  host.innerHTML = `
    <div class="of" data-hue="blue">
      <header class="of-head">
        <div class="of-name"><h1>${escapeHtml(name)}</h1>${heartButton(openingId, ctx, name)}</div>
        ${description ? `<p>${escapeHtml(description)}</p>` : ''}
        <p class="of-moves">${escapeHtml(movesText(opening.moves))}</p>
        <div class="of-tags">
          ${tag(t(`side.${opening.side}`))}
          ${style ? tag(tr(`tag.${style}`)) : ''}
          ${canonical.provisionalLevel ? tag(tr('level', { level: t(`band.${canonical.provisionalLevel}`) })) : ''}
          ${opening.eco ? tag(opening.eco) : ''}
          <span class="of-difficulty" role="status"></span>
        </div>
        ${game?.pickOfDay() === openingId ? `<p class="of-double"><span class="x-pill" data-tone="amber">XP ×2</span> ${t('opening.pick')}</p>` : ''}
        <div class="of-actions">
          <button type="button" class="x-btn x-btn-primary of-train" disabled><span>${t('opening.train')}<small></small></span><span aria-hidden="true">→</span></button>
          <button type="button" class="x-btn of-explore" disabled>${tr('explore')}</button>
          <button type="button" class="x-btn of-play">${tr('play')}</button>
        </div>
        <p class="x-note of-no-engine" hidden>${tr('noEngine')}</p>
        <div class="of-generate" hidden>
          <p class="of-status"></p>
          <button type="button" class="x-btn of-generate-btn" hidden>${t('opening.generate')}</button>
          <div class="of-generate-host" hidden></div>
        </div>
      </header>
      <section class="of-board x-card">
        <div class="of-reader">
          <div class="of-position"></div>
          <div class="of-controls">
            <button type="button" class="of-arrow" data-step="-1" aria-label="${tr('prev')}">‹</button>
            <p class="of-explain" aria-live="polite"></p>
            <button type="button" class="of-arrow" data-step="1" aria-label="${tr('next')}">›</button>
          </div>
        </div>
        <div class="of-game" hidden>
          <div class="of-game-host drill-host"></div>
          <div class="of-game-actions">
            <button type="button" class="x-btn of-resign">${t('train.resign')}</button>
            <button type="button" class="x-btn of-stop">${tr('backToOpening')}</button>
          </div>
        </div>
      </section>
      <section class="of-progress x-card"></section>
      <section class="of-results x-card"></section>
    </div>
  `
  const $ = (selector) => host.querySelector(selector)
  const unbindHearts = bindHearts(host, ctx)
  let destroyed = false
  let panel = null
  let play = null
  let backLink = null

  // Back to the exact list this sheet was opened from: the top bar owns the link.
  const goBack = (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    history.back()
  }
  if (history.state?.fromLibrary) {
    backLink = document.querySelector('.app-back')
    backLink?.addEventListener('click', goBack)
  }

  // ---------- board ----------
  let line = { moves: opening.moves, name: '' }
  let played = []
  let explanations = null
  let step = 0
  let playable = false
  function card(ply) {
    const node = explanations?.nodes?.[line.moves.slice(0, ply + 1).join(' ')]
    if (!node) return { idea: t(explanations ? 'train.noMoveExplanation' : 'train.noExplanation'), details: [] }
    if (locale === 'fr') return node
    // Same rule as the trainer: facts and tags are translated, French sentences stay in French.
    const move = played[ply]
    const details = (node.tags || []).filter((value) => TAGS.has(value)).slice(0, 3).map((value) => t(`explain.tag.${value}`))
    if (node.facts?.freq != null && node.facts?.games != null) details.push(t('explain.frequency', { percent: Math.round(node.facts.freq * 100), games: node.facts.games }))
    return { idea: t('explain.pieceMove', { piece: t(`piece.${move.piece}`), square: move.to }), details }
  }
  const square = (key) => {
    const x = key.charCodeAt(0) - 97
    const y = 8 - Number(key[1])
    const [col, row] = opening.side === 'black' ? [7 - x, 7 - y] : [x, y]
    return `<i class="of-square" style="left:${col * 12.5}%;top:${row * 12.5}%"></i>`
  }
  function setLine(next, at) {
    const chess = new Chess()
    line = next
    for (const move of line.moves) chess.move(move)
    played = chess.history({ verbose: true })
    step = Math.min(at, line.moves.length)
    renderStep()
  }
  function renderStep() {
    const move = played[step - 1]
    const label = move ? moveLabel(step - 1, move.san) : ''
    $('.of-position').innerHTML = miniBoard(line.moves.slice(0, step), opening.side, { label: move ? tr('position', { move: label }) : tr('start') })
      + (move ? `<div class="of-squares" aria-hidden="true">${square(move.from)}${square(move.to)}</div>` : '')
    if (move) {
      const { idea, details = [], eval: evaluation, human } = card(step - 1)
      const extra = [...details, human, evaluation].filter(Boolean)
      $('.of-explain').innerHTML = `<span><b>${escapeHtml(label)}</b> ${escapeHtml(idea)}</span>${extra.map((text) => `<small>${escapeHtml(text)}</small>`).join('')}`
    } else $('.of-explain').textContent = tr('start')
    const [prev, next] = host.querySelectorAll('[data-step]')
    prev.disabled = step === 0
    next.disabled = step === line.moves.length
    renderPlayButton()
    for (const row of host.querySelectorAll('[data-line]')) row.setAttribute('aria-pressed', String(row.dataset.line === line.id))
  }
  function renderPlayButton() {
    const over = step === line.moves.length && new Chess(played.at(-1)?.after).isGameOver()
    $('.of-play').hidden = !platform.engine
    $('.of-no-engine').hidden = Boolean(platform.engine)
    $('.of-play').disabled = Boolean(play) || over || !$('.of-generate-host').hidden
  }
  function move(delta) {
    if (play) return
    const next = step + delta
    if (next < 0 || next > line.moves.length) return
    step = next
    if (delta > 0) {
      sound.unlock()
      sound.playMove(played[step - 1], { playerColor: opening.side[0], sounds: state.settings.sounds })
    }
    const focused = document.activeElement
    renderStep()
    // A disabled arrow loses the focus: keep it in the reader.
    if (focused?.disabled) host.querySelector('[data-step]:not(:disabled)')?.focus({ preventScroll: true })
  }
  const bindReader = () => setActions({ 'explore:back': () => move(-1), 'explore:forward': () => move(1) })

  // ---------- game from the displayed position ----------
  function startPlay() {
    if (play || !platform.engine) return
    setActions({})
    $('.of-reader').hidden = true
    $('.of-game').hidden = false
    const resign = $('.of-resign')
    resign.disabled = false
    play = mountPlay($('.of-game-host'), {
      fen: step ? played[step - 1].after : new Chess().fen(),
      sideEn: opening.side,
      engine: platform.engine,
      elo: state.settings.elo,
      t,
      getSounds: () => state.settings.sounds,
      onOver: () => { resign.disabled = true },
    })
    renderPlayButton()
    $('.of-board').scrollIntoView({ block: 'start' })
    $('.of-stop').focus({ preventScroll: true })
  }
  function stopPlay() {
    play?.destroy()
    play = null
    $('.of-game-host').replaceChildren()
    $('.of-game').hidden = true
    $('.of-reader').hidden = false
    bindReader()
    renderStep()
    $('.of-play').focus({ preventScroll: true })
  }

  // ---------- results by level ----------
  function renderResults() {
    const bands = canonical.tier === 'selection' ? stats.selection?.[canonical.id]?.bands : null
    if (!bands) {
      const rec = stats.catalog?.[opening.id]
      $('.of-results').innerHTML = `<p>${rec ? t('opening.catalogScore', { score: percent(rec.score), games: number.format(rec.games) }) : t('opening.catalogEmpty')}</p>`
      return
    }
    const rate = winRate(canonical, band)
    const range = ({ min, max }) => min === 0 ? tr('under', { max: max + 1 }) : max === Infinity ? tr('over', { min }) : tr('between', { min, max })
    $('.of-results').innerHTML = `
      <h2 class="x-title">${tr('whoWins')}</h2>
      ${rate == null ? '' : `<p class="x-note">${tr(opening.side === 'black' ? 'yourWinsBlack' : 'yourWinsWhite', { n: number.format(Math.round(rate * 100)) })}</p>`}
      <ul class="of-levels">${BAND_ORDER.map((id) => {
        const s = segmentsOf(bands[id], opening.side)
        const label = s ? tr('wdl', { win: percent(s.win), draw: percent(s.draw), loss: percent(s.loss), games: number.format(s.games) }) : t('opening.wdlEmpty')
        return `<li${id === band ? ' aria-current="true"' : ''}>
          <div><b>${t(`band.${id}`)}</b><small>${id === band ? tr('yourLevel') : range(BANDS[id])}</small></div>
          <div class="of-wdl" role="img" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${s ? ['win', 'draw', 'loss'].map((kind) => `<i data-kind="${kind}" style="width:${s[kind] * 100}%"></i>`).join('') : ''}</div>
          <strong>${s ? percent(s.win) : '-'}</strong>
        </li>`
      }).join('')}</ul>
      <p class="of-legend">${['win', 'draw', 'loss'].map((kind) => `<span><i data-kind="${kind}"></i>${tr(kind)}</span>`).join('')}<span>${tr('bandSource')}</span></p>
    `
  }

  // ---------- generation ----------
  function startGeneration() {
    const button = $('.of-generate-btn')
    button.hidden = true
    $('.of-generate-host').hidden = false
    renderPlayButton()
    panel = mountGeneratePanel($('.of-generate-host'), opening, { band, t })
    panel.done.then((res) => {
      if (destroyed) return
      if (res.ok) { navigate(`#/train/${encodeURIComponent(opening.id)}`); return }
      button.hidden = false
      $('.of-play').disabled = Boolean(play)
    })
  }

  function renderProgress(lines) {
    const mastered = lines.filter((l) => statusOf(progress, l.id) === 'mastered').length
    const fresh = lines.filter((l) => statusOf(progress, l.id) === 'new').length
    const memory = openingMemory(lines, progress)
    const facts = [
      memory ? t('opening.memory', { value: percent(memory.memory) }) : null,
      practice.successRate == null ? null : t('practice.accuracy', { rate: percent(practice.successRate) }),
    ].filter(Boolean)
    const next = nextLines(lines, progress, NEXT)
    $('.of-progress').innerHTML = `
      <div class="x-head"><h2 class="x-title">${tr('progress')}</h2><span class="x-note">${tr('lines', { n: number.format(lines.length) })}</span></div>
      <div class="of-figures">
        <p data-hue="blue"><b>${number.format(practice.runs)}</b><span>${tr(practice.runs === 1 ? 'oneRun' : 'runs')}</span></p>
        <p data-hue="violet"><b>${number.format(fresh)}</b><span>${tr('new')}</span></p>
        <p data-hue="green"><b>${number.format(mastered)}</b><span>${tr(mastered === 1 ? 'oneMastered' : 'mastered')}</span></p>
      </div>
      ${facts.length ? `<p class="x-note of-facts">${facts.map((fact) => `<span>${fact}</span>`).join('')}</p>` : ''}
      ${next.length ? `<div><h3>${tr('learnNext')}</h3><ol class="of-next">${next.map((l, i) => `<li><button type="button" data-line="${escapeHtml(l.id)}" aria-pressed="false"><span>${i + 1}</span><b>${escapeHtml(lineName(l))}</b><small>${movesCount(l)}</small></button></li>`).join('')}</ol></div>` : ''}
    `
    return next
  }

  host.addEventListener('click', (event) => {
    const button = event.target.closest('button')
    if (!button) return
    if (button.dataset.step) move(Number(button.dataset.step))
    else if (button.dataset.line) {
      const chosen = playable && linesById.get(button.dataset.line)
      if (!chosen) return
      if (play) stopPlay()
      setLine(chosen, opening.moves.length)
      button.focus({ preventScroll: true })
      if (window.innerWidth < 600) $('.of-board').scrollIntoView({ block: 'start' })
    } else if (button.classList.contains('of-train')) navigate(`#/train/${encodeURIComponent(opening.id)}`)
    else if (button.classList.contains('of-explore')) navigate(`#/train/${encodeURIComponent(opening.id)}/explore`)
    else if (button.classList.contains('of-play')) startPlay()
    else if (button.classList.contains('of-resign')) play?.resign()
    else if (button.classList.contains('of-stop')) stopPlay()
    else if (button.classList.contains('of-generate-btn')) startGeneration()
  })

  let linesById = new Map()
  const renderDifficulty = (value) => { $('.of-difficulty').innerHTML = value ? difficultyBadge(value, t) : '' }
  renderResults()
  renderDifficulty(indexedDifficulty)
  $('.of-progress').hidden = true
  setLine(line, opening.moves.length)
  bindReader()

  // Not awaited: the sheet stays interactive, and leaving it cannot strand a late mount.
  async function load() {
    const [{ lines, header, unavailable }, explained] = await Promise.all([getCachedLines(opening), getExplanations(opening.id)])
    if (destroyed || !host.isConnected) return
    explanations = explained
    renderDifficulty(difficultyOf(header) ?? indexedDifficulty)
    if (!lines.length) {
      $('.of-generate').hidden = false
      $('.of-status').textContent = t(unavailable ? 'opening.offline' : 'opening.noTree')
      const button = $('.of-generate-btn')
      button.hidden = Boolean(unavailable)
      button.disabled = !platform.engine
      if (platform.engine) button.title = t('opening.generateTitle')
      else button.textContent = t('opening.engineUnavailable')
      renderStep()
      return
    }
    playable = true
    linesById = new Map(lines.map((l) => [l.id, l]))
    $('.of-progress').hidden = false
    const [first] = renderProgress(lines)
    $('.of-train small').textContent = tr('nextLine', { name: lineName(first), moves: movesCount(first) })
    $('.of-train').disabled = false
    $('.of-explore').disabled = false
    if (play) return
    setLine(first, step)
  }
  load()

  return {
    destroy() {
      destroyed = true
      unbindHearts()
      backLink?.removeEventListener('click', goBack)
      // 1 engine for the whole app: no generation or game may outlive this screen.
      panel?.destroy()
      play?.destroy()
    },
  }
}
