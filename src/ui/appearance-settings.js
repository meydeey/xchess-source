import { appearanceBoards, appearanceDefaults, appearancePresets, appearanceSets, normalizeAppearance, resolveAppearance } from '../core/appearance.js'
import { BOARD_THEMES } from '../core/board-themes.js'
import { miniBoard } from './kit.js'
import { applyAppearance, appearancePieceColors } from './appearance.js'

const collections = [['materials', 'club'], ['colors', 'colors'], ['worlds', 'worlds']]

export function mountAppearanceSettings(host, { state, availableBoardThemes, saveSettings, t }) {
  host.innerHTML = `
    <summary>${t('appearance.title')}</summary>
    <div class="appearance-settings-body">
      <div class="appearance-demo">${miniBoard([], 'white', { label: t('appearance.preview') })}</div>
      <div class="appearance-controls">
        <label>${t('appearance.preset')}
          <select data-look="preset">
            <option value="">${t('appearance.manual')}</option>
            ${collections.map(([id, label]) => `<optgroup label="${t('appearance.' + label)}">${appearancePresets
              .filter((preset) => preset.collection === id).map((preset) => `<option value="${preset.board}">${preset.name}</option>`).join('')}</optgroup>`).join('')}
          </select>
        </label>
        <div class="appearance-options">
          <label>${t('settings.boardTheme')}
            <select class="f-board-theme" data-look="board">
              ${[...appearanceBoards.values()].map((board) => `<option value="${board.id}">${board.name}</option>`).join('')}
              <optgroup label="${t('appearance.legacy')}">
                ${BOARD_THEMES.map((id) => {
                  const available = availableBoardThemes.includes(id)
                  const name = t('board.' + id)
                  return `<option value="legacy:${id}"${available ? '' : ' disabled'}>${available ? name : t('settings.boardThemeLocked', { theme: name })}</option>`
                }).join('')}
              </optgroup>
            </select>
          </label>
          <label>${t('appearance.pieces')}
            <select data-look="pieces">
              <option value="standard">${t('appearance.standard')}</option>
              ${[...appearanceSets.values()].map((set) => `<option value="${set.id}">${set.name}</option>`).join('')}
            </select>
          </label>
        </div>
        <details class="appearance-custom">
          <summary>${t('appearance.custom')}</summary>
          <div class="appearance-options appearance-colors">
            <label><input type="color" data-look="light"> ${t('appearance.light')}</label>
            <label><input type="color" data-look="dark"> ${t('appearance.dark')}</label>
            <label><input type="color" data-look="white"> ${t('appearance.white')}</label>
            <label><input type="color" data-look="black"> ${t('appearance.black')}</label>
            <button type="button" class="link" data-look="clearSquares">${t('appearance.clearSquares')}</button>
            <button type="button" class="link" data-look="clearPieces">${t('appearance.clearPieces')}</button>
          </div>
          <div class="appearance-range">
            <label for="appearance-size">${t('appearance.size')}</label><output for="appearance-size"></output>
            <input id="appearance-size" data-look="size" type="range" min="75" max="105" step="1">
          </div>
        </details>
        <div class="appearance-options appearance-toggles">
          <label><input type="checkbox" data-look="textures"> ${t('appearance.textures')}</label>
          <label><input type="checkbox" data-look="coords"> ${t('appearance.coords')}</label>
        </div>
        <div class="actions appearance-actions">
          <button type="button" class="primary" data-look="save">${t('appearance.save')}</button>
          <button type="button" class="link" data-look="reset">${t('appearance.reset')}</button>
        </div>
        <p class="appearance-status muted" role="status"></p>
      </div>
    </div>`

  const field = (name) => host.querySelector(`[data-look="${name}"]`)
  const status = host.querySelector('.appearance-status')
  const preview = host.querySelector('.appearance-demo')
  const sample = preview.querySelector('.x-board')
  sample.classList.add('orientation-white')
  sample.insertAdjacentHTML('beforeend', '<coords class="files" aria-hidden="true">' +
    [...'abcdefgh'].map((file) => '<coord>' + file + '</coord>').join('') + '</coords>')
  let draft = normalizeAppearance(state.settings.boardAppearance, availableBoardThemes)

  function render(syncColors = true) {
    const appearance = resolveAppearance({ ...state.settings, boardAppearance: draft }, availableBoardThemes)
    applyAppearance(preview, appearance)
    field('board').value = draft.board ?? 'legacy:' + appearance.legacy
    field('pieces').value = draft.pieces
    field('preset').value = (draft.textures && !draft.squares && !draft.tints &&
      appearancePresets.find((preset) => preset.board === draft.board && preset.pieces === draft.pieces)?.board) || ''
    field('textures').checked = draft.textures
    field('textures').disabled = !appearanceBoards.has(draft.board)
    field('coords').checked = draft.coords
    field('size').value = draft.size
    host.querySelector('output').value = draft.size + ' %'
    field('clearSquares').disabled = !draft.squares
    field('clearPieces').disabled = !draft.tints
    if (!syncColors) return
    const styles = getComputedStyle(preview)
    field('light').value = styles.getPropertyValue('--sq-light').trim() || '#e0d8cd'
    field('dark').value = styles.getPropertyValue('--sq-dark').trim() || '#68635e'
    const pieces = appearancePieceColors(draft)
    field('white').value = pieces.light
    field('black').value = pieces.dark
  }

  function edit(patch, syncColors = true) {
    draft = { ...draft, ...patch }
    status.textContent = ''
    render(syncColors)
  }

  field('preset').addEventListener('change', (event) => {
    const preset = appearancePresets.find(({ board }) => board === event.target.value)
    if (preset) edit({ board: preset.board, pieces: preset.pieces, squares: null, tints: null, textures: true })
    else render()
  })
  for (const name of ['board', 'pieces']) {
    field(name).addEventListener('change', (event) => edit({ [name]: event.target.value }))
  }
  for (const name of ['textures', 'coords']) {
    field(name).addEventListener('change', (event) => edit({ [name]: event.target.checked }))
  }
  for (const [key, light, dark] of [['squares', 'light', 'dark'], ['tints', 'white', 'black']]) {
    for (const name of [light, dark]) {
      field(name).addEventListener('input', () => edit({ [key]: { light: field(light).value, dark: field(dark).value } }, false))
    }
  }
  field('size').addEventListener('input', (event) => edit({ size: event.target.valueAsNumber }, false))
  field('clearSquares').addEventListener('click', () => { edit({ squares: null }); field('light').focus() })
  field('clearPieces').addEventListener('click', () => { edit({ tints: null }); field('white').focus() })
  field('reset').addEventListener('click', () => edit(appearanceDefaults))
  field('save').addEventListener('click', async () => {
    const submitted = draft
    field('save').disabled = true
    try {
      const value = normalizeAppearance(submitted, availableBoardThemes)
      const saved = await saveSettings({ boardAppearance: value })
      if (draft === submitted) status.textContent = t(saved ? 'appearance.saved' : 'appearance.failed')
    } catch {
      status.textContent = t('appearance.failed')
    } finally {
      field('save').disabled = false
    }
  })
  render()
}
