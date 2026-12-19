# dsh-qwen-credit

在 DeepSeek Harness（DSH）输入框的 **模型选择菜单** 底部显示一行千问代金券可用余额。

菜单打开时只看得到一行：

```
余额                ¥294.35
```

没有侧栏卡片，没有到期时间、券号或账户明细。

## 🚀 部署教程（3 步）

> 需要更详细的步骤（申请 AccessKey、不同系统路径、排查报错）：[DEPLOY.md](DEPLOY.md)

### 第 1 步：安装插件

- **桌面版**：打开 DSH 的插件页面，搜索 `dsh-qwen-credit` 安装；搜不到时把 GitHub 仓库 `ysh666-x/dsh-qwen-credit` 添加为插件源后再安装。
- **命令行**：

  ```sh
  dsh plugin --profile desktop add github:ysh666-x/dsh-qwen-credit
  ```

  `desktop` 是桌面版 profile；Web 版通常是 `web`，请替换成你实际使用的 profile。

安装后**重启 DSH** 并刷新页面。

### 第 2 步：配置只读 AccessKey

这里需要的是**阿里云 AccessKey（LTAI…）**，不是千问 / 百炼的 `sk-` API Key。

1. 登录阿里云，进入 **RAM 访问控制 → 用户 → 创建用户**，勾选「OpenAPI 调用访问」。
2. 给该用户添加只读账务权限：系统策略 **`AliyunBSSReadOnlyAccess`**（需要能查询代金券，关键权限 `bss:DescribeCoupons`）。
3. 创建 AccessKey，把 ID 和 Secret 写进本机文件 `~/.dsh/qwen-credit.json`：

   ```json
   {
     "accessKeyId": "LTAI...",
     "accessKeySecret": "..."
   }
   ```

   Windows 路径：`C:\Users\<你的用户名>\.dsh\qwen-credit.json`。也可以使用环境变量，详见 [DEPLOY.md](DEPLOY.md)。

### 第 3 步：重启并验证

重启 DSH、刷新页面，选择你通过 **API 接入的模型**（例如 provider 为 `ali-pay` 的模型），打开模型选择菜单。看到这一行就成功了：

```
余额                ¥xxx.xx
```

默认所有模型都会显示余额。只想在 API 模型下显示，请在 profile 的 `cordis.patch.yml` 里加上：

```yaml
- id: qwen-credit
  name: dsh-qwen-credit
  config:
    match:
      providers:
        - ali-pay      # 换成你的 provider id
      models: []       # 留空 = 该 provider 下所有模型
```

> 查找 provider id：看 profile 的 `cordis.patch.yml` 中模型配置（如 `llm-pi-ai` → `providers:`）下的键名。

## 功能

- 通过 `conversation.input.model.options` 插槽在「模型 / 推理等级 / 启用智能体团队协作」之后增加一行非交互的余额。
- 仅在当前会话选择的 provider（以及可选的 model）匹配配置的 `match` 条件时显示；`providers` 和 `models` 都为空时不限制。
- 数据来自阿里云 BSS OpenAPI 的 `QueryCashCoupons`，汇总所有 `Status=Available` 的代金券 `Balance`。
- 宿主进程缓存结果（默认 120 秒）；刷新失败时保留上一次成功余额并标记 `stale`。
- 浏览器只拿到一个已经汇总好的数字；AccessKey 只在宿主进程内使用。
- 余额接口只接受本机回环请求（`GET` / `HEAD`）。
- 无构建步骤，无第三方运行时依赖，只用 Node 内置模块。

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

`providers` 与 `models` 同时非空时取交集（AND）。`providers` 填的是 DSH 模型配置里的 provider 键名（例如自定义的 `ali-pay`）；`models` 是模型 id。两个列表都留空时，任何模型下都会显示余额。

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
| 菜单里没有余额行 | 未配置 AccessKey、BSS 请求失败、当前模型不在 `match` 中，或页面还是旧客户端代码。先刷新页面，再检查 `GET /api/qwen-credit/balance` 的返回。 |
| `NO_CREDENTIALS` | 环境变量或凭据文件没有配好。确认宿主进程能看到变量；文件路径默认是 `$DSH_HOME/qwen-credit.json`。 |
| `NotAuthorized` / `NoPermission` | AccessKey 缺少查询代金券的只读权限。 |
| `NotApplicable` | 当前身份不能调用该 BSS 接口，可换用主账号的最小权限 AccessKey。 |
| 国际站超时 | 设置 `ALIBABA_CLOUD_BSS_ENDPOINT=business.ap-southeast-1.aliyuncs.com` 或配置里的 `endpoint`。 |

更多排查与完整步骤见 [DEPLOY.md](DEPLOY.md)。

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
| `DEPLOY.md` / `DEPLOY.en.md` | 中文 / 英文部署教程 |
| `test/` | 签名、汇总、缓存、路由与客户端回归测试 |

## License

MIT
