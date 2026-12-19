# dsh-qwen-credit

Shows one row with the available Qwen coupon balance at the bottom of the DeepSeek Harness (DSH) composer **model menu**.

When the menu is open it renders only:

```
Balance             ¥294.35
```

There is no sidebar card, no expiry date, no coupon number and no account detail.

## Features

- Contributes a non-interactive row to the `conversation.input.model.options` slot, after the model / reasoning / agent-team controls.
- Renders only when the current session's selected provider (and optional model) matches the configured `match` rule; empty lists mean no restriction.
- Reads Alibaba Cloud BSS OpenAPI `QueryCashCoupons` and sums the `Balance` of every coupon with `Status=Available`.
- The host caches the result (120 seconds by default) and serves the last good value marked `stale` when a refresh fails.
- The browser receives one aggregated number; the AccessKey is used only inside the host process.
- The balance route accepts loopback requests only (`GET` / `HEAD`).
- No build step, no third-party runtime dependencies, Node built-ins only.

## Install

From GitHub into a profile:

```sh
dsh plugin --profile <profile> add github:1498346469a-png/dsh-qwen-credit
```

You can also add this repository as a GitHub source in the DSH plugin market. The desktop app manages plugins from its Plugins page. Restart DSH and refresh the page after installing. Requires DSH `>=0.2.0-rc.2` and Node `>=22`.

## AccessKey configuration

A Qwen / Model Studio `sk-` API key can call models but has no balance or coupon endpoint. Coupons belong to the Alibaba Cloud account billing data, so the plugin calls BSS OpenAPI with an Alibaba Cloud AccessKey.

Create a dedicated RAM user with read-only billing permissions (for example the managed policy `AliyunBSSReadOnlyAccess`) instead of using an administrator AccessKey.

Two sources, **environment variables first**:

1. Environment variables (recommended)

   | Variable | Required | Meaning |
   | --- | --- | --- |
   | `ALIBABA_CLOUD_ACCESS_KEY_ID` | yes | AccessKey ID |
   | `ALIBABA_CLOUD_ACCESS_KEY_SECRET` | yes | AccessKey secret |
   | `ALIBABA_CLOUD_SECURITY_TOKEN` | no | STS token |
   | `ALIBABA_CLOUD_BSS_ENDPOINT` | no | Defaults to `business.aliyuncs.com`; use `business.ap-southeast-1.aliyuncs.com` for the international site |

2. Credential file: `$DSH_HOME/qwen-credit.json` (usually `~/.dsh/qwen-credit.json`)

   ```json
   {
     "accessKeyId": "LTAI...",
     "accessKeySecret": "...",
     "securityToken": "",
     "endpoint": ""
   }
   ```

   Restrict the file's permissions to your own user.

## Plugin configuration

Override the `config` of this row in the profile's `cordis.patch.yml` (not the bundle's own patch):

```yaml
- id: qwen-credit
  config:
    refreshSeconds: 120        # 15–3600, default 120
    endpoint: ""               # empty = business.aliyuncs.com
    credentialsFile: ""        # empty = $DSH_HOME/qwen-credit.json; supports ~
    match:
      providers: []            # DSH provider ids allowed to show the row; empty = any
      models: []               # model ids allowed to show the row; empty = any for the provider
```

When both `providers` and `models` are non-empty, a selection must match both (AND). Provider ids are the keys used in the DSH model configuration (for example a custom `ali-pay` provider); model ids are the provider-owned model ids. Leaving both lists empty shows the row for every model.

## How it works

1. The host plugin registers `GET /api/qwen-credit/balance` and accepts loopback clients only.
2. On the first request (or after the cache expires) it resolves the AccessKey and calls `QueryCashCoupons` with the Alibaba Cloud RPC signature V1 (HMAC-SHA1).
3. It sums the `Balance` of coupons whose `Status` is `Available` and returns `{ ok, balance, currency, couponCount, fetchedAt, stale, error }`.
4. The menu row reads the current session's `modelSelection` projection (`next ?? lastUsed`) and renders only when it matches the host's `match` rule. It requests that local route when it mounts and refreshes every 60 seconds, and renders nothing when no balance is available (missing credentials, or an error without a previous value).

Response example:

```json
{
  "ok": true,
  "balance": 294.35,
  "currency": "CNY",
  "couponCount": 1,
  "fetchedAt": "2026-12-19T14:05:00.000Z",
  "stale": false,
  "error": null
}
```

## Security and privacy

- Responses never include the AccessKey, secret, signature or the raw Alibaba Cloud response.
- Error messages are truncated to 200 characters and contain no credentials.
- The route allows loopback requests only and serves only `GET` / `HEAD`.
- No telemetry. The only outbound request is the signed query to the Alibaba Cloud BSS endpoint you configure.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No balance row | No AccessKey configured, the BSS request failed, or the page still runs old client code. Refresh the page, then inspect `GET /api/qwen-credit/balance`. |
| `NO_CREDENTIALS` | Environment variables or the credential file are missing. Confirm the host process can see the variables; the default file is `$DSH_HOME/qwen-credit.json`. |
| `NotAuthorized` / `NoPermission` | The AccessKey lacks the read-only coupon permission. |
| `NotApplicable` | This identity cannot call the BSS action; use a least-privilege AccessKey of the primary account. |
| International site times out | Set `ALIBABA_CLOUD_BSS_ENDPOINT=business.ap-southeast-1.aliyuncs.com` or the `endpoint` config. |

## Limitations

- Queries coupons (`QueryCashCoupons`) only; no cash balance, credit amount or Token Plan.
- All `Status=Available` coupons count toward the total regardless of whether they are Qwen-specific.
- The host must be able to reach the configured Alibaba Cloud BSS endpoint.

## Development

```sh
node --test
```

| File | Purpose |
| --- | --- |
| `lib/aliyun.js` | RPC signature, `QueryCashCoupons` request, credential resolution, cached service, loopback predicate |
| `lib/index.js` | Host plugin: registers `/api/qwen-credit/balance` |
| `lib/client.js` | Browser plugin: registers the balance row in the model menu |
| `cordis.patch.yml` | Inserts this plugin row |
| `locale/*.json`, `icon.svg` | Plugin market metadata and icon |
| `test/` | Signature, aggregation, cache, route and client regression tests |

## License

MIT
