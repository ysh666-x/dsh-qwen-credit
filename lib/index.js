/**
 * dsh-qwen-credit · host half.
 *
 * Registers one loopback-only route that returns the cached coupon balance.
 * The browser half (lib/client.js) renders that balance in the composer model
 * menu.
 */
import { createBalanceService, isLoopbackAddress } from './aliyun.js'

export const name = 'qwen-credit'
export const inject = ['webServer']

/** Exact route path requested by the browser half. */
export const BALANCE_ROUTE = '/api/qwen-credit/balance'

function writeJson(res, status, body, extraHeaders = {}, headOnly = false) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
    'content-length': Buffer.byteLength(text),
  })
  if (headOnly) {
    res.end()
  } else {
    res.end(text)
  }
}

/**
 * Build the WebRoute served by the host. Exported so tests can exercise the
 * loopback fence and status codes without a running DSH instance.
 */
export function createBalanceRoute(service) {
  return {
    kind: 'exact',
    path: BALANCE_ROUTE,
    handler: async (req, res) => {
      const remoteAddress = req && req.socket ? req.socket.remoteAddress : undefined
      if (!isLoopbackAddress(remoteAddress)) {
        writeJson(res, 403, {
          ok: false,
          balance: null,
          currency: 'CNY',
          couponCount: 0,
          fetchedAt: null,
          stale: false,
          error: { code: 'FORBIDDEN', message: 'Only loopback requests are allowed.' },
        })
        return
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        writeJson(res, 405, {
          ok: false,
          balance: null,
          currency: 'CNY',
          couponCount: 0,
          fetchedAt: null,
          stale: false,
          error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' },
        }, { allow: 'GET, HEAD' })
        return
      }

      try {
        const value = await service.get()
        writeJson(res, 200, value, {}, req.method === 'HEAD')
      } catch (error) {
        writeJson(res, 500, {
          ok: false,
          balance: null,
          currency: 'CNY',
          couponCount: 0,
          fetchedAt: null,
          stale: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: error && error.message ? String(error.message) : 'Unexpected server error',
          },
        })
      }
    },
  }
}

/**
 * Cordis entry point.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {object} [config]
 */
export function apply(ctx, config = {}) {
  const service = createBalanceService({ config, env: process.env })
  ctx.effect(() => ctx.webServer.register(createBalanceRoute(service)))
}
