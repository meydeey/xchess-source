export function rankArt(level) {
  if (level >= 25) return 'legendary'
  if (level >= 15) return 'epic'
  if (level >= 5) return 'rare'
  return 'common'
}

export function rankMedallion(level, className = 'reward-medallion') {
  return `<img class="${className}" src="/art/rewards/rank-${rankArt(level)}.webp" width="192" height="192" alt="" decoding="async">`
}

export function difficultyIcon(value, className = 'difficulty-icon') {
  return `<img class="${className}" src="/art/difficulty-${value}.webp" width="144" height="144" alt="" decoding="async">`
}

export function difficultyBadge(value, t) {
  const label = `${t(`opening.difficulty.${value}`)} · ${t('opening.difficultyScore', { value })}`
  return `<span class="difficulty-badge" data-difficulty="${value}" role="img" aria-label="${label}" title="${label}">
    ${difficultyIcon(value)}
    <b aria-hidden="true">${value}/5</b>
  </span>`
}
