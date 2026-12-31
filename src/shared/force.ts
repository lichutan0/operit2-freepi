/**
 * 「锁屏 / 被遮挡 / 切后台也继续上报心跳」开关（默认关闭）。
 *
 * 关着的时候一切照旧：FreePi 官方 frame 自己按真实可见性上报 /dsh/frame/beat，
 * 被挡住、切后台或锁屏时它报 visible:false，服务端随即收回约 15 秒的放行租约。
 *
 * 打开后：
 * - 插件自己走一遍 GitHub 设备码登录拿到 session（状态页里点按钮，见 auth.ts），存进插件数据；
 * - 每 3 秒由插件自己上报 good beat（visible:true）；
 * - 广告条 WebView 不再渲染 —— 它的 beat 报 visible:false，实测 1–3 秒就会把租约打掉，
 *   而 Compose WebView 的 onInterceptRequest 拦不到 iframe 子资源，没法只拦它的上报。
 *
 * 状态挂在 globalThis 上：UI 每次渲染可能重新装载模块，挂全局才不会重复起定时器。
 *
 * 注意：这等于向服务端谎报「广告条可见」。FreePi 条款（§2、§7）禁止绕过广告与用量控制，
 * 被发现可能降额或封号，所以默认关闭、由使用者自己决定。
 */

import { DEFAULT_GATEWAY } from "./constants.js";
import { loadState, readPref, writePref } from "./store.js";
import { sendBeat } from "./freepi.js";
import { pollDeviceLogin, startDeviceLogin, submitConsent, type DeviceLogin } from "./auth.js";

export const FORCE_INTERVAL_MS = 3000;

export interface ForceStatus {
    enabled: boolean;
    running: boolean;
    hasSession: boolean;
    lastAt: number;
    lastGood: boolean;
    lastStatus: number;
    lastReason: string;
    lastError: string;
}

export interface LoginInfo {
    pending: boolean;
    busy: boolean;
    code: string;
    url: string;
    error: string;
}

interface ForceState {
    enabled: boolean;
    timer: any;
    inflight: boolean;
    session: string;
    lastAt: number;
    lastGood: boolean;
    lastStatus: number;
    lastReason: string;
    lastError: string;
    loaded: boolean;
    lastBeatState: string;
    login: DeviceLogin | null;
    loginTimer: any;
    loginBusy: boolean;
    loginError: string;
    listeners: Array<() => void>;
}

function state(): ForceState {
    const g = globalThis as any;
    if (!g.__freepiForce) {
        g.__freepiForce = {
            enabled: false,
            timer: null,
            inflight: false,
            session: "",
            lastAt: 0,
            lastGood: false,
            lastStatus: 0,
            lastReason: "",
            lastError: "",
            loaded: false,
            lastBeatState: "",
            login: null,
            loginTimer: null,
            loginBusy: false,
            loginError: "",
            listeners: [],
        } as ForceState;
    }
    return g.__freepiForce as ForceState;
}

export function subscribeForce(listener: () => void): () => void {
    const s = state();
    s.listeners.push(listener);
    return () => { s.listeners = s.listeners.filter((item) => item !== listener); };
}

function emit(): void {
    for (const listener of state().listeners.slice()) {
        try { listener(); }
        catch { /* ignore */ }
    }
}

/** 开关打开且有会话时，广告条不再渲染（避免它的 false beat 覆盖租约）。 */
export function forceActive(): boolean {
    const s = state();
    return s.enabled && s.session !== "";
}

export function forceStatus(): ForceStatus {
    const s = state();
    return {
        enabled: s.enabled,
        running: s.timer !== null,
        hasSession: s.session !== "",
        lastAt: s.lastAt,
        lastGood: s.lastGood,
        lastStatus: s.lastStatus,
        lastReason: s.lastReason,
        lastError: s.lastError,
    };
}

export function loginInfo(): LoginInfo {
    const s = state();
    return {
        pending: s.login !== null,
        busy: s.loginBusy,
        code: s.login?.userCode || "",
        url: s.login?.verificationUriComplete || s.login?.verificationUri || "",
        error: s.loginError,
    };
}

async function tick(): Promise<void> {
    const s = state();
    if (!s.enabled || s.inflight || !s.session) return;
    s.inflight = true;
    try {
        const stored = await loadState();
        const result = await sendBeat(DEFAULT_GATEWAY, s.session, stored.installId, true);
        s.lastAt = Date.now();
        s.lastGood = result.good;
        s.lastStatus = result.status;
        s.lastReason = result.reason;
        s.lastError = result.error || "";
        // 心跳本身不打日志（每 3 秒一条太吵），只在状态由好变坏或恢复时记一条
        const state = result.good ? "good" : `bad:${result.reason || result.status}${result.error ? ":" + result.error : ""}`;
        if (state !== s.lastBeatState) {
            s.lastBeatState = state;
            console.log?.("[freepi-force] beat state", JSON.stringify({ status: result.status, good: result.good, reason: result.reason, error: result.error || "" }));
        }
        if (result.status === 401) {
            // 会话过期：清掉，等用户在状态页重新登录
            s.session = "";
            s.lastError = "session_expired";
            stopLoop();
            void writePref("session", "");
        }
    }
    catch (error) {
        s.lastAt = Date.now();
        s.lastGood = false;
        s.lastError = error instanceof Error ? error.message : String(error);
        console.log?.("[freepi-force] beat error", s.lastError);
    }
    finally {
        s.inflight = false;
        emit();
    }
}

function startLoop(): void {
    const s = state();
    if (s.timer !== null) return;
    s.timer = setInterval(() => { void tick(); }, FORCE_INTERVAL_MS);
    void tick();
}

function stopLoop(): void {
    const s = state();
    if (s.timer === null) return;
    clearInterval(s.timer);
    s.timer = null;
    emit();
}

/** 读一次保存的开关与会话；UI 每次挂载都调用（幂等）。 */
export async function initForce(): Promise<void> {
    const s = state();
    if (s.loaded) {
        if (s.enabled && s.session && s.timer === null) startLoop();
        return;
    }
    s.enabled = (await readPref("forceBeat")) === true;
    s.session = String((await readPref("session")) || "");
    s.loaded = true;
    console.log?.("[freepi-force] init", JSON.stringify({ enabled: s.enabled, hasSession: s.session !== "" }));
    if (s.enabled && s.session) startLoop();
    emit();
}

export async function setForceEnabled(on: boolean): Promise<void> {
    const s = state();
    s.enabled = on === true;
    await writePref("forceBeat", s.enabled);
    console.log?.("[freepi-force] switch", JSON.stringify({ enabled: s.enabled, hasSession: s.session !== "" }));
    if (s.enabled && s.session) startLoop();
    else stopLoop();
    if (!s.enabled) {
        s.lastError = "";
        emit();
    }
}

async function setSession(token: string): Promise<void> {
    const s = state();
    const value = typeof token === "string" ? token.trim() : "";
    if (!value) return;
    s.session = value;
    s.lastError = "";
    await writePref("session", s.session);
    console.log?.("[freepi-force] session stored", JSON.stringify({ len: s.session.length, enabled: s.enabled, running: s.timer !== null }));
    if (s.enabled) startLoop();
    emit();
}

// ---- 插件自己的 GitHub 设备码登录（只给「强制心跳」用）---------------------------------------

function stopLoginTimer(): void {
    const s = state();
    if (s.loginTimer === null) return;
    clearTimeout(s.loginTimer);
    s.loginTimer = null;
}

export function cancelLogin(): void {
    const s = state();
    stopLoginTimer();
    s.login = null;
    s.loginBusy = false;
    s.loginError = "";
    emit();
}

function scheduleLoginPoll(): void {
    const s = state();
    stopLoginTimer();
    if (!s.login) return;
    const delay = Math.max(2000, s.login.intervalMs || 5000);
    s.loginTimer = setTimeout(() => { void pollLoginOnce(); }, delay);
}

async function pollLoginOnce(): Promise<void> {
    const s = state();
    s.loginTimer = null;
    const current = s.login;
    if (!current) return;
    try {
        const result = await pollDeviceLogin(current);
        if (result.status === "done" && result.token) {
            s.login = null;
            await setSession(result.token);
            emit();
            return;
        }
        if (result.status === "pending") {
            scheduleLoginPoll();
            return;
        }
        s.login = null;
        s.loginError = result.status === "expired" ? "设备码已过期，请重新获取" : result.message || "登录失败";
    }
    catch (error) {
        s.loginError = error instanceof Error ? error.message : String(error);
        s.login = null;
    }
    emit();
}

/**
 * 状态页里用户看过条款并勾选同意之后，点「同意并开始登录」：
 * 先拿设备码，再提交同意记录（`/auth/consent`），然后自动轮询直到用户在 GitHub 确认。
 * 注意：调用方必须已经取得用户对条款的明确同意（界面上的勾选框），这里不再自动替用户同意。
 */
export async function beginLogin(): Promise<void> {
    const s = state();
    cancelLogin();
    s.loginBusy = true;
    emit();
    try {
        const started = await startDeviceLogin(DEFAULT_GATEWAY);
        if (!started.ok || !started.login) {
            s.loginBusy = false;
            s.loginError = started.error || "获取设备码失败";
            emit();
            return;
        }
        const consent = await submitConsent(started.login, DEFAULT_GATEWAY);
        s.loginBusy = false;
        if (!consent.ok) {
            s.loginError = `提交条款同意失败：${consent.error || "未知错误"}`;
            emit();
            return;
        }
        s.login = started.login;
        console.log?.("[freepi-force] login started", JSON.stringify({ code: s.login.userCode.slice(0, 4), intervalMs: s.login.intervalMs }));
        emit();
        scheduleLoginPoll();
    }
    catch (error) {
        s.loginBusy = false;
        s.loginError = error instanceof Error ? error.message : String(error);
        emit();
    }
}

/** 测试用：清空内存状态。 */
export function resetForceForTests(): void {
    stopLoop();
    stopLoginTimer();
    const s = state();
    s.enabled = false;
    s.inflight = false;
    s.session = "";
    s.lastAt = 0;
    s.lastGood = false;
    s.lastStatus = 0;
    s.lastReason = "";
    s.lastError = "";
    s.loaded = false;
    s.lastBeatState = "";
    s.login = null;
    s.loginBusy = false;
    s.loginError = "";
    s.listeners = [];
}
