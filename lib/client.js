/**
 * dsh-qwen-credit · browser half.
 *
 * Registers one non-interactive row in the composer model menu
 * (`conversation.input.model.options`) showing only the coupon balance.
 * The AccessKey never reaches this code: it reads the host's loopback-only
 * /api/qwen-credit/balance route, which returns an already-totalled number.
 */
window.__ModuleLoader__.load({
  id: 'dsh-qwen-credit',
  factory(require) {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    function warn(...args) {
      try {
        if (typeof console !== 'undefined' && console && typeof console.warn === 'function') {
          console.warn('[dsh-qwen-credit]', ...args)
        }
      } catch {
        /* logging must never throw */
      }
    }

    let React = null
    try {
      React = require('react')
    } catch (error) {
      warn('React is unavailable:', error)
    }

    const NAMESPACE = 'qwen-credit'
    const BALANCE_ENDPOINT = 'api/qwen-credit/balance'
    const REFRESH_INTERVAL_MS = 60000
    const LOCALES = {
      zh: { balance: '余额' },
      en: { balance: 'Balance' },
    }

    const ROW_STYLE = {
      boxSizing: 'border-box',
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      minWidth: '100%',
      height: '34px',
      padding: '0 8px',
      borderRadius: 'var(--dsw-radius-md, 8px)',
      color: 'var(--dsw-alias-label-primary, inherit)',
      fontSize: '13px',
      lineHeight: '20px',
    }
    const LABEL_STYLE = {
      flex: '0 0 auto',
      whiteSpace: 'nowrap',
    }
    const VALUE_STYLE = {
      flex: '1 1 auto',
      minWidth: '0',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      textAlign: 'right',
      fontVariantNumeric: 'tabular-nums',
      color: 'var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, #8b949e))',
    }

    function getFetch() {
      try {
        if (typeof fetch === 'function') return fetch
      } catch {
        /* fall through */
      }
      try {
        if (typeof window !== 'undefined' && window && typeof window.fetch === 'function') {
          return window.fetch.bind(window)
        }
      } catch {
        /* ignore */
      }
      return null
    }

    function formatBalance(payload) {
      if (!payload || payload.ok !== true) return ''
      if (typeof payload.balance !== 'number' || !Number.isFinite(payload.balance)) return ''
      return '¥' + payload.balance.toFixed(2)
    }

    /**
     * The host sends the provider/model filter that belongs to this plugin.
     * An empty filter allows every selected model. Provider and model lists
     * are both enforced when present.
     */
    function matchesSelection(match, selection) {
      const providers = match && Array.isArray(match.providers) ? match.providers : []
      const models = match && Array.isArray(match.models) ? match.models : []
      if (providers.length === 0 && models.length === 0) return true
      if (!selection || typeof selection !== 'object') return false
      if (providers.length > 0 && !providers.includes(selection.provider)) return false
      if (models.length > 0 && !models.includes(selection.model)) return false
      return true
    }

    const BalanceRow = React === null ? null : function BalanceRow(props) {
      const translate = props && typeof props.t === 'function'
        ? props.t
        : (key) => (LOCALES.zh[key] !== undefined ? LOCALES.zh[key] : key)
      const selection = props.useProjection('modelSelection')
      const selected = selection && typeof selection === 'object'
        ? (selection.next ?? selection.lastUsed ?? null)
        : null
      const [payload, setPayload] = React.useState(null)

      React.useEffect(() => {
        let active = true
        let inflight = false
        let timer = null

        const refresh = async () => {
          if (inflight) return
          const doFetch = getFetch()
          if (doFetch === null) return
          inflight = true
          try {
            const response = await doFetch(BALANCE_ENDPOINT, {
              method: 'GET',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { accept: 'application/json' },
            })
            if (!response || response.ok === false) {
              throw new Error('HTTP ' + (response && response.status !== undefined ? response.status : '?'))
            }
            const body = await response.json()
            if (active) setPayload(body)
          } catch (error) {
            warn('balance request failed:', error)
          } finally {
            inflight = false
          }
        }

        void refresh()
        timer = setInterval(() => {
          try {
            if (!(typeof document !== 'undefined' && document && document.hidden)) void refresh()
          } catch {
            void refresh()
          }
        }, REFRESH_INTERVAL_MS)

        return () => {
          active = false
          if (timer !== null) clearInterval(timer)
        }
      }, [])

      const amount = formatBalance(payload)
      if (amount === '' || !matchesSelection(payload.match, selected)) return null

      return React.createElement(
        'div',
        { 'data-dsh-qwen-credit-row': '', style: ROW_STYLE },
        React.createElement('span', { style: LABEL_STYLE }, translate('balance')),
        React.createElement('span', { 'data-dsh-qwen-credit-value': '', style: VALUE_STYLE }, amount),
      )
    }

    exports.inject = ['slots', 'locale']

    exports.apply = (ctx) => {
      try {
        if (BalanceRow === null) return () => {}

        if (ctx.locale && typeof ctx.locale.register === 'function') {
          const registerLocale = () => ctx.locale.register(NAMESPACE, LOCALES)
          if (typeof ctx.effect === 'function') {
            ctx.effect(registerLocale, 'qwen-credit: locale dictionary')
          } else {
            registerLocale()
          }
        }

        if (ctx.slots && typeof ctx.slots.inject === 'function') {
          ctx.slots.inject('conversation.input.model.options', () => ctx.slots.register({
            name: 'conversation.input.model.options',
            id: 'qwen-credit',
            order: 10,
            locale: NAMESPACE,
          }, BalanceRow))
        }

        return () => {}
      } catch (error) {
        warn('apply failed:', error)
        return () => {}
      }
    }

    return module.exports
  },
})
