# dsh-qwen-credit

Shows one row with the available Qwen coupon balance at the bottom of the DeepSeek Harness (DSH) composer **model menu**.

When the menu is open it renders only:

```
Balance             ¥294.35
```

There is no sidebar card, no expiry date, no coupon number and no account detail.

## 🚀 Deployment (3 steps)

> Full walkthrough (creating the AccessKey, OS paths, troubleshooting): [DEPLOY.en.md](DEPLOY.en.md)

### Step 1: Install the plugin

- **Desktop app**: open the DSH Plugins page and search for `dsh-qwen-credit`; if it is not listed, add the GitHub repository `ysh666-x/dsh-qwen-credit` as a plugin source and install it.
- **CLI**:

  ```sh
  dsh plugin --profile desktop add github:ysh666-x/dsh-qwen-credit
  ```

  Use the profile you actually run (`desktop` for the desktop app, commonly `web` for the web build).

Restart DSH and refresh the page after installing.

### Step 2: Configure a read-only AccessKey

You need an **Alibaba Cloud AccessKey (`LTAI...`)**, not a Qwen / Model Studio `sk-` API key.

1. In the Alibaba Cloud console open **RAM Access Control → Users → Create user** and enable OpenAPI access.
2. Attach the read-only billing policy **`AliyunBSSReadOnlyAccess`** (coupon queries need `bss:DescribeCoupons`).
3. Create an AccessKey and put its ID and secret into `~/.dsh/qwen-credit.json`:

   ```json
   {
     "accessKeyId": "LTAI...",
     "accessKeySecret": "..."
   }
   ```

   On Windows this is `C:\Users\<you>\.dsh\qwen-credit.json`. Environment variables are an alternative; see [DEPLOY.en.md](DEPLOY.en.md).

### Step 3: Restart and verify

Restart DSH and refresh the page. Select the model you configured through the **API provider** (for example a model under the `ali-pay` provider) and open the model menu. When this row appears, the deployment worked:

```
Balance             ¥xxx.xx
```

By default every model shows the row. To show it only for your API provider, add this to the profile's `cordis.patch.yml`:

```yaml
- id: qwen-credit
  name: dsh-qwen-credit
  config:
    match:
      providers:
        - ali-pay      # replace with your provider id
      models: []       # empty = every model of that provider
```

> Find the provider id under the model configuration in the profile's `cordis.patch.yml` (for example `llm-pi-ai` → `providers:`).

## Features

- Contributes a non-interactive row to the `conversation.input.model.options` slot, after the model / reasoning / agent-team controls.
- Renders only when the current session's selected provider (and optional model) matches the configured `match` rule; empty lists mean no restriction.
- Reads Alibaba Cloud BSS OpenAPI `QueryCashCoupons` and sums the `Balance` of every coupon with `Status=Available`.
- The host caches the result (120 seconds by default) and serves the last good value marked `stale` when a refresh fails.
- The browser receives one aggregated number; the AccessKey is used only inside the host process.
- The balance route accepts loopback requests only (`GET` / `HEAD`).
- No build step, no third-party runtime dependencies, Node built-ins only.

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
| No balance row | No AccessKey configured, the BSS request failed, the selected model is not in `match`, or the page still runs old client code. Refresh the page, then inspect `GET /api/qwen-credit/balance`. |
| `NO_CREDENTIALS` | Environment variables or the credential file are missing. Confirm the host process can see the variables; the default file is `$DSH_HOME/qwen-credit.json`. |
| `NotAuthorized` / `NoPermission` | The AccessKey lacks the read-only coupon permission. |
| `NotApplicable` | This identity cannot call the BSS action; use a least-privilege AccessKey of the primary account. |
| International site times out | Set `ALIBABA_CLOUD_BSS_ENDPOINT=business.ap-southeast-1.aliyuncs.com` or the `endpoint` config. |

See [DEPLOY.en.md](DEPLOY.en.md) for the complete guide and more troubleshooting.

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
| `DEPLOY.md` / `DEPLOY.en.md` | Chinese / English deployment guides |
| `test/` | Signature, aggregation, cache, route and client regression tests |

## License

MIT
