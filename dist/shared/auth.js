"use strict";
/**
 * FreePi 的 GitHub 设备码登录（插件自己走一遍，拿一份 session 供「强制心跳」用）。
 *
 * 流程（与官方 frame 页面一致，已用 freepi_probe.py 验证过）：
 *   POST /auth/github/device {poll_secret:true} -> session_id / user_code / poll_secret
 *   POST /auth/consent {session_id, consent_version:"dsh-1"}   ← 只在用户看过条款并明确同意后才发（见 force.beginLogin）
 *   轮询 POST /auth/token {session_id, poll_secret} -> 用户确认后返回 {token}
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitConsent = submitConsent;
exports.startDeviceLogin = startDeviceLogin;
exports.pollDeviceLogin = pollDeviceLogin;
const constants_js_1 = require("./constants.js");
const freepi_js_1 = require("./freepi.js");
/** 提交 FreePi 的同意记录（`/auth/consent`）。只能在用户看过条款并明确同意之后调用。 */
async function submitConsent(login, gateway = constants_js_1.DEFAULT_GATEWAY) {
    const result = await (0, freepi_js_1.callFreePi)({ gateway, path: "/auth/consent", method: "POST", body: { session_id: login.sessionId, consent_version: "dsh-1" } });
    if (result.status >= 200 && result.status < 300)
        return { ok: true };
    return { ok: false, error: result.error || (0, freepi_js_1.textOf)((0, freepi_js_1.asObject)((0, freepi_js_1.asObject)(result.json).error).message) || `HTTP ${result.status}` };
}
async function startDeviceLogin(gateway = constants_js_1.DEFAULT_GATEWAY) {
    const start = await (0, freepi_js_1.callFreePi)({ gateway, path: "/auth/github/device", method: "POST", body: { poll_secret: true } });
    const json = (0, freepi_js_1.asObject)(start.json);
    const sessionId = (0, freepi_js_1.textOf)(json.session_id);
    if (start.status < 200 || start.status >= 300 || !sessionId) {
        return { ok: false, error: start.error || (0, freepi_js_1.textOf)((0, freepi_js_1.asObject)(json.error).message) || `HTTP ${start.status}` };
    }
    return {
        ok: true,
        login: {
            sessionId,
            userCode: (0, freepi_js_1.textOf)(json.user_code),
            verificationUri: (0, freepi_js_1.textOf)(json.verification_uri) || "https://github.com/login/device",
            verificationUriComplete: (0, freepi_js_1.textOf)(json.verification_uri_complete),
            intervalMs: Math.max(2000, (Number(json.interval) || 5) * 1000),
            expiresAt: Date.now() + (Number(json.expires_in) || 900) * 1000,
            pollSecret: (0, freepi_js_1.textOf)(json.poll_secret),
        },
    };
}
async function pollDeviceLogin(login, gateway = constants_js_1.DEFAULT_GATEWAY) {
    const result = await (0, freepi_js_1.callFreePi)({
        gateway,
        path: "/auth/token",
        method: "POST",
        body: { session_id: login.sessionId, poll_secret: login.pollSecret },
        timeoutMs: 15000,
    });
    const json = (0, freepi_js_1.asObject)(result.json);
    const code = (0, freepi_js_1.textOf)(json.code) || (0, freepi_js_1.textOf)((0, freepi_js_1.asObject)(json.error).code);
    const token = (0, freepi_js_1.textOf)(json.token) || (0, freepi_js_1.textOf)(json.access_token) || (0, freepi_js_1.textOf)(json.session);
    if (token)
        return { status: "done", token };
    if (code === "authorization_pending" || code === "slow_down" || code === "rate_limited" || (0, freepi_js_1.textOf)(json.status) === "pending") {
        return { status: "pending" };
    }
    if (code === "expired_token" || code === "expired" || Date.now() > login.expiresAt)
        return { status: "expired" };
    if (code === "access_denied")
        return { status: "error", message: "已取消授权" };
    return { status: "error", message: (0, freepi_js_1.textOf)(json.message) || (0, freepi_js_1.textOf)((0, freepi_js_1.asObject)(json.error).message) || result.error || `HTTP ${result.status}` };
}
