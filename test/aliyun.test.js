import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  buildSignedQuery,
  createBalanceService,
  credentialFilePath,
  isLoopbackAddress,
  percentEncode,
  resolveCredentials,
  summarizeCoupons,
} from '../lib/aliyun.js'

test('percentEncode uses RFC 3986 escaping', () => {
  assert.equal(percentEncode('a b*c~d/e'), 'a%20b%2Ac~d%2Fe')
})

test('buildSignedQuery is deterministic and signs the canonical request', () => {
  const signed = buildSignedQuery({
    action: 'QueryCashCoupons',
    accessKeyId: 'LTAI-test-id',
    accessKeySecret: 'test-secret',
    securityToken: 'test-token',
    timestamp: '2026-12-19T00:00:00Z',
    nonce: 'fixed-nonce',
  })

  assert.equal(signed.stringToSign.startsWith('GET&%2F&'), true)
  assert.equal(signed.canonical.includes('Action=QueryCashCoupons'), true)
  assert.equal(signed.canonical.includes('SecurityToken=test-token'), true)
  assert.equal(signed.path.includes('Signature='), true)
  assert.equal(signed.path.includes('test-secret'), false)
  assert.equal(signed.canonical.indexOf('AccessKeyId'), 0)

  const expected = crypto
    .createHmac('sha1', 'test-secret&')
    .update(signed.stringToSign)
    .digest('base64')
  assert.equal(signed.signature, expected)
  assert.equal(signed.path.endsWith(`&Signature=${percentEncode(expected)}`), true)
})

test('buildSignedQuery rejects missing credentials', () => {
  assert.throws(() => buildSignedQuery({ action: 'QueryCashCoupons' }), /AccessKey/)
})

test('summarizeCoupons sums only Available coupon balances', () => {
  const payload = {
    Success: true,
    Data: {
      CashCoupon: [
        { Status: 'Available', Balance: '294.35' },
        { Status: 'Expired', Balance: '300' },
        { Status: 'Used', Balance: '12' },
        { Status: 'Available', Balance: '5.65' },
      ],
    },
  }
  assert.deepEqual(summarizeCoupons(payload), { balance: 300, couponCount: 2 })
  assert.deepEqual(
    summarizeCoupons({ Data: { CashCoupon: { Status: 'Available', Balance: '1.1' } } }),
    { balance: 1.1, couponCount: 1 },
  )
  assert.deepEqual(summarizeCoupons({}), { balance: 0, couponCount: 0 })
  assert.deepEqual(summarizeCoupons({ Data: { CashCoupon: [{ Status: 'Available', Balance: 'nope' }] } }), {
    balance: 0,
    couponCount: 0,
  })
})

test('resolveCredentials prefers the environment and falls back to the file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qwen-credit-'))
  try {
    const file = path.join(dir, 'qwen-credit.json')
    fs.writeFileSync(file, JSON.stringify({
      accessKeyId: 'file-id',
      accessKeySecret: 'file-secret',
      endpoint: 'business.ap-southeast-1.aliyuncs.com',
    }))

    const fromEnv = resolveCredentials({
      env: {
        ALIBABA_CLOUD_ACCESS_KEY_ID: 'env-id',
        ALIBABA_CLOUD_ACCESS_KEY_SECRET: 'env-secret',
      },
      filePath: file,
    })
    assert.equal(fromEnv.source, 'env')
    assert.equal(fromEnv.accessKeyId, 'env-id')

    const fromFile = resolveCredentials({ env: {}, filePath: file })
    assert.equal(fromFile.source, 'file')
    assert.equal(fromFile.accessKeyId, 'file-id')
    assert.equal(fromFile.endpoint, 'business.ap-southeast-1.aliyuncs.com')

    assert.equal(resolveCredentials({ env: {}, filePath: path.join(dir, 'missing.json') }), null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('credentialFilePath defaults under DSH_HOME', () => {
  const file = credentialFilePath({}, { DSH_HOME: '/example/dsh-home' })
  assert.equal(file, path.join('/example/dsh-home', 'qwen-credit.json'))
  const custom = credentialFilePath({ credentialsFile: '~/custom.json' }, { HOME: '/home/example' })
  assert.equal(custom, path.join('/home/example', 'custom.json'))
})

test('balance service caches, refreshes, and serves the last good value as stale', async () => {
  let clock = 1_000
  let calls = 0
  let fail = false
  const payload = { Success: true, Data: { CashCoupon: [{ Status: 'Available', Balance: '294.35' }] } }
  const service = createBalanceService({
    config: { refreshSeconds: 120 },
    env: {
      ALIBABA_CLOUD_ACCESS_KEY_ID: 'test-id',
      ALIBABA_CLOUD_ACCESS_KEY_SECRET: 'test-secret',
    },
    now: () => clock,
    query: async () => {
      calls += 1
      if (fail) {
        const error = new Error('denied')
        error.code = 'NotAuthorized'
        throw error
      }
      return payload
    },
  })

  const first = await service.get()
  assert.equal(first.ok, true)
  assert.equal(first.balance, 294.35)
  assert.equal(first.couponCount, 1)

  await service.get()
  assert.equal(calls, 1, 'second read inside the TTL must not query again')

  clock += 121_000
  fail = true
  const stale = await service.get()
  assert.equal(stale.ok, true)
  assert.equal(stale.balance, 294.35)
  assert.equal(stale.stale, true)
  assert.equal(stale.error.code, 'NotAuthorized')
  assert.equal(calls, 2)

  fail = false
  clock += 16_000
  await service.get({ force: true })
  assert.equal(calls, 3)
})

test('balance service reports missing credentials without throwing', async () => {
  const service = createBalanceService({
    config: { credentialsFile: path.join(os.tmpdir(), 'no-such-qwen-credit-file.json') },
    env: {},
    query: async () => {
      throw new Error('must not query without credentials')
    },
  })
  const value = await service.get()
  assert.equal(value.ok, false)
  assert.equal(value.balance, null)
  assert.equal(value.error.code, 'NO_CREDENTIALS')
})

test('isLoopbackAddress recognises IPv4 and IPv6 loopback forms', () => {
  assert.equal(isLoopbackAddress('127.0.0.1'), true)
  assert.equal(isLoopbackAddress('127.255.1.2'), true)
  assert.equal(isLoopbackAddress('::1'), true)
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true)
  assert.equal(isLoopbackAddress('10.0.0.4'), false)
  assert.equal(isLoopbackAddress('::2'), false)
  assert.equal(isLoopbackAddress(undefined), false)
})
