/**
 * 强制心跳开关自测：用本地假网关验证
 *   默认关闭不上报 → 设备码登录拿会话 → 打开后每 3 秒上报 good beat → 关掉后停 → 401 清会话。
 * 运行：node test/force-check.js
 */
const http = require("http");
const path = require("path");
const crypto = require("crypto");

let beats = [];
let beatStatus = 200;
let beatBody = { good: true, reason: null, present: true, need_attention: false };
let tokenHits = 0;
let consentHits = 0;

const prefs = {};
globalThis.Tools = {
    Net: {
        http: (options) => new Promise((resolve, reject) => {
            const u = new URL(options.url);
            const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: options.method || "GET", headers: options.headers || {} }, (res) => {
                let body = "";
                res.on("data", (c) => (body += c));
                res.on("end", () => resolve({ statusCode: res.statusCode, content: body, headers: res.headers }));
            });
            req.on("error", reject);
            if (options.body) req.write(options.body);
            req.end();
        }),
    },
    Storage: {
        dataStore: {
            open: async () => ({
                data: async () => ({ get: (k) => prefs[k], contains: (k) => k in prefs, entries: () => Object.entries(prefs) }),
                edit: async (fn) => { fn({ set: (k, v) => { prefs[k] = v; }, remove: (k) => { delete prefs[k]; } }); return { get: (k) => prefs[k] }; },
            }),
        },
    },
};
globalThis.ToolPkg = { getSpaceDataDir: () => "/tmp/freepi-force-test" };
globalThis.CryptoJS = { binary: { randomHex: (n) => crypto.randomBytes(n).toString("hex").slice(0, n * 2) } };

globalThis.OkHttp = {
    newBuilder() {
        const b = {
            connectTimeout() { return b; }, readTimeout() { return b; }, writeTimeout() { return b; }, followRedirects() { return b; },
            build() {
                return {
                    newRequest() {
                        const req = { url: "", method: "GET", headers: {}, body: null };
                        const rb = {
                            url(u) { req.url = u; return rb; }, method(m) { req.method = m; return rb; },
                            headers(h) { req.headers = h; return rb; }, body(x) { req.body = x; return rb; },
                            build() {
                                return {
                                    execute() {
                                        return new Promise((resolve, reject) => {
                                            const u = new URL(req.url);
                                            const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: req.method, headers: req.headers }, (res) => {
                                                let full = "";
                                                res.on("data", (c) => { full += c.toString("utf8"); });
                                                res.on("end", () => resolve({ statusCode: res.statusCode, headers: res.headers, text: () => full }));
                                            });
                                            r.on("error", reject);
                                            if (req.body) r.write(req.body);
                                            r.end();
                                        });
                                    },
                                };
                            },
                        };
                        return rb;
                    },
                };
            },
        };
        return b;
    },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
            const json = (status, obj) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
            if (req.url === "/dsh/frame/beat") {
                beats.push({ headers: req.headers, body: JSON.parse(body || "{}") });
                json(beatStatus, beatBody);
                return;
            }
            if (req.url === "/auth/github/device") {
                json(200, { session_id: "sess-1", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", verification_uri_complete: "https://github.com/login/device?user_code=ABCD-1234", interval: 2, expires_in: 900, poll_secret: "poll-secret" });
                return;
            }
            if (req.url === "/auth/consent") { consentHits += 1; json(200, { ok: true }); return; }
            if (req.url === "/auth/token") {
                tokenHits += 1;
                if (tokenHits < 2) { json(400, { code: "authorization_pending" }); return; }
                json(200, { token: "session-token-for-test-1234567890" });
                return;
            }
            res.writeHead(404);
            res.end("");
        });
    });
    await new Promise((resolve) => server.listen(18899, "127.0.0.1", resolve));

    const force = require(path.join(__dirname, "..", "dist", "shared", "force.js"));
    const freepi = require(path.join(__dirname, "..", "dist", "shared", "freepi.js"));
    const store = require(path.join(__dirname, "..", "dist", "shared", "store.js"));

    // 网关指向本地
    const realCall = freepi.callFreePi;
    freepi.callFreePi = (options) => realCall({ ...options, gateway: "http://127.0.0.1:18899" });
    const realBeat = freepi.sendBeat;
    freepi.sendBeat = (gateway, session, installId, visible) => realBeat("http://127.0.0.1:18899", session, installId, visible);

    force.resetForceForTests();
    await force.initForce();
    let st = force.forceStatus();
    if (st.enabled || st.running) throw new Error("默认应为关闭: " + JSON.stringify(st));
    console.log("默认关闭 ok");

    await force.setForceEnabled(true);
    await sleep(600);
    st = force.forceStatus();
    if (beats.length !== 0 || st.running) throw new Error("没会话时不应上报: " + JSON.stringify(st) + " beats=" + beats.length);
    console.log("无会话不上报 ok");

    // 设备码登录：第一次 poll 是 pending，第二次拿到会话
    const auth = require(path.join(__dirname, "..", "dist", "shared", "auth.js"));
    const started = await auth.startDeviceLogin();
    if (!started.ok) throw new Error("startDeviceLogin: " + JSON.stringify(started));
    if (consentHits !== 0) throw new Error("startDeviceLogin 不应自动提交同意: consentHits=" + consentHits);
    console.log("未同意前不提交 consent ok");
    await force.beginLogin();
    if (consentHits !== 1) throw new Error("同意后应只提交一次 consent: consentHits=" + consentHits);
    console.log("同意后提交一次 consent ok");
    let login = force.loginInfo();
    if (!login.pending || login.code !== "ABCD-1234") throw new Error("设备码信息: " + JSON.stringify(login));
    console.log("设备码 ok:", login.url);
    await sleep(4600);
    await sleep(800);
    st = force.forceStatus();
    login = force.loginInfo();
    if (login.pending || login.error) throw new Error("登录轮询没完成: " + JSON.stringify(login));
    if (!st.hasSession) throw new Error("会话没存下: " + JSON.stringify(st));
    if (prefs.session !== "session-token-for-test-1234567890") throw new Error("会话偏好: " + JSON.stringify(prefs.session));
    if (beats.length < 1) throw new Error("拿到会话后应开始上报");
    const first = beats[0];
    const state = await store.loadState();
    if (first.headers.authorization !== "Bearer session-token-for-test-1234567890") throw new Error("beat 会话头: " + first.headers.authorization);
    if (first.headers["x-freepi-client"] !== "dsh") throw new Error("beat 客户端头: " + first.headers["x-freepi-client"]);
    const body = first.body;
    const want = { install_id: state.installId, doc_visible: true, v2: true, visible: true, ratio: 1, webdriver: false };
    for (const [k, v] of Object.entries(want)) {
        if (body[k] !== v) throw new Error(`beat 字段 ${k}=${JSON.stringify(body[k])} 期望 ${JSON.stringify(v)}`);
    }
    if (!(body.width >= 280 && body.height >= 60)) throw new Error("beat 尺寸不够: " + body.width + "x" + body.height);
    if (!st.lastGood || st.lastStatus !== 200 || !force.forceActive()) throw new Error("beat 结果没记上: " + JSON.stringify(st));
    console.log("登录后上报 ok:", JSON.stringify({ visible: body.visible, width: body.width, height: body.height, good: st.lastGood }));

    const before = beats.length;
    await sleep(3200);
    if (beats.length <= before) throw new Error("没有按 3 秒继续上报: " + beats.length);
    console.log("持续上报 ok: 共", beats.length, "次");

    await force.setForceEnabled(false);
    const stopped = beats.length;
    if (force.forceActive()) throw new Error("关掉后 forceActive 应为 false");
    await sleep(3600);
    if (beats.length !== stopped) throw new Error("关掉后还在上报: " + stopped + " -> " + beats.length);
    console.log("关掉后停止 ok");
    if (prefs.forceBeat !== false) throw new Error("开关没写进偏好: " + JSON.stringify(prefs.forceBeat));
    console.log("偏好持久化 ok:", JSON.stringify({ forceBeat: prefs.forceBeat, sessionLen: String(prefs.session).length }));

    // 401：清掉会话并停
    await force.setForceEnabled(true);
    beatStatus = 401;
    beatBody = { code: "unauthorized" };
    await sleep(3600);
    st = force.forceStatus();
    if (st.hasSession || st.running) throw new Error("401 后应清会话并停: " + JSON.stringify(st));
    console.log("401 清会话 ok:", JSON.stringify({ lastError: st.lastError, lastStatus: st.lastStatus }));
    if (force.FORCE_INTERVAL_MS !== 3000) throw new Error("节拍常量: " + force.FORCE_INTERVAL_MS);

    server.close();
    console.log("ALL OK");
    process.exit(0);
}

main().catch((error) => { console.error("FAIL:", error && error.stack || error); process.exit(1); });
