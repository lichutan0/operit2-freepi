/**
 * FreePi 网关客户端（api.freepi.ai）。
 *
 * 两套凭据，别混：
 * - 安装密钥 `fpi_…`（Bearer）：/v1/chat/completions、/client-version；
 * - session（广告条 frame 登录后存在 WebView localStorage）：/dsh/frame/claim、/dsh/frame/beat。
 * 聊天请求只有在该安装最近的 beat 是 good（广告条真的在屏）时才被放行，约 15 秒失效。
 */

import { CLIENT, CLIENT_VERSION, DEFAULT_GATEWAY, FRAME_PATH } from "./constants.js";
import { httpRequest } from "./http.js";

export type JsonObject = Record<string, unknown>;

/** 一次 HTTP 调用；保留状态 / 正文 / 错误码，供上层翻译成对用户的提示。 */
export interface CallResult {
    status: number;
    text: string;
    json: any;
    network?: boolean;
    error?: string;
}

export function asObject(value: unknown): JsonObject {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

export function textOf(value: unknown): string {
    return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
}

export function gatewayOf(config: any): string {
    const custom = asObject(config?.customHeaders);
    const raw = textOf(custom["x-freepi-gateway"]).trim() || DEFAULT_GATEWAY;
    return raw.replace(/\/+$/, "");
}

export function clientHeaders(configuredVersion?: string): Record<string, string> {
    return {
        "x-freepi-client": CLIENT,
        "x-freepi-client-version": textOf(configuredVersion).trim() || CLIENT_VERSION,
    };
}

export async function callFreePi(options: {
    gateway: string;
    path: string;
    method?: string;
    token?: string;
    body?: unknown;
    timeoutMs?: number;
    extraHeaders?: Record<string, string>;
}): Promise<CallResult> {
    const headers: Record<string, string> = { ...clientHeaders() };
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.extraHeaders) Object.assign(headers, options.extraHeaders);
    const result = await httpRequest({
        url: options.gateway + options.path,
        method: options.method || "GET",
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        timeoutMs: options.timeoutMs || 30000,
    });
    if (result.status === 0) {
        return { status: 0, text: result.text, json: null, network: true, error: result.error };
    }
    let json: any = result.json;
    if (json === null) {
        try { json = result.text ? JSON.parse(result.text) : null; } catch { json = null; }
    }
    return { status: result.status, text: result.text, json };
}

// ---- /client-version ------------------------------------------------------------------------

export interface FreePiModel {
    id: string;
    name: string;
    contextWindow?: number;
    maxOutputTokens?: number;
    vision?: boolean;
    unavailable?: boolean;
}

export interface ClientVersion {
    defaultModel: string;
    models: FreePiModel[];
    latestPlugin?: string;
    minPlugin?: string;
}

const FALLBACK_AUTO: FreePiModel = { id: "auto", name: "FreePi Auto", contextWindow: 200000, maxOutputTokens: 32768 };

/** 模型目录 + 默认模型。列表拿不到时退化成只有 auto 一项（与官方插件一致）。 */
export async function fetchClientVersion(gateway: string): Promise<{ ok: boolean; version?: ClientVersion; error?: string }> {
    const result = await callFreePi({ gateway, path: "/client-version", timeoutMs: 15000 });
    if (result.status < 200 || result.status >= 300 || !result.json) {
        return { ok: false, error: result.error || `HTTP ${result.status}` };
    }
    const json = asObject(result.json);
    const list = (Array.isArray(json.models) ? json.models : []).map((raw) => {
        const item = asObject(raw);
        const id = textOf(item.id);
        const model: FreePiModel = {
            id,
            name: textOf(item.display_name) || textOf(item.name) || id,
            unavailable: item.unavailable === true,
        };
        const context = Number(item.context_window);
        if (Number.isFinite(context) && context > 0) model.contextWindow = context;
        const output = Number(item.max_output_tokens);
        if (Number.isFinite(output) && output > 0) model.maxOutputTokens = output;
        if (item.vision === true) model.vision = true;
        return model;
    }).filter((model) => model.id !== "");
    const named = [json.default_model, json.model].map((v) => textOf(v)).find((v) => v !== "");
    const plugin = asObject(json.plugin);
    return {
        ok: true,
        version: {
            defaultModel: named || "",
            models: list,
            latestPlugin: textOf(plugin.latest) || textOf(json.latest_dsh_plugin_version) || undefined,
            minPlugin: textOf(plugin.min) || textOf(json.min_dsh_plugin_version) || undefined,
        },
    };
}

// ---- 广告条心跳（session 凭据）---------------------------------------------------------------

export interface BeatResult {
    good: boolean;
    reason: string;
    present: boolean;
    needsAttention: boolean;
    beatIntervalMs: number;
    dwellMs: number;
    adRefreshMs: number;
    status: number;
    error?: string;
}

export async function claimInstall(gateway: string, session: string, installId: string): Promise<CallResult> {
    return callFreePi({ gateway, path: "/dsh/frame/claim", method: "POST", token: session, body: { install_id: installId } });
}

export async function sendBeat(gateway: string, session: string, installId: string, visible: boolean): Promise<BeatResult> {
    const body = {
        install_id: installId,
        doc_visible: visible,
        v2: true,
        visible,
        ratio: visible ? 1 : 0,
        width: 360,
        height: 96,
        scale: 3,
        input: false,
        webdriver: false,
    };
    const result = await callFreePi({ gateway, path: "/dsh/frame/beat", method: "POST", token: session, body, timeoutMs: 15000 });
    const json = asObject(result.json);
    return {
        good: json.good === true,
        reason: textOf(json.reason),
        present: json.present === true,
        needsAttention: json.needs_attention === true,
        beatIntervalMs: Number(json.beat_interval_ms) || 3000,
        dwellMs: Number(json.dwell_ms) || 1000,
        adRefreshMs: Number(json.ad_refresh_ms) || 120000,
        status: result.status,
        error: result.error,
    };
}

/** 广告条 iframe 的完整地址（与官方插件 client.js 拼法一致）。 */
export function frameUrl(gateway: string, installId: string, theme: "light" | "dark"): string {
    const version = encodeURIComponent(CLIENT_VERSION);
    return `${gateway}${FRAME_PATH}?install_id=${encodeURIComponent(installId)}&theme=${theme}&v=${version}`;
}

/** 把 HTTP 状态翻成对用户有用的提示（对照官方 index.js 的错误分支）。 */
export function describeError(status: number, json: any, fallback: string): string {
    const err = asObject(asObject(json).error);
    const code = textOf(err.code ?? asObject(json).code);
    const message = textOf(err.message ?? asObject(json).message) || fallback;
    if (status === 401) return "FreePi 未登录或登录已过期：请在聊天输入框上方的 FreePi 广告条里重新登录（Sign in with GitHub）。";
    if (code === "ads_required") return `FreePi 需要广告条可见才能回答：${message || "请让广告条留在屏幕上后重试。"}`;
    if (code === "context_ceiling") return `上下文超限：${message}`;
    if (code === "upgrade_required") return `FreePi 拒绝了请求（客户端版本不符）：${message}`;
    if (status === 429 && code === "concurrent") return "FreePi 同一会话同时只能有一个请求，请稍后重试。";
    if (status === 429) return `FreePi 限流：${message}`;
    if (code === "global_cap") return `FreePi 全局额度已满：${message}`;
    if (status >= 500) return `FreePi 服务端出错（HTTP ${status}）：${message}`;
    return `FreePi 拒绝请求（HTTP ${status}）：${message}`;
}
