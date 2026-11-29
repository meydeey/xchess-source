// Daily challenge banner and week strip, shared by Home and Challenges, with the preparation of the
// day: lines of the repertoire, session, Rush and the 3 quests, frozen by whichever screen opens first.
import { selection, openings } from '../data.js'
import { addDays, rushPositions, RUSH } from '../core/game.js'
import { msToMidnight } from '../core/daily.js'
import { buildSession } from '../core/session.js'
import { localDateStr } from '../core/srs.js'
import { introducedTodayCount } from '../core/stats.js'
import { resolveLocale } from '../i18n.js'
import '../visual-challenges.css'
import { objectIcon, scene } from './kit.js'
import { escapeHtml, getCachedLines, resolveOpening } from './shared.js'

const MINUTE = 60000

export function rewardText(reward, t) {
  if (reward.kind === 'freeze') return t('today.rewardFreeze')
  if (reward.kind === 'boost') return t('today.rewardBoost', { minutes: reward.minutes || 15 })
  return `+${reward.xp} XP`
}

function timeLeft(now, t) {
  const minutes = Math.ceil(msToMidnight(now) / MINUTE)
  const h = Math.floor(minutes / 60)
  return h ? t('rd.home.daily.left', { h, min: String(minutes % 60).padStart(2, '0') }) : t('rd.home.daily.leftMin', { min: minutes })
}

// Fills `el` and keeps it current: state of the challenge, countdown, next day at midnight.
export function mountDaily(el, { game, t, state, navigate }) {
  const openedOn = localDateStr(Date.now())
  const num = new Intl.NumberFormat(resolveLocale(state.settings.locale))

  function render() {
    const { today } = game.derive()
    const { daily } = today
    el.hidden = !daily
    if (!daily) return
    const { title, href } = game.dailyLabel(daily.day)
    const { opened, available } = daily.chest
    const counter = { n: daily.progress, total: daily.target }
    const [heading, text] = opened
      ? [opened.xp ? t('rd.home.daily.wonXp', { xp: num.format(opened.xp) }) : rewardText(opened, t),
          t('rd.home.daily.tomorrow', { xp: num.format(today.xp), title: game.dailyLabel(addDays(daily.day, 1)).title })]
      : daily.done ? [t('rd.home.daily.done'), t('rd.home.daily.doneText', { title, ...counter })]
        : [title, t(`rd.home.task.${daily.id}`, { n: daily.target })]
    const action = available ? `<button class="x-btn x-btn-primary x-btn-big" type="button">${escapeHtml(t('rd.home.daily.open'))}</button>`
      : daily.done ? ''
        : `<a class="x-btn x-btn-primary x-btn-big" href="${href}">${escapeHtml(t(daily.progress ? 'rd.home.daily.continue' : 'rd.home.daily.start'))}</a>`
    el.innerHTML = `
      <section class="daily" aria-labelledby="daily-title" data-state="${opened ? 'opened' : daily.done ? 'done' : 'todo'}">
        ${scene(daily.scene, 'daily-art')}
        <div class="daily-copy">
          <span class="x-pill x-num">${objectIcon(daily.done ? 'chestopen' : 'quests')}<span class="daily-time">${escapeHtml(daily.done ? t('rd.home.daily.label') : timeLeft(Date.now(), t))}</span></span>
          <h2 id="daily-title" tabindex="-1">${escapeHtml(heading)}</h2>
          <p>${escapeHtml(text)}</p>
          ${opened ? '' : `<div class="daily-meta">
            <span class="daily-pips" role="img" aria-label="${escapeHtml(t('rd.home.daily.progress', counter))}">${Array.from({ length: daily.target }, (_, i) => `<i${i < daily.progress ? ' class="on"' : ''}></i>`).join('')}</span>
            <span class="x-pill x-num" data-tone="amber">+${daily.xp} XP</span>
            <span class="x-pill">${objectIcon('chests')}${escapeHtml(t('rd.home.daily.chest'))}</span>
          </div>`}
          ${action}
        </div>
      </section>`
    el.querySelector('button')?.addEventListener('click', () => {
      // append() already repainted through subscribe(): only the focus is left to move.
      if (game.openDailyChest()) el.querySelector('h2').focus({ preventScroll: true })
    })
  }

  render()
  const unsubscribe = game.subscribe(render)
  const timer = setInterval(() => {
    if (localDateStr(Date.now()) !== openedOn) { navigate(location.hash || '#/'); return }
    const time = el.querySelector('.daily[data-state="todo"] .daily-time')
    if (time) time.textContent = timeLeft(Date.now(), t)
  }, MINUTE / 2)
  return () => { unsubscribe(); clearInterval(timer) }
}

// The next 6 days. A local noon keeps the weekday name right across clock changes.
export function weekStrip({ game, t, state }, { all = false } = {}) {
  const weekday = new Intl.DateTimeFormat(resolveLocale(state.settings.locale), { weekday: 'long' })
  const today = localDateStr(Date.now())
  const days = [1, 2, 3, 4, 5, 6].map((k) => {
    const day = addDays(today, k)
    const { title, scene: art, xp } = game.dailyLabel(day)
    return `<li>${scene(art)}<div><span>${escapeHtml(weekday.format(new Date(`${day}T12:00:00`)))}</span><b title="${escapeHtml(title)}">${escapeHtml(title)}</b><small class="x-num">+${xp} XP</small></div></li>`
  }).join('')
  return `<section aria-labelledby="week-title">
    <div class="x-head"><h2 class="x-title" id="week-title">${escapeHtml(t('rd.home.week'))}</h2>${all ? `<a class="x-link" href="#/progress/path">${escapeHtml(t('rd.home.seeAll'))}</a>` : ''}</div>
    <ul class="week" tabindex="0" aria-labelledby="week-title">${days}</ul>
  </section>`
}

// Loads the lines, then draws the quests of the day if no screen has done it yet.
export async function prepareDay(ctx, host) {
  const { state, game } = ctx
  const now = Date.now()
  const { repertoire } = state
  const needQuests = !game.derive().today.questsGenerated
  const ids = [...new Set(needQuests ? [...repertoire, ...Object.keys(state.progress)] : repertoire)]
  const openingsById = new Map((await Promise.all(ids.map(async (id) => {
    const opening = resolveOpening(id, { selection, openings })
    return opening && [id, { opening, ...await getCachedLines(opening) }]
  }))).filter(Boolean))
  const session = buildSession({
    repertoire, linesByOpening: Object.fromEntries(repertoire.map((id) => [id, openingsById.get(id)?.lines])),
    progress: state.progress, now, newPerDay: state.settings.newPerDay,
    introducedToday: introducedTodayCount(state.progress, repertoire, now),
  })
  const rushReady = rushPositions([...openingsById].map(([openingId, { opening, lines }]) => ({
    openingId, side: opening.side, lines, progress: state.progress[openingId] || {},
  })), now).length >= RUSH.minPositions
  if (needQuests && host.isConnected) {
    const path = await ctx.getChallengePath()
    if (host.isConnected) game.ensureQuests({
      dueCount: session.dueCount, newAvailable: session.newCount,
      repertoireSides: [...new Set(repertoire.map((id) => openingsById.get(id)?.opening.side).filter(Boolean))],
      rushReady, challengeFocus: path.focus.id, personalDue: path.personalDue,
    })
  }
  return { session, openingsById, rushReady }
}
