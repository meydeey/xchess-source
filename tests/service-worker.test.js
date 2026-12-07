import { test, expect } from 'bun:test'
import { readFileSync, statSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')

test('offline installation precaches only existing web assets', async () => {
  let install, skipped = false
  const added = []
  runInNewContext(worker, {
    caches: { open: async () => ({ async addAll(urls) { added.push(...urls) } }) },
    self: {
      addEventListener(name, callback) { if (name === 'install') install = callback },
      skipWaiting() { skipped = true },
    },
  })
  let installed
  install({ waitUntil(promise) { installed = promise } })
  await installed
  expect(skipped).toBe(true)
  expect(added).toContain('./')
  expect(added).toContain('./packs/index.json')
  const manifest = JSON.parse(readFileSync(new URL('../public/packs/index.json', import.meta.url)))
  for (const pack of manifest.packs) expect(added).toContain(`./packs/${pack.file}`)
  expect(added).toContain('./engine/stockfish-19-lite-single.wasm')
  expect(added.filter((url) => url.startsWith('./music/'))).toHaveLength(20)
  expect(added.filter((url) => url.startsWith('./art/coaches/'))).toHaveLength(20)
  expect(added.some((url) => url.includes('/voices/'))).toBe(false)
  expect(added.some((url) => url.startsWith('./companion/'))).toBe(false)
  for (const url of added) {
    const path = url === './' ? '../index.html' : `../public/${url.slice(2)}`
    expect(statSync(new URL(path, import.meta.url)).isFile()).toBe(true)
  }
})

test('an unavailable album does not prevent installing the offline application', async () => {
  let install, skipped = false
  runInNewContext(worker, {
    caches: { open: async () => ({ async addAll(urls) { if (urls[0].startsWith('./music/')) throw new Error('offline') } }) },
    self: {
      addEventListener(name, callback) { if (name === 'install') install = callback },
      skipWaiting() { skipped = true },
    },
  })
  let installed
  install({ waitUntil(promise) { installed = promise } })
  await installed
  expect(skipped).toBe(true)
})

test('offline navigation opens the requested support or privacy page', async () => {
  let fetchListener
  const scope = 'https://xchess.example/'
  const entries = new Map([['./', 'application'], ['./support.html', 'support'], ['./privacy.html', 'privacy']])
  runInNewContext(worker, {
    URL,
    caches: { open: async () => ({ match: (key) => entries.get(key) }) },
    fetch: async () => { throw new Error('offline') },
    self: {
      location: new URL(scope),
      registration: { scope },
      addEventListener(name, callback) { if (name === 'fetch') fetchListener = callback },
    },
  })
  const navigate = (path) => new Promise((resolve) => {
    fetchListener({ request: { method: 'GET', mode: 'navigate', url: scope + path }, respondWith: resolve })
  })
  expect(await navigate('support.html#fr')).toBe('support')
  expect(await navigate('privacy.html#pt-BR')).toBe('privacy')
  expect(await navigate('#/settings/help')).toBe('application')
})

test('offline activation completes before a controlled window navigation finishes', async () => {
  const listeners = {}
  let navigationStarted = false
  const sandbox = {
    caches: { keys: async () => [], delete: async () => true },
    self: {
      addEventListener(name, callback) { listeners[name] = callback },
      clients: {
        claim: async () => {},
        matchAll: async () => [{ url: 'http://localhost/#/collection', navigate() { navigationStarted = true; return new Promise(() => {}) } }],
      },
    },
  }
  runInNewContext(worker, sandbox)
  let activation
  listeners.activate({ waitUntil(promise) { activation = promise } })
  expect(await Promise.race([activation.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 30))])).toBe(true)
  expect(navigationStarted).toBe(true)
})

function voiceWorker({ fetch, stored = new Map() }) {
  const listeners = {}
  const deleted = []
  const opened = []
  runInNewContext(worker, {
    URL,
    fetch,
    caches: {
      open: async (name) => {
        opened.push(name)
        return { match: async (key) => stored.get(key.url ?? key), put: async (key, value) => { stored.set(key.url ?? key, value) } }
      },
      keys: async () => ['xchess-old', 'xchess-voices-v0', 'xchess-voices-v1'],
      delete: async (name) => { deleted.push(name) },
    },
    self: {
      location: new URL('https://xchess.example/'),
      registration: { scope: 'https://xchess.example/' },
      addEventListener(name, callback) { listeners[name] = callback },
      clients: { claim: async () => {}, matchAll: async () => [] },
    },
  })
  async function send(data) {
    let work
    listeners.message({ data, waitUntil(promise) { work = promise } })
    await work
    return Boolean(work)
  }
  return { listeners, deleted, opened, stored, send }
}
const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => body, clone() { return this } })
const pack = { clips: { a: { file: 'lina/intro-1.mp3' }, b: { file: 'volt/intro-1.mp3' } } }

test('the voice pack of 1 language is cached in the background and a failed clip is resumed', async () => {
  const fetched = []
  let broken = true
  const w = voiceWorker({ fetch: async (url) => {
    fetched.push(url)
    if (url.endsWith('index.json')) return reply(pack)
    if (url.includes('/volt/') && broken) throw new Error('offline')
    return reply(null)
  } })
  expect(await w.send({ type: 'voices', locale: 'fr' })).toBe(true)
  expect([...w.stored.keys()]).toEqual(['./voices/v1/fr/index.json', './voices/v1/fr/lina/intro-1.mp3'])
  broken = false
  fetched.length = 0
  await w.send({ type: 'voices', locale: 'fr' })
  expect(fetched).toEqual(['./voices/v1/fr/volt/intro-1.mp3'])
  expect(new Set(w.opened)).toEqual(new Set(['xchess-voices-v1']))
})

test('an unavailable pack stays silent and an unknown language is ignored', async () => {
  const w = voiceWorker({ fetch: async () => { throw new Error('offline') } })
  expect(await w.send({ type: 'voices', locale: 'de' })).toBe(true)
  expect(w.stored.size).toBe(0)
  expect(await w.send({ type: 'voices', locale: '../fr' })).toBe(false)
  expect(await w.send(null)).toBe(false)
})

test('voices survive a new build and an older pack version is dropped', async () => {
  const w = voiceWorker({ fetch: async () => reply(null) })
  let activation
  w.listeners.activate({ waitUntil(promise) { activation = promise } })
  await activation
  expect(w.deleted).toEqual(['xchess-old', 'xchess-voices-v0'])
})

test('a cached voice plays offline', async () => {
  const url = 'https://xchess.example/voices/v1/fr/lina/intro-1.mp3'
  const w = voiceWorker({ fetch: async () => { throw new Error('offline') }, stored: new Map([[url, 'clip']]) })
  const response = await new Promise((resolve) => w.listeners.fetch({ request: { method: 'GET', url }, respondWith: resolve }))
  expect(response).toBe('clip')
  expect(w.opened).toEqual(['xchess-voices-v1'])
})
