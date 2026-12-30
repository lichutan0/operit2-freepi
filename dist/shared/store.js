"use strict";
/**
 * 安装密钥的持久化：`fpi_…`（与官方 DeepSeek Harness 插件相同格式）。
 *
 * 存在插件空间数据目录的 preferences 文件里；首次读取时不存在就生成。
 * 模型请求用这把密钥（Bearer），广告条用另一条 session（frame 自己存在 WebView localStorage 里）。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.installIdOf = installIdOf;
exports.loadState = loadState;
exports.resetStateForTests = resetStateForTests;
exports.readPref = readPref;
exports.writePref = writePref;
const sha256_js_1 = require("./sha256.js");
const KEY_PATTERN = /^fpi_[A-Za-z0-9_-]{32,96}$/;
const FILE_NAME = "freepi.preferences.json";
let cached = null;
let storePromise = null;
const memory = {};
function dataStore() {
    const tools = globalThis.Tools;
    return tools?.Storage?.dataStore;
}
function spaceDir() {
    try {
        const tp = globalThis.ToolPkg;
        if (tp && typeof tp.getSpaceDataDir === "function")
            return String(tp.getSpaceDataDir());
    }
    catch { /* ignore */ }
    return "";
}
function openStore() {
    const ds = dataStore();
    const dir = spaceDir();
    if (!ds || typeof ds.open !== "function" || !dir)
        return null;
    if (!storePromise)
        storePromise = ds.open({ path: `${dir}/${FILE_NAME}` });
    return storePromise;
}
function installIdOf(secret) {
    return (0, sha256_js_1.sha256Hex)(secret).slice(0, 32);
}
function newSecret() {
    let hex = "";
    try {
        const cj = globalThis.CryptoJS;
        if (cj?.binary?.randomHex)
            hex = String(cj.binary.randomHex(32));
    }
    catch { /* ignore */ }
    if (!/^[0-9a-f]{64}$/i.test(hex)) {
        hex = "";
        for (let i = 0; i < 64; i++)
            hex += "0123456789abcdef"[Math.floor(Math.random() * 16)];
    }
    return `fpi_${hex}`;
}
async function readSecret() {
    const store = openStore();
    if (store) {
        try {
            const prefs = await (await store).data();
            const value = prefs.get("secret");
            if (typeof value === "string" && KEY_PATTERN.test(value))
                return value;
        }
        catch { /* 文件损坏或宿主不支持：退回内存 */ }
    }
    const fromMemory = memory.secret;
    return typeof fromMemory === "string" && KEY_PATTERN.test(fromMemory) ? fromMemory : "";
}
async function writeSecret(secret) {
    memory.secret = secret;
    const store = openStore();
    if (!store)
        return;
    try {
        await (await store).edit((prefs) => { prefs.set("secret", secret); });
    }
    catch { /* 写不进去也能用内存里的这把 */ }
}
/** 读取（必要时生成并保存）安装密钥。 */
async function loadState() {
    if (cached)
        return cached;
    let secret = await readSecret();
    if (!secret) {
        secret = newSecret();
        await writeSecret(secret);
    }
    cached = { secret, installId: installIdOf(secret) };
    return cached;
}
/** 测试用：清空内存缓存。 */
function resetStateForTests() {
    cached = null;
    storePromise = null;
    for (const key of Object.keys(memory))
        delete memory[key];
}
/** 读取额外的插件偏好（开关、会话等）；读不到就退回内存里的值。 */
async function readPref(key) {
    const store = openStore();
    if (store) {
        try {
            const prefs = await (await store).data();
            const value = prefs.get(key);
            if (value !== undefined && value !== null)
                return value;
        }
        catch { /* 文件损坏或宿主不支持：退回内存 */ }
    }
    return memory[key];
}
/** 写入额外的插件偏好（同时记一份在内存里）。 */
async function writePref(key, value) {
    memory[key] = value;
    const store = openStore();
    if (!store)
        return;
    try {
        await (await store).edit((prefs) => { prefs.set(key, value); });
    }
    catch { /* 写不进去也能用内存里的值 */ }
}
