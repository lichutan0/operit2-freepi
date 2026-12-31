"use strict";
/**
 * FreePi 广告条：聊天输入框上方（above_input 插槽）的一个 WebView 小窗。
 *
 * FreePi 的服务端只在「该安装的广告条真的在屏」时才回答模型请求（每 ~15 秒有效），
 * 所以这条不能是弹窗或需要手动打开的页面，必须跟着输入框一直在。
 *
 * 结构（对照官方 dsh-free-pi-official 的 client.js）：
 * - 本插件自己的包装页跑在 http://127.0.0.1:8799/freepi/bar（由 WebView 的 html + baseUrl 合成）；
 *   它必须落在 frame 的 CSP frame-ancestors 白名单（127.0.0.1:*）里，并且是 iframe 的父页。
 * - 包装页里用 iframe 载 https://api.freepi.ai/dsh/frame?install_id=…&theme=…&v=…；
 *   这个页面由 FreePi 自己的脚本负责登录、拉广告、可见性上报（/dsh/frame/beat）。
 *
 * 高度由 frame 上报（官方 clamp：76..168），初始 96。
 * 宿主在高度变化时会重建 WebView 并重新加载这份 html，所以只在高度真的变化时才改；
 * 文档首次由 stateRef 缓存，避免 initialize 被反复执行。
 *
 * 「强制心跳」开关打开且有会话时，广告条不渲染：它的 beat 报 visible:false 会把租约打掉。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = BarScreen;
exports.StatusScreen = StatusScreen;
const constants_js_1 = require("../../shared/constants.js");
const store_js_1 = require("../../shared/store.js");
const force_js_1 = require("../../shared/force.js");
const MIN_HEIGHT = 76;
const MAX_HEIGHT = 168;
const INITIAL_HEIGHT = 96;
function buildWrapperHtml(gateway, installId, theme) {
    const src = `${gateway}/dsh/frame?install_id=${encodeURIComponent(installId)}&theme=${encodeURIComponent(theme)}&v=${encodeURIComponent(constants_js_1.CLIENT_VERSION)}`;
    return `<!doctype html>
<html lang="en" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html,body{margin:0;padding:0;background:transparent;overflow:hidden}
iframe{border:0;margin:0;padding:0;width:100%;height:${INITIAL_HEIGHT}px;display:block;background:transparent}
</style>
</head>
<body>
<iframe id="freepi-bar" src="${src}" allow="" referrerpolicy="no-referrer"></iframe>
<script>
(function(){
  var frame = document.getElementById("freepi-bar");
  window.addEventListener("message", function(event){
    if (!frame.contentWindow || event.source !== frame.contentWindow) return;
    var data = event.data || {};
    if (data.type !== "freepi:height") return;
    var h = Math.max(${MIN_HEIGHT}, Math.min(${MAX_HEIGHT}, Math.round(Number(data.height) || 0)));
    frame.style.height = h + "px";
    try { if (window.FreepiBar && window.FreepiBar.resize) window.FreepiBar.resize([h]); } catch (e) {}
  });
  window.setFreepiTheme = function(theme){
    var t = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", t);
    try { frame.contentWindow.postMessage({ type: "freepi:theme", theme: t }, ${JSON.stringify(gateway)}); } catch (e) {}
  };
})();
</script>
</body>
</html>`;
}
/** 聊天输入框上方那条（也是唯一需要常驻的界面）。 */
function BarScreen(ctx) {
    const UI = ctx.UI;
    const [height, setHeight] = ctx.useState("fp_bar_height", INITIAL_HEIGHT);
    const [ready, setReady] = ctx.useState("fp_bar_ready", false);
    const [payload, setPayload] = ctx.useState("fp_bar_payload", "");
    const [theme, setTheme] = ctx.useState("fp_bar_theme", "light");
    const [version, setVersion] = ctx.useState("fp_bar_force_ver", 0);
    const controller = ctx.useMemo("fp_bar_controller", () => {
        try {
            return ctx.createWebViewController ? ctx.createWebViewController("freepi_bar") : null;
        }
        catch {
            return null;
        }
    }, []);
    const stateRef = ctx.useRef("fp_bar_state", { theme: "light", html: "", gateway: constants_js_1.DEFAULT_GATEWAY, height: INITIAL_HEIGHT, version: 0, suppressedFlag: false });
    function currentTheme() {
        try {
            const snapshot = ctx.Theme?.getCurrent?.();
            return String(snapshot?.brightness || "").toLowerCase().includes("dark") ? "dark" : "light";
        }
        catch {
            return "light";
        }
    }
    async function initialize() {
        if (stateRef.current.html)
            return;
        try {
            const state = await (0, store_js_1.loadState)();
            const brightness = currentTheme();
            stateRef.current.theme = brightness;
            stateRef.current.gateway = constants_js_1.DEFAULT_GATEWAY;
            stateRef.current.html = buildWrapperHtml(constants_js_1.DEFAULT_GATEWAY, state.installId, brightness);
            if (controller) {
                await controller.addJavascriptInterface("FreepiBar", {
                    resize: (args) => {
                        const value = Array.isArray(args) ? args[0] : undefined;
                        if (typeof value === "number" && Number.isFinite(value)) {
                            const next = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.ceil(value)));
                            if (next !== stateRef.current.height) {
                                stateRef.current.height = next;
                                setHeight(next);
                            }
                        }
                        return true;
                    },
                });
            }
            setTheme(brightness);
            setPayload(JSON.stringify({ ready: true }));
            setReady(true);
        }
        catch (error) {
            ctx.reportError?.(error);
        }
    }
    ctx.useEffect("fp_bar_force_sync", () => {
        const sync = () => {
            // forceActive() 变了就换个 key，让宿主重建/拆掉 WebView（订阅回调不在渲染期）
            if ((0, force_js_1.forceActive)() !== stateRef.current.suppressedFlag) {
                stateRef.current.suppressedFlag = (0, force_js_1.forceActive)();
                stateRef.current.version += 1;
                setVersion(stateRef.current.version);
            }
        };
        stateRef.current.suppressedFlag = (0, force_js_1.forceActive)();
        void (0, force_js_1.initForce)().then(sync).catch(() => undefined);
        return (0, force_js_1.subscribeForce)(sync);
    }, []);
    ctx.useEffect("fp_bar_theme_sync", () => {
        if (!ready || !controller)
            return () => { };
        const next = currentTheme();
        if (next !== stateRef.current.theme) {
            stateRef.current.theme = next;
            setTheme(next);
            void controller.evaluateJavascript(`window.setFreepiTheme && window.setFreepiTheme(${JSON.stringify(next)})`).catch(() => undefined);
        }
        return () => { };
    }, [theme, ready]);
    if (!UI.WebView)
        return UI.Box({ height: 0, onLoad: initialize });
    const suppressed = (0, force_js_1.forceActive)();
    if (suppressed)
        return UI.Box({ height: 0 });
    const html = stateRef.current.html;
    const gatewayOrigin = stateRef.current.gateway;
    return UI.Box({ fillMaxWidth: true, height: ready && html ? height : 0, onLoad: initialize }, ready && html
        ? UI.WebView({
            key: "freepi_bar_webview",
            controller: controller ?? undefined,
            html: html,
            baseUrl: constants_js_1.WRAPPER_URL,
            mimeType: "text/html",
            encoding: "utf-8",
            fillMaxWidth: true,
            height: height,
            javaScriptEnabled: true,
            domStorageEnabled: true,
            acceptThirdPartyCookies: true,
            javaScriptCanOpenWindowsAutomatically: true,
            supportMultipleWindows: false,
            supportZoom: false,
            allowFileAccess: false,
            allowContentAccess: false,
            onConsoleMessage: (event) => {
                const message = String(event?.message || "");
                if (message.startsWith("[wrapper]") || String(event?.level || "") === "error") {
                    console.log?.("[freepi-bar]", String(event?.level || "log"), message.slice(0, 300));
                }
            },
            onReceivedError: (event) => {
                const url = String(event?.url || "");
                if (url.endsWith("/favicon.ico"))
                    return;
                console.log?.("[freepi-bar] load error", String(event?.description || ""), url);
            },
            onInterceptRequest: (request) => {
                const url = String(request?.url ?? "");
                if (url === gatewayOrigin || url.startsWith(`${gatewayOrigin}/`) || url === constants_js_1.WRAPPER_URL || url === `${constants_js_1.WRAPPER_URL}/` || /^(data:|blob:|about:)/.test(url)) {
                    return { action: "allow" };
                }
                return { action: "block" };
            },
            onShouldOverrideUrlLoading: (request) => {
                const url = String(request?.url ?? "");
                if (url === constants_js_1.WRAPPER_URL || url === `${constants_js_1.WRAPPER_URL}/` || url.startsWith(`${gatewayOrigin}/`)) {
                    return { action: "allow" };
                }
                // 登录（GitHub）与广告落地页都交给系统浏览器
                if (/^https?:\/\//i.test(url))
                    return { action: "external", url };
                return { action: "cancel" };
            },
        })
        : UI.Box({ height: 0 }));
}
function describeForce() {
    const status = (0, force_js_1.forceStatus)();
    const login = (0, force_js_1.loginInfo)();
    if (login.busy)
        return "正在获取 GitHub 设备码…";
    if (login.pending)
        return `请在浏览器打开 ${login.url} 并输入代码 ${login.code}（确认后这里会自动变成已登录）。`;
    if (login.error)
        return `登录失败：${login.error}`;
    if (!status.enabled) {
        return status.hasSession
            ? "当前关闭：只有广告条真的在屏才上报心跳（官方行为）。已保存一份登录会话，可直接打开开关。"
            : "当前关闭：只有广告条真的在屏才上报心跳（官方行为）。";
    }
    if (!status.hasSession)
        return "已打开，但还没有会话：请点下面的「用 GitHub 登录」，阅读条款并勾选同意后再开始登录。";
    if (status.lastAt <= 0)
        return "已打开，等待第一次上报…";
    const time = new Date(status.lastAt).toLocaleTimeString();
    if (status.lastError)
        return `已打开；最近一次上报失败（${status.lastError}）于 ${time}`;
    return `已打开；最近一次上报 status=${status.lastStatus} good=${status.lastGood}${status.lastReason ? ` reason=${status.lastReason}` : ""} 于 ${time}`;
}
/** 侧边栏状态页：开关 + 登录 + 说明文字；开关打开且有会话时不画广告条。 */
function StatusScreen(ctx) {
    const UI = ctx.UI;
    const [info, setInfo] = ctx.useState("fp_status_info", "");
    const [forceOn, setForceOn] = ctx.useState("fp_status_force", false);
    const [forceText, setForceText] = ctx.useState("fp_status_force_text", describeForce());
    const [loginPending, setLoginPending] = ctx.useState("fp_status_login_pending", (0, force_js_1.loginInfo)().pending);
    const [loginBusy, setLoginBusy] = ctx.useState("fp_status_login_busy", (0, force_js_1.loginInfo)().busy);
    const [consentOpen, setConsentOpen] = ctx.useState("fp_status_consent_open", false);
    const [consentChecked, setConsentChecked] = ctx.useState("fp_status_consent_checked", false);
    const textRef = ctx.useRef("fp_status_text_ref", { text: "", login: false, busy: false });
    ctx.useEffect("fp_status_load", () => {
        void (async () => {
            try {
                const state = await (0, store_js_1.loadState)();
                setInfo(state.installId);
            }
            catch (error) {
                setInfo(`读取安装密钥失败：${String(error)}`);
            }
        })();
        const refresh = () => {
            const next = describeForce();
            if (next !== textRef.current.text) {
                textRef.current.text = next;
                setForceText(next);
            }
            const on = (0, force_js_1.forceStatus)().enabled;
            if (on !== forceOn)
                setForceOn(on);
            const pending = (0, force_js_1.loginInfo)().pending;
            if (pending !== textRef.current.login) {
                textRef.current.login = pending;
                setLoginPending(pending);
            }
            const busy = (0, force_js_1.loginInfo)().busy;
            if (busy !== textRef.current.busy) {
                textRef.current.busy = busy;
                setLoginBusy(busy);
            }
        };
        refresh();
        void (0, force_js_1.initForce)().then(refresh).catch(() => undefined);
        const tick = setInterval(refresh, 1500);
        const unsubscribe = (0, force_js_1.subscribeForce)(refresh);
        return () => {
            clearInterval(tick);
            unsubscribe();
        };
    }, []);
    const notes = [
        "FreePi（api.freepi.ai）是广告支持的免费模型服务：模型回答前，服务端会确认这条广告条真的显示在屏幕上（每 3 秒上报一次，约 15 秒不报就拒绝回答）。",
        "广告条跟着聊天输入框常驻；这里只是同一组件的备份入口，方便不打开聊天时先登录。",
        "登录：点广告条里的 Sign in with GitHub，会在系统浏览器里完成授权，回来后自动生效。",
        "模型请求用的安装密钥由本插件自动生成并保存在本地，不需要你填写。",
        "隐私提示：FreePi 条款说明免费额度下你的会话内容会被保存并用于训练/数据授权，请不要把敏感信息交给它。",
    ];
    const children = [];
    children.push(UI.Text({ text: `安装 ID：${info ? String(info) : "…"}`, style: "bodySmall" }));
    for (const note of notes) {
        children.push(UI.Text({ text: note, style: "bodySmall" }));
    }
    children.push(UI.Text({ text: "锁屏 / 被遮挡 / 切到后台时仍上报正常心跳", style: "titleSmall" }));
    children.push(UI.Switch({
        checked: forceOn,
        onCheckedChange: (next) => {
            setForceOn(next === true);
            void (0, force_js_1.setForceEnabled)(next === true);
        },
    }));
    children.push(UI.Text({ text: forceText, style: "bodySmall" }));
    children.push(UI.Row({ horizontalArrangement: "start", verticalAlignment: "center", spacing: 8 }, [
        UI.Button({ compact: true, onClick: () => { setConsentOpen(true); setConsentChecked(false); } }, [UI.Text({ text: "用 GitHub 登录", style: "labelLarge" })]),
        loginPending
            ? UI.TextButton({ onClick: () => (0, force_js_1.cancelLogin)() }, [UI.Text({ text: "取消", style: "labelLarge" })])
            : UI.Box({ height: 0 }),
    ]));
    if (consentOpen) {
        children.push(UI.Text({
            text: "开始登录前请先阅读并确认：本插件的「强制心跳」会把广告条的可见性上报改成由插件自己发送，这等于向 FreePi 谎报广告条可见。FreePi 服务条款（ https://freepi.ai/terms ）禁止绕过广告与用量控制（§2、§7），可能被降额或封号；免费额度下你的会话内容会被 FreePi 保存并用于训练/数据授权（隐私 / 数据授权条款同在该页面）。点下面的「同意并开始登录」后，插件会以你的名义向 FreePi 提交一条同意记录（POST /auth/consent，consent_version=dsh-1），并显示一个 GitHub 设备码让你在浏览器里完成授权。",
            style: "bodySmall",
        }));
        children.push(UI.Row({ horizontalArrangement: "start", verticalAlignment: "center", spacing: 8 }, [
            UI.Checkbox({
                checked: consentChecked,
                onCheckedChange: (next) => { setConsentChecked(next === true); },
            }),
            UI.Text({ text: "我已阅读并同意上述 FreePi 服务条款与隐私说明", style: "bodySmall" }),
        ]));
        children.push(UI.Row({ horizontalArrangement: "start", verticalAlignment: "center", spacing: 8 }, [
            UI.Button({
                compact: true,
                enabled: consentChecked && !loginBusy,
                onClick: () => { void (0, force_js_1.beginLogin)(); },
            }, [UI.Text({ text: loginBusy ? "正在提交…" : "同意并开始登录", style: "labelLarge" })]),
            UI.TextButton({ onClick: () => { setConsentOpen(false); setConsentChecked(false); } }, [UI.Text({ text: "先不登录", style: "labelLarge" })]),
        ]));
    }
    children.push(UI.Text({
        text: "开关默认关闭。打开后由插件自己每 3 秒上报一次「广告条可见」的心跳（会话来自上面这个 GitHub 登录），此时广告条不再显示，这样它的可见性上报不会把租约打掉。注意这等于对服务端谎报广告条可见，违反 FreePi 条款 §2/§7，被发现可能降额或封号，请自己权衡。",
        style: "bodySmall",
    }));
    if (!(0, force_js_1.forceActive)()) {
        children.push(UI.Box({ fillMaxWidth: true, height: MAX_HEIGHT }, BarScreen(ctx)));
    }
    return UI.Column({ fillMaxSize: true, spacing: 10, padding: { horizontal: 16, vertical: 16 } }, children);
}
