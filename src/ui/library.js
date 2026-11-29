// Bibliothèque : le catalogue et les ouvertures personnelles en onglets, avec un tableau condensé
// (spec V2, L0 point 9) : 1 rangée = 1 ligne, colonnes alignées, en-têtes cliquables pour trier, camp
// en contrôle segmenté. Le catalogue complet (3 815 entrées) reste fluide grâce à la liste virtualisée
// de shared.js : seules les rangées visibles sont dans le DOM.
import { selection, openings, stats, catalogMeta, canonicalOpeningId, categoryForOpening } from '../data.js'
import { OPENING_CATEGORIES, OPENING_GUIDES } from '../core/opening-practice.js'
import { practiceStats } from '../core/stats.js'
import { statusOf, localDateStr, DAY } from '../core/srs.js'
import {
  bandStatsFor,
  normalizeText,
  debounce,
  createVirtualList,
  getCachedLines,
  difficultyOf,
  escapeHtml,
  ELO_SOURCE_LABEL,
  practiceRunsLabel,
} from './shared.js'
import { difficultyBadge } from './reward-art.js'
import '../visual-library.css'

const ROW_HEIGHT = 44
// Téléphone : rangée sur 2 lignes (nom, puis difficulté, progression, score), hauteur fixe elle aussi
// pour la liste virtuelle. Même seuil que la mise en page mobile de src/style.css.
const ROW_HEIGHT_MOBILE = 64
const MOBILE_QUERY = '(max-width: 640px)'
const TABS = ['selection', 'catalog', 'repertoire', 'favorites']
const selectionEntries = selection.map((opening) => ({ ...opening, tier: 'selection' }))
const catalogEntries = openings.map((opening) => ({ ...opening, tier: 'catalog' }))
const entriesById = new Map([...catalogEntries, ...selectionEntries].map((opening) => [opening.id, opening]))
const defaultSort = (tab, guide) => ({ id: tab === 'favorites' ? 'runs' : guide === 'classics' ? 'classics' : 'score', dir: -1 })
const GUIDE_ART = { classics: 'mixed', attack: 'attack', solidBlack: 'defense' }
// Colonnes triables : `dir` = sens du 1er clic ; un 2e clic inverse.
const COLUMNS = [
  { id: 'name', label: 'Ouverture', dir: 1 },
  { id: 'eco', label: 'ECO', dir: 1 },
  { id: 'side', label: 'Camp', dir: 1 },
  { id: 'category', label: 'Catégorie', dir: 1 },
  { id: 'difficulty', label: 'Difficulté', dir: 1, title: 'Learning load' },
  { id: 'score', label: 'Score', dir: -1, title: 'Score prudent dans ma tranche', extra: { id: 'games', label: 'Parties', dir: -1 } },
  { id: 'progress', label: 'Progression', dir: -1, title: 'Lignes maîtrisées sur le total' },
  { id: 'due', label: 'Échéance', dir: 1, title: 'Prochaine révision (répertoire)' },
]

// Échéance d'une ouverture : « aujourd'hui » si une ligne est due ou neuve (dans mon répertoire),
// sinon la plus proche échéance en jours calendaires ; null hors répertoire et sans progression.
export function dueOf(lines, progress, inRepertoire, now = Date.now()) {
  const played = lines.filter((l) => progress[l.id])
  if (!inRepertoire && !played.length) return null
  if (inRepertoire && played.length < lines.length) return { rank: 0, label: "aujourd'hui" }
  if (!played.length) return null
  const next = Math.min(...played.map((l) => progress[l.id].due))
  const days = Math.round((new Date(localDateStr(next)) - new Date(localDateStr(now))) / DAY)
  if (days <= 0) return { rank: 0, label: "aujourd'hui" }
  return { rank: days, label: days === 1 ? 'demain' : `dans ${days} j` }
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

export async function mount(host, ctx) {
  const { params, state, band, navigate, saveSettings, setActions, t, recommendation } = ctx
  const entryName = (entry) => state.settings.locale === 'fr' ? entry.name : entry.lichessName || entry.name
  const formatPercent = (value) => value == null ? '-' : new Intl.NumberFormat(state.settings.locale, { style: 'percent', maximumFractionDigits: 0 }).format(value)
  const formatGames = (value) => value == null ? '-' : new Intl.NumberFormat(state.settings.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
  const dueLabel = (due) => !due ? null : due.rank === 0 ? t('library.today') :
    due.rank === 1 ? t('library.tomorrow') : t('library.inDays', { days: due.rank })
  const suggestion = recommendation()
  const number = new Intl.NumberFormat(state.settings.locale)
  const practiceById = new Map(Object.entries(state.progress).map(([id, lines]) => [id, practiceStats(lines)]))
  const favorites = [...practiceById.keys()].filter((id) => practiceById.get(id).runs > 0).map((id) => entriesById.get(id)).filter(Boolean)
  const categoryCache = new Map()
  function categoryOf(entry) {
    if (!categoryCache.has(entry.id)) categoryCache.set(entry.id, categoryForOpening(entry))
    return categoryCache.get(entry.id)
  }
  const saved = history.state?.library
  let tab = saved?.tab ?? (TABS.includes(params.tab) ? params.tab : 'selection')
  let side = saved?.side ?? 'all'
  let category = saved?.category ?? 'all'
  let guide = saved ? saved.guide ?? null : tab === 'selection' && !params.q ? 'classics' : null
  let difficulty = saved?.difficulty ?? 'all'
  let sort = saved?.sort ?? defaultSort(tab, guide)
  const tabCounts = { selection: selection.length, catalog: openings.length, repertoire: state.repertoire.length, favorites: favorites.length }
  host.innerHTML = `
    <div class="lib-page">
      <h1 class="lib-page-title">${t('nav.library')}</h1>
      ${suggestion ? `<a class="lib-recommendation" href="#/train/${encodeURIComponent(suggestion.id)}" hidden>
        <img src="/art/opening.webp" alt="" width="150" height="100" />
        <span class="lib-recommendation-copy">
          <small>${t('opening.recommended')} · ${t(`side.${suggestion.side}`)}</small>
          <strong>${escapeHtml(entryName(suggestion))}</strong>
        </span>
        <span class="lib-recommendation-arrow" aria-hidden="true">›</span>
      </a>` : ''}
      <section class="lib-guide" aria-labelledby="lib-guide-title">
        <h2 id="lib-guide-title">${t('library.chooseStyle')}</h2>
        <div class="lib-guide-choices">
          ${Object.keys(OPENING_GUIDES).map((id) => `<button type="button" data-guide="${id}" aria-pressed="false">
            <img src="/art/skill-${GUIDE_ART[id]}.webp" width="36" height="36" alt="">
            ${t(`library.guide.${id}`)}
          </button>`).join('')}
        </div>
      </section>
      <div class="lib-top">
        <div class="tabs lib-tabs" role="tablist" aria-label="${t('library.catalogue')}">
          ${TABS.map((id) => `<button type="button" role="tab" data-tab="${id}" aria-selected="false">${t(id === 'favorites' ? 'library.favorites' : `library.tab.${id}`)} (${number.format(tabCounts[id])})</button>`).join('')}
        </div>
        <details class="lib-rating-control">
          <summary>${t('library.myRating', { elo: state.settings.elo, source: ELO_SOURCE_LABEL[state.settings.eloSource], band: t(`band.${band}`) })}</summary>
          <form class="lib-rating-form">
            <label>${t('settings.elo')}<input class="lib-elo" type="number" min="0" max="3000" step="1" value="${state.settings.elo}" required></label>
            <label>${t('settings.source')}<select class="lib-source">${Object.entries(ELO_SOURCE_LABEL).map(([key, label]) => `<option value="${key}" ${key === state.settings.eloSource ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
            <button type="submit" class="primary">${t('library.applyRating')}</button>
          </form>
        </details>
      </div>
      <div class="lib-categories seg" role="group" aria-label="${t('opening.category')}">
        ${['all', ...OPENING_CATEGORIES].map((key) => `<button type="button" data-category="${key}" aria-pressed="${category === key}">${t(key === 'all' ? 'library.all' : `opening.category.${key}`)}</button>`).join('')}
      </div>
      <div class="lib-tools">
        <input type="search" class="lib-search" placeholder="${t('library.searchShort')}" aria-label="${t('library.searchLabel')}" />
        <details class="lib-more"><summary>${t('library.filters')}</summary>
          <div class="lib-more-body">
            <div class="lib-difficulty" role="group" aria-label="${t('library.difficultyHint')}">
              <span>${t('library.difficulty')}</span>
              ${['all', 1, 2, 3, 4, 5].map((value) => `<button type="button" data-difficulty="${value}" aria-pressed="${String(value) === difficulty}">${value === 'all' ? t('library.all') : value}</button>`).join('')}
            </div>
            <div class="seg f-side" role="radiogroup" aria-label="${t('library.side')}">
              <button type="button" role="radio" data-side="all" aria-checked="${side === 'all'}">${t('library.all')}</button>
              <button type="button" role="radio" data-side="white" aria-checked="${side === 'white'}">${t('side.white')}</button>
              <button type="button" role="radio" data-side="black" aria-checked="${side === 'black'}">${t('side.black')}</button>
            </div>
            <select class="f-family" aria-label="${t('library.family')}"><option value="all">${t('library.allFamilies')}</option>${['classique', 'gambit', 'exotique'].map((key) => `<option value="${key}">${t(`family.${key}`)}</option>`).join('')}</select>
          </div>
        </details>
        <p class="lib-count"></p>
      </div>
      <div class="empty lib-empty" hidden>
        <p role="status"></p>
        <a class="cta" href="#/library/selection" hidden>${t('library.tab.selection')}</a>
      </div>
      <div class="lib-table">
        <div class="lib-head">
          ${COLUMNS.map((c) => `
            <span class="lib-cell lib-col-${c.id}">
              <span${c.id === 'score' || c.id === 'progress' ? ' class="lib-catalog-sort"' : ''}>
                <button type="button" class="lib-sort" data-sort="${c.id}"${c.title ? ` title="${t(`library.${c.id}Hint`)}"` : ''}>${c.id === 'eco' ? 'ECO' : c.id === 'score' ? 'Score' : c.id === 'name' ? t('library.opening') : t(`library.${c.id}`)}</button>${c.extra ? ` · <button type="button" class="lib-sort" data-sort="${c.extra.id}">${t('library.games')}</button>` : ''}
              </span>
              ${c.id === 'score' ? `<button type="button" class="lib-sort lib-personal-sort" data-sort="runs">${t('stats.runs')}</button>` : ''}
              ${c.id === 'progress' ? `<button type="button" class="lib-sort lib-personal-sort" data-sort="success">${t('practice.cleanRate')}</button>` : ''}
            </span>`).join('')}
        </div>
        <div class="lib-list vlist"></div>
      </div>
    </div>
  `
  const recommendationEl = host.querySelector('.lib-recommendation')
  const searchEl = host.querySelector('.lib-search')
  const sideButtons = [...host.querySelectorAll('.f-side button')]
  const familyEl = host.querySelector('.f-family')
  const diffButtons = [...host.querySelectorAll('[data-difficulty]')]
  const categoryButtons = [...host.querySelectorAll('[data-category]')]
  const guideButtons = [...host.querySelectorAll('[data-guide]')]
  const countEl = host.querySelector('.lib-count')
  const emptyEl = host.querySelector('.lib-empty')
  const emptyMessage = emptyEl.querySelector('p')
  const emptyRepertoireLink = emptyEl.querySelector('a')
  const tableEl = host.querySelector('.lib-table')
  const listHost = host.querySelector('.lib-list')
  const sortButtons = [...host.querySelectorAll('.lib-sort')]
  const filtersEl = host.querySelector('.lib-more')

  let visible = []
  // id -> { total, masteredCount, pct, difficulty, due } | null, une fois l'arbre chargé.
  const metaCache = new Map()

  function entriesForTab() {
    if (tab === 'selection') return guide ? OPENING_GUIDES[guide].map((id) => entriesById.get(id)).filter(Boolean) : selectionEntries
    if (tab === 'favorites') return favorites
    if (tab === 'repertoire') {
      return state.repertoire.map((id) => entriesById.get(id)).filter(Boolean)
    }
    return catalogEntries
  }

  function matchesSearch(entry, q) {
    if (!q) return true
    const hay = normalizeText(`${entry.name} ${entry.lichessName ?? ''} ${entry.eco ?? ''} ${entry.moves.join(' ')}`)
    return hay.includes(q)
  }
  function matchesFilters(entry) {
    if (category !== 'all' && categoryOf(entry) !== category) return false
    if (side !== 'all' && entry.side !== side) return false
    if (familyEl.value !== 'all' && entry.family !== familyEl.value) return false
    return true
  }
  // Valeur de tri : les entrées sans valeur finissent toujours en bas, quel que soit le sens.
  function sortValue(entry) {
    const meta = metaCache.get(entry.id)
    const bs = bandStatsFor(stats, entry.id, entry.tier, band)
    switch (sort.id) {
      case 'name': return normalizeText(entryName(entry))
      case 'eco': return entry.eco ?? null
      case 'side': return entry.side
      case 'category': return t(`opening.category.${categoryOf(entry)}`)
      case 'classics': return -OPENING_GUIDES.classics.indexOf(entry.id)
      case 'runs': return practiceById.get(canonicalOpeningId(entry.id))?.runs ?? 0
      case 'success': return practiceById.get(canonicalOpeningId(entry.id))?.successRate ?? null
      case 'difficulty': return meta?.difficulty ?? null
      case 'games': return bs?.games ?? null
      case 'progress': return meta ? meta.pct : null
      case 'due': return meta?.due?.rank ?? null
      default: return bs?.scoreLow ?? null
    }
  }
  function compare(a, b) {
    const va = sortValue(a)
    const vb = sortValue(b)
    if (va == null || vb == null) return (va == null) - (vb == null)
    if (va < vb) return -sort.dir
    if (va > vb) return sort.dir
    if (sort.id === 'success') return practiceById.get(b.id).runs - practiceById.get(a.id).runs
    return 0
  }

  function recompute() {
    const q = normalizeText(searchEl.value.trim())
    if (recommendationEl) recommendationEl.hidden = tab !== 'selection' || Boolean(q) || category !== 'all' || (guide !== null && guide !== 'classics')
    filtersEl.dataset.active = String(difficulty !== 'all' || side !== 'all' || familyEl.value !== 'all')
    const entries = entriesForTab()
    const matches = entries.filter((e) => matchesSearch(e, q) && matchesFilters(e))
    visible = (difficulty === 'all' ? matches : matches.filter((e) => String(metaCache.get(e.id)?.difficulty) === difficulty)).sort(compare)
    countEl.textContent = tab === 'catalog'
      ? t('library.countOf', { count: visible.length, total: openings.length })
      : t('library.count', { count: visible.length })
    const empty = !visible.length && (difficulty === 'all' || matches.every((e) => metaCache.has(e.id)))
    const emptyRepertoire = tab === 'repertoire' && !entries.length
    const emptyFavorites = tab === 'favorites' && !entries.length
    emptyEl.hidden = !empty
    tableEl.hidden = empty
    emptyMessage.textContent = empty ? t(emptyRepertoire ? 'library.emptyRepertoire' : emptyFavorites ? 'library.emptyFavorites' : 'library.noResults') : ''
    emptyRepertoireLink.hidden = !(emptyRepertoire || emptyFavorites)
    const activeCell = sortButtons.find((b) => b.dataset.sort === sort.id)?.closest('.lib-cell')
    for (const b of sortButtons) {
      const active = b.dataset.sort === sort.id
      b.dataset.active = String(active)
      b.dataset.dir = active ? (sort.dir > 0 ? 'asc' : 'desc') : ''
      const cell = b.closest('.lib-cell')
      cell.setAttribute('aria-sort', cell === activeCell ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none')
    }
    listHost.style.maxHeight = `${visible.length * rowHeight()}px`
    vlist.setCount(visible.length)
  }
  const recomputeDebounced = debounce(recompute, 120)

  function renderRow(i) {
    const e = visible[i]
    const bs = bandStatsFor(stats, e.id, e.tier, band)
    const meta = metaCache.get(e.id)
    const categoryLabel = t(`opening.category.${categoryOf(e)}`)
    const personal = tab === 'favorites' ? practiceById.get(canonicalOpeningId(e.id)) : null
    const score = bs ? `${formatPercent(bs.scoreLow)}<small> · ${formatGames(bs.games)}</small>` : '<span class="lib-muted">-</span>'
    const progress = meta
      ? `<span class="lib-pbar" aria-hidden="true"><i style="width:${Math.round(meta.pct * 100)}%"></i></span><span class="lib-num">${meta.masteredCount}/${meta.total}</span>`
      : '<span class="lib-muted">-</span>'
    return `
      <button type="button" class="lib-row" data-id="${e.id}" title="${escapeAttr(entryName(e))}">
        <span class="lib-cell lib-col-name">
          <span class="lib-opening-name">${escapeHtml(entryName(e))}</span>
          <small class="lib-mobile-category">${categoryLabel}</small>
        </span>
        <span class="lib-cell lib-col-eco">${e.eco ?? '-'}</span>
        <span class="lib-cell lib-col-side">${t(`side.${e.side}`)}</span>
        <span class="lib-cell lib-col-category">${categoryLabel}</span>
        <span class="lib-cell lib-col-difficulty">${meta?.difficulty ? difficultyBadge(meta.difficulty, t) : '<span class="lib-muted">-</span>'}</span>
        <span class="lib-cell lib-col-score">
          ${personal ? `<span aria-label="${practiceRunsLabel(t, number, personal.runs)}">${number.format(personal.runs)}</span>` : score}
        </span>
        <span class="lib-cell lib-col-progress">
          ${personal ? personal.successRate == null ? '<span class="lib-muted">-</span>'
            : `<span class="lib-num" title="${t('stats.practiceAccuracy', { rate: formatPercent(personal.successRate), clean: number.format(personal.flawless), measured: number.format(personal.measuredRuns) })}" aria-label="${t('practice.accuracy', { rate: formatPercent(personal.successRate) })}">${formatPercent(personal.successRate)}</span>`
            : progress}
        </span>
        <span class="lib-cell lib-col-due">${dueLabel(meta?.due) ?? '<span class="lib-muted">-</span>'}</span>
      </button>
    `
  }

  const mobileMq = window.matchMedia(MOBILE_QUERY)
  const rowHeight = () => (mobileMq.matches ? ROW_HEIGHT_MOBILE : ROW_HEIGHT)
  listHost.style.setProperty('--row-h', `${rowHeight()}px`)
  const vlist = createVirtualList(listHost, { rowHeight: rowHeight(), count: 0, renderRow })
  function onViewportChange() {
    listHost.style.setProperty('--row-h', `${rowHeight()}px`)
    listHost.style.maxHeight = `${visible.length * rowHeight()}px`
    vlist.setRowHeight(rowHeight())
  }
  mobileMq.addEventListener('change', onViewportChange)
  listHost.addEventListener('click', (ev) => {
    const row = ev.target.closest('.lib-row')
    if (!row) return
    // Restore the exact list from the history entry that precedes this opening.
    history.replaceState({ library: {
      tab, side, category, guide, difficulty, sort, q: searchEl.value, family: familyEl.value, filtersOpen: filtersEl.open,
    } }, '')
    navigate(`#/opening/${row.dataset.id}`, { fromLibrary: true })
  })

  // Remplit metaCache pour les entrées de l'onglet courant (difficulté, progression, échéance), puis
  // retrie : ces colonnes viennent de l'arbre, chargé à la demande. Une ouverture du catalogue complet
  // jamais jouée se lit dans l'index embarqué (ADR-0006), sans télécharger ses 3 815 arbres.
  let destroyed = false
  async function prefetchMeta() {
    const now = Date.now()
    for (const o of entriesForTab()) {
      if (destroyed) return
      if (metaCache.has(o.id)) continue
      const openingId = canonicalOpeningId(o.id)
      const indexed = o.tier === 'catalog' && !state.progress[openingId] && !state.repertoire.includes(openingId) && catalogMeta(o.id)
      if (indexed) {
        metaCache.set(o.id, { total: indexed.lines, masteredCount: 0, pct: 0, difficulty: indexed.difficulty, due: null })
        continue
      }
      const { lines, header } = await getCachedLines(o)
      if (!lines.length) { metaCache.set(o.id, null); continue }
      const p = state.progress[openingId] || {}
      const masteredCount = lines.filter((l) => statusOf(p, l.id) === 'mastered').length
      metaCache.set(o.id, {
        total: lines.length,
        masteredCount,
        pct: masteredCount / lines.length,
        difficulty: difficultyOf(header),
        due: dueOf(lines, p, state.repertoire.includes(openingId), now),
      })
    }
    if (!destroyed) recompute()
  }

  function switchTab(next) {
    if (next !== tab) {
      if (next !== 'selection') guide = null
      if (next === 'favorites' || tab === 'favorites' || sort.id === 'classics' || guide === 'classics') sort = defaultSort(next, guide)
    }
    tab = next
    if (tab !== 'selection') guide = null
    for (const button of guideButtons) button.setAttribute('aria-pressed', String(button.dataset.guide === guide))
    tableEl.dataset.personal = String(tab === 'favorites')
    host.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)))
    // Le catalogue complet n'a pas de famille : un filtre resté actif afficherait une liste vide.
    familyEl.hidden = tab === 'catalog' || tab === 'favorites'
    if (familyEl.hidden) familyEl.value = 'all'
    recompute()
    prefetchMeta()
  }
  host.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.tab === 'selection' && tab !== 'selection') guide = 'classics'
    switchTab(b.dataset.tab)
  }))
  for (const b of sideButtons) {
    b.addEventListener('click', () => {
      side = b.dataset.side
      sideButtons.forEach((x) => x.setAttribute('aria-checked', String(x === b)))
      recompute()
    })
  }
  for (const b of diffButtons) {
    b.addEventListener('click', () => {
      difficulty = b.dataset.difficulty
      diffButtons.forEach((button) => button.setAttribute('aria-pressed', String(button === b)))
      recompute()
    })
  }
  for (const b of categoryButtons) {
    b.addEventListener('click', () => {
      category = b.dataset.category
      categoryButtons.forEach((button) => button.setAttribute('aria-pressed', String(button === b)))
      recompute()
    })
  }
  for (const b of guideButtons) {
    b.addEventListener('click', () => {
      guide = guide === b.dataset.guide ? null : b.dataset.guide
      searchEl.value = ''
      familyEl.value = 'all'
      category = side = difficulty = 'all'
      filtersEl.open = false
      categoryButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.category === 'all')))
      sideButtons.forEach((button) => button.setAttribute('aria-checked', String(button.dataset.side === 'all')))
      diffButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.difficulty === 'all')))
      sort = defaultSort('selection', guide)
      switchTab('selection')
    })
  }
  for (const b of sortButtons) {
    b.addEventListener('click', () => {
      const id = b.dataset.sort
      const column = COLUMNS.find((c) => c.id === id) ?? COLUMNS.find((c) => c.extra?.id === id)?.extra
      sort = sort.id === id ? { id, dir: -sort.dir } : { id, dir: column?.dir ?? -1 }
      recompute()
    })
  }
  familyEl.addEventListener('change', recompute)
  host.querySelector('.lib-rating-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const elo = Number(host.querySelector('.lib-elo').value)
    if (!Number.isInteger(elo) || elo < 0 || elo > 3000) return
    await saveSettings({ elo, eloSource: host.querySelector('.lib-source').value })
    navigate(`#/library/${tab}`)
  })
  searchEl.addEventListener('input', () => {
    if (searchEl.value.trim() && tab === 'selection') switchTab('catalog')
    recomputeDebounced()
  })

  setActions({ search: () => searchEl.focus() })
  searchEl.value = saved?.q ?? params.q ?? '' // #/library/catalog/B12 : une case de l'Atlas
  familyEl.value = saved?.family ?? 'all'
  filtersEl.open = saved?.filtersOpen ?? false
  switchTab(tab)

  return {
    destroy() {
      destroyed = true
      vlist.destroy()
      mobileMq.removeEventListener('change', onViewportChange)
    },
  }
}
