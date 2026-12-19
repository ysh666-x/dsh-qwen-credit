# dsh-qwen-credit

在 DeepSeek Harness（DSH）输入框的 **模型选择菜单** 底部显示一行千问代金券可用余额。

菜单打开时只看得到一行：

```
余额                ¥294.35
```

没有侧栏卡片，没有到期时间、券号或账户明细。

## 功能

- 通过 `conversation.input.model.options` 插槽在「模型 / 推理等级 / 启用智能体团队协作」之后增加一行非交互的余额。
- 仅在当前会话选择的 provider（以及可选的 model）匹配配置的 `match` 条件时显示；`providers` 和 `models` 都为空时不限制。
- 数据来自阿里云 BSS OpenAPI 的 `QueryCashCoupons`，汇总所有 `Status=Available` 的代金券 `Balance`。
- 宿主进程缓存结果（默认 120 秒）；刷新失败时保留上一次成功余额并标记 `stale`。
- 浏览器只拿到一个已经汇总好的数字；AccessKey 只在宿主进程内使用。
- 余额接口只接受本机回环请求（`GET` / `HEAD`）。
- 无构建步骤，无第三方运行时依赖，只用 Node 内置模块。

## 安装

从 GitHub 安装到指定 profile：

```sh
dsh plugin --profile <profile> add github:1498346469a-png/dsh-qwen-credit
```

也可以在 DSH 插件市场里添加这个 GitHub 仓库后安装；桌面版在应用的插件页里操作。安装后重启 DSH 并刷新页面。该插件需要 DSH `>=0.2.0-rc.2` 和 Node `>=22`。

## 配置 AccessKey

千问 / 百炼的 `sk-` API Key 只能调用模型，**没有**查询余额或代金券的接口。代金券属于阿里云账号账务数据，所以这里需要使用一对阿里云 AccessKey 调用 BSS OpenAPI。

建议为它单独建一个 RAM 用户，只授予只读账务权限（例如系统策略 `AliyunBSSReadOnlyAccess`），不要使用主账号的管理员 AccessKey。

两种提供方式，**环境变量优先**：

1. 环境变量（推荐）

   | 变量 | 必填 | 说明 |
   | --- | --- | --- |
   | `ALIBABA_CLOUD_ACCESS_KEY_ID` | 是 | AccessKey ID |
   | `ALIBABA_CLOUD_ACCESS_KEY_SECRET` | 是 | AccessKey Secret |
   | `ALIBABA_CLOUD_SECURITY_TOKEN` | 否 | STS 临时凭证 Token |
   | `ALIBABA_CLOUD_BSS_ENDPOINT` | 否 | 默认 `business.aliyuncs.com`；国际站用 `business.ap-southeast-1.aliyuncs.com` |

2. 凭据文件：默认 `$DSH_HOME/qwen-credit.json`（通常为 `~/.dsh/qwen-credit.json`）

   ```json
   {
     "accessKeyId": "LTAI...",
     "accessKeySecret": "...",
     "securityToken": "",
     "endpoint": ""
   }
   ```

   建议把该文件的权限限制为只有当前用户可读。

## 插件配置

可以在 profile 的 `cordis.patch.yml` 里覆盖这一行的 `config`（不是插件包自己的 patch）：

```yaml
- id: qwen-credit
  config:
    refreshSeconds: 120        # 15–3600，默认 120
    endpoint: ""               # 空 = business.aliyuncs.com
    credentialsFile: ""        # 空 = $DSH_HOME/qwen-credit.json，支持 ~ 开头
    match:
      providers:               # 允许显示余额的 DSH provider id，空 = 不限制
        - ali-pay
      models: []               # 允许显示的 model id，空 = 该 provider 下不限制
```

`providers` 与 `models` 同时非空时取交集（AND）。`providers` 填的是 DSH 模型配置里的 provider 键名（例如 `llm` 配置中自定义的 `ali-pay`）；`models` 是模型 id。两个列表都留空时，任何模型下都会显示余额。

## 工作方式

1. 宿主插件注册 `GET /api/qwen-credit/balance`，只允许回环地址访问。
2. 第一次请求（或缓存过期后）读取 AccessKey，按阿里云 RPC 签名 V1（HMAC-SHA1）调用 `QueryCashCoupons`。
3. 把返回中 `Status=Available` 的 `Balance` 相加，生成 `{ ok, balance, currency, couponCount, fetchedAt, stale, error }`。
4. 菜单里的余额行读取当前会话的 `modelSelection` 投影（取 `next ?? lastUsed`），只有与宿主返回的 `match` 条件匹配时才渲染；挂载时请求本地路由，之后每 60 秒刷新一次；拿不到余额（未配置、报错且没有历史值）时也不渲染任何内容。

返回示例：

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

## 安全与隐私

- 浏览器响应不包含 AccessKey、Secret、签名或阿里云原始响应。
- 错误信息会截断到 200 字符，不包含凭据。
- 路由只允许回环请求，且只支持 `GET` / `HEAD`。
- 没有遥测；唯一的外发请求是发往你配置的阿里云 BSS endpoint 的签名查询。

## 常见问题

| 现象 | 排查 |
| --- | --- |
| 菜单里没有余额行 | 未配置 AccessKey、BSS 请求失败，或页面还是旧客户端代码。先刷新页面，再检查 `GET /api/qwen-credit/balance` 的返回。 |
| `NO_CREDENTIALS` | 环境变量或凭据文件没有配好。确认宿主进程能看到变量；文件路径默认是 `$DSH_HOME/qwen-credit.json`。 |
| `NotAuthorized` / `NoPermission` | AccessKey 缺少查询代金券的只读权限。 |
| `NotApplicable` | 当前身份不能调用该 BSS 接口，可换用主账号的最小权限 AccessKey。 |
| 国际站超时 | 设置 `ALIBABA_CLOUD_BSS_ENDPOINT=business.ap-southeast-1.aliyuncs.com` 或配置里的 `endpoint`。 |

## 限制

- 只查询代金券（`QueryCashCoupons`），不查询账户现金余额、信控额度或 Token Plan。
- 所有 `Status=Available` 的代金券都会计入合计，不区分是否只能用于千问。
- 需要宿主能够访问你配置的阿里云 BSS endpoint。

## 开发

```sh
node --test
```

源码结构：

| 文件 | 作用 |
| --- | --- |
| `lib/aliyun.js` | RPC 签名、`QueryCashCoupons` 请求、凭据解析、缓存服务、回环地址判断 |
| `lib/index.js` | 宿主插件：注册 `/api/qwen-credit/balance` |
| `lib/client.js` | 浏览器插件：向模型菜单注册余额行 |
| `cordis.patch.yml` | 安装这一行插件 |
| `locale/*.json`、`icon.svg` | 插件市场展示信息与图标 |
| `test/` | 签名、汇总、缓存、路由与客户端回归测试 |

## License

MIT
