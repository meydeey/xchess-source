// Openings: today's suggestion, my list (the repertoire, 1 heart), then 1 question to find an opening.
// The full catalogue stays reachable by search, and by the "More filters" panel for every other criterion.
import { selection, openings, stats, catalogMeta, canonicalOpeningId, categoryForOpening } from '../data.js'
import { OPENING_CATEGORIES, OPENING_GUIDES } from '../core/opening-practice.js'
import { buildIndex, filterOpenings, reviewState, sortOpenings, SITUATIONS, STYLES } from '../core/opening-search.js'
import { practiceStats } from '../core/stats.js'
import { bandStatsFor, debounce, getCachedLines, difficultyOf, escapeHtml, BAND_ORDER, ELO_SOURCE_LABEL, movesText, normalizeText } from './shared.js'
import { bar, bindHearts, heartButton, miniBoard } from './kit.js'
import { difficultyBadge } from './reward-art.js'
import { statusOf } from '../core/srs.js'
import { openingsRedesignMessages } from '../i18n-redesign-openings.js'
import '../visual-library.css'
import '../opening-complexity.css'

const FIRST = 6
const PAGE = 60
const LISTS = ['selection', 'catalog', 'repertoire', 'favorites']
const FAMILIES = ['classique', 'gambit', 'exotique']
// First direction of each sort; the reverse button flips it.
const SORTS = { level: 1, classics: 1, name: 1, eco: 1, score: -1, games: -1, difficulty: 1, progress: -1, due: 1, runs: -1, success: -1 }
const PIECES = { white: 'white king', e4: 'black pawn', d4: 'black knight' }
const index = buildIndex({ selection, openings, canonicalId: canonicalOpeningId })
const byId = new Map(index.map((o) => [o.id, o]))

export const describe = (id, t) => openingsRedesignMessages.en[`rd.openings.desc.${id}`] ? t(`rd.openings.desc.${id}`) : ''
// Share of games won, between 0 and 1. The full catalogue only has a beginner score: null there.
export function winRate(opening, band) {
  const rec = opening.tier === 'selection' ? bandStatsFor(stats, opening.id, 'selection', band) : null
  return rec?.games ? (opening.side === 'black' ? rec.black : rec.white) / rec.games : null
}

export async function mount(host, ctx) {
  const { params, state, band, navigate, saveSettings, setActions, t, recommendation } = ctx
  const tr = (key, values) => t(`rd.openings.${key}`, values)
  const locale = state.settings.locale
  const number = new Intl.NumberFormat(locale)
  const percent = (value) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(value)
  const nameOf = (o) => locale === 'fr' ? o.name : o.lichessName || o.name
  const now = Date.now()
  const practice = new Map(Object.entries(state.progress).map(([id, lines]) => [id, practiceStats(lines)]))
  const played = () => [...practice.keys()].filter((id) => practice.get(id).runs > 0 && byId.has(id))
  const categories = new Map()
  function categoryOf(o) {
    if (!categories.has(o.id)) categories.set(o.id, categoryForOpening(o))
    return categories.get(o.id)
  }

  const routeList = LISTS.includes(params.tab) ? params.tab : null
  const defaultSort = (list) => list === 'favorites' ? 'runs' : 'level'
  const initial = () => ({
    list: 'selection', situation: 'white', style: 'all', q: '', side: 'all', family: 'all', category: 'all',
    difficulty: 'all', sort: 'level', dir: 1, shown: FIRST,
  })
  const saved = history.state?.library
  const f = { ...initial(), ...(routeList ? { list: routeList, situation: null, sort: defaultSort(routeList), dir: SORTS[defaultSort(routeList)], shown: PAGE } : {}), ...saved?.filters }
  if (!saved && params.q) { f.q = params.q; f.list = 'catalog' } // #/library/catalog/B12: a square of the Atlas
  if (f.q) { f.situation = saved ? f.situation : null; f.shown = Math.max(f.shown, PAGE) }

  const options = (items, current) => items.map(([value, label]) => `<option value="${value}"${value === current ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('')
  const listLabel = (id) => id === 'repertoire' ? tr('mine') : t(id === 'favorites' ? 'library.favorites' : `library.tab.${id}`)
  const sortLabel = (id) => ({
    name: () => t('library.opening'), eco: () => 'ECO', score: () => 'Score', games: () => t('library.games'),
    difficulty: () => t('library.difficulty'), progress: () => t('library.progress'),
  })[id]?.() ?? tr(`sort.${id}`)
  const suggestion = recommendation()
  const pick = suggestion && byId.get(suggestion.id)

  host.innerHTML = `
    <div class="ol x-stack" data-hue="blue">
      <h1 class="x-visually-hidden">${t('nav.library')}</h1>
      ${pick ? pickHtml(pick) : ''}
      <section class="ol-mine" aria-labelledby="ol-mine-title"></section>
      <section class="ol-find" aria-labelledby="ol-find-title">
        <h2 class="x-title" id="ol-find-title">${tr('find')}</h2>
        <div class="ol-sit" role="group" aria-labelledby="ol-find-title">
          ${Object.keys(SITUATIONS).map((id) => `<button type="button" data-situation="${id}"><span class="cg-wrap ol-piece" aria-hidden="true"><piece class="${PIECES[id]}"></piece></span><span>${tr(`sit.${id}`)}</span><small>${tr(`hint.${id}`)}</small></button>`).join('')}
        </div>
        <div class="ol-filters">
          ${STYLES.map((id) => `<button type="button" class="ol-chip" data-style="${id}">${tr(`style.${id}`)}</button>`).join('')}
          <input type="search" class="ol-search" placeholder="${tr('search', { n: number.format(openings.length) })}" aria-label="${t('library.searchLabel')}" autocomplete="off" spellcheck="false">
        </div>
        <details class="ol-more">
          <summary><span>${tr('more')}</span></summary>
          <div class="ol-panel">
            <label>${tr('list')}<select data-filter="list">${options(LISTS.map((id) => [id, listLabel(id)]), f.list)}</select></label>
            <label>${tr('sort')}<select data-filter="sort">${options(Object.keys(SORTS).map((id) => [id, sortLabel(id)]), f.sort)}</select></label>
            <label>${t('library.difficulty')}<select data-filter="difficulty">${options([['all', t('library.allDifficulties')], ...[1, 2, 3, 4, 5].map((n) => [String(n), `${t(`opening.difficulty.${n}`)} (${n}/5)`])], f.difficulty)}</select></label>
            <label>${t('library.family')}<select data-filter="family">${options([['all', t('library.allFamilies')], ...FAMILIES.map((id) => [id, t(`family.${id}`)])], f.family)}</select></label>
            <label>${t('library.side')}<select data-filter="side">${options([['all', t('library.all')], ['white', t('side.white')], ['black', t('side.black')]], f.side)}</select></label>
            <label>${t('library.category')}<select data-filter="category">${options([['all', t('library.all')], ...OPENING_CATEGORIES.map((id) => [id, t(`opening.category.${id}`)])], f.category)}</select></label>
            <button type="button" class="x-btn" data-reverse>${tr('reverse')}</button>
            <form class="ol-rating">
              <p>${t('library.myRating', { elo: state.settings.elo, source: ELO_SOURCE_LABEL[state.settings.eloSource], band: t(`band.${band}`) })}</p>
              <label>${t('settings.elo')}<input name="elo" type="number" min="0" max="3000" step="1" value="${state.settings.elo}" required></label>
              <label>${t('settings.source')}<select name="source">${options(Object.entries(ELO_SOURCE_LABEL), state.settings.eloSource)}</select></label>
              <button type="submit" class="x-btn">${t('library.applyRating')}</button>
            </form>
          </div>
        </details>
        <div class="ol-summary"><p role="status"></p><button type="button" class="x-link" data-clear>${tr('clear')}</button></div>
        <div class="ol-grid"></div>
        <div class="ol-pager">
          <button type="button" class="x-btn" data-more></button>
          <button type="button" class="x-btn" data-less>${tr('seeLess')}</button>
        </div>
      </section>
    </div>
  `
  const $ = (selector) => host.querySelector(selector)
  const mineEl = $('.ol-mine')
  const grid = $('.ol-grid')
  const search = $('.ol-search')
  const details = $('.ol-more')
  const status = $('.ol-summary p')
  const clearButton = $('[data-clear]')
  const more = $('[data-more]')
  const less = $('[data-less]')

  function href(id) { return `#/opening/${encodeURIComponent(id)}` }
  function text(o) { return describe(o.id, t) || `${t(`side.${o.side}`)} · ${movesText(o.moves)}` }
  function pickHtml(o) {
    const rate = winRate(o, band)
    return `<section class="ol-pick">
      ${miniBoard(o.moves, o.side)}
      <div class="ol-pick-copy">
        <small>${tr(o.side === 'black' ? 'todayBlack' : 'todayWhite')}</small>
        <h2>${escapeHtml(nameOf(o))}</h2>
        <p>${escapeHtml(text(o))}</p>
        ${rate == null ? '' : `<p class="x-note">${tr('wins', { n: number.format(Math.round(rate * 100)) })}</p>`}
      </div>
      <div class="ol-pick-actions"><a class="x-btn x-btn-primary" data-open href="${href(o.id)}">${tr('try')}</a>${heartButton(o.id, ctx, nameOf(o))}</div>
    </section>`
  }

  // ---------- my openings ----------
  // Lines load on demand: they discard progress left by an older tree of the same opening.
  const mineLines = new Map()
  const stateOf = (id) => reviewState(state.progress[id], now, mineLines.get(id))
  function renderMine() {
    const rank = { due: 0, fresh: 1, ok: 2 }
    const mine = sortOpenings(state.repertoire.map((id) => byId.get(id)).filter(Boolean), (o) => rank[stateOf(o.id)])
    mineEl.innerHTML = `
      <div class="x-head"><h2 class="x-title" id="ol-mine-title">${tr('mine')}</h2>${mine.length ? `<span class="x-note">${tr('mineCount', { n: number.format(mine.length) })}</span>` : ''}</div>
      ${mine.length ? `<ul class="ol-mine-list">${mine.map((o) => {
        const review = stateOf(o.id)
        return `<li><a data-open href="${href(o.id)}">${miniBoard(o.moves, o.side)}<span><b>${escapeHtml(nameOf(o))}</b><small data-state="${review}">${tr(review)}</small></span></a></li>`
      }).join('')}</ul>` : `<p class="ol-invite">${tr('mineEmpty')}</p>`}
    `
  }

  // ---------- results ----------
  // Difficulty and progress come from the tree. Never played catalogue entries read the embedded index.
  const meta = new Map()
  function metaOf(o) {
    if (meta.has(o.id)) return meta.get(o.id)
    const indexed = o.tier === 'catalog' && !state.progress[o.id] ? catalogMeta(o.id) : null
    return indexed ? { total: indexed.lines, mastered: 0, difficulty: indexed.difficulty } : null
  }
  const dueAt = (o) => {
    const dates = Object.values(state.progress[o.id] || {}).map((p) => p.due).filter(Number.isFinite)
    return dates.length ? Math.min(...dates) : null
  }
  const levelOf = (o) => o.provisionalLevel ? Math.abs(BAND_ORDER.indexOf(o.provisionalLevel) - BAND_ORDER.indexOf(band)) : null
  const score = (o) => bandStatsFor(stats, o.id, o.tier, band)
  const VALUES = {
    level: levelOf,
    classics: (o) => { const i = OPENING_GUIDES.classics.indexOf(o.id); return i < 0 ? null : i },
    name: (o) => normalizeText(nameOf(o)),
    eco: (o) => o.eco ?? null,
    score: (o) => score(o)?.scoreLow ?? null,
    games: (o) => score(o)?.games ?? null,
    difficulty: (o) => metaOf(o)?.difficulty ?? null,
    progress: (o) => { const m = metaOf(o); return m?.total ? m.mastered / m.total : null },
    due: dueAt,
    runs: (o) => practice.get(o.id)?.runs ?? 0,
    success: (o) => practice.get(o.id)?.successRate ?? null,
  }
  function results() {
    const ids = f.list === 'repertoire' ? state.repertoire : f.list === 'favorites' ? played() : null
    const found = filterOpenings(index, {
      ...f, ids, tier: f.list === 'selection' ? 'selection' : null,
      difficultyOf: (o) => metaOf(o)?.difficulty, categoryOf,
    })
    const tie = f.sort === 'success'
      ? (a, b) => (practice.get(b.id)?.runs ?? 0) - (practice.get(a.id)?.runs ?? 0)
      : (a, b) => (score(b)?.scoreLow ?? 0) - (score(a)?.scoreLow ?? 0)
    return sortOpenings(found, VALUES[f.sort], f.dir, tie)
  }
  function metaLine(o) {
    const runs = practice.get(o.id)
    if (f.list === 'favorites' || f.sort === 'runs' || f.sort === 'success') {
      const count = runs?.runs ?? 0
      const label = t(count === 1 ? 'practice.oneRun' : 'practice.runCount', { count: number.format(count) })
      return runs?.successRate == null ? label : `${label}, ${t('practice.accuracy', { rate: percent(runs.successRate) })}`
    }
    if (f.sort === 'due') {
      const at = dueAt(o)
      if (at != null) return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(at)
    }
    const rate = winRate(o, band)
    const parts = o.tier === 'selection'
      ? [t(`band.${o.provisionalLevel}`), rate == null ? null : tr('winRate', { rate: percent(rate) })]
      : [o.eco, score(o) ? tr('score', { rate: percent(score(o).score) }) : null]
    if (f.sort === 'games' && score(o)) parts.push(`${t('library.games')} : ${number.format(score(o).games)}`)
    if (f.sort === 'eco' && o.tier === 'selection') parts.unshift(o.eco)
    return parts.filter(Boolean).join(', ')
  }
  function card(o) {
    const m = metaOf(o)
    const showDifficulty = m?.difficulty && (m.difficulty <= 2 || f.difficulty !== 'all' || f.sort === 'difficulty')
    const showProgress = m?.total && (m.mastered || f.sort === 'progress')
    return `<article class="ol-card">
      ${miniBoard(o.moves, o.side)}
      <div class="ol-card-copy">
        <h3><a data-open href="${href(o.id)}">${escapeHtml(nameOf(o))}</a></h3>
        <p>${escapeHtml(text(o))}</p>
        <p class="ol-meta">${escapeHtml(metaLine(o))}${showDifficulty ? ` ${difficultyBadge(m.difficulty, t)}` : ''}</p>
        ${showProgress ? `<p class="ol-progress">${bar(100 * m.mastered / m.total, { hue: 'green' })}<span>${m.mastered}/${m.total}</span></p>` : ''}
      </div>
      ${heartButton(o.id, ctx, nameOf(o))}
    </article>`
  }
  const isDefault = () => { const d = initial(); return Object.keys(d).every((key) => ['situation', 'style', 'shown'].includes(key) || d[key] === f[key]) }
  function renderControls() {
    for (const b of host.querySelectorAll('[data-situation]')) b.setAttribute('aria-pressed', String(b.dataset.situation === f.situation))
    for (const b of host.querySelectorAll('[data-style]')) b.setAttribute('aria-pressed', String(b.dataset.style === f.style))
    for (const s of host.querySelectorAll('[data-filter]')) s.value = f[s.dataset.filter]
    details.dataset.active = String(['side', 'family', 'category', 'difficulty'].some((key) => f[key] !== 'all') || f.list !== 'selection' && !f.q)
  }
  function renderResults() {
    const list = results()
    const shown = list.slice(0, f.shown)
    const left = list.length - shown.length
    const empty = f.list === 'repertoire' && !state.repertoire.length ? tr('mineEmpty')
      : f.list === 'favorites' && !played().length ? t('library.emptyFavorites') : t('library.noResults')
    grid.innerHTML = list.length ? shown.map(card).join('') : ''
    const plain = isDefault()
    status.textContent = list.length ? `${f.list === 'selection' ? '' : `${listLabel(f.list)}. `}${tr('results', { n: number.format(list.length) })}` : empty
    status.classList.toggle('x-visually-hidden', plain && list.length > 0)
    clearButton.hidden = plain && list.length > 0
    more.hidden = left <= 0
    more.textContent = f.shown === FIRST && list.length <= PAGE ? tr('seeAll', { n: number.format(list.length) }) : tr('seeMore', { n: number.format(Math.min(left, PAGE)) })
    less.hidden = shown.length <= FIRST
  }
  function update({ reset = true } = {}) {
    if (reset) f.shown = isDefault() ? FIRST : PAGE
    renderControls()
    renderResults()
    prefetch()
  }

  let destroyed = false
  let fetching = false
  async function loadMeta(o) {
    const { lines, header } = await getCachedLines(o)
    const progress = state.progress[o.id] || {}
    meta.set(o.id, lines.length
      ? { total: lines.length, mastered: lines.filter((l) => statusOf(progress, l.id) === 'mastered').length, difficulty: difficultyOf(header) }
      : null)
    return lines
  }
  // Trees needed by the current list only: the selection, what is in my list, what was played.
  async function prefetch() {
    if (fetching) return
    fetching = true
    const wanted = () => index.filter((o) => !meta.has(o.id) && (o.tier === 'selection' || (state.progress[o.id] && f.list !== 'selection')))
    let changed = false
    for (let batch = wanted(); batch.length && !destroyed; batch = wanted()) {
      for (const o of batch) {
        if (destroyed) return
        await loadMeta(o)
        changed = true
      }
    }
    fetching = false
    if (changed && !destroyed && host.isConnected && !host.contains(document.activeElement?.closest('.ol-grid'))) renderResults()
  }
  async function loadMine() {
    for (const id of state.repertoire) {
      if (destroyed) return
      const o = byId.get(id)
      if (o && state.progress[id] && !mineLines.has(id)) mineLines.set(id, await loadMeta(o))
    }
    if (!destroyed && host.isConnected && mineLines.size) renderMine()
  }

  // ---------- interactions ----------
  const scroller = document.getElementById('view')
  function remember() {
    history.replaceState({ ...history.state, library: { filters: { ...f }, open: details.open, top: [scroller?.scrollTop ?? 0, window.scrollY] } }, '')
  }
  host.addEventListener('click', (event) => {
    const button = event.target.closest('button')
    const link = event.target.closest('[data-open]')
    if (link && event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
      event.preventDefault()
      remember()
      navigate(link.getAttribute('href'), { fromLibrary: true })
    } else if (button?.dataset.situation) {
      f.situation = f.situation === button.dataset.situation ? null : button.dataset.situation
      update()
    } else if (button?.dataset.style) {
      f.style = button.dataset.style
      update()
    } else if (button && button === more) {
      const before = f.shown
      f.shown = before === FIRST ? PAGE : before + PAGE
      renderResults()
      grid.children[before]?.querySelector('a')?.focus({ preventScroll: true })
    } else if (button && button === less) {
      f.shown = FIRST
      renderResults()
      $('#ol-find-title').scrollIntoView({ block: 'start' })
      grid.querySelector('a')?.focus({ preventScroll: true })
    } else if (button && button === clearButton) {
      Object.assign(f, initial())
      search.value = ''
      update()
      search.focus({ preventScroll: true })
    } else if (button && 'reverse' in button.dataset) {
      f.dir = -f.dir
      update()
    }
  })
  host.addEventListener('change', (event) => {
    const key = event.target.dataset?.filter
    if (!key) return
    f[key] = event.target.value
    if (key === 'list') {
      f.situation = null
      f.sort = defaultSort(f.list)
    }
    if (key === 'list' || key === 'sort') f.dir = SORTS[f.sort]
    update()
  })
  // A search covers the whole catalogue: situation and style are lifted, then refine it on demand.
  const runSearch = debounce(() => {
    if (destroyed) return
    const before = f.q
    f.q = search.value.trim()
    if (f.q && !before) Object.assign(f, { situation: null, style: 'all', list: f.list === 'selection' ? 'catalog' : f.list })
    if (!f.q && before && f.list === 'catalog') Object.assign(f, { situation: 'white', list: 'selection' })
    update()
  }, 120)
  search.addEventListener('input', runSearch)
  $('.ol-rating').addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const elo = Number(form.elements.elo.value)
    if (!Number.isInteger(elo) || elo < 0 || elo > 3000) return
    remember()
    if (await saveSettings({ elo, eloSource: form.elements.source.value }) && !destroyed) navigate(location.hash)
  })
  const unbindHearts = bindHearts(host, ctx, () => { renderMine(); loadMine() })

  search.value = f.q
  details.open = saved?.open ?? false
  setActions({ search: () => { search.focus(); search.scrollIntoView({ block: 'center' }) } })
  renderMine()
  update({ reset: !saved && !routeList })
  loadMine()
  if (saved?.top) requestAnimationFrame(() => {
    if (destroyed) return
    if (scroller) scroller.scrollTop = saved.top[0]
    window.scrollTo(0, saved.top[1])
  })

  return {
    destroy() {
      destroyed = true
      unbindHearts()
    },
  }
}
