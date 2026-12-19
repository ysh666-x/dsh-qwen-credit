/**
 * Alibaba Cloud BSS OpenAPI helpers and the cached balance service used by
 * dsh-qwen-credit.
 *
 * The plugin only needs one read-only BSS call, QueryCashCoupons (API version
 * 2017-12-14). Requests use the RPC style signature V1 (HMAC-SHA1). Nothing in
 * this file ever puts an AccessKey or its secret into a response or log line.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'

export const DEFAULT_ENDPOINT = 'business.aliyuncs.com'
export const API_VERSION = '2017-12-14'
export const DEFAULT_REFRESH_SECONDS = 120
const MIN_REFRESH_SECONDS = 15
const MAX_REFRESH_SECONDS = 3600
const FAILURE_TTL_MS = 15000
const REQUEST_TIMEOUT_MS = 15000
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const ERROR_MESSAGE_MAX = 200

/** RFC 3986 encoding required by the Alibaba Cloud RPC signature algorithm. */
export function percentEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/\+/g, '%20')
    .replace(/\*/g, '%2A')
    .replace(/%7E/g, '~')
}

/** Alibaba Cloud expects UTC `yyyy-MM-ddTHH:mm:ssZ` without milliseconds. */
export function formatTimestamp(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/**
 * Build a signed RPC query string.
 * Exported so the signature can be verified without touching the network.
 *
 * @param {object} options
 * @param {string} options.action - BSS action name, e.g. QueryCashCoupons.
 * @param {string} options.accessKeyId
 * @param {string} options.accessKeySecret
 * @param {string} [options.securityToken]
 * @param {Record<string, unknown>} [options.params]
 * @param {string} [options.method]
 * @param {string} [options.version]
 * @param {string} [options.timestamp]
 * @param {string} [options.nonce]
 * @returns {{ path: string, canonical: string, stringToSign: string, signature: string }}
 */
export function buildSignedQuery(options) {
  const {
    action,
    accessKeyId,
    accessKeySecret,
    securityToken,
    params = {},
    method = 'GET',
    version = API_VERSION,
    timestamp = formatTimestamp(new Date()),
    nonce = crypto.randomUUID(),
  } = options || {}

  if (!action) throw new Error('action is required')
  if (!accessKeyId || !accessKeySecret) throw new Error('AccessKeyId and AccessKeySecret are required')

  const entries = {
    AccessKeyId: accessKeyId,
    Action: action,
    Format: 'JSON',
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: nonce,
    SignatureVersion: '1.0',
    Timestamp: timestamp,
    Version: version,
    ...params,
  }
  if (securityToken) entries.SecurityToken = securityToken

  const canonical = Object.keys(entries)
    .filter((key) => entries[key] !== undefined && entries[key] !== null)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(entries[key])}`)
    .join('&')

  const verb = String(method).toUpperCase()
  const stringToSign = `${verb}&${percentEncode('/')}&${percentEncode(canonical)}`
  const signature = crypto.createHmac('sha1', `${accessKeySecret}&`).update(stringToSign).digest('base64')

  return {
    path: `/?${canonical}&Signature=${percentEncode(signature)}`,
    canonical,
    stringToSign,
    signature,
  }
}

/**
 * Sum the remaining balance of every coupon the BSS API marks as Available.
 * The API may return an array, a single object, or omit the field entirely.
 */
export function summarizeCoupons(payload) {
  const raw = payload && payload.Data ? payload.Data.CashCoupon : undefined
  const coupons = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : []
  let balance = 0
  let couponCount = 0

  for (const coupon of coupons) {
    if (!coupon || coupon.Status !== 'Available') continue
    const amount = Number(coupon.Balance)
    if (!Number.isFinite(amount)) continue
    balance += amount
    couponCount += 1
  }

  return { balance: Math.round(balance * 100) / 100, couponCount }
}

/** QueryCashCoupons over HTTPS. Resolves the decoded JSON body. */
export function requestCoupons(credentials, options = {}) {
  const endpoint = options.endpoint || credentials.endpoint || DEFAULT_ENDPOINT
  const signed = buildSignedQuery({
    action: 'QueryCashCoupons',
    accessKeyId: credentials.accessKeyId,
    accessKeySecret: credentials.accessKeySecret,
    securityToken: credentials.securityToken,
    timestamp: options.timestamp,
    nonce: options.nonce,
  })

  return new Promise((resolve, reject) => {
    const req = https.request({
      host: endpoint,
      path: signed.path,
      method: 'GET',
      agent: false,
      timeout: options.timeoutMs || REQUEST_TIMEOUT_MS,
    }, (res) => {
      const chunks = []
      let size = 0

      res.on('data', (chunk) => {
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          const error = new Error('BSS response is too large')
          error.code = 'BSS_RESPONSE_TOO_LARGE'
          req.destroy(error)
          return
        }
        chunks.push(chunk)
      })

      res.on('end', () => {
        if (res.statusCode === undefined || res.statusCode < 200 || res.statusCode >= 300) {
          const error = new Error(`BSS HTTP ${res.statusCode ?? 'unknown'}`)
          error.code = 'BSS_HTTP_ERROR'
          reject(error)
          return
        }

        let json
        try {
          json = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
          const error = new Error('BSS response is not JSON')
          error.code = 'BSS_BAD_RESPONSE'
          reject(error)
          return
        }

        if (json && json.Success === false) {
          const error = new Error(String(json.Message || 'BSS request failed'))
          error.code = String(json.Code || 'BSS_ERROR')
          reject(error)
          return
        }

        resolve(json)
      })

      res.on('error', reject)
    })

    req.on('timeout', () => {
      const error = new Error('BSS request timed out')
      error.code = 'BSS_TIMEOUT'
      req.destroy(error)
    })
    req.on('error', reject)
    req.end()
  })
}

function homeDirectory(env) {
  return env.USERPROFILE || env.HOME || os.homedir()
}

function expandHome(input, env) {
  const home = homeDirectory(env)
  if (input === '~') return home
  if (input.startsWith('~/') || input.startsWith('~\\')) return path.join(home, input.slice(2))
  return input
}

/** Path of the JSON credential file this plugin reads. */
export function credentialFilePath(config = {}, env = process.env) {
  const configured = typeof config.credentialsFile === 'string' ? config.credentialsFile.trim() : ''
  if (configured !== '') return expandHome(configured, env)
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : path.join(homeDirectory(env), '.dsh')
  return path.join(dshHome, 'qwen-credit.json')
}

/**
 * Resolve an Alibaba Cloud AccessKey. Environment variables win over the JSON
 * file. Returns null when no complete pair is available.
 */
export function resolveCredentials({ env = process.env, filePath } = {}) {
  const envId = typeof env.ALIBABA_CLOUD_ACCESS_KEY_ID === 'string'
    ? env.ALIBABA_CLOUD_ACCESS_KEY_ID.trim()
    : ''
  const envSecret = typeof env.ALIBABA_CLOUD_ACCESS_KEY_SECRET === 'string'
    ? env.ALIBABA_CLOUD_ACCESS_KEY_SECRET.trim()
    : ''

  if (envId !== '' && envSecret !== '') {
    const token = typeof env.ALIBABA_CLOUD_SECURITY_TOKEN === 'string'
      ? env.ALIBABA_CLOUD_SECURITY_TOKEN.trim()
      : ''
    const endpoint = typeof env.ALIBABA_CLOUD_BSS_ENDPOINT === 'string'
      ? env.ALIBABA_CLOUD_BSS_ENDPOINT.trim()
      : ''
    return {
      accessKeyId: envId,
      accessKeySecret: envSecret,
      securityToken: token || undefined,
      endpoint: endpoint || undefined,
      source: 'env',
    }
  }

  if (!filePath) return null

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    const accessKeyId = typeof parsed.accessKeyId === 'string' ? parsed.accessKeyId.trim() : ''
    const accessKeySecret = typeof parsed.accessKeySecret === 'string' ? parsed.accessKeySecret.trim() : ''
    if (accessKeyId === '' || accessKeySecret === '') return null
    const securityToken = typeof parsed.securityToken === 'string' ? parsed.securityToken.trim() : ''
    const endpoint = typeof parsed.endpoint === 'string' ? parsed.endpoint.trim() : ''
    return {
      accessKeyId,
      accessKeySecret,
      securityToken: securityToken || undefined,
      endpoint: endpoint || undefined,
      source: 'file',
    }
  } catch {
    return null
  }
}

function clampSeconds(value) {
  if (!Number.isFinite(value)) return DEFAULT_REFRESH_SECONDS
  return Math.min(MAX_REFRESH_SECONDS, Math.max(MIN_REFRESH_SECONDS, value))
}

function failureBody(code, message) {
  return {
    ok: false,
    balance: null,
    currency: 'CNY',
    couponCount: 0,
    fetchedAt: null,
    stale: false,
    error: { code, message },
  }
}

/**
 * Cached balance service: one in-flight request, a TTL for successful values,
 * a shorter TTL for failures, and the last good value served as `stale` when a
 * refresh fails.
 *
 * @param {object} [options]
 * @param {object} [options.config] - plugin config (refreshSeconds, endpoint, credentialsFile).
 * @param {Record<string, string | undefined>} [options.env] - environment to read credentials from.
 * @param {() => number} [options.now] - clock injection for tests.
 * @param {(credentials: object, options: object) => Promise<object>} [options.query] - BSS query injection for tests.
 */
export function createBalanceService({
  config = {},
  env = process.env,
  now = () => Date.now(),
  query = requestCoupons,
} = {}) {
  const refreshSeconds = clampSeconds(Number(config.refreshSeconds) || DEFAULT_REFRESH_SECONDS)
  const refreshMs = refreshSeconds * 1000
  const failureMs = Math.min(refreshMs, FAILURE_TTL_MS)
  const filePath = credentialFilePath(config, env)
  const endpoint = typeof config.endpoint === 'string' ? config.endpoint.trim() : ''

  let cache = null
  let inflight = null
  let lastGood = null

  async function fetchValue() {
    const credentials = resolveCredentials({ env, filePath })
    if (credentials === null) {
      return {
        value: failureBody(
          'NO_CREDENTIALS',
          'Alibaba Cloud AccessKey is not configured. Set ALIBABA_CLOUD_ACCESS_KEY_ID and ALIBABA_CLOUD_ACCESS_KEY_SECRET, or write the credential file.',
        ),
        ttl: failureMs,
      }
    }

    try {
      const payload = await query(credentials, endpoint === '' ? {} : { endpoint })
      const summary = summarizeCoupons(payload)
      const value = {
        ok: true,
        balance: summary.balance,
        currency: 'CNY',
        couponCount: summary.couponCount,
        fetchedAt: new Date(now()).toISOString(),
        stale: false,
        error: null,
      }
      lastGood = value
      return { value, ttl: refreshMs }
    } catch (error) {
      const code = error && typeof error.code === 'string' && error.code !== ''
        ? error.code
        : 'BSS_REQUEST_FAILED'
      const message = (error && error.message ? String(error.message) : 'BSS request failed')
        .slice(0, ERROR_MESSAGE_MAX)
      const issue = { code, message }
      if (lastGood !== null) return { value: { ...lastGood, stale: true, error: issue }, ttl: failureMs }
      return { value: failureBody(code, message), ttl: failureMs }
    }
  }

  function get({ force = false } = {}) {
    const at = now()
    if (!force && cache !== null && at < cache.expiresAt) return Promise.resolve(cache.value)
    if (inflight !== null) return inflight
    inflight = (async () => {
      try {
        const result = await fetchValue()
        cache = { value: result.value, expiresAt: now() + result.ttl }
        return result.value
      } finally {
        inflight = null
      }
    })()
    return inflight
  }

  return { get, credentialPath: filePath }
}

/** Whether an HTTP peer address belongs to the loopback range. */
export function isLoopbackAddress(address) {
  if (!address) return false
  let value = String(address).trim().toLowerCase()
  if (value.startsWith('::ffff:')) value = value.slice(7)
  if (value === '::1' || value === '0:0:0:0:0:0:0:1') return true
  const parts = value.split('.')
  if (parts.length !== 4) return false
  if (!parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return false
  return parts[0] === '127'
}
