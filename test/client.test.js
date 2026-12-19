import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientSource = fs.readFileSync(path.join(here, '..', 'lib', 'client.js'), 'utf8')

function setup(fetchImpl) {
  let definition = null
  const window = {
    __ModuleLoader__: { load(def) { definition = def } },
    fetch: fetchImpl,
  }

  let hookStates = []
  let hookIndex = 0
  let pendingEffects = []
  const ranEffects = new Set()
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    useState(initial) {
      const i = hookIndex++
      if (hookStates[i] === undefined) hookStates[i] = initial
      return [hookStates[i], (value) => { hookStates[i] = value }]
    },
    useEffect(fn) {
      const i = hookIndex++
      if (!ranEffects.has(i)) pendingEffects.push({ i, fn })
    },
  }

  let intervalCleared = false
  const sandbox = {
    window,
    navigator: { language: 'zh-CN' },
    fetch: fetchImpl,
    console,
    Set,
    Promise,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() { intervalCleared = true },
    document: { hidden: false },
  }
  vm.createContext(sandbox)
  vm.runInContext(clientSource, sandbox, { filename: 'client.js' })

  assert.equal(definition.id, 'dsh-qwen-credit')
  const exports = definition.factory((name) => {
    assert.equal(name, 'react')
    return React
  })

  let localeCall = null
  let slotKey = null
  let registered = null
  const ctx = {
    effect(fn) {
      const dispose = fn()
      return () => { if (typeof dispose === 'function') dispose() }
    },
    locale: {
      register(namespace, dictionaries) {
        localeCall = { namespace, dictionaries }
        return () => {}
      },
    },
    slots: {
      inject(key, callback) {
        slotKey = key
        callback()
        return () => {}
      },
      register(options, component) {
        registered = { options, component }
        return () => {}
      },
    },
  }

  exports.apply(ctx)

  const render = (props = {}) => {
    hookIndex = 0
    pendingEffects = []
    const merged = {
      t: (key) => ({ balance: '余额' }[key] ?? key),
      useProjection: () => ({
        lastUsed: { provider: 'ali-pay', model: 'deepseek-v4.1-flash-1214' },
        next: null,
      }),
      ...props,
    }
    const out = registered.component(merged)
    for (const effect of pendingEffects) {
      if (ranEffects.has(effect.i)) continue
      ranEffects.add(effect.i)
      effect.fn()
    }
    return out
  }

  return {
    exports,
    localeCall,
    slotKey,
    registered,
    render,
    intervalCleared: () => intervalCleared,
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const t = (key) => ({ balance: '余额' }[key] ?? key)

test('registers the model-menu row and renders only the formatted balance', async () => {
  const harness = setup(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, balance: 294.35, match: { providers: ['ali-pay'], models: [] } }),
  }))

  assert.deepEqual(Array.from(harness.exports.inject), ['slots', 'locale'])
  assert.equal(harness.localeCall.namespace, 'qwen-credit')
  assert.equal(harness.localeCall.dictionaries.zh.balance, '余额')
  assert.equal(harness.localeCall.dictionaries.en.balance, 'Balance')
  assert.equal(harness.slotKey, 'conversation.input.model.options')
  assert.equal(harness.registered.options.id, 'qwen-credit')
  assert.equal(harness.registered.options.locale, 'qwen-credit')

  const before = harness.render({ t })
  assert.equal(before, null, 'the row should stay hidden until the balance arrives')

  await wait(20)

  const row = harness.render({ t })
  assert.ok(row !== null)
  assert.equal(row.type, 'div')
  assert.equal(row.props['data-dsh-qwen-credit-row'], '')
  assert.equal(row.children[0].children[0], '余额')
  assert.equal(row.children[1].children[0], '¥294.35')
  assert.ok(!JSON.stringify(row).includes('2027'), 'the row must not include expiry or coupon details')
})

test('hides the row when the host has no available balance', async () => {
  const harness = setup(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: false,
      balance: null,
      match: { providers: [], models: [] },
      error: { code: 'NO_CREDENTIALS', message: 'not configured' },
    }),
  }))

  harness.render({ t })
  await wait(20)
  assert.equal(harness.render({ t }), null)
})

test('shows the row only when the selected provider matches the host filter', async () => {
  const harness = setup(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, balance: 294.35, match: { providers: ['ali-pay'], models: [] } }),
  }))
  const account = () => ({
    lastUsed: { provider: 'deepseek-account', model: 'deepseek-flash' },
    next: null,
  })
  const api = () => ({
    lastUsed: { provider: 'ali-pay', model: 'deepseek-v4.1-flash-1214' },
    next: null,
  })

  harness.render({ useProjection: account })
  await wait(20)
  assert.equal(harness.render({ useProjection: account }), null, 'other providers must not show the row')
  const row = harness.render({ useProjection: api })
  assert.ok(row !== null, 'the configured provider must show the row')
  assert.equal(row.children[1].children[0], '¥294.35')
})

test('also honours the configured model filter', async () => {
  const harness = setup(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      balance: 5,
      match: { providers: [], models: ['deepseek-v4.1-flash-1214'] },
    }),
  }))
  const other = () => ({
    lastUsed: { provider: 'ali-pay', model: 'another-model' },
    next: null,
  })
  const wanted = () => ({
    lastUsed: { provider: 'any-provider', model: 'deepseek-v4.1-flash-1214' },
    next: null,
  })

  harness.render({ useProjection: other })
  await wait(20)
  assert.equal(harness.render({ useProjection: other }), null)
  assert.ok(harness.render({ useProjection: wanted }) !== null)
})

test('an empty filter allows every selected model', async () => {
  const harness = setup(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, balance: 7.5, match: { providers: [], models: [] } }),
  }))
  const selection = () => ({
    lastUsed: { provider: 'deepseek-account', model: 'deepseek-flash' },
    next: null,
  })

  harness.render({ useProjection: selection })
  await wait(20)
  const row = harness.render({ useProjection: selection })
  assert.ok(row !== null)
  assert.equal(row.children[1].children[0], '¥7.50')
})
