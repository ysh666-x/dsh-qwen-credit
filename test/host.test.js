import test from 'node:test'
import assert from 'node:assert/strict'

import { BALANCE_ROUTE, createBalanceRoute, normalizeMatch } from '../lib/index.js'

class FakeResponse {
  constructor() {
    this.status = 0
    this.headers = {}
    this.body = ''
  }

  writeHead(status, headers) {
    this.status = status
    this.headers = headers
  }

  end(body = '') {
    this.body = body
  }
}

function makeRequest(method, remoteAddress) {
  return {
    method,
    url: BALANCE_ROUTE,
    socket: { remoteAddress },
  }
}

function makeService(value) {
  let calls = 0
  return {
    calls: () => calls,
    get: async () => {
      calls += 1
      return value
    },
  }
}

const balance = {
  ok: true,
  balance: 294.35,
  currency: 'CNY',
  couponCount: 1,
  fetchedAt: '2026-12-19T00:00:00.000Z',
  stale: false,
  error: null,
}

test('the route is an exact loopback API path', () => {
  const route = createBalanceRoute(makeService(balance))
  assert.equal(route.kind, 'exact')
  assert.equal(route.path, '/api/qwen-credit/balance')
})

test('GET from loopback returns the balance payload', async () => {
  const service = makeService(balance)
  const route = createBalanceRoute(service)
  const res = new FakeResponse()
  await route.handler(makeRequest('GET', '127.0.0.1'), res)

  assert.equal(res.status, 200)
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(JSON.parse(res.body).balance, 294.35)
  assert.equal(service.calls(), 1)
})

test('non-loopback requests are rejected before touching the service', async () => {
  const service = makeService(balance)
  const route = createBalanceRoute(service)
  const res = new FakeResponse()
  await route.handler(makeRequest('GET', '192.168.1.20'), res)

  assert.equal(res.status, 403)
  assert.equal(JSON.parse(res.body).error.code, 'FORBIDDEN')
  assert.equal(service.calls(), 0)
})

test('non-GET methods are rejected with Allow', async () => {
  const service = makeService(balance)
  const route = createBalanceRoute(service)
  const res = new FakeResponse()
  await route.handler(makeRequest('POST', '127.0.0.1'), res)

  assert.equal(res.status, 405)
  assert.equal(res.headers.allow, 'GET, HEAD')
  assert.equal(service.calls(), 0)
})

test('HEAD returns headers without a body', async () => {
  const route = createBalanceRoute(makeService(balance))
  const res = new FakeResponse()
  await route.handler(makeRequest('HEAD', '::1'), res)

  assert.equal(res.status, 200)
  assert.equal(res.body, '')
  assert.ok(Number(res.headers['content-length']) > 0)
})

test('the route exposes the configured provider/model filter', async () => {
  const match = { providers: ['ali-pay'], models: [] }
  const route = createBalanceRoute(makeService(balance), match)
  const res = new FakeResponse()
  await route.handler(makeRequest('GET', '127.0.0.1'), res)

  assert.deepEqual(JSON.parse(res.body).match, match)
  assert.equal(JSON.parse(res.body).balance, 294.35)
})

test('normalizeMatch keeps trimmed non-empty ids and defaults to empty lists', () => {
  assert.deepEqual(
    normalizeMatch({ match: { providers: [' ali-pay ', '', 7], models: ['deepseek-v4.1-flash-1214'] } }),
    { providers: ['ali-pay'], models: ['deepseek-v4.1-flash-1214'] },
  )
  assert.deepEqual(normalizeMatch({}), { providers: [], models: [] })
  assert.deepEqual(normalizeMatch({ match: { providers: 'ali-pay' } }), { providers: [], models: [] })
})
