// Progress statistics: streak, repertoire mastery, and practice across all played openings.
import { selection, openings } from '../data.js'
import { openingStats, aggregateStats, comparePracticeStats, globalStats, practiceStats } from '../core/stats.js'
import { recentInsights } from '../core/insights.js'
import { resolveOpening, getCachedLines, escapeHtml } from './shared.js'
import { t } from '../i18n.js'

const TILE_STYLE = 'flex:1 1 160px; padding:14px 16px; border-radius:6px; background:var(--surface); border:1px solid var(--line);'
const TILE_VALUE_STYLE = 'margin:0; font-size:28px; font-weight:700; color:var(--ink);'
const TILE_LABEL_STYLE = 'margin:4px 0 0; font-size:12.5px; color:var(--muted);'
const TH_STYLE = 'text-align:right; padding:8px 10px; color:var(--muted); font-weight:600; white-space:nowrap;'
const TD_STYLE = 'text-align:right; padding:8px 10px; white-space:nowrap;'
const ROW_STYLE = 'border-bottom:1px solid var(--line);'

function tile(value, label) {
  return `
    <div style="${TILE_STYLE}">
      <p class="mono" style="${TILE_VALUE_STYLE}">${value}</p>
      <p style="${TILE_LABEL_STYLE}">${label}</p>
    </div>
  `
}

function tableRow({ opening, hasTree, stats }, name, tr, formatAccuracy, formatNumber) {
  const openingLabel = opening
    ? `<a href="#/opening/${encodeURIComponent(opening.id)}" class="mono">${escapeHtml(name)}</a>
       <small style="color:var(--muted)">· ${tr(`side.${opening.side}`)}</small>`
    : escapeHtml(name)
  const lineCounts = [stats.mastered, stats.learning, stats.review, stats.fresh, stats.total]
  return `
    <tr style="${ROW_STYLE}">
      <td style="padding:8px 10px">${openingLabel}</td>
      <td class="mono" style="${TD_STYLE}">${formatNumber(stats.runs)}</td>
      <td class="mono" style="${TD_STYLE}">${formatAccuracy(stats)}</td>
      ${lineCounts.map((count) => `<td class="mono" style="${TD_STYLE}">${hasTree ? count : '-'}</td>`).join('')}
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
    <section class="card insights"></section>
    <div class="stats-summary"></div>
    <details class="stats-details"><summary>${tr('insights.details')}</summary><div class="stats-table-host"></div></details>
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
    <p class="eyebrow">${tr('insights.period')}</p>
    <h2>${tr('insights.title')}</h2>
    <p class="muted">${tr('insights.sample', { count: String(insights.count) })} · ${tr('insights.local')}</p>
    <div class="insights-pair">
      <div><b>${tr('insights.strength')}</b>${describe(insights.strengths, 'insights.noStrength')}</div>
      <div><b>${tr('insights.priority')}</b>${describe(insights.weaknesses, 'insights.noWeakness')}</div>
    </div>
    <a class="cta primary" href="${href}">${tr(insights.priority ? 'insights.action' : 'insights.start')} ↗</a>
    <p class="muted">${tr('insights.method')}</p>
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
    <div style="display:flex; flex-wrap:wrap; gap:12px; margin:16px 0 24px;">
      ${tile(g.streak, tr(g.streak === 1 ? 'stats.streakOne' : 'stats.streakMany'))}
      ${repertoire.size ? tile(`${mastery.mastered}/${mastery.total}`, tr('stats.masteredLines')) : ''}
      ${tile(formatAccuracy(totals), tr('stats.flawlessRate'))}
    </div>
  `

  if (!worked.length) {
    tableHost.innerHTML = `<p class="empty">${tr('stats.noRuns')}</p>`
    return { destroy() {} }
  }

  tableHost.innerHTML = `
    <label style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:12px 0;">
      <span class="muted">${tr('stats.sortOpenings')}</span>
      <select style="height:44px; padding:0 10px; border:1px solid var(--line); border-radius:4px; background:var(--raise); color:var(--ink); font-size:16px;">
        <option value="runs">${tr('stats.runs')}</option>
        <option value="success">${tr('practice.cleanRate')}</option>
      </select>
    </label>
    <div style="overflow-x:auto;" tabindex="0" role="region" aria-label="${tr('insights.details')}">
      <table style="width:100%; border-collapse:collapse; font-size:13px;">
        <thead>
          <tr style="${ROW_STYLE}">
            <th style="text-align:left; padding:8px 10px; color:var(--muted); font-weight:600;">${tr('stats.opening')}</th>
            <th style="${TH_STYLE}">${tr('stats.runs')}</th>
            <th style="${TH_STYLE}">${tr('practice.cleanRate')}</th>
            <th style="${TH_STYLE}">${tr('stats.mastered')}</th>
            <th style="${TH_STYLE}">${tr('stats.learning')}</th>
            <th style="${TH_STYLE}">${tr('stats.review')}</th>
            <th style="${TH_STYLE}">${tr('stats.new')}</th>
            <th style="${TH_STYLE}">${tr('stats.total')}</th>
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
