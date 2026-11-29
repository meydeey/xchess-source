import { selection, openings, catalogMeta } from '../data.js'
import { statusOf } from '../core/srs.js'
import { progressDays, sortEvents } from '../core/game.js'
import { buildSession } from '../core/session.js'
import { resolveOpening, getCachedLines, escapeHtml } from './shared.js'
import * as statsScreen from './stats.js'
import { t } from '../i18n.js'
import { bar, medal, objectIcon } from './kit.js'
import { rankLadder, rankName, throneHero, trophyRow } from './player.js'
import '../visual-progress.css'

const OVERVIEW_TABS = ['activity', 'memory']
const DETAILS = ['cards', 'trophies', 'atlas', 'stats']
const VOLUMES = ['A', 'B', 'C', 'D', 'E']
const PRACTICE_KINDS = ['line', 'puzzle', 'drill', 'rush']
const LINKS = [
  ['#/games', 'coach.myGames'],
  ['#/progress/cards', 'mastery.title'],
  ['#/progress/atlas', 'rd.progress.atlas'],
  ['#/progress/stats', 'progress.stats'],
  ['#/progress/activity', 'rd.progress.activity'],
  ['#/progress/memory', 'rd.progress.memory'],
]
const STRENGTHS = [['tactics', 'mates', 'violet'], ['attack', 'swords', 'coral'], ['defense', 'shield', 'blue'], ['technique', 'key', 'green']]
const MIN_ATTEMPTS = 5

export async function mount(host, ctx) {
  const { params, game, state } = ctx
  const locale = state.settings.locale
  const tr = (key, values) => t(locale, key, values)
  const tab = [...OVERVIEW_TABS, ...DETAILS].includes(params.tab) ? params.tab : null
  const g = game.derive()
  let sub

  if (!tab) {
    const attempts = await ctx.getPuzzleAttempts()
    host.innerHTML = overview(g, attempts, tr, locale)
    centerRank(host)
  } else if (OVERVIEW_TABS.includes(tab)) {
    const practice = game.events.filter((event) => PRACTICE_KINDS.includes(event.kind))
    const days = progressDays(state.progress)
    for (const event of practice) if (event.day) days.add(event.day)
    const content = tab === 'memory' ? await memory(state, tr, locale) : activity(practice, tr, locale, ctx.recommendation())
    host.innerHTML = `
      <div class="progress-page x-stack">
        <section class="x-card progress-panel">
          <h1 class="x-title">${tr(`rd.progress.${tab}`)}</h1>
          <nav class="progress-tabs" aria-label="${tr('nav.progress')}">
            ${OVERVIEW_TABS.map((id) => `<a href="#/progress/${id}"${id === tab ? ' aria-current="page"' : ''}>${tr(`progress.${id}`)}</a>`).join('')}
          </nav>
          ${tab === 'activity' ? `<p class="x-note x-num progress-days">${tr('progress.practiceDays')} : <b>${new Intl.NumberFormat(locale).format(days.size)}</b></p>` : ''}
          ${content}
        </section>
      </div>
    `
  } else {
    host.innerHTML = `
      <div class="progress-page">
        <h1 class="${tab === 'trophies' ? 'x-visually-hidden' : 'x-title'}">${tr(tab === 'cards' ? 'mastery.title' : tab === 'atlas' ? 'rd.progress.atlas' : `progress.${tab}`)}</h1>
        <div class="progress-body"></div>
      </div>
    `
    const body = host.querySelector('.progress-body')
    if (tab === 'cards') body.innerHTML = cardsView(await ctx.getMastery(), tr, locale)
    else if (tab === 'trophies') {
      body.innerHTML = trophies(g, tr, locale)
      centerRank(host)
    } else if (tab === 'atlas') body.innerHTML = await atlas(ctx, tr)
    else {
      body.innerHTML = `<div class="stats-host"></div>${xpHistory(g, tr, locale)}`
      sub = await statsScreen.mount(body.querySelector('.stats-host'), { ...ctx, embedded: true })
    }
  }
  return { destroy() { sub?.destroy?.() } }
}

// Puts the current rank in the middle of the ladder when the 11 ranks are wider than the screen.
function centerRank(host) {
  const ladder = host.querySelector('.x-ladder')
  const current = ladder?.querySelector('[aria-current]')
  if (!current) return
  const box = ladder.getBoundingClientRect()
  const item = current.getBoundingClientRect()
  ladder.scrollLeft += item.left - box.left - (box.width - item.width) / 2
}

const ratio = (a) => Math.min(a.value, a.target) / a.target
const byRatio = (a, b) => ratio(b) - ratio(a)

function trophyGrid(list, tr, locale) {
  return `<div class="trophy-rows">${list.map((a) => trophyRow(a, { t: tr, locale })).join('')}</div>`
}

function overview(g, attempts, tr, locale) {
  const num = new Intl.NumberFormat(locale)
  const { level } = g
  const ranks = level.nextTitle ? level.nextTitle.level - level.level : 0
  const heading = level.nextTitle
    ? tr(ranks === 1 ? 'rd.progress.nextRankOne' : 'rd.progress.nextRank', { count: ranks, rank: tr(`title.${level.nextTitle.level}`) })
    : tr('progress.allTitles')
  const next = g.achievements.filter((a) => !a.done).sort(byRatio).slice(0, 4)
  return `
    <div class="progress-page x-stack">
      ${throneHero(g, { t: tr, locale, heading, aside: tr('rd.progress.xpEarned', { xp: num.format(g.xp) }) })}
      <section class="x-card progress-ladder" aria-labelledby="progress-ladder"><h2 class="x-title" id="progress-ladder">${tr('rd.progress.path')}</h2>${rankLadder(level.level, { t: tr })}</section>
      <div class="progress-pair">
        ${xpHistory(g, tr, locale)}
        ${strengths(attempts, tr, locale)}
      </div>
      ${next.length ? `<section class="progress-section">
        <header class="x-head"><h2 class="x-title">${tr('rd.progress.nextTrophies')}</h2><a class="x-link" href="#/progress/trophies">${tr('rd.progress.allTrophies', { count: g.achievements.length })}</a></header>
        ${trophyGrid(next, tr, locale)}
      </section>` : `<a class="x-btn" href="#/progress/trophies">${tr('rd.progress.allTrophies', { count: g.achievements.length })}</a>`}
      <nav class="progress-links" aria-label="${tr('progress.shortcuts')}">
        ${LINKS.map(([href, key]) => `<a href="${href}">${tr(key)}<span aria-hidden="true">›</span></a>`).join('')}
      </nav>
    </div>
  `
}

// Share of puzzles solved per category. Below 5 attempts a rate would mean nothing: only the count shows.
function strengths(attempts, tr, locale) {
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 })
  const rows = STRENGTHS.map(([cat, icon, hue]) => {
    const played = attempts.filter((attempt) => attempt.cat === cat)
    const solved = played.filter((attempt) => attempt.result === 'solved').length
    const known = played.length >= MIN_ATTEMPTS
    const rate = known ? Math.floor((solved / played.length) * 100) / 100 : -1
    return { cat, icon, hue, rate, known, count: played.length }
  }).sort((a, b) => b.rate - a.rate)
  return `
    <section class="x-card strengths" aria-labelledby="progress-strengths">
      <h2 class="x-title" id="progress-strengths">${tr('rd.progress.strengths')}</h2>
      ${rows.some((row) => row.known) ? '' : `<p class="x-note">${tr('rd.progress.strengthsEmpty', { count: MIN_ATTEMPTS })}</p>`}
      <ul class="x-num">${rows.map((row) => `<li data-hue="${row.hue}">${objectIcon(row.icon)}<h3><a href="#/exercises/${row.cat}">${tr(`mode.${row.cat}`)}</a></h3>
        ${row.known ? `<b>${percent.format(row.rate)}</b>${bar(row.rate * 100)}` : `<small>${tr('rd.progress.attempts', { count: row.count, needed: MIN_ATTEMPTS })}</small>`}</li>`).join('')}</ul>
    </section>
  `
}

function openingName(opening, locale) {
  return locale === 'fr' ? opening.name : opening.lichessName || opening.name
}

function activity(practice, tr, locale, recommendation) {
  const completed = practice.filter((event) => Number.isFinite(event.at) && (event.kind !== 'puzzle' || event.data?.result === 'solved'))
  const recent = sortEvents(completed).slice(-5).reverse()
  if (!recent.length) return `
    <div class="progress-empty">
      <h2>${tr('progress.activityEmpty')}</h2>
      <p>${tr('opening.firstPrompt')}</p>
      <a class="cta primary" href="${recommendation ? `#/train/${encodeURIComponent(recommendation.id)}` : '#/library/selection'}">${tr(recommendation ? 'coach.firstStart' : 'nav.library')}</a>
    </div>
  `
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  const describe = (event) => {
    switch (event.kind) {
      case 'line': {
        const opening = resolveOpening(event.data?.o, { selection, openings })
        return opening ? [openingName(opening, locale), `#/opening/${encodeURIComponent(opening.id)}`] : [tr('nav.library'), '#/library']
      }
      case 'puzzle': return [tr('exercises.title'), '#/exercises/mixed']
      case 'drill': return [tr('coach.myGames'), '#/games']
      default: return ['Rush', '#/rush']
    }
  }
  return `<ul class="progress-entries">${recent.map((event) => {
    const [name, href] = describe(event)
    return `<li><a href="${href}">${escapeHtml(name)}</a><time datetime="${escapeHtml(event.day)}">${date.format(event.at)}</time></li>`
  }).join('')}</ul>`
}

async function memory(state, tr, locale) {
  const now = Date.now()
  const repertoire = state.repertoire.filter((id) => Object.values(state.progress[id] || {}).some((item) => item?.due <= now))
  const available = (await Promise.all(repertoire.map(async (id) => {
    const opening = resolveOpening(id, { selection, openings })
    return opening ? [id, { opening, lines: (await getCachedLines(opening)).lines }] : null
  }))).filter(Boolean)
  const { queue } = buildSession({
    repertoire,
    linesByOpening: Object.fromEntries(available.map(([id, { lines }]) => [id, lines])),
    progress: state.progress,
    newPerDay: 0,
    now,
  })
  if (!queue.length) return `
    <div class="progress-empty">
      <h2>${tr('progress.memoryEmpty')}</h2>
      <a class="cta" href="#/library/repertoire">${tr('library.tab.repertoire')}</a>
    </div>
  `
  const counts = new Map()
  for (const { openingId } of queue) counts.set(openingId, (counts.get(openingId) ?? 0) + 1)
  return `
    <div class="progress-review">
      <h2>${tr('progress.memoryReady')}</h2>
      <ul class="progress-entries">${available.map(([id, { opening }]) => counts.has(id) ? `
        <li><a href="#/opening/${encodeURIComponent(id)}">${escapeHtml(openingName(opening, locale))}</a><small>${tr('today.dueShort', { count: counts.get(id) })}</small></li>
      ` : '').join('')}</ul>
      <a class="cta primary" href="#/session/go">${tr('today.start')}</a>
    </div>
  `
}

function cardsView(mastery, tr, locale) {
  const nameOf = (card) => {
    if (card.kind === 'theme') return tr(`theme.${card.id}`)
    const opening = resolveOpening(card.id, { selection, openings })
    return locale === 'fr' ? opening?.name || card.id : opening?.lichessName || opening?.name || card.id
  }
  // Levels 0 to 5 share the 4 medal rings: grey, bronze (1 and 2), silver (3 and 4), gold (5).
  const ring = (level) => Math.min(3, Math.ceil(level / 2))
  const cardHtml = (card) => `
    <article class="mastery-card" data-hue="${card.kind === 'theme' ? 'violet' : 'blue'}">
      <header>${medal({ id: card.kind === 'theme' ? 'quests' : 'openings', tier: ring(card.level), tiers: [1, 2, 3] }, 'mastery-medal')}<div><h3>${escapeHtml(nameOf(card))}</h3><p>${tr(`mastery.level.${card.level}`)}${card.revive ? ` · <strong>${tr('mastery.revive')}</strong>` : ''}</p></div><b class="x-num">${card.level}/5</b></header>
      ${bar((card.level / 5) * 100)}
      <p>${card.recent.rate === null ? tr('mastery.recentEmpty') : tr('mastery.recent', card.recent)}</p>
      <p>${card.next ? tr(`mastery.next.${card.next.kind}`, card.next) : tr('mastery.max')}</p>
      ${card.level === 5 ? `<p class="mastery-plaque">${tr('mastery.cardPlaque')} · ${tr('mastery.level5Proof')}</p>` : ''}
      <a class="x-link" href="${card.href}">${tr('mastery.practice')}</a>
    </article>`
  const themes = mastery.cards.filter((card) => card.kind === 'theme')
  const openingsCards = mastery.cards.filter((card) => card.kind === 'opening').sort((a, b) => nameOf(a).localeCompare(nameOf(b), locale))
  return `
    <section class="x-card mastery-intro"><p>${tr('mastery.intro')}</p><details><summary>${tr('mastery.max')}</summary><p>${tr('mastery.rules')}</p></details></section>
    <section class="mastery-section"><h2 class="x-title">${tr('mastery.themes')}</h2><div class="mastery-grid">${themes.map(cardHtml).join('')}</div></section>
    <section class="mastery-section"><h2 class="x-title">${tr('mastery.openings')}</h2>${openingsCards.length ? `<div class="mastery-grid">${openingsCards.map(cardHtml).join('')}</div>` : `<p class="x-note">${tr('mastery.emptyOpenings')}</p>`}</section>
  `
}

// ---------- Trophées ----------
function trophies(g, tr, locale) {
  const { level, counters, achievements, streak } = g
  const NUM = new Intl.NumberFormat(locale)
  const unlocked = achievements.reduce((s, a) => s + a.tier, 0)
  const total = achievements.reduce((s, a) => s + a.tiers.length, 0)
  const open = achievements.filter((a) => !a.done).sort(byRatio)
  const groups = [
    ['rd.progress.groupNear', open.filter((a) => ratio(a) >= .5)],
    ['rd.progress.groupOpen', open.filter((a) => ratio(a) < .5)],
    ['rd.progress.groupWon', achievements.filter((a) => a.done)],
  ]
  const records = [
    [counters.comboBest, tr('progress.record.combo')],
    [counters.rushBest, tr('progress.record.rush')],
    [streak.best, tr('progress.record.streak')],
    [NUM.format(counters.lines), tr('progress.record.lines')],
    [`${NUM.format(counters.puzzlesSolved)}/${NUM.format(counters.puzzles)}`, tr('progress.record.puzzles')],
    [NUM.format(counters.masteredLines.size), tr('progress.record.mastered')],
    [NUM.format(counters.openings.size), tr('progress.record.openings')],
  ]
  return `
    <section class="x-card progress-ladder">
      <header class="x-head"><h2 class="x-title">${tr('rd.progress.rankLevel', { rank: rankName(level.level, tr), level: level.level })}</h2><span class="x-note x-num">${tr('rd.progress.tiers', { unlocked, total })}</span></header>
      ${rankLadder(level.level, { t: tr })}
      <p class="x-note x-num">${tr('rd.progress.xpEarned', { xp: NUM.format(g.xp) })}. ${level.nextTitle ? tr('progress.nextTitle', { title: tr(`title.${level.nextTitle.level}`), level: level.nextTitle.level }) : tr('progress.allTitles')}</p>
    </section>
    ${groups.map(([key, list]) => list.length ? `<section class="progress-section"><h2 class="x-title">${tr(key)}</h2>${trophyGrid(list, tr, locale)}</section>` : '').join('')}
    <section class="progress-section">
      <h2 class="x-title">${tr('rd.progress.records')}</h2>
      <ul class="record-list x-num">${records.map(([v, l]) => `<li><b>${v}</b><span>${l}</span></li>`).join('')}</ul>
    </section>
  `
}

// ---------- Atlas ECO ----------
// Niveau d'une case : 0 jamais joué, 1 au moins une ligne jouée, 2 une ligne maîtrisée, 3 une ouverture
// entièrement maîtrisée. Un code absent du catalogue reste grisé.
async function atlas({ state }, tr) {
  const openingsByCode = new Map()
  for (const o of [...openings, ...selection]) {
    if (!o.eco) continue
    if (!openingsByCode.has(o.eco)) openingsByCode.set(o.eco, new Set())
    openingsByCode.get(o.eco).add(o.id)
  }
  const level = new Map()
  const played = new Map()
  for (const [id, sub] of Object.entries(state.progress)) {
    const o = resolveOpening(id, { selection, openings })
    const entries = Object.keys(sub || {})
    if (!o?.eco || !entries.length) continue
    const mastered = entries.filter((lineId) => statusOf(sub, lineId) === 'mastered').length
    const total = catalogMeta(id)?.lines ?? (await getCachedLines(o)).lines.length
    const l = mastered && mastered >= total ? 3 : mastered ? 2 : 1
    level.set(o.eco, Math.max(level.get(o.eco) || 0, l))
    played.set(o.eco, (played.get(o.eco) || 0) + 1)
  }
  const explored = [...level.values()].length
  const mastered = [...level.values()].filter((l) => l >= 2).length
  const volumes = VOLUMES.map((v) => {
    const cells = Array.from({ length: 100 }, (_, i) => {
      const code = `${v}${String(i).padStart(2, '0')}`
      const count = openingsByCode.get(code)?.size || 0
      const lv = level.get(code) || 0
      const title = count
        ? tr('progress.atlasCell', { code, count, played: played.get(code) || 0 })
        : tr('progress.atlasMissing', { code })
      return count
        ? `<a class="eco-cell" data-level="${lv}" href="#/library/catalog/${code}" title="${title}" aria-label="${title}"></a>`
        : `<span class="eco-cell" data-level="none" title="${title}"></span>`
    }).join('')
    const done = [...level.keys()].filter((c) => c[0] === v).length
    const size = [...openingsByCode.keys()].filter((c) => c[0] === v).length
    return `
      <section class="eco-volume">
        <header><b>${v}</b><span>${tr(`progress.volume.${v}`)}</span><small class="x-num">${done}/${size}</small></header>
        ${bar((done / size) * 100, { hue: 'green' })}
        <div class="eco-grid">${cells}</div>
      </section>`
  }).join('')
  return `
    <section class="x-card atlas">
      <p class="atlas-summary">${tr('progress.atlasSummary', { explored, mastered, total: openingsByCode.size })}</p>
      <p class="atlas-legend">
        <span><i class="eco-cell" data-level="0"></i> ${tr('progress.atlasNever')}</span>
        <span><i class="eco-cell" data-level="1"></i> ${tr('progress.atlasPlayed')}</span>
        <span><i class="eco-cell" data-level="2"></i> ${tr('progress.atlasLineMastered')}</span>
        <span><i class="eco-cell" data-level="3"></i> ${tr('progress.atlasOpeningMastered')}</span>
      </p>
      <div class="eco-volumes">${volumes}</div>
    </section>
  `
}

// ---------- XP des 14 derniers jours ----------
// Barres partant de 0, valeur écrite sous chaque barre, objectif du jour en repère ; résumé textuel
// pour les lecteurs d'écran.
function xpHistory(g, tr, locale) {
  const NUM = new Intl.NumberFormat(locale)
  const DAY_FMT = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric' })
  const max = Math.max(g.today.goal, ...g.history.map((h) => h.xp), 1)
  const delta = g.week.prevXp ? Math.round(((g.week.xp - g.week.prevXp) / g.week.prevXp) * 100) : null
  const summary = tr('progress.xpSummary', { days: g.history.map((h) => `${DAY_FMT.format(new Date(`${h.day}T12:00:00`))} ${h.xp}`).join(', ') })
  return `
    <section class="x-card xp-history">
      <header class="x-head">
        <h2 class="x-title">${tr('progress.xp14')}</h2>
        <span class="x-note x-num">${tr('progress.xpGoal', { xp: g.today.goal })}</span>
      </header>
      <div class="xp-bars x-num" role="img" aria-label="${summary}" style="--g:${(g.today.goal / max).toFixed(3)}">
        <span class="xp-goal"></span>
        ${g.history.map((h, index) => `
          <div class="xp-col${h.xp >= g.today.goal ? ' met' : ''}${index === g.history.length - 1 ? ' now' : ''}">
            <span class="xp-bar" style="height:${(h.xp / max) * 100}%"></span>
            <small>${h.xp || ''}</small>
            <small>${Number(h.day.slice(8))}</small>
          </div>`).join('')}
      </div>
      <p class="x-note x-num">${tr('progress.xp7', { xp: NUM.format(g.week.xp) })}${delta != null ? tr('progress.xpDelta', { delta: `${delta >= 0 ? '+' : '−'}${Math.abs(delta)}` }) : ''}</p>
    </section>
  `
}
