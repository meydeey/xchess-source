// Service worker de la version web installable (iPhone, écran d'accueil) : rend l'app jouable hors
// ligne. Enregistré par src/main.js en plateforme web seulement, jamais dans l'app Tauri.
// - Page (index.html, qui embarque tout le catalogue) : réseau d'abord, cache hors ligne.
//   Chaque nouveau build change la clé du cache et recharge les fenêtres ouvertes à l'activation.
// - Fichiers du site : cache d'abord, réseau ensuite, mis en cache au passage.
const CACHE = 'xchess-__XCHESS_RELEASE__'
const INFO_PAGES = ['./support.html', './privacy.html']
const PACKS = ['index', 'puzzles-2026-09', 'puzzles-motifs-2026-10', 'puzzles-advanced-2026-10', 'puzzles-mate1-2026-12', 'puzzles-expert-2026-12', 'puzzles-coverage-2026-12']
const SHELL = ['./', ...INFO_PAGES, './info.css', './manifest.webmanifest', './favicon.ico', './favicon.svg', './apple-touch-icon.png', './icon-192.png', './icon-512.png', './engine/stockfish-19-lite-single.js', './engine/stockfish-19-lite-single.wasm', ...PACKS.map((name) => `./packs/${name}.json`)]
const SCENES = ['daily', 'throne', 'opening', 'mixed', 'attack', 'tactics', 'defense', 'technique', 'motifs', 'mate1', 'series', 'timed', 'rush', 'arena', 'revenge']
const OBJECTS = [
  ...Array.from({ length: 11 }, (_, index) => `rank-${index}`), ...Array.from({ length: 5 }, (_, index) => `tier-${index + 1}`),
  'lines', 'volumes', 'openings', 'streak', 'goal', 'flawless', 'mastered', 'due', 'gambits', 'mates', 'chests', 'quests', 'ecos',
  'rush', 'combo', 'both', 'fast', 'night', 'early', 'throne', 'heart', 'chestopen', 'shield', 'swords', 'key',
]
const COACHES = ['lina', 'volt', 'basalte', 'nox', 'silex'].flatMap((coach) =>
  ['focused', 'frustrated', 'pleased', 'celebration'].map((mood) => `./art/coaches/${coach}-${mood}.webp`))
const ART = [
  './art/brand.webp',
  ...SCENES.map((name) => `./art/scene-${name}.webp`),
  ...OBJECTS.map((name) => `./art/objects/${name}.webp`),
  ...COACHES,
]
// Boards and pieces of Settings (src/core/appearance-catalog.json): the whole catalogue works offline.
const BOARD_IMAGES = [
  'wood4.webp', 'wood.webp', 'wood2.webp', 'wood3.webp', 'maple.webp', 'maple2.webp', 'olive.webp', 'marble.webp', 'blue-marble.webp', 'blue2.webp', 'blue3.webp', 'canvas2.webp', 'leather.webp', 'metal.webp', 'grey.webp', 'green-plastic.webp', 'pink-pyramid.webp', 'purple-diag.webp', 'newspaper.svg', 'xc-marqueterie.webp', 'xc-erable.webp', 'xc-ebene.webp', 'xc-carrare.webp', 'xc-onyx.webp', 'xc-ardoise.webp', 'xc-lin.webp', 'xc-terrecuite.webp',
]
const PIECE_SETS = [
  'cburnett', 'merida', 'chessnut', 'kosal', 'mpchess', 'governor', 'pirouetti', 'papercut', 'fantasy', 'celtic', 'spatial', 'rhosgfx', 'firi', 'pixel', 'kiwen-suwi', 'letter', 'shapes', 'xc-relief', 'xc-club', 'xc-ambre',
]
const APPEARANCE = [
  ...BOARD_IMAGES.map((file) => `./appearance/boards/${file}`),
  ...PIECE_SETS.flatMap((set) => ['wP', 'wN', 'wB', 'wR', 'wQ', 'wK', 'bP', 'bN', 'bB', 'bR', 'bQ', 'bK'].map((piece) => `./appearance/pieces/${set}/${piece}.svg`)),
]
const MUSIC = Array.from({ length: 20 }, (_, i) => `./music/${String(i + 1).padStart(2, '0')}.mp3`)
// The path carries the pack version: voices outlive a build, a v2 pack replaces this whole cache.
const VOICES = 'xchess-voices-v1'
const VOICE_LOCALES = ['en', 'fr', 'es', 'pt-BR', 'de']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all([
    cache.addAll([...SHELL, ...ART]),
    cache.addAll(MUSIC).catch(() => {}), // A missing download must leave offline chess usable.
    cache.addAll(APPEARANCE).catch(() => {}),
  ])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== VOICES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((windows) => {
        // A controlled navigation waits for activation; awaiting it here would deadlock.
        for (const client of windows) client.navigate?.(client.url)?.catch(() => {})
      }),
  )
})

// Sent by a page whose player wants voices. Each missing clip is fetched on its own, so a failure
// leaves the others usable and the next message resumes.
async function installVoices(locale) {
  const cache = await caches.open(VOICES)
  const base = `./voices/v1/${locale}/`
  const keep = async (url) => {
    const cached = await cache.match(url)
    if (cached) return cached
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url} ${response.status}`)
    await cache.put(url, response.clone())
    return response
  }
  const { clips } = await (await keep(`${base}index.json`)).json()
  const files = Object.values(clips).map(({ file }) => base + file)
  for (let i = 0; i < files.length; i += 5) await Promise.allSettled(files.slice(i, i + 5).map(keep))
}

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'voices' || !VOICE_LOCALES.includes(event.data.locale)) return
  event.waitUntil(installVoices(event.data.locale).catch(() => {}))
})

async function refreshPage(cache) {
  const res = await fetch('./', { cache: 'no-cache' })
  if (res.ok) await cache.put('./', res.clone())
  return res
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  const infoPage = INFO_PAGES.find((page) => new URL(page, self.registration.scope).pathname === url.pathname)
  if (req.mode === 'navigate' && !infoPage) {
    event.respondWith(caches.open(CACHE).then(async (cache) => {
      try { return await refreshPage(cache) }
      catch (error) {
        const cached = await cache.match('./')
        if (cached) return cached
        throw error
      }
    }))
    return
  }

  const store = url.pathname.startsWith(new URL('./voices/v1/', self.registration.scope).pathname) ? VOICES : CACHE
  event.respondWith(caches.open(store).then(async (cache) => {
    const key = infoPage ?? req
    const cached = await cache.match(key)
    if (cached) return cached
    const res = await fetch(req)
    if (res.status === 200 || res.type === 'opaque') await cache.put(key, res.clone()).catch(() => {})
    return res
  }))
})
