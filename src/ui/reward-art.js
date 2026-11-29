import { TITLES } from '../core/game.js'

// 1 sculpture per title, from Pawn to XChess Legend.
export function rankIndex(level) {
  return Math.max(0, TITLES.findLastIndex(([threshold]) => level >= threshold))
}

export const rankUrl = (index) => `/art/objects/rank-${index}.webp`

export function rankMedallion(level, className = 'reward-medallion') {
  return `<img class="${className}" src="${rankUrl(rankIndex(level))}" width="192" height="192" alt="" decoding="async">`
}

export function difficultyIcon(value, className = 'difficulty-icon') {
  return `<img class="${className}" src="/art/objects/tier-${value}.webp" width="144" height="144" alt="" decoding="async">`
}

export function difficultyBadge(value, t) {
  const label = `${t(`opening.difficulty.${value}`)} · ${t('opening.difficultyScore', { value })}`
  return `<span class="difficulty-badge" data-difficulty="${value}" role="img" aria-label="${label}" title="${label}">
    ${difficultyIcon(value)}
    <b aria-hidden="true">${value}/5</b>
  </span>`
}
