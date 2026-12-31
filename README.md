# FreePi 免费模型 · Operit2 插件

把 **FreePi（api.freepi.ai）** 的广告支持免费模型接进 Operit2 当 AI 提供商。

## 这个插件是什么

FreePi 是「看广告换免费模型」的服务：它的模型可以白用，但**服务端只在广告条真的显示在屏幕上时才回答**。
所以这个插件由两部分组成，缺一不可：

1. **AI 提供商** `freepi`：OpenAI 兼容 `/v1/chat/completions`（流式、工具调用、思考内容、usage 都接）。
2. **广告条**：挂在**聊天输入框上方**（`above_input` 插槽）的一条常驻 WebView，里面就是 FreePi 自己的广告条页面。
   它负责 GitHub 登录、拉广告、每 3 秒上报一次可见性（`/dsh/frame/beat`）。

> 广告条不能做成弹窗、也不能手动打开才显示——服务端约 15 秒收不到可见性上报，下一次请求就回 `403 ads_required`。

## 用法

1. 启用插件 → 在「AI 提供商」里添加 **FreePi（广告支持）**，模型选 `auto`（服务端当前默认）或列表里的其它模型。
2. 打开任意聊天：输入框上方会出现 FreePi 条。
3. 点条里的 **Sign in with GitHub** → 在系统浏览器里完成 GitHub 设备码授权 → 回到 Operit，条里出现广告/账号行就绪。
4. 正常对话。保持条在屏幕上（滚出屏、切到别的 App、被遮住，下一次请求会被拒）。

侧边栏还有「FreePi」状态页，可以看安装 ID、说明和一个开关。

## 「锁屏 / 被遮挡 / 切后台也继续上报心跳」开关（默认关闭）

侧边栏 FreePi 状态页里的 `Switch` + 一个「用 GitHub 登录」按钮。**默认关闭**，打开后的行为：

- 点「用 GitHub 登录」不会立刻发任何同意请求：界面先展开 FreePi 服务条款/隐私说明（含本开关会绕过广告可见性检查的后果），用户勾选「我已阅读并同意」后，「同意并开始登录」按钮才可用；
- 点它之后插件才做一遍 GitHub 设备码登录（`/auth/github/device` → 用户明确同意后 `POST /auth/consent {consent_version:"dsh-1"}` → 轮询 `/auth/token`），拿到 session 存进插件数据（与广告条里那份登录互相独立，账号相同即可）；
- 插件自己每 3 秒向 `/dsh/frame/beat` 上报一次 `visible:true` 的 good beat；
- 广告条 WebView 不再渲染 —— 它自己的 beat 报 `visible:false`，实测 1–3 秒就把租约打掉；而宿主不给 iframe 子资源调 `onInterceptRequest`，没法只拦它的上报，所以开关打开时干脆不画广告条。

**代价说清楚**：这等于向服务端谎报「广告条可见」，属于 FreePi 条款 §2/§7 禁止的绕过广告/用量控制行为，被发现可能降额或封号。开关默认关着，打开与否由你自己决定。会话过期（约 90 天）后心跳会收到 401，插件会清掉会话并在状态页提示，重新点「用 GitHub 登录」并再次勾选同意即可。

## 已知限制 / 注意

- **必须在屏**：Android 上由 WebView 的 `IntersectionObserver v2` 判断可见性（frame 页面自行上报）。切后台、锁屏、被别的窗口盖住都会让下一次请求被拒 —— 这是 FreePi 的产品机制，不是插件的缺陷。要绕过就用上面那个开关。
- **尺寸门槛**（实测）：心跳里的 `width ≥ 280` 且 `height ≥ 60`（CSS px，`scale`/DPR 无关），否则服务端回 `too_small`；被遮挡/切后台会回 `covered_or_faded` / `tab_hidden`。
- **租约 15 秒**：一次 good beat 之后约 15 秒内请求放行（实测 +14.9s 仍 200，随后 403 `ads_required` / `no_frame`）；frame 每 3 秒上报一次。
- **登录需要外部浏览器**：点 Sign in with GitHub 会跳系统浏览器完成设备码授权。
- **无广告库存时**（`/ads/next` 返回 204）服务端仍会放行，只要心跳是 `good`。
- **合规**：FreePi 条款明确禁止绕过广告/用量控制。开关关闭时本插件**不伪造**可见性，广告条真的显示在屏幕上才会上报；打开后由使用者自己承担风险（见上一节）。
  请求头固定为官方 `dsh` 客户端标识，属于第三方客户端适配，条款风险由使用者自行判断。
- **隐私**：FreePi 条款说明免费额度下会话内容会被保存用于训练与数据授权，请不要把敏感信息交给它。
- 插件按 MIT 许可发布；上游 FreePi 的界面与接口随时可能变化。

## 开发

```bash
npm run build      # tsc -p tsconfig.json
npm run pack       # 生成 release/com.operit.freepi-<version>.toolpkg
node test/provider-check.js   # 本地假网关自测（无外网）
node test/force-check.js      # 强制心跳开关自测（本地假网关，约 15 秒）
```

源码结构：

```
src/main.ts                    注册 provider / above_input 广告条 / 侧边栏状态页
src/provider/index.ts          sendMessage / listModels / testConnection / calculateInputTokens
src/provider/http.ts           宿主 OkHttp 流式调用
src/shared/freepi.ts           /client-version、claim、beat、错误文案
src/shared/store.ts            安装密钥与偏好（开关、会话）持久化（Tools.Storage.dataStore）
src/shared/force.ts            强制心跳开关：设备码登录、3 秒上报循环、状态
src/shared/auth.ts             GitHub 设备码登录（插件自己那一路）
src/shared/sha256.ts           纯 JS SHA-256（install_id = sha256(secret)[:32]）
src/ui/bar/index.ui.ts         广告条 WebView（包装页 + iframe + 会话桥接）与状态页/开关
```

## 协议要点（实测自 FreePi 服务端）

| 项 | 值 |
|---|---|
| 网关 | 默认 `https://api.freepi.ai`。**模型请求**的网关由提供商配置里的「接口地址 / API Endpoint」决定（插件会去掉末尾的 `/v1`）；**广告条和 GitHub 登录/同意始终访问 FreePi 的 `https://api.freepi.ai`**，不受接口地址影响 |
| 客户端头 | `x-freepi-client: dsh`、`x-freepi-client-version: 0.1.0-beta.3`（换别的会被判「不是官方客户端」） |
| 模型请求凭据 | 安装密钥 `fpi_<64 hex>`（Bearer），插件自动生成并保存，无需用户填写 |
| 广告条心跳 | `POST /dsh/frame/beat`，用**登录后的 session**（frame 页面自己存在 WebView localStorage） |
| 模型列表 | `GET /client-version`（`auto` + `models[]`，带 context_window / max_output_tokens） |
| 会话并发 | 同一会话同时只允许一个请求，`429 concurrent` 时按 250/500/1000ms 重试 |
| 模型目录 | `particle`（限时无限免费）、`deepseek-v4.1-flash`、`glm-5.3-flash` 等 |
