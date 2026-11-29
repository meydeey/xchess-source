// Challenges (#/progress/path): the daily challenge, the week, the 3 quests and their chest, then the
// path from beginner to XChess expert.
import { selection, openings } from '../data.js'
import { CHALLENGE_STAGES } from '../core/challenges.js'
import { pathDetailMessages } from '../i18n-challenges.js'
import { resolveLocale } from '../i18n.js'
import { mountDaily, prepareDay, rewardText, weekStrip } from './daily.js'
import { bar, objectIcon } from './kit.js'
import { difficultyIcon } from './reward-art.js'
import { escapeHtml, resolveOpening } from './shared.js'

const QUEST_ICON = {
  due: 'due', fresh: 'lines', lines: 'lines', flawless: 'flawless', combo: 'combo', pick: 'openings', side: 'both',
  xp: 'goal', rush: 'rush', puzzles: 'mates', drills: 'key', newPuzzle: 'fast',
}
const CHEVRON = '<svg class="nav-icon" aria-hidden="true"><use href="#app-chevron"/></svg>'

export async function mount(host, ctx) {
  const { state, game, setActions, t } = ctx
  const locale = resolveLocale(state.settings.locale)
  const labels = pathDetailMessages[locale]
  const tr = (key, values) => escapeHtml(t(key, values))
  setActions({})
  host.innerHTML = `
    <div class="x-stack challenges">
      <h1 class="x-visually-hidden">${tr('nav.challenges')}</h1>
      <div class="ch-daily"></div>
      ${weekStrip(ctx)}
      <div class="ch-pair">
        <section class="x-card ch-card ch-today" aria-labelledby="ch-quests"></section>
        <section class="x-card ch-card ch-stage" aria-labelledby="ch-stage"></section>
      </div>
      <div class="ch-path x-stack"></div>
    </div>`
  const destroyers = [mountDaily(host.querySelector('.ch-daily'), ctx)]
  const destroy = () => { for (const stop of destroyers) stop() }
  const todayCard = host.querySelector('.ch-today')

  function renderQuests(g) {
    const { today, streak, boost } = g
    const { quests, chest } = today
    const questText = (quest) => {
      const name = quest.openingId && game.nameOf(quest.openingId)
      return tr(`quest.${quest.kind}`, { count: quest.target, side: quest.side ? t(`side.${quest.side}`) : '', opening: name ? `: ${name}` : '' })
    }
    const pick = game.pickOfDay()
    const discovery = pick && resolveOpening(pick, { selection, openings })
    const reward = chest.opened
      ? `<p class="ch-reward" tabindex="-1">${objectIcon('chestopen')}<span>${tr('today.chestOpen')} · ${escapeHtml(rewardText(chest.opened, t))}</span></p>`
      : chest.available
        ? `<button class="x-btn x-btn-primary ch-open" type="button">${objectIcon('chests')}${tr('today.chestReady')}</button>`
        : `<p class="ch-reward">${objectIcon('chests')}<span>${tr('rd.home.questChest')}</span></p>`
    todayCard.innerHTML = `
      <h2 class="x-title" id="ch-quests">${tr('rd.home.quests')}</h2>
      ${quests.length ? `<ul class="ch-quests">${quests.map((quest) => `<li>${objectIcon(QUEST_ICON[quest.kind] || 'quests')}
        <div><h3>${questText(quest)}</h3>${bar((quest.progress / quest.target) * 100, { hue: quest.done ? 'green' : 'amber' })}</div>
        <span class="x-num"><b>+${quest.xp} XP</b><small>${quest.progress}/${quest.target}</small></span></li>`).join('')}</ul>${reward}`
      : `<p class="x-note" role="status">${tr('today.preparing')}</p>`}
      ${streak.freezes ? `<p class="x-note">${tr('today.freeze', { count: streak.freezes })}</p>` : ''}
      ${boost ? `<p class="x-note">${tr('today.boost')} · ${tr('today.until', { time: new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(boost.until) })}</p>` : ''}
      ${discovery ? `<a class="ch-discovery" href="#/opening/${encodeURIComponent(discovery.id)}"><span><small>${tr('today.discovery')}</small><b>${escapeHtml(game.nameOf(discovery.id))}</b></span><span aria-hidden="true">›</span></a>` : ''}`
    todayCard.querySelector('.ch-open')?.addEventListener('click', () => {
      if (game.openChest()) todayCard.querySelector('.ch-reward')?.focus({ preventScroll: true })
    })
  }
  renderQuests(game.derive())
  destroyers.push(game.subscribe(renderQuests))

  const [path, mastery] = await Promise.all([ctx.getChallengePath(), ctx.getMastery()])
  if (!host.isConnected) return { destroy }
  host.querySelector('.ch-stage').innerHTML = currentStage(path, tr)
  const pathHost = host.querySelector('.ch-path')
  pathHost.innerHTML = pathView(path, mastery, tr, labels)
  pathHost.addEventListener('click', toggleTier)
  await prepareDay(ctx, host)
  return { destroy }
}

function currentStage(path, tr) {
  const { focus, focusIndex, next } = path
  const name = tr(`path.stage.${focus.id}`)
  const following = path.stages[focusIndex + 1]
  const { distinctGames } = CHALLENGE_STAGES[focusIndex]
  const proofs = [
    ['wins', focus.puzzle.wins, focus.wins],
    ['categories', focus.puzzle.categories, focus.categories],
    ['lines', focus.recalled, focus.lines],
    ['games', focus.replayed, focus.games],
    ['distinct', focus.distinctGames, distinctGames],
  ].filter(([, , target]) => target)
  return `
    <h2 class="x-title" id="ch-stage">${tr(focus.complete ? 'rd.home.stageDone' : 'rd.home.stage', { stage: name })}</h2>
    <div class="ch-stage-head">${difficultyIcon(focusIndex + 1)}
      <p class="x-note">${focus.complete ? '' : `${following ? tr('rd.home.stageNext', { stage: tr(`path.stage.${following.id}`) }) : tr('rd.home.stageLast')} `}${tr(path.provisional ? 'path.provisional' : 'path.measured')}.</p></div>
    <div class="ch-proofs">${proofs.map(([key, value, target]) => `<div><span><b>${tr(`rd.home.proof.${key}`)}</b><span class="x-num">${Math.min(value, target)}/${target}</span></span>${bar((value / target) * 100, { hue: 'green' })}</div>`).join('')}</div>
    <a class="x-btn x-btn-wide" href="${next.href}">${tr(`path.action.${next.kind}`)}</a>`
}

function pathView(path, mastery, tr, labels) {
  const tiers = path.stages.map((stage, index) => {
    const current = index === path.focusIndex && !stage.complete
    const slot = stage.complete ? 'done' : current ? 'current' : index < path.focusIndex ? 'behind' : 'todo'
    const status = stage.complete ? tr('path.complete') : tr(`rd.home.state.${slot}`)
    return `<button class="ch-tier" type="button" id="ch-tier-${stage.id}" aria-expanded="false" aria-controls="ch-detail-${stage.id}"
        data-state="${slot}"${current ? ' aria-current="step"' : ''}>
        ${difficultyIcon(index + 1)}<span><b>${tr(`path.stage.${stage.id}`)}</b><small class="x-num">${tr('rd.home.range', stage)}</small></span><span>${status} ${CHEVRON}</span>
      </button>
      <div class="ch-detail" id="ch-detail-${stage.id}" role="region" aria-labelledby="ch-tier-${stage.id}" hidden>${stageDetails(stage, CHALLENGE_STAGES[index].distinctGames, tr, labels)}</div>`
  }).join('')
  return `
    ${mastery.quickStart.complete ? '' : quickStart(mastery.quickStart.steps, tr, labels)}
    <section aria-labelledby="ch-tiers"><h2 class="x-title" id="ch-tiers">${tr('rd.home.stages')}</h2><div class="ch-tiers">${tiers}</div></section>
    <p class="ch-footnote">${tr('path.notElo')}</p>`
}

function quickStart(steps, tr, labels) {
  const links = ['#/exercises/mixed', '#/library', '#/exercises/mixed']
  const icons = ['mates', 'lines', 'flawless']
  return `<section class="x-card ch-card" aria-labelledby="ch-quick">
    <div class="x-head"><h2 class="x-title" id="ch-quick">${tr('mastery.quickTitle')}</h2><span class="x-note">${tr('mastery.quickPending', { count: steps.filter(Boolean).length })}</span></div>
    <ul class="ch-quick">${steps.map((done, i) => {
      const body = `${objectIcon(icons[i])}<span><b>${escapeHtml(labels.quick[i])}</b><br><small>${done ? tr('path.complete') : tr(`mastery.quick.${i}`)}</small></span><span aria-hidden="true">${done ? '✓' : '›'}</span>`
      return `<li>${done ? `<div data-complete>${body}</div>` : `<a href="${links[i]}">${body}</a>`}</li>`
    }).join('')}</ul>
  </section>`
}

function toggleTier(event) {
  const button = event.target.closest('.ch-tier')
  if (!button) return
  for (const tier of button.parentElement.querySelectorAll('.ch-tier')) {
    const open = tier === button && tier.getAttribute('aria-expanded') === 'false'
    tier.setAttribute('aria-expanded', String(open))
    tier.nextElementSibling.hidden = !open
  }
}

function stageDetails(stage, distinctTarget, tr, labels) {
  return `
    <header>
      <h3>${tr(`path.stage.${stage.id}`)}</h3>
      <span>${tr('path.difficulty', stage)}</span>
      ${stage.complete ? `<strong>${tr('mastery.pathPlaque')}</strong>` : ''}
    </header>
    ${stage.inherited ? `<p>${tr('path.inherited')}</p>` : ''}
    <div class="ch-evidence">
      <a href="#/exercises/mixed/${stage.id}">
        <b>${tr('path.puzzles')} <span aria-hidden="true">›</span></b>
        <span>${tr('mastery.puzzleCount', { count: stage.puzzle.attempted, target: stage.count })}</span>
        <span>${tr('path.wins', { wins: stage.puzzle.wins, target: stage.wins })}</span>
        <span>${tr('path.categories', { count: stage.puzzle.categories, target: stage.categories })}</span>
        <small>${escapeHtml(labels.puzzles)}</small>
        ${stage.puzzle.passed ? `<strong>✓ ${tr('path.complete')}</strong>` : ''}
      </a>
      <a href="#/session/go">
        <b>${tr('path.recall')} <span aria-hidden="true">›</span></b>
        <span>${tr('path.lines', { count: Math.min(stage.recalled, stage.lines), target: stage.lines })}</span>
        <small>${escapeHtml(labels.recall)}</small>
      </a>
      ${stage.games ? `<a href="#/games">
        <b>${tr('path.games')} <span aria-hidden="true">›</span></b>
        <span>${tr('path.decisions', { count: Math.min(stage.replayed, stage.games), target: stage.games })}</span>
        ${distinctTarget ? `<span>${tr('mastery.distinctGames', { count: Math.min(stage.distinctGames, distinctTarget), target: distinctTarget })}</span>` : ''}
        <small>${escapeHtml(labels.games)}</small>
      </a>` : `<div><b>${tr('path.games')}</b><small>${tr('path.later')}</small></div>`}
    </div>`
}
