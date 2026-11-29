// The player, as shown on both Home and Progress: rank on the throne, 4 key figures,
// the ladder of the 11 ranks and 1 trophy with its ring.
import { TITLES } from '../core/game.js'
import { bar, medal, objectIcon, sceneUrl } from './kit.js'
import { rankIndex, rankMedallion, rankUrl } from './reward-art.js'
import { escapeHtml } from './shared.js'

export const rankName = (level, t) => t(`title.${TITLES[rankIndex(level)][0]}`)
// Colour of a trophy family: blue learning, green exploration, coral rhythm, violet puzzles, amber loot.
export const TROPHY_HUE = {
  lines: 'blue', flawless: 'blue', due: 'blue', mastered: 'blue', volumes: 'green', openings: 'green', ecos: 'green',
  gambits: 'green', both: 'green', streak: 'coral', goal: 'coral', combo: 'coral', fast: 'coral', quests: 'violet',
  mates: 'violet', rush: 'violet', night: 'violet', chests: 'amber', early: 'amber',
}

// `ghostXp` previews a reward still to be earned; `note` explains it after the missing XP.
export function throneHero(g, { t, locale, heading, aside = '', ghostXp = 0, note = '' }) {
  const num = new Intl.NumberFormat(locale)
  const { level } = g
  return `<section class="x-throne" data-hue="violet">
    <div class="x-throne-scene">
      <img class="x-throne-art" src="${sceneUrl('throne')}" alt="" decoding="async">
      <div class="x-throne-copy">
        <p class="x-throne-rank">${rankMedallion(level.level, 'x-throne-medallion')}<b>${escapeHtml(rankName(level.level, t))}</b><span class="x-num">${escapeHtml(aside || t('today.level', { level: level.level }))}</span></p>
        <h1 tabindex="-1">${escapeHtml(heading)}</h1>
        <div class="x-throne-xp">
          ${bar((level.into / level.span) * 100, { hue: 'amber', ghost: (ghostXp / level.span) * 100 })}
          <p class="x-num"><b>${num.format(level.span - level.into)} XP</b> <span>${escapeHtml(t('rd.home.toLevel', { level: level.level + 1 }))}</span>${note ? `<em> ${escapeHtml(note)}</em>` : ''}</p>
        </div>
      </div>
    </div>
    ${statsRow(g, { t, locale })}
  </section>`
}

function statsRow({ counters: c, streak }, { t, locale }) {
  const num = new Intl.NumberFormat(locale)
  const rate = c.puzzles ? new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(Math.floor((c.puzzlesSolved / c.puzzles) * 100) / 100) : '0'
  const cells = [
    ['goal', rate, t(c.puzzles ? 'rd.home.solved' : 'rd.home.noPuzzle'), c.puzzles ? t('rd.home.solvedOf', { solved: num.format(c.puzzlesSolved), total: num.format(c.puzzles) }) : ''],
    ['combo', num.format(c.comboBest), t('rd.home.combo'), ''],
    ['lines', num.format(c.lines), t('rd.home.lines'), t('rd.home.flawless', { count: num.format(c.flawless) })],
    ['streak', num.format(streak.current), t('rd.home.streak'), t('rd.home.record', { days: num.format(streak.best) })],
  ]
  return `<ul class="x-stats x-num">${cells.map(([icon, value, label, detail]) => `<li>${objectIcon(icon)}<b>${value}</b><span>${escapeHtml(label)}${detail ? `<em>, ${escapeHtml(detail)}</em>` : ''}</span></li>`).join('')}</ul>`
}

export function rankLadder(level, { t }) {
  const current = rankIndex(level)
  return `<ol class="x-ladder">${TITLES.map(([min], index) => `<li data-state="${index < current ? 'done' : index === current ? 'current' : 'todo'}"${index === current ? ' aria-current="step"' : ''}>
    <img src="${rankUrl(index)}" width="64" height="64" alt="" decoding="async" loading="lazy"><b>${escapeHtml(t(`title.${min}`))}</b><small>${escapeHtml(t('header.level', { level: min }))}</small>
  </li>`).join('')}</ol>`
}

// `a` comes from achievementsOf(): tier reached, value, next target.
export function trophyRow(a, { t, locale }) {
  const num = new Intl.NumberFormat(locale)
  const many = a.tiers.length > 1
  const value = Math.min(a.value, a.target)
  const left = num.format(a.target - value)
  const tierName = (index) => t(`progress.tier.${index}`)
  const pips = many ? `<span class="x-tiers" role="img" aria-label="${escapeHtml(t('rd.home.tiers', { done: a.tier, total: a.tiers.length }))}">${a.tiers.map((_, index) => `<i${index < a.tier ? ` data-tier="${index + 1}"` : ''}></i>`).join('')}</span>` : ''
  const status = a.done
    ? `<b class="x-trophy-done">${escapeHtml(many ? tierName(a.tiers.length - 1) : t('rd.home.won'))}</b>`
    : `${bar((value / a.target) * 100, { hue: TROPHY_HUE[a.id] })}<small class="x-num"><b>${num.format(value)}/${num.format(a.target)}</b> ${escapeHtml(many ? t('rd.home.leftTier', { n: left, tier: tierName(a.tier) }) : t('rd.home.left', { n: left }))}</small>`
  return `<article class="x-trophy" data-hue="${TROPHY_HUE[a.id]}">${medal(a)}
    <div><header><h3>${escapeHtml(t(`achievement.${a.id}.name`))}</h3>${pips}</header>
    <p>${escapeHtml(t(`achievement.${a.id}.desc`, { n: num.format(a.target) }))}</p>${status}</div>
  </article>`
}
