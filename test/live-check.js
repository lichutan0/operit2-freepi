/**
 * 真实 FreePi 网关自测：用插件自己的安装密钥（plugin_data 里的那把）+ 已登录的广告条心跳，
 * 走一遍 dist/provider/index.js 的真实路径（auto→particle、头、流式解析、usage）。
 * 前提：广告条在屏且已登录（否则 403 ads_required）。
 * 运行：node test/live-check.js
 */
const https = require("https");
const path = require("path");
const fs = require("fs");

const captured = [];
globalThis.sendIntermediateResult = (value) => captured.push(value);

const PREFS = "/data/user/0/app.operit/files/runtime/identities/identity-1794433262946-2b2ad156/plugin_data/space/com.operit.freepi/freepi.preferences.json";
const secret = JSON.parse(fs.readFileSync(PREFS, "utf8")).secret;

globalThis.Tools = {
    Storage: {
        dataStore: {
            open: async () => ({
                data: async () => ({ get: (k) => (k === "secret" ? secret : undefined), contains: (k) => k === "secret", entries: () => [["secret", secret]] }),
                edit: async () => { throw new Error("read-only in test"); },
            }),
        },
    },
};
globalThis.ToolPkg = { getSpaceDataDir: () => "/tmp/freepi-live" };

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
                                    execute(options = {}) {
                                        return new Promise((resolve, reject) => {
                                            const u = new URL(req.url);
                                            const r = https.request({ hostname: u.hostname, port: 443, path: u.pathname + u.search, method: req.method, headers: req.headers }, (res) => {
                                                let full = "";
                                                res.on("data", (c) => {
                                                    const t = c.toString("utf8");
                                                    full += t;
                                                    if (options.onIntermediateResult) options.onIntermediateResult({ type: "chunk", chunk: t });
                                                });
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

const cfg = {
    providerId: "freepi",
    config: {
        id: "cfg", name: "x", apiProviderType: "freepi", apiProviderTypeId: "freepi", apiKey: "",
        apiEndpoint: "https://api.freepi.ai/v1", modelId: "auto", customHeaders: {}, customParameters: [],
        enableDirectImageProcessing: false, enableDirectAudioProcessing: false, enableDirectVideoProcessing: false,
        enableGoogleSearch: false, enableClaude1hPromptCache: false, enableToolCall: true,
        requestLimitPerMinute: 0, maxConcurrentRequests: 0, locale: "zh-CN",
    },
};

async function main() {
    const provider = require(path.join(__dirname, "..", "dist", "provider", "index.js"));

    const models = await provider.listModels({ eventPayload: cfg });
    console.log("listModels:", (models.models || []).slice(0, 4).map((m) => m.id).join(", "), "| notice:", models.notice || "-");

    const conn = await provider.testConnection({ eventPayload: cfg });
    console.log("testConnection:", conn.success, conn.message || conn.error);

    captured.length = 0;
    try {
        const reply = await provider.sendMessage({ eventPayload: { ...cfg, chatHistory: [{ kind: "USER", content: "用一句话回答：1+1 等于几" }] } });
        console.log("sendMessage text:", JSON.stringify(String(reply.text).slice(0, 120)));
        console.log("usage:", JSON.stringify(reply.usage || null));
        console.log("streamed chunks:", captured.filter((x) => x.chunk).length, "sample:", JSON.stringify(captured.filter((x) => x.chunk).map((x) => x.chunk).join("").slice(0, 100)));
    }
    catch (error) {
        console.log("sendMessage FAILED:", String(error && error.message || error));
    }
}

main().catch((e) => { console.error(e); process.exit(1); });
