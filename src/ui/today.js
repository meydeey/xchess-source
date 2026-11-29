// Home: the player, the daily challenge, the session of the repertoire, the closest trophy, the week.
import { selection, stats } from '../data.js'
import { starterRepertoire } from '../core/session.js'
import { resolveLocale } from '../i18n.js'
import '../visual-home.css'
import { mountDaily, prepareDay, weekStrip } from './daily.js'
import { miniBoard } from './kit.js'
import { rankName, throneHero, trophyRow } from './player.js'
import { getCachedLines, difficultyOf, bandStatsFor, escapeHtml } from './shared.js'
import { hasPendingSession } from './session.js'

const SHOWN_OPENINGS = 3
const MIN_PUZZLES = 20 // below this, a success rate says nothing

function headingOf({ counters: c, level }, t) {
  const rate = Math.floor((c.puzzlesSolved / c.puzzles) * 100)
  if (c.puzzles >= MIN_PUZZLES && rate > 1) return t('rd.home.rate', { n: rate })
  if (!level.nextTitle) return t('rd.home.topRank')
  const n = level.nextTitle.level - level.level
  return t(n === 1 ? 'rd.home.nextRankOne' : 'rd.home.nextRank', { title: rankName(level.nextTitle.level, t), n })
}

function closestTrophy(achievements) {
  const share = ({ value, target }) => value / target
  return achievements.filter((a) => !a.done).sort((a, b) => share(b) - share(a))[0]
}

export async function mount(host, ctx) {
  const { state, band, game, saveRepertoire, navigate, setActions, t, recommendation } = ctx
  const locale = resolveLocale(state.settings.locale)
  const { repertoire } = state
  const nameOf = (opening) => escapeHtml(locale === 'fr' ? opening.name : opening.lichessName || opening.name)
  const row = (opening, note, href = `#/opening/${encodeURIComponent(opening.id)}`) => `<li><a class="home-line" href="${href}">
    ${miniBoard(opening.moves, opening.side)}<div><b>${nameOf(opening)}</b><span>${escapeHtml(note)}</span></div></a></li>`
  const button = (href, label, primary = false) => `<a class="x-btn x-btn-wide${primary ? ' x-btn-primary' : ''}" href="${href}">${escapeHtml(label)}</a>`
  const title = (text) => `<h2 class="x-title">${escapeHtml(text)}</h2>`
  // The daily banner holds the main action, unless it is not there yet.
  const primaryAction = () => !game.derive().today.daily

  function welcomeCard() {
    const firstOpening = !Object.values(state.progress).some((lines) => Object.keys(lines).length)
    const suggestion = recommendation()
    return `
      ${title(t(firstOpening && suggestion ? 'coach.firstTitle' : suggestion ? 'opening.recommended' : 'today.starter'))}
      ${suggestion
        ? `<ul class="home-lines">${row(suggestion, `${t(`side.${suggestion.side}`)} · ${t('opening.firstPrompt')}`)}</ul>`
        : `<p class="x-note">${escapeHtml(t('today.starterDesc'))}</p>`}
      <div class="home-actions">
        ${suggestion ? button(`#/train/${encodeURIComponent(suggestion.id)}`, t('opening.train'), primaryAction()) : button('#/library/selection', t('nav.library'), primaryAction())}
        <details class="home-starter-details"><summary>${escapeHtml(t('today.starter'))}</summary><div class="home-starter" aria-live="polite"></div></details>
      </div>`
  }

  function sessionCard({ session, openingsById, rushReady }, resume) {
    const repertoireLink = `<a class="x-link" href="#/library/repertoire">${escapeHtml(t('today.myRepertoire'))}</a>`
    if (!session.total) return `
      <div class="x-head">${title(t('today.repertoireReady'))}${repertoireLink}</div>
      <p class="x-note">${escapeHtml(t('today.repertoireReadyDesc'))}</p>
      <div class="home-actions">
        ${button('#/exercises', t('today.tryPuzzle'), primaryAction())}
        ${rushReady ? button('#/rush', t('today.launchRush')) : ''}
      </div>`
    const notes = new Map()
    for (const { openingId, isNew } of session.queue) if (!notes.has(openingId)) notes.set(openingId, t(isNew ? 'rd.home.session.new' : 'rd.home.session.due'))
    const rows = [...notes].map(([id, note]) => [openingsById.get(id).opening, note])
    const rest = rows.slice(SHOWN_OPENINGS)
    const counts = [
      session.dueCount ? t('today.dueShort', { count: session.dueCount }) : '',
      session.newCount ? t('today.freshShort', { count: session.newCount }) : '',
      t('today.minutesShort', { count: session.total }),
    ].filter(Boolean).join(' · ')
    return `
      <div class="x-head">${title(t('today.session'))}${repertoireLink}</div>
      <div class="home-lines">
        <p class="x-note">${escapeHtml(resume ? `${counts} · ${t('coach.resumeNote')}` : counts)}</p>
        <ul class="home-lines">${rows.slice(0, SHOWN_OPENINGS).map(([opening, note]) => row(opening, note)).join('')}</ul>
        ${rest.length ? `<details><summary>${escapeHtml(t('rd.home.session.more', { n: rest.length }))}</summary><ul>${rest.map(([opening, note]) => `<li>${nameOf(opening)} · ${escapeHtml(note)}</li>`).join('')}</ul></details>` : ''}
      </div>
      ${button('#/session/go', t(resume ? 'coach.resume' : 'today.start'), primaryAction())}`
  }

  setActions({})
  host.innerHTML = `
    <div class="x-stack home">
      <div class="home-hero"></div>
      <div class="home-daily"></div>
      <div class="home-pair">
        <section class="x-card home-card home-session">${repertoire.length ? `${title(t('today.session'))}<p class="x-note" role="status">${escapeHtml(t('today.preparing'))}</p>` : welcomeCard()}</section>
        <section class="x-card home-card home-trophy"></section>
      </div>
      ${weekStrip(ctx, { all: true })}
    </div>`

  const hero = host.querySelector('.home-hero')
  function renderPlayer(g) {
    const { daily } = g.today
    const ghostXp = daily && !daily.done ? daily.xp : 0
    const focused = hero.contains(document.activeElement)
    hero.innerHTML = throneHero(g, { t, locale, heading: headingOf(g, t), ghostXp, note: ghostXp ? t('rd.home.daily.ghost', { xp: ghostXp }) : '' })
    if (focused) hero.querySelector('h1').focus({ preventScroll: true })

    const trophy = closestTrophy(g.achievements)
    const tiers = { done: g.achievements.reduce((n, a) => n + a.tier, 0), total: g.achievements.reduce((n, a) => n + a.tiers.length, 0) }
    host.querySelector('.home-trophy').innerHTML = `
      ${title(t('rd.home.trophy'))}
      ${trophy ? trophyRow(trophy, { t, locale }) : ''}
      ${button('#/progress/trophies', t('rd.home.trophies', tiers))}`
  }
  renderPlayer(game.derive())
  const destroyers = [mountDaily(host.querySelector('.home-daily'), ctx), game.subscribe(renderPlayer)]
  const destroy = () => { for (const stop of destroyers) stop() }

  const starterDetails = host.querySelector('.home-starter-details')
  let loadingStarter = false
  starterDetails?.addEventListener('toggle', async () => {
    if (!starterDetails.open || loadingStarter) return
    loadingStarter = true
    const body = starterDetails.querySelector('.home-starter')
    body.textContent = t('today.preparing')
    const difficulties = new Map(await Promise.all(selection.map(async (o) => [
      o.id, difficultyOf((await getCachedLines({ ...o, tier: 'selection' })).header),
    ])))
    if (!starterDetails.isConnected) return
    const starter = starterRepertoire(selection, {
      difficultyOf: (id) => difficulties.get(id),
      scoreOf: (id) => bandStatsFor(stats, id, 'selection', band)?.scoreLow ?? null,
    })
    body.innerHTML = `
      <p class="x-note">${escapeHtml(t('today.starterDesc'))}</p>
      <ul>${starter.map((o) => `<li><a href="#/opening/${o.id}">${nameOf(o)} <small>${escapeHtml(t(`side.${o.side}`))}</small></a></li>`).join('')}</ul>
      <a class="x-link" href="#/settings">${escapeHtml(t('today.starterRating'))}</a>
      <button class="x-btn" type="button"${starter.length ? '' : ' disabled'}>${escapeHtml(t('today.starterStart', { count: starter.length }))}</button>`
    const start = body.querySelector('button')
    start.addEventListener('click', async () => {
      start.disabled = true
      const saved = await saveRepertoire(starter.map((o) => o.id))
      if (!start.isConnected) return
      if (saved) navigate('#/session/go')
      else start.disabled = false
    })
  })

  const day = await prepareDay(ctx, host)
  const resume = day.session.total > 0 && await hasPendingSession()
  if (host.isConnected && repertoire.length) host.querySelector('.home-session').innerHTML = sessionCard(day, resume)
  return { destroy }
}
