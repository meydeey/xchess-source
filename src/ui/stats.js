// Progress statistics: streak, repertoire mastery, and practice across all played openings.
import { selection, openings } from '../data.js'
import { openingStats, aggregateStats, comparePracticeStats, globalStats, practiceStats } from '../core/stats.js'
import { recentInsights } from '../core/insights.js'
import { resolveOpening, getCachedLines, escapeHtml } from './shared.js'
import { t } from '../i18n.js'

function tile(value, label) {
  return `<li><b>${value}</b><span>${label}</span></li>`
}

function tableRow({ opening, hasTree, stats }, name, tr, formatAccuracy, formatNumber) {
  const openingLabel = opening
    ? `<a href="#/opening/${encodeURIComponent(opening.id)}">${escapeHtml(name)}</a>
       <small>· ${tr(`side.${opening.side}`)}</small>`
    : escapeHtml(name)
  const lineCounts = [stats.mastered, stats.learning, stats.review, stats.fresh, stats.total]
  return `
    <tr>
      <td>${openingLabel}</td>
      <td class="x-num">${formatNumber(stats.runs)}</td>
      <td class="x-num">${formatAccuracy(stats)}</td>
      ${lineCounts.map((count) => `<td class="x-num">${hasTree ? count : '-'}</td>`).join('')}
    </tr>
  `
}

// Monté seul (ancienne route #/stats) ou dans l'onglet Statistiques de Progrès (`embedded`), sans
// titre ni fil d'Ariane. La série affichée est celle du jeu (gels compris) quand il est chargé.
export async function mount(host, ctx) {
  const { state, setActions, embedded = false, game } = ctx
  if (embedded) host.style.minWidth = '0'
  const { locale } = state.settings
  const tr = (key, values) => t(locale, key, values)
  const formatNumber = new Intl.NumberFormat(locale).format
  const formatPercent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format
  const formatAccuracy = ({ successRate, flawless, measuredRuns }) => successRate == null ? '-' :
    tr('stats.practiceAccuracy', {
      rate: formatPercent(successRate),
      clean: formatNumber(flawless),
      measured: formatNumber(measuredRuns),
    })
  host.innerHTML = `
    ${embedded ? '' : `<p class="eyebrow"><a href="#/">${tr('today')}</a></p><h1>${tr('progress.stats')}</h1>`}
    <section class="x-card insights" data-hue="green"></section>
    <div class="stats-summary"></div>
    <details class="x-card stats-details"><summary>${tr('insights.details')}</summary><div class="stats-table-host"></div></details>
  `
  const summaryEl = host.querySelector('.stats-summary')
  const tableHost = host.querySelector('.stats-table-host')
  const insights = recentInsights({ puzzles: await ctx.getPuzzleAttempts(), activity: game?.events || [] })
  const nameOf = (group) => {
    if (group.kind === 'theme') return tr(`theme.${group.id}`)
    const opening = resolveOpening(group.id, { selection, openings })
    return state.settings.locale === 'fr' ? opening?.name || group.id : opening?.lichessName || opening?.name || group.id
  }
  const describe = (groups, empty) => groups.length ? `<ul>${groups.slice(0, 3).map((group) => `<li>${escapeHtml(nameOf(group))} · ${group.clean}/${group.count}</li>`).join('')}</ul>` : `<p>${tr(insights.eligible.length ? empty : 'insights.notEnough')}</p>`
  const href = insights.priority?.kind === 'theme' ? `#/exercises/theme/${encodeURIComponent(insights.priority.id)}` :
    insights.priority ? `#/train/${encodeURIComponent(insights.priority.id)}` : '#/exercises/mixed'
  host.querySelector('.insights').innerHTML = `
    <p class="x-note">${tr('insights.period')}</p>
    <h2 class="x-title">${tr('insights.title')}</h2>
    <p class="x-note">${tr('insights.sample', { count: String(insights.count) })} · ${tr('insights.local')}</p>
    <div class="insights-pair">
      <div><b>${tr('insights.strength')}</b>${describe(insights.strengths, 'insights.noStrength')}</div>
      <div><b>${tr('insights.priority')}</b>${describe(insights.weaknesses, 'insights.noWeakness')}</div>
    </div>
    <a class="x-btn x-btn-primary" href="${href}">${tr(insights.priority ? 'insights.action' : 'insights.start')}</a>
    <p class="x-note">${tr('insights.method')}</p>
  `

  const now = Date.now()
  const repertoire = new Set(state.repertoire)
  const openingIds = new Set([...repertoire, ...Object.keys(state.progress)])
  const rows = await Promise.all([...openingIds].map(async (openingId) => {
    const opening = resolveOpening(openingId, { selection, openings })
    const { tree, lines } = repertoire.has(openingId) ? await getCachedLines(opening) : {}
    const progress = state.progress[openingId]
    const stats = tree ? openingStats(lines, progress) : practiceStats(progress)
    return { openingId, opening, hasTree: !!tree, stats }
  }))
  const worked = rows.filter(({ stats }) => stats.runs > 0)
  setActions({})

  if (!repertoire.size && !worked.length) {
    tableHost.innerHTML = `<p class="empty">${tr('stats.emptyRepertoire')}</p>`
    return { destroy() {} }
  }

  const totals = aggregateStats(worked.map(({ stats }) => stats))
  const mastery = aggregateStats(rows.filter(({ openingId }) => repertoire.has(openingId)).map(({ stats }) => stats))
  const g = globalStats({ repertoire: state.repertoire, progress: state.progress, now })
  if (game) g.streak = game.state.streak.current

  summaryEl.innerHTML = `
    <ul class="record-list x-num">
      ${tile(g.streak, tr(g.streak === 1 ? 'stats.streakOne' : 'stats.streakMany'))}
      ${repertoire.size ? tile(`${mastery.mastered}/${mastery.total}`, tr('stats.masteredLines')) : ''}
      ${tile(formatAccuracy(totals), tr('stats.flawlessRate'))}
    </ul>
  `

  if (!worked.length) {
    tableHost.innerHTML = `<p class="empty">${tr('stats.noRuns')}</p>`
    return { destroy() {} }
  }

  tableHost.innerHTML = `
    <label class="stats-sort">
      <span class="x-note">${tr('stats.sortOpenings')}</span>
      <select>
        <option value="runs">${tr('stats.runs')}</option>
        <option value="success">${tr('practice.cleanRate')}</option>
      </select>
    </label>
    <div class="stats-scroll" tabindex="0" role="region" aria-label="${tr('insights.details')}">
      <table>
        <thead>
          <tr>
            <th>${tr('stats.opening')}</th>
            <th>${tr('stats.runs')}</th>
            <th>${tr('practice.cleanRate')}</th>
            <th>${tr('stats.mastered')}</th>
            <th>${tr('stats.learning')}</th>
            <th>${tr('stats.review')}</th>
            <th>${tr('stats.new')}</th>
            <th>${tr('stats.total')}</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
  `
  host.querySelector('.stats-details').open = true

  const sortSelect = tableHost.querySelector('select')
  const tableBody = tableHost.querySelector('tbody')
  const openingName = ({ opening, openingId }) => (locale === 'fr' ? opening?.name : opening?.lichessName || opening?.name) || openingId
  const renderRows = () => {
    worked.sort((a, b) => comparePracticeStats(a.stats, b.stats, sortSelect.value) ||
      openingName(a).localeCompare(openingName(b), locale))
    tableBody.innerHTML = worked.map((row) => tableRow(row, openingName(row), tr, formatAccuracy, formatNumber)).join('')
  }
  sortSelect.addEventListener('change', renderRows)
  renderRows()
  return { destroy() { sortSelect.removeEventListener('change', renderRows) } }
}
