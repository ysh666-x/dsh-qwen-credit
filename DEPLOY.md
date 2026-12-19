# dsh-qwen-credit 部署教程

这份教程面向第一次部署 DSH 插件的用户。按顺序做完三步即可，大约 3 分钟。

> 已经装好插件、只想看配置项？直接跳到「配置参考」。

## 0. 开始之前

- DSH 版本：`>= 0.2.0-rc.2`（桌面版 / Web 版都可以）。
- Node：`>= 22`（桌面版使用应用自带运行时；命令行安装需要 `node` / `npm`）。
- 一个阿里云账号，账号里有要查询的代金券。
- 能访问阿里云 BSS（默认 `business.aliyuncs.com`）。

### 部署检查清单

- [ ] 插件已安装并启用，DSH 已重启
- [ ] `~/.dsh/qwen-credit.json` 已写入 AccessKey
- [ ] （可选）profile 的 `cordis.patch.yml` 已配置 `match`
- [ ] 选中 API 模型后，模型菜单出现「余额 ¥…」

## 1. 安装插件

### 方式 A：DSH 桌面版（推荐）

1. 打开 DSH，进入「插件」页面。
2. 搜索 `dsh-qwen-credit`，点击安装。
3. 如果搜索不到：把 GitHub 仓库 `ysh666-x/dsh-qwen-credit` 添加为插件源（GitHub 源），再搜索安装。
4. 安装后完全退出 DSH 再重新打开。

> 桌面版的 profile 由应用自己管理；如果不确定 profile 名称，直接使用插件页面安装即可。

### 方式 B：命令行

```sh
dsh plugin --profile desktop add github:ysh666-x/dsh-qwen-credit
```

- `desktop` 是桌面版 profile；Web 版通常是 `web`，请改成你正在使用的 profile。
- 没有 `dsh` 命令时，用 DSH 安装目录里的 CLI，或直接使用方式 A。
- 安装完成后重启 DSH。

### 确认安装

- 插件页面能看到 `dsh-qwen-credit`，且状态为已启用。
- 重启后刷新页面。

## 2. 准备阿里云只读 AccessKey

千问 / 百炼的 `sk-` Key 只能调用模型，查不了代金券；代金券是阿里云账号的账务数据，所以要单独准备阿里云 AccessKey。

### 2.1 创建 RAM 用户

1. 登录阿里云控制台，打开 **RAM 访问控制**（<https://ram.console.aliyun.com>）。
2. 左侧「身份管理 → 用户」→「创建用户」。
3. 勾选 **OpenAPI 调用访问**（需要 AccessKey），创建用户。
4. 给用户添加权限：选择系统策略 **AliyunBSSReadOnlyAccess**（只读访问费用与成本）。查询代金券需要 `bss:DescribeCoupons` 权限。
5. 在该用户下创建 AccessKey，保存 **AccessKey ID** 和 **AccessKey Secret**（Secret 只显示一次）。

> 不建议使用主账号管理员 AccessKey。

### 2.2 写入凭据文件（推荐）

在你运行 DSH 的用户目录下创建 `~/.dsh/qwen-credit.json`：

| 系统 | 路径 |
| --- | --- |
| Windows | `C:\Users\<你的用户名>\.dsh\qwen-credit.json` |
| macOS / Linux | `~/.dsh/qwen-credit.json` |
| 自定义 DSH_HOME | `$DSH_HOME/qwen-credit.json` |

文件内容：

```json
{
  "accessKeyId": "LTAI...",
  "accessKeySecret": "...",
  "securityToken": "",
  "endpoint": ""
}
```

- 只需要 `accessKeyId` 和 `accessKeySecret`；`securityToken`（STS 临时凭证）、`endpoint`（国际站）可留空。
- 国际站账号把 `endpoint` 设为 `business.ap-southeast-1.aliyuncs.com`。
- Windows 上建议把文件权限限制为当前用户；macOS / Linux 可用 `chmod 600 ~/.dsh/qwen-credit.json`。

### 2.3 或者使用环境变量

环境变量优先于文件，需要让 **DSH 宿主进程** 能看到它们：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `ALIBABA_CLOUD_ACCESS_KEY_ID` | 是 | AccessKey ID |
| `ALIBABA_CLOUD_ACCESS_KEY_SECRET` | 是 | AccessKey Secret |
| `ALIBABA_CLOUD_SECURITY_TOKEN` | 否 | STS 临时凭证 |
| `ALIBABA_CLOUD_BSS_ENDPOINT` | 否 | 默认 `business.aliyuncs.com`；国际站用 `business.ap-southeast-1.aliyuncs.com` |

桌面版从开始菜单启动时通常读不到你在终端里临时设置的环境变量，所以**推荐用上面的凭据文件**。

## 3. 重启并验证

1. **完全退出 DSH**（不是只关闭窗口；如果应用常驻托盘，请在托盘里退出），再重新打开。
2. 在浏览器 / 应用里刷新页面。
3. 选择通过 API 接入的模型：例如 provider 为 `ali-pay` 的 `deepseek-v4.1-flash-1214`。
4. 打开输入框的「模型」菜单。
5. 在「模型 / 推理等级 / 启用智能体团队协作」下方看到：

   ```
   余额                ¥294.35
   ```

   说明部署成功。

### 可选：只在 API 模型下显示余额

默认所有模型都会显示余额。要只在特定 provider / model 下显示，编辑当前 profile 的 `cordis.patch.yml`（桌面版默认 `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml`），加入：

```yaml
- id: qwen-credit
  name: dsh-qwen-credit
  config:
    match:
      providers:
        - ali-pay      # 你的 provider id
      models: []       # 空 = 该 provider 下所有模型
```

- **provider id 在哪找**：打开 profile 的 `cordis.patch.yml`，找到 `llm-pi-ai`（或其他模型配置）的 `providers:`，它下面的键名就是 provider id（例如 `ali-pay`）。
- 两个列表都为空 = 不限制；同时非空 = 必须同时匹配。
- 保存后重启 DSH。

### 可选：验证接口

在 DSH 页面打开开发者工具（F12）的 Console，执行：

```js
fetch('api/qwen-credit/balance').then(r => r.json()).then(console.log)
```

正常返回类似：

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

## 配置参考

profile 的 `cordis.patch.yml`：

```yaml
- id: qwen-credit
  name: dsh-qwen-credit
  config:
    refreshSeconds: 120        # 15–3600，默认 120
    endpoint: ""               # 空 = business.aliyuncs.com
    credentialsFile: ""        # 空 = $DSH_HOME/qwen-credit.json，支持 ~ 开头
    match:
      providers: []            # 空 = 不限制 provider
      models: []               # 空 = 不限制 model
```

## 常见问题排查

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| 菜单里没有余额行 | 插件没安装 / 没重启；当前模型不在 match 中；AccessKey 未配置；页面是旧代码 | 先刷新页面；确认已重启 DSH；用上面的 `fetch` 检查接口返回；确认当前选中的是 API 模型 |
| `NO_CREDENTIALS` | 凭据文件路径不对 / 文件名不对，或环境变量宿主进程看不到 | 文件默认 `$DSH_HOME/qwen-credit.json`，确认 JSON 可解析且两个字段非空；桌面版优先用文件 |
| `NotAuthorized` / `NoPermission` | RAM 用户没有只读账务权限 | 给 RAM 用户附加 `AliyunBSSReadOnlyAccess`，确认需要 `bss:DescribeCoupons` |
| `SignatureDoesNotMatch` | Secret 写错、复制带空格 / 换行，或系统时间偏差超过 15 分钟 | 重新复制 AccessKey Secret；校准系统时间 |
| `InvalidAccessKeyId.NotFound` | AccessKey 不存在或已禁用 | 在 RAM 控制台确认状态并重新创建 |
| `NotApplicable` | 当前身份不能调用 BSS 接口 | 换用主账号的最小权限 AccessKey 再试 |
| 国际站请求超时 | endpoint 不对 | 在凭据文件或配置里设置 `business.ap-southeast-1.aliyuncs.com` |
| 返回 `stale: true` | 刷新失败，保留了上一次成功余额 | 检查网络和权限；恢复后会自动更新 |
| 显示的余额比预期多 | 所有 `Available` 状态的代金券都会合计 | 这是设计行为；插件不区分券的用途 |

## 更新与卸载

**更新插件**：

```sh
dsh plugin --profile <profile> add github:ysh666-x/dsh-qwen-credit
```

或者在 DSH 插件页面重新安装；完成后重启 DSH。

**卸载插件**：

```sh
dsh plugin --profile <profile> remove dsh-qwen-credit
```

或者在插件页面卸载，然后重启 DSH。凭据文件 `~/.dsh/qwen-credit.json` 不会被自动删除，可以保留给下次使用，也可以手动删除。

## 安全提醒

- 只给 RAM 用户只读权限；不要使用管理员权限的 AccessKey。
- 不要把 AccessKey 写进仓库、截图或聊天记录。
- 插件只把余额数字返回给浏览器；AccessKey 仅在本机宿主进程中使用，余额接口只允许本机回环访问。
- 本插件只查询代金券，不查询现金余额或 Token Plan，也不会上传任何遥测数据。
