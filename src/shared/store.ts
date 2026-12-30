/**
 * 安装密钥的持久化：`fpi_…`（与官方 DeepSeek Harness 插件相同格式）。
 *
 * 存在插件空间数据目录的 preferences 文件里；首次读取时不存在就生成。
 * 模型请求用这把密钥（Bearer），广告条用另一条 session（frame 自己存在 WebView localStorage 里）。
 */

import { sha256Hex } from "./sha256.js";

const KEY_PATTERN = /^fpi_[A-Za-z0-9_-]{32,96}$/;
const FILE_NAME = "freepi.preferences.json";

export interface FreePiState {
    secret: string;
    installId: string;
}

let cached: FreePiState | null = null;
let storePromise: Promise<any> | null = null;
const memory: Record<string, unknown> = {};

function dataStore(): any {
    const tools: any = (globalThis as any).Tools;
    return tools?.Storage?.dataStore;
}

function spaceDir(): string {
    try {
        const tp: any = (globalThis as any).ToolPkg;
        if (tp && typeof tp.getSpaceDataDir === "function") return String(tp.getSpaceDataDir());
    }
    catch { /* ignore */ }
    return "";
}

function openStore(): Promise<any> | null {
    const ds = dataStore();
    const dir = spaceDir();
    if (!ds || typeof ds.open !== "function" || !dir) return null;
    if (!storePromise) storePromise = ds.open({ path: `${dir}/${FILE_NAME}` });
    return storePromise;
}

export function installIdOf(secret: string): string {
    return sha256Hex(secret).slice(0, 32);
}

function newSecret(): string {
    let hex = "";
    try {
        const cj: any = (globalThis as any).CryptoJS;
        if (cj?.binary?.randomHex) hex = String(cj.binary.randomHex(32));
    }
    catch { /* ignore */ }
    if (!/^[0-9a-f]{64}$/i.test(hex)) {
        hex = "";
        for (let i = 0; i < 64; i++) hex += "0123456789abcdef"[Math.floor(Math.random() * 16)];
    }
    return `fpi_${hex}`;
}

async function readSecret(): Promise<string> {
    const store = openStore();
    if (store) {
        try {
            const prefs = await (await store).data();
            const value = prefs.get("secret");
            if (typeof value === "string" && KEY_PATTERN.test(value)) return value;
        }
        catch { /* 文件损坏或宿主不支持：退回内存 */ }
    }
    const fromMemory = memory.secret;
    return typeof fromMemory === "string" && KEY_PATTERN.test(fromMemory) ? fromMemory : "";
}

async function writeSecret(secret: string): Promise<void> {
    memory.secret = secret;
    const store = openStore();
    if (!store) return;
    try {
        await (await store).edit((prefs: any) => { prefs.set("secret", secret); });
    }
    catch { /* 写不进去也能用内存里的这把 */ }
}

/** 读取（必要时生成并保存）安装密钥。 */
export async function loadState(): Promise<FreePiState> {
    if (cached) return cached;
    let secret = await readSecret();
    if (!secret) {
        secret = newSecret();
        await writeSecret(secret);
    }
    cached = { secret, installId: installIdOf(secret) };
    return cached;
}

/** 测试用：清空内存缓存。 */
export function resetStateForTests(): void {
    cached = null;
    storePromise = null;
    for (const key of Object.keys(memory)) delete memory[key];
}

/** 读取额外的插件偏好（开关、会话等）；读不到就退回内存里的值。 */
export async function readPref(key: string): Promise<unknown> {
    const store = openStore();
    if (store) {
        try {
            const prefs = await (await store).data();
            const value = prefs.get(key);
            if (value !== undefined && value !== null) return value;
        }
        catch { /* 文件损坏或宿主不支持：退回内存 */ }
    }
    return memory[key];
}

/** 写入额外的插件偏好（同时记一份在内存里）。 */
export async function writePref(key: string, value: unknown): Promise<void> {
    memory[key] = value;
    const store = openStore();
    if (!store) return;
    try {
        await (await store).edit((prefs: any) => { prefs.set(key, value); });
    }
    catch { /* 写不进去也能用内存里的值 */ }
}
