# dsh-qwen-credit deployment guide

This guide is for first-time DSH plugin users. Three steps, about three minutes.

> Already installed and only looking for configuration? Jump to [Configuration reference](#configuration-reference).

## 0. Before you start

- DSH `>= 0.2.0-rc.2` (desktop or web build).
- Node `>= 22` (the desktop app uses its bundled runtime; CLI installation needs `node` / `npm`).
- An Alibaba Cloud account with the coupon you want to query.
- Network access to Alibaba Cloud BSS (default `business.aliyuncs.com`).

### Deployment checklist

- [ ] Plugin installed and enabled; DSH restarted
- [ ] AccessKey written to `~/.dsh/qwen-credit.json`
- [ ] (Optional) `match` configured in the profile's `cordis.patch.yml`
- [ ] Selecting the API model shows `Balance ¥…` in the model menu

## 1. Install the plugin

### Option A: DSH desktop app (recommended)

1. Open DSH and go to the **Plugins** page.
2. Search for `dsh-qwen-credit` and install it.
3. If it is not listed, add the GitHub repository `ysh666-x/dsh-qwen-credit` as a plugin source and search again.
4. Fully quit and reopen DSH after installation.

> The desktop app manages the `desktop` profile itself; installing from the Plugins page is enough.

### Option B: Command line

```sh
dsh plugin --profile desktop add github:ysh666-x/dsh-qwen-credit
```

- `desktop` is the desktop profile; a web profile is commonly named `web`. Use the profile you actually run.
- If the `dsh` command is not available, use the CLI bundled with DSH or Option A.
- Restart DSH after installation.

### Confirm the install

- The Plugins page lists `dsh-qwen-credit` as enabled.
- Restart DSH and refresh the page.

## 2. Prepare a read-only Alibaba Cloud AccessKey

A Qwen / Model Studio `sk-` key can call models but cannot query coupons. Coupons are Alibaba Cloud account billing data, so the plugin needs an Alibaba Cloud AccessKey.

### 2.1 Create a RAM user

1. Sign in to the Alibaba Cloud console and open **RAM Access Control** (<https://ram.console.aliyun.com>).
2. Open **Identities → Users → Create user**.
3. Enable **OpenAPI access** (needed for an AccessKey) and create the user.
4. Attach the managed policy **AliyunBSSReadOnlyAccess** (read-only billing access). Coupon queries need `bss:DescribeCoupons`.
5. Create an AccessKey for that user and save the **AccessKey ID** and **AccessKey Secret** (the secret is shown once).

> Do not use an administrator AccessKey of the primary account.

### 2.2 Write the credential file (recommended)

Create `~/.dsh/qwen-credit.json` in the user account that runs DSH:

| OS | Path |
| --- | --- |
| Windows | `C:\Users\<you>\.dsh\qwen-credit.json` |
| macOS / Linux | `~/.dsh/qwen-credit.json` |
| Custom DSH_HOME | `$DSH_HOME/qwen-credit.json` |

Content:

```json
{
  "accessKeyId": "LTAI...",
  "accessKeySecret": "...",
  "securityToken": "",
  "endpoint": ""
}
```

- Only `accessKeyId` and `accessKeySecret` are required; `securityToken` (STS) and `endpoint` (international site) may stay empty.
- For the international site set `endpoint` to `business.ap-southeast-1.aliyuncs.com`.
- On Windows restrict the file to your own user; on macOS / Linux use `chmod 600 ~/.dsh/qwen-credit.json`.

### 2.3 Or use environment variables

Environment variables take precedence over the file, and must be visible to the **DSH host process**:

| Variable | Required | Meaning |
| --- | --- | --- |
| `ALIBABA_CLOUD_ACCESS_KEY_ID` | yes | AccessKey ID |
| `ALIBABA_CLOUD_ACCESS_KEY_SECRET` | yes | AccessKey secret |
| `ALIBABA_CLOUD_SECURITY_TOKEN` | no | STS token |
| `ALIBABA_CLOUD_BSS_ENDPOINT` | no | Defaults to `business.aliyuncs.com`; use `business.ap-southeast-1.aliyuncs.com` for the international site |

The desktop app launched from the Start menu usually cannot see variables you set only in a terminal, so the **credential file is recommended**.

## 3. Restart and verify

1. **Fully quit DSH** (not just the window; also exit from the tray if the app stays there) and open it again.
2. Refresh the page.
3. Select a model configured through an API provider, for example `deepseek-v4.1-flash-1214` under the `ali-pay` provider.
4. Open the composer's **model** menu.
5. Below the model / reasoning / agent-team controls you should see:

   ```
   Balance             ¥294.35
   ```

### Optional: only show the row for API models

By default the row appears for every model. To restrict it, add this to the current profile's `cordis.patch.yml` (desktop default: `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml`):

```yaml
- id: qwen-credit
  name: dsh-qwen-credit
  config:
    match:
      providers:
        - ali-pay      # your provider id
      models: []       # empty = every model of that provider
```

- **Where to find the provider id**: open the profile's `cordis.patch.yml`, find the `providers:` map under the model configuration (for example `llm-pi-ai`); its keys are the provider ids (such as `ali-pay`).
- Empty lists mean no restriction; when both are non-empty the selection must match both.
- Restart DSH after saving.

### Optional: verify the route

Open the DSH page's developer console (F12) and run:

```js
fetch('api/qwen-credit/balance').then(r => r.json()).then(console.log)
```

A healthy response looks like:

```json
{
  "ok": true,
  "balance": 294.35,
  "currency": "CNY",
  "couponCount": 1,
  "fetchedAt": "...",
  "stale": false,
  "error": null,
  "match": { "providers": ["ali-pay"], "models": [] }
}
```

## Configuration reference

Profile `cordis.patch.yml`:

```yaml
- id: qwen-credit
  name: dsh-qwen-credit
  config:
    refreshSeconds: 120        # 15–3600, default 120
    endpoint: ""               # empty = business.aliyuncs.com
    credentialsFile: ""        # empty = $DSH_HOME/qwen-credit.json; supports ~
    match:
      providers: []            # empty = any provider
      models: []               # empty = any model
```

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| No balance row | Plugin not installed / not restarted; current model is outside `match`; no AccessKey; old client code | Refresh the page; confirm DSH restarted; inspect the route with the `fetch` snippet; make sure an API model is selected |
| `NO_CREDENTIALS` | Wrong credential path / filename, or the host cannot see the variables | Default file is `$DSH_HOME/qwen-credit.json`; check the JSON parses and both fields are non-empty; prefer the file for the desktop app |
| `NotAuthorized` / `NoPermission` | RAM user lacks read-only billing permission | Attach `AliyunBSSReadOnlyAccess`; coupon queries need `bss:DescribeCoupons` |
| `SignatureDoesNotMatch` | Wrong secret, stray spaces / newline, or system clock off by more than 15 minutes | Re-copy the secret; sync the system clock |
| `InvalidAccessKeyId.NotFound` | AccessKey missing or disabled | Check its state in the RAM console and create a new one |
| `NotApplicable` | This identity cannot call the BSS action | Retry with a least-privilege AccessKey of the primary account |
| International site times out | Wrong endpoint | Set `business.ap-southeast-1.aliyuncs.com` in the credential file or config |
| Response has `stale: true` | Refresh failed, last good balance kept | Check network and permissions; it updates again after recovery |
| Balance is higher than expected | Every `Available` coupon is summed | By design; coupons are not filtered by product |

## Update and uninstall

**Update**:

```sh
dsh plugin --profile <profile> add github:ysh666-x/dsh-qwen-credit
```

Or reinstall from the DSH Plugins page, then restart DSH.

**Uninstall**:

```sh
dsh plugin --profile <profile> remove dsh-qwen-credit
```

Or remove it from the Plugins page, then restart DSH. The credential file `~/.dsh/qwen-credit.json` is not deleted automatically.

## Security notes

- Grant the RAM user read-only permissions only; never use an administrator AccessKey.
- Do not commit the AccessKey to a repository, screenshot, or chat.
- The plugin returns only a balance number to the browser; the AccessKey stays in the local host process, and the balance route accepts loopback requests only.
- The plugin queries coupons only, does not query cash balance or Token Plan, and has no telemetry.
