// Réglages v2 : sections in a split view (Mac, iPad) or a list that opens 1 page per section (iPhone).
// Route: #/settings[/<section>]. Every control saves at once through saveSettings.
import { eloToBand } from '../core/metrics.js'
import {
  appearanceBoards, appearanceName, appearanceSets, BOARD_GROUPS, boardImageUrl, normalizeAppearance, PIECE_GROUPS, pieceImageUrl, resolveAppearance,
} from '../core/appearance.js'
import { ELO_SOURCE_LABEL, escapeHtml } from './shared.js'
import { GOALS, DEFAULT_GOAL } from '../core/game.js'
import { LOCALE_NAMES, resolveLocale } from '../i18n.js'
import { miniBoard } from './kit.js'
import * as sound from './sound.js'
import { MUSIC_TRACKS } from './music.js'

const SECTIONS = ['appearance', 'level', 'sound', 'language', 'data', 'help']
const HUE = { appearance: 'violet', level: 'blue', sound: 'green', language: 'amber', data: 'coral', help: 'grey' }
// Italian Game after 4...Nf6: every piece type on the board, with the last move and a selection shown.
const PREVIEW_MOVES = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6']
const PREVIEW_MARKS = [['g8', 'last'], ['f6', 'last'], ['d2', 'selected'], ['d3', 'dest'], ['d4', 'dest']]

const ICONS = {
  appearance: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 4h8v8H4zM12 12h8v8h-8z" fill="currentColor" stroke="none"/>',
  level: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  sound: '<path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  language: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.9 3.9 5.9 3.9 9s-1.3 6.1-3.9 9c-2.6-2.9-3.9-5.9-3.9-9S9.4 5.9 12 3z"/>',
  data: '<rect x="3" y="4" width="18" height="5" rx="1.3"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.4a2.6 2.6 0 1 1 3.7 2.4c-.7.3-1.2.9-1.2 1.7v.5"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/>',
  chev: '<path d="M9 5.5 15.5 12 9 18.5"/>', back: '<path d="M15 5 8 12l7 7"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3.2"/>',
  next: '<path d="M6 5.5v13l9-6.5z" fill="currentColor"/><path d="M18 5v14" stroke-width="2.4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  minus: '<path d="M6 12h12"/>', plus: '<path d="M6 12h12M12 6v12"/>',
  up: '<path d="M12 16V4M7 9l5-5 5 5M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>',
  down: '<path d="M12 4v12M7 11l5 5 5-5M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>',
}
const icon = (name, className = '') =>
  `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`

export async function mount(host, ctx) {
  const { state, saveSettings, resetAllProgress, downloadBackup, restoreBackup, notify, setActions, t, music } = ctx
  const locale = resolveLocale(state.settings.locale)
  const requested = ctx.params?.section
  const section = SECTIONS.includes(requested) ? requested : null
  const shown = section ?? 'appearance'
  const ui = { boardFilter: 'all', pieceFilter: 'all', resetAsk: false }
  const labelOf = (id) => t(id === 'language' ? 'settings.language' : id === 'data' ? 'settings.backup' : id === 'help' ? 'coach.support' : `prefs.${id}`)
  const shortOf = (id) => (id === 'appearance' || id === 'level' ? t(`prefs.${id}Short`) : labelOf(id))
  const appearance = () => resolveAppearance(state.settings)

  function summary(id) {
    const s = state.settings
    if (id === 'appearance') {
      const look = appearance()
      return `${appearanceName(appearanceBoards.get(look.board), locale)} · ${appearanceName(appearanceSets.get(look.pieces), locale)}`
    }
    if (id === 'level') return t('prefs.levelSub', { elo: s.elo, source: ELO_SOURCE_LABEL[s.eloSource] ?? '', count: s.newPerDay })
    if (id === 'sound') {
      const playback = music.state
      if (playback.status === 'playing') return t('prefs.playingSub', { track: MUSIC_TRACKS[playback.index].title })
      return t(s.sounds ? 'prefs.soundsOn' : 'prefs.soundsOff')
    }
    if (id === 'language') return LOCALE_NAMES[locale]
    if (id === 'data') return t('prefs.dataSub')
    return t('prefs.helpSub', { version: __XCHESS_RELEASE__.slice(0, 7) })
  }

  function navLink(id) {
    const current = id === shown
    return `<a class="prefs-link${id === 'appearance' ? ' prefs-link-look' : ''}" href="#/settings/${id}" data-section="${id}"${current ? ' aria-current="page"' : ''}>
      <span class="prefs-tile" data-hue="${HUE[id]}">${icon(id)}</span>
      ${id === 'appearance' ? `<span class="prefs-thumb">${miniBoard(PREVIEW_MOVES)}</span>` : ''}
      <span class="prefs-link-text"><span class="prefs-link-label">${escapeHtml(labelOf(id))}</span><span class="prefs-link-sub" data-summary="${id}">${escapeHtml(summary(id))}</span></span>
      ${icon('chev', 'prefs-chev')}
    </a>`
  }

  host.innerHTML = `<div class="prefs-host"><div class="prefs" data-open="${section ? 'section' : 'list'}">
    <nav class="prefs-nav" aria-labelledby="prefs-title">
      <h1 id="prefs-title" class="prefs-title">${t('settings.title')}</h1>
      <div class="prefs-group">${navLink('appearance')}</div>
      <div class="prefs-group">${['level', 'sound', 'language'].map(navLink).join('')}</div>
      <div class="prefs-group">${['data', 'help'].map(navLink).join('')}</div>
    </nav>
    <section class="prefs-pane" aria-labelledby="prefs-pane-title">
      <a class="prefs-back" href="#/settings">${icon('back')}${t('settings.title')}</a>
      <h2 id="prefs-pane-title" class="prefs-pane-title" tabindex="-1"><span class="prefs-full">${escapeHtml(labelOf(shown))}</span><span class="prefs-short">${escapeHtml(shortOf(shown))}</span></h2>
      <div class="prefs-body"></div>
    </section>
  </div></div>`

  const body = host.querySelector('.prefs-body')
  const refreshSummaries = () => {
    for (const el of host.querySelectorAll('[data-summary]')) el.textContent = summary(el.dataset.summary)
  }
  async function save(patch) {
    try {
      const saved = await saveSettings(patch)
      if (saved) refreshSummaries()
      return saved
    } catch {
      notify(t('prefs.saveFailed'))
      return false
    }
  }

  // ---------- shared controls ----------
  const switchRow = (key, label, hint = '', checked = Boolean(state.settings[key])) => `<div class="prefs-row">
      <span class="prefs-grow"><span class="prefs-label">${label}</span>${hint ? `<span class="prefs-hint">${hint}</span>` : ''}</span>
      <button type="button" class="prefs-switch" role="switch" aria-checked="${checked}" aria-label="${escapeHtml(label)}" data-toggle="${key}"></button></div>`
  const stepper = (key, min, max, step, label) => `<span class="prefs-stepper">
      <button type="button" data-step="${key}" data-delta="${-step}" aria-label="${escapeHtml(t('prefs.decrease', { label }))}">${icon('minus')}</button>
      <input type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${state.settings[key]}" data-number="${key}" aria-label="${escapeHtml(label)}">
      <button type="button" data-step="${key}" data-delta="${step}" aria-label="${escapeHtml(t('prefs.increase', { label }))}">${icon('plus')}</button></span>`
  const choice = (key, options, value) => `<div class="prefs-choice" role="group">${options.map(([id, label, sub]) =>
    `<button type="button" data-choice="${key}" data-value="${id}" aria-pressed="${String(id) === String(value)}">${label}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`

  // ---------- sections ----------
  function previewBoard() {
    const look = appearance()
    const label = t('prefs.preview', { board: appearanceName(appearanceBoards.get(look.board), locale), pieces: appearanceName(appearanceSets.get(look.pieces), locale) })
    const board = miniBoard(PREVIEW_MOVES, 'white', { label, className: 'orientation-white prefs-board' })
    const marks = PREVIEW_MARKS.map(([square, kind]) => {
      const x = square.charCodeAt(0) - 97
      const y = 8 - Number(square[1])
      return `<i class="prefs-mark ${kind}" style="left:${x * 12.5}%;top:${y * 12.5}%"></i>`
    }).join('')
    const coords = `<coords class="ranks" aria-hidden="true">${[1, 2, 3, 4, 5, 6, 7, 8].map((rank) => `<coord>${rank}</coord>`).join('')}</coords>`
      + `<coords class="files" aria-hidden="true">${[...'abcdefgh'].map((file) => `<coord>${file}</coord>`).join('')}</coords>`
    return board.replace('</div>', marks + coords + '</div>')
  }

  function appearanceSection() {
    const look = appearance()
    const board = appearanceBoards.get(look.board)
    const boards = [...appearanceBoards.values()].filter((item) => ui.boardFilter === 'all' || item.source === ui.boardFilter)
    const sets = [...appearanceSets.values()].filter((item) => ui.pieceFilter === 'all' || item.group === ui.pieceFilter)
    const chips = (groups, key, labelKey = (id) => `prefs.filter.${id}`) => `<div class="prefs-chips" role="group">${['all', ...groups].map((id) =>
      `<button type="button" class="prefs-chip" data-filter="${key}" data-value="${id}" aria-pressed="${ui[key] === id}">${t(labelKey(id))}</button>`).join('')}</div>`
    const boardSwatch = (item) => {
      const url = boardImageUrl(item)
      const style = url
        ? `background-image:url('${url}');background-size:200% 200%`
        : `background-image:repeating-conic-gradient(${item.dark} 0 25%, ${item.light} 0 50%);background-size:50% 50%`
      return `<span class="prefs-swatch" style="${style}"></span>`
    }
    return `<div class="prefs-look">
      <div class="prefs-look-board"><div class="prefs-frame">${previewBoard()}</div>
        <p class="prefs-caption"><b>${escapeHtml(appearanceName(board, locale))}</b> · ${escapeHtml(appearanceName(appearanceSets.get(look.pieces), locale))}</p></div>
      <div class="prefs-look-controls">
        <div class="prefs-picker"><h3>${t('prefs.board')} <small>${t('prefs.choices', { count: boards.length })}</small></h3>${chips(BOARD_GROUPS, 'boardFilter')}
          <div class="prefs-thumbs">${boards.map((item) => `<button type="button" class="prefs-thumb-btn" data-board="${item.id}" aria-pressed="${item.id === look.board}">${boardSwatch(item)}<span class="prefs-thumb-name">${escapeHtml(appearanceName(item, locale))}</span></button>`).join('')}</div></div>
        <div class="prefs-picker"><h3>${t('prefs.pieces')} <small>${t('prefs.choices', { count: sets.length })}</small></h3>${chips(PIECE_GROUPS, 'pieceFilter', (id) => `prefs.filter.${id === 'xchess' ? 'xchessSet' : id}`)}
          <div class="prefs-thumbs">${sets.map((item) => `<button type="button" class="prefs-thumb-btn" data-pieces="${item.id}" aria-pressed="${item.id === look.pieces}"><span class="prefs-swatch prefs-swatch-pieces" style="background-image:linear-gradient(90deg, ${board.light} 50%, ${board.dark} 50%)"><img alt="" src="${pieceImageUrl(item.id, 'wN')}" decoding="async"><img alt="" src="${pieceImageUrl(item.id, 'bN')}" decoding="async"></span><span class="prefs-thumb-name">${escapeHtml(appearanceName(item, locale))}</span></button>`).join('')}</div></div>
        <h3 class="prefs-group-title">${t('prefs.display')}</h3>
        <div class="prefs-group">${switchRow('look.coords', t('prefs.coords'), '', look.coords)}${switchRow('look.shadow', t('prefs.shadow'), '', look.shadow)}
          <div class="prefs-row prefs-stack"><label class="prefs-label" for="prefs-size">${t('prefs.size')}</label>
            <div class="prefs-range"><input id="prefs-size" type="range" min="75" max="105" step="1" value="${look.size}" data-look-size><output for="prefs-size">${look.size} %</output></div></div>
        </div>
      </div></div>`
  }

  function levelSection() {
    const s = state.settings
    const band = t(`band.${eloToBand(Number(s.elo) || 0, s.eloSource)}`)
    return `<h3 class="prefs-group-title">${t('prefs.myLevel')}</h3>
      <div class="prefs-group">
        <div class="prefs-row"><span class="prefs-grow prefs-label">${t('settings.elo')}</span>${stepper('elo', 0, 3000, 50, t('settings.elo'))}</div>
        <div class="prefs-row prefs-stack"><span class="prefs-label">${t('prefs.eloSource')}</span>${choice('eloSource', Object.entries(ELO_SOURCE_LABEL).map(([id, label]) => [id, label]), s.eloSource)}</div>
      </div>
      <p class="prefs-caption" data-band>${t('settings.band', { band })}</p>
      <h3 class="prefs-group-title">${t('prefs.training')}</h3>
      <div class="prefs-group">
        <div class="prefs-row"><span class="prefs-grow prefs-label">${t('settings.new')}</span>${stepper('newPerDay', 1, 50, 1, t('settings.new'))}</div>
        <div class="prefs-row prefs-stack"><span class="prefs-label">${t('settings.goal')}</span>${choice('dailyGoal', Object.keys(GOALS).map((xp) => [xp, t(`goal.${xp}`), `${xp} XP`]), s.dailyGoal || DEFAULT_GOAL)}</div>
      </div>`
  }

  function soundSection() {
    const playback = music.state
    const playing = playback.status === 'playing' || playback.status === 'loading'
    const status = t(`music.${playback.status}`, { track: MUSIC_TRACKS[playback.index].title })
    return `<div class="prefs-group">${switchRow('sounds', t('settings.sounds'), t('prefs.soundsHint'))}
        <button type="button" class="prefs-row prefs-action" data-act="test">${t('settings.testSound')}</button></div>
      <h3 class="prefs-group-title">${t('music.title')}</h3>
      <div class="prefs-group">
        <div class="prefs-player"><span class="prefs-disc">${icon('sound')}</span>
          <span class="prefs-grow"><span class="prefs-player-title" lang="fr">${escapeHtml(MUSIC_TRACKS[playback.index].title)}</span>
            <span class="prefs-hint" role="status">${escapeHtml(status)} · ${t('prefs.trackOf', { index: playback.index + 1, total: MUSIC_TRACKS.length })}</span></span>
          <button type="button" class="prefs-round prefs-round-main" data-act="play" aria-label="${t(playing ? (playback.status === 'loading' ? 'music.cancel' : 'music.pause') : 'music.play')}">${icon(playing ? 'pause' : 'play')}</button>
          <button type="button" class="prefs-round" data-act="next" aria-label="${t('music.next')}">${icon('next')}</button></div>
        ${MUSIC_TRACKS.map(({ title }, index) => `<button type="button" class="prefs-row" data-track="${index}"${index === playback.index ? ' aria-current="true"' : ''}>
          <span class="prefs-num">${index + 1}</span><span class="prefs-grow prefs-label" lang="fr">${escapeHtml(title)}</span>
          ${index === playback.index ? (playback.status === 'playing' ? '<span class="prefs-eq" aria-hidden="true"><i></i><i></i><i></i></span>' : icon('check', 'prefs-check')) : ''}</button>`).join('')}
      </div>`
  }

  function languageSection() {
    return `<div class="prefs-group">${Object.entries(LOCALE_NAMES).map(([id, name]) => `<button type="button" class="prefs-row" data-locale="${id}" lang="${id}" aria-pressed="${id === locale}">
      <span class="prefs-grow prefs-label">${name}</span>${id === locale ? icon('check', 'prefs-check') : ''}</button>`).join('')}</div>`
  }

  function dataSection() {
    return `<div class="prefs-group"><div class="prefs-row prefs-stack">
        <span><span class="prefs-label">${t('settings.backup')}</span><span class="prefs-hint">${t('settings.backupDesc')}</span></span>
        <div class="prefs-buttons"><button type="button" class="prefs-btn prefs-btn-primary" data-act="export">${icon('down')}${t('settings.export')}</button>
          <button type="button" class="prefs-btn" data-act="import">${icon('up')}${t('settings.import')}</button>
          <input type="file" class="prefs-file" accept="application/json,.json" hidden></div></div></div>
      <p class="prefs-caption">${t('coach.localStorage')}</p>
      <h3 class="prefs-group-title">${t('prefs.sensitive')}</h3>
      <div class="prefs-group">${ui.resetAsk
        ? `<div class="prefs-confirm" role="alertdialog" aria-labelledby="prefs-reset-text"><p id="prefs-reset-text">${t('settings.resetConfirm')}</p>
            <div class="prefs-buttons"><button type="button" class="prefs-btn" data-act="reset-cancel">${t('prefs.cancel')}</button>
            <button type="button" class="prefs-btn prefs-btn-danger" data-act="reset-confirm">${t('prefs.resetConfirmButton')}</button></div></div>`
        : `<button type="button" class="prefs-row prefs-danger" data-act="reset">${t('settings.reset')}</button>`}</div>`
  }

  function helpSection() {
    const release = __XCHESS_RELEASE__
    return `<p class="prefs-caption prefs-lead">${t('coach.localStorage')}</p>
      <div class="prefs-group">
        <a class="prefs-row" href="./support.html#${locale}"><span class="prefs-grow prefs-label">${t('settings.supportPage')}</span>${icon('ext', 'prefs-chev')}</a>
        <a class="prefs-row" href="./privacy.html#${locale}"><span class="prefs-grow prefs-label">${t('settings.privacyPolicy')}</span>${icon('ext', 'prefs-chev')}</a>
      </div>
      <h3 class="prefs-group-title">${t('prefs.about')}</h3>
      <div class="prefs-group">
        <div class="prefs-row"><span class="prefs-grow prefs-label">${t('settings.version')}</span><code class="prefs-value">${release}</code></div>
        <a class="prefs-row" href="https://github.com/meydeey/xchess-source/tree/xchess-${release}" target="_blank" rel="noopener noreferrer"><span class="prefs-grow prefs-label">${t('prefs.source')}</span>${icon('ext', 'prefs-chev')}</a>
        <div class="prefs-row"><span class="prefs-grow prefs-label">${t('prefs.art')}</span><span class="prefs-value">${t('prefs.artValue')}</span></div>
      </div>`
  }

  const RENDER = { appearance: appearanceSection, level: levelSection, sound: soundSection, language: languageSection, data: dataSection, help: helpSection }
  function render() {
    const keep = [...body.querySelectorAll('.prefs-thumbs')].map((el) => el.scrollLeft)
    const focused = document.activeElement && body.contains(document.activeElement) ? document.activeElement : null
    const focusKey = focused && ['data-board', 'data-pieces', 'data-filter', 'data-choice', 'data-toggle', 'data-track', 'data-locale', 'data-act', 'data-step']
      .map((name) => focused.hasAttribute(name) ? `[${name}="${CSS.escape(focused.getAttribute(name))}"]` : '').join('')
    body.innerHTML = RENDER[shown]()
    body.querySelectorAll('.prefs-thumbs').forEach((el, index) => { el.scrollLeft = keep[index] ?? 0 })
    if (focusKey) body.querySelector(focusKey)?.focus()
  }

  async function saveLook(patch) {
    const next = normalizeAppearance({ ...appearance(), ...patch })
    if (await save({ boardAppearance: next })) render()
  }

  body.addEventListener('click', async (event) => {
    const target = event.target.closest('button')
    if (!target) return
    const data = target.dataset
    if (data.board) await saveLook({ board: data.board })
    else if (data.pieces) await saveLook({ pieces: data.pieces })
    else if (data.filter) { ui[data.filter] = data.value; render() }
    else if (data.toggle?.startsWith('look.')) {
      const key = data.toggle.slice(5)
      await saveLook({ [key]: !appearance()[key] })
    } else if (data.toggle) { if (await save({ [data.toggle]: !state.settings[data.toggle] })) render() }
    else if (data.choice) {
      const value = data.choice === 'dailyGoal' ? Number(data.value) : data.value
      if (await save({ [data.choice]: value })) render()
    } else if (data.step) {
      const input = target.parentElement.querySelector('input')
      const value = Math.min(Number(input.max), Math.max(Number(input.min), (Number(state.settings[data.step]) || 0) + Number(data.delta)))
      if (await save({ [data.step]: value })) render()
    } else if (data.track) music.select(Number(data.track))
    else if (data.locale) {
      if (data.locale === locale) return
      if (await save({ locale: data.locale })) ctx.navigate('#/settings/language')
    } else if (data.act === 'test') {
      try { await sound.test() } catch (error) { notify(t('settings.soundError', { reason: String(error) })) }
    } else if (data.act === 'play') music.toggle()
    else if (data.act === 'next') music.next()
    else if (data.act === 'export') {
      target.disabled = true
      try { await downloadBackup() } catch { notify(t('settings.exportFailed')) } finally { target.disabled = false }
    } else if (data.act === 'import') body.querySelector('.prefs-file').click()
    else if (data.act === 'reset') { ui.resetAsk = true; render(); body.querySelector('[data-act="reset-cancel"]')?.focus() }
    else if (data.act === 'reset-cancel') { ui.resetAsk = false; render() }
    else if (data.act === 'reset-confirm') { ui.resetAsk = false; resetAllProgress() }
  })
  body.addEventListener('change', async (event) => {
    const el = event.target
    if (el.dataset.number) {
      const value = Math.min(Number(el.max), Math.max(Number(el.min), Math.round(Number(el.value) || 0)))
      if (await save({ [el.dataset.number]: value })) render()
    } else if (el.hasAttribute('data-look-size')) await saveLook({ size: Number(el.value) })
    else if (el.classList.contains('prefs-file') && el.files?.[0]) {
      try { await restoreBackup(el.files[0]) } catch { notify(t('settings.importFailed')) }
      el.value = ''
    }
  })
  // The size slider previews live through the document variable and saves when released.
  body.addEventListener('input', (event) => {
    if (!event.target.hasAttribute('data-look-size')) return
    document.documentElement.style.setProperty('--appearance-piece-size', event.target.value + '%')
    event.target.nextElementSibling.textContent = event.target.value + ' %'
  })

  render()
  if (ctx.params?.help) host.querySelector('.prefs-pane-title')?.focus()
  const unsubscribeMusic = music.subscribe(() => {
    refreshSummaries()
    if (shown === 'sound') render()
  })
  setActions({})
  return { destroy: unsubscribeMusic }
}
