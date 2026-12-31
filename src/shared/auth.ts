/**
 * FreePi 的 GitHub 设备码登录（插件自己走一遍，拿一份 session 供「强制心跳」用）。
 *
 * 流程（与官方 frame 页面一致，已用 freepi_probe.py 验证过）：
 *   POST /auth/github/device {poll_secret:true} -> session_id / user_code / poll_secret
 *   POST /auth/consent {session_id, consent_version:"dsh-1"}   ← 只在用户看过条款并明确同意后才发（见 force.beginLogin）
 *   轮询 POST /auth/token {session_id, poll_secret} -> 用户确认后返回 {token}
 */

import { DEFAULT_GATEWAY } from "./constants.js";
import { asObject, callFreePi, textOf } from "./freepi.js";

export interface DeviceLogin {
    sessionId: string;
    userCode: string;
    verificationUri: string;
    verificationUriComplete: string;
    intervalMs: number;
    expiresAt: number;
    pollSecret: string;
}

export interface DeviceLoginStart {
    ok: boolean;
    login?: DeviceLogin;
    error?: string;
}

export interface DeviceLoginPoll {
    status: "pending" | "done" | "expired" | "error";
    token?: string;
    message?: string;
}

/** 提交 FreePi 的同意记录（`/auth/consent`）。只能在用户看过条款并明确同意之后调用。 */
export async function submitConsent(login: DeviceLogin, gateway: string = DEFAULT_GATEWAY): Promise<{ ok: boolean; error?: string }> {
    const result = await callFreePi({ gateway, path: "/auth/consent", method: "POST", body: { session_id: login.sessionId, consent_version: "dsh-1" } });
    if (result.status >= 200 && result.status < 300) return { ok: true };
    return { ok: false, error: result.error || textOf(asObject(asObject(result.json).error).message) || `HTTP ${result.status}` };
}

export async function startDeviceLogin(gateway: string = DEFAULT_GATEWAY): Promise<DeviceLoginStart> {
    const start = await callFreePi({ gateway, path: "/auth/github/device", method: "POST", body: { poll_secret: true } });
    const json = asObject(start.json);
    const sessionId = textOf(json.session_id);
    if (start.status < 200 || start.status >= 300 || !sessionId) {
        return { ok: false, error: start.error || textOf(asObject(json.error).message) || `HTTP ${start.status}` };
    }
    return {
        ok: true,
        login: {
            sessionId,
            userCode: textOf(json.user_code),
            verificationUri: textOf(json.verification_uri) || "https://github.com/login/device",
            verificationUriComplete: textOf(json.verification_uri_complete),
            intervalMs: Math.max(2000, (Number(json.interval) || 5) * 1000),
            expiresAt: Date.now() + (Number(json.expires_in) || 900) * 1000,
            pollSecret: textOf(json.poll_secret),
        },
    };
}

export async function pollDeviceLogin(login: DeviceLogin, gateway: string = DEFAULT_GATEWAY): Promise<DeviceLoginPoll> {
    const result = await callFreePi({
        gateway,
        path: "/auth/token",
        method: "POST",
        body: { session_id: login.sessionId, poll_secret: login.pollSecret },
        timeoutMs: 15000,
    });
    const json = asObject(result.json);
    const code = textOf(json.code) || textOf(asObject(json.error).code);
    const token = textOf(json.token) || textOf(json.access_token) || textOf(json.session);
    if (token) return { status: "done", token };
    if (code === "authorization_pending" || code === "slow_down" || code === "rate_limited" || textOf(json.status) === "pending") {
        return { status: "pending" };
    }
    if (code === "expired_token" || code === "expired" || Date.now() > login.expiresAt) return { status: "expired" };
    if (code === "access_denied") return { status: "error", message: "已取消授权" };
    return { status: "error", message: textOf(json.message) || textOf(asObject(json.error).message) || result.error || `HTTP ${result.status}` };
}
