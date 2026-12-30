/**
 * 最小自测：用本地假 FreePi 网关验证 provider 的请求头、模型目录、流式解析、并发重试与报错文案。
 * 运行：node test/provider-check.js
 */
const http = require("http");
const path = require("path");
const crypto = require("crypto");

const captured = [];
let lastChat = null;
let chatHits = 0;
let concurrentLeft = 0;
let failAdsonce = false;

globalThis.sendIntermediateResult = (value) => captured.push(value);

// 内存版 dataStore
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
globalThis.ToolPkg = { getSpaceDataDir: () => "/tmp/freepi-test" };
globalThis.CryptoJS = { binary: { randomHex: (n) => crypto.randomBytes(n).toString("hex").slice(0, n * 2) } };

// 最小 OkHttp：转发到本地 node:http，并按 chunk 回调
globalThis.OkHttp = {
    newBuilder() {
        const builder = {
            connectTimeout() { return builder; },
            readTimeout() { return builder; },
            writeTimeout() { return builder; },
            followRedirects() { return builder; },
            build() {
                return {
                    newRequest() {
                        const req = { url: "", method: "GET", headers: {}, body: null };
                        const rb = {
                            url(u) { req.url = u; return rb; },
                            method(m) { req.method = m; return rb; },
                            headers(h) { req.headers = h; return rb; },
                            body(b) { req.body = b; return rb; },
                            build() {
                                return {
                                    execute(options = {}) {
                                        return new Promise((resolve, reject) => {
                                            const u = new URL(req.url);
                                            const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: req.method, headers: req.headers }, (res) => {
                                                let full = "";
                                                res.on("data", (chunk) => {
                                                    const text = chunk.toString("utf8");
                                                    full += text;
                                                    if (options.onIntermediateResult) options.onIntermediateResult({ type: "chunk", chunk: text });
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
        return builder;
    },
};

const CATALOG = {
    default_model: "particle",
    model: "DeepSeek V4 Flash",
    models: [
        { id: "particle", name: "Particle-1 · 🔥 Free Unlimited", display_name: "Particle-1", free: true, access: "free_unlimited" },
        { id: "deepseek-v4.1-flash", display_name: "DeepSeek V4.1 Flash 1214", context_window: 1048576, max_output_tokens: 32768, vision: true },
        { id: "ling-3.0-flash", display_name: "Ling 3.0 Flash", unavailable: true },
    ],
};

async function main() {
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
            const headers = req.headers;
            if (req.url === "/client-version") {
                res.writeHead(200, { "content-type": "application/json" });
                res.end(JSON.stringify(CATALOG));
                return;
            }
            if (req.url === "/v1/chat/completions") {
                chatHits += 1;
                const parsed = JSON.parse(body || "{}");
                lastChat = { body: parsed, headers };
                if (concurrentLeft > 0) {
                    concurrentLeft -= 1;
                    res.writeHead(429, { "content-type": "application/json" });
                    res.end(JSON.stringify({ code: "concurrent", message: "One request per session at a time.", error: { code: "concurrent", message: "One request per session at a time." } }));
                    return;
                }
                if (failAdsonce) {
                    failAdsonce = false;
                    res.writeHead(403, { "content-type": "application/json" });
                    res.end(JSON.stringify({ code: "ads_required", message: "Open this session in the DeepSeek Harness window with the Freepi bar showing, then retry.", error: { code: "ads_required", reason: "no_frame" } }));
                    return;
                }
                const userText = String((parsed.messages || []).map((m) => m.content).join(" "));
                const sse = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
                if (userText.includes("THINK_TEST")) {
                    res.writeHead(200, { "content-type": "text/event-stream" });
                    sse({ choices: [{ index: 0, delta: { role: "assistant", content: "" } }] });
                    sse({ choices: [{ index: 0, delta: { reasoning_content: "先想想，" } }] });
                    sse({ choices: [{ index: 0, delta: { content: "答案是 42" } }] });
                    sse({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
                    res.write("data: [DONE]\n\n");
                    res.end();
                    return;
                }
                if (userText.includes("THINK_TOOL")) {
                    res.writeHead(200, { "content-type": "text/event-stream" });
                    sse({ choices: [{ index: 0, delta: { role: "assistant", content: "" } }] });
                    sse({ choices: [{ index: 0, delta: { reasoning_content: "先看看目录。" } }] });
                    sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_tt", type: "function", function: { name: "list_files", arguments: "{\"path\":\".\"}" } }] } }] });
                    sse({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
                    res.write("data: [DONE]\n\n");
                    res.end();
                    return;
                }
                if (userText.includes("CALL_TOOL")) {
                    res.writeHead(200, { "content-type": "text/event-stream" });
                    sse({ choices: [{ index: 0, delta: { content: "我来查一下。 " } }] });
                    sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_abc", type: "function", function: { name: "list_files", arguments: "" } }] } }] });
                    sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: "{\"path\":\".\"}" } }] } }] });
                    sse({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
                    sse({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } });
                    res.write("data: [DONE]\n\n");
                    res.end();
                    return;
                }
                res.writeHead(200, { "content-type": "text/event-stream" });
                sse({ choices: [{ index: 0, delta: { content: "你好，" } }] });
                sse({ choices: [{ index: 0, delta: { content: "世界！" } }] });
                sse({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } });
                res.write("data: [DONE]\n\n");
                res.end();
                return;
            }
            res.writeHead(404);
            res.end("");
        });
    });
    await new Promise((resolve) => server.listen(18787, "127.0.0.1", resolve));

    const provider = require(path.join(__dirname, "..", "dist", "provider", "index.js"));
    const store = require(path.join(__dirname, "..", "dist", "shared", "store.js"));
    const payloadBase = {
        providerId: "freepi",
        config: {
            id: "cfg", name: "x", apiProviderType: "freepi", apiProviderTypeId: "freepi", apiKey: "",
            apiEndpoint: "http://127.0.0.1:18787/v1", modelId: "auto", customHeaders: {}, customParameters: [],
            enableDirectImageProcessing: false, enableDirectAudioProcessing: false, enableDirectVideoProcessing: false,
            enableGoogleSearch: false, enableClaude1hPromptCache: false, enableToolCall: true,
            requestLimitPerMinute: 0, maxConcurrentRequests: 0, locale: "zh-CN",
        },
    };

    // 列表：auto + 可用模型（unavailable 的排除）
    const models = await provider.listModels({ eventPayload: payloadBase });
    const ids = (models.models || []).map((m) => m.id);
    if (JSON.stringify(ids) !== JSON.stringify(["auto", "particle", "deepseek-v4.1-flash"])) throw new Error("listModels ids: " + JSON.stringify(ids));
    const deepseek = models.models[2];
    if (deepseek.contextTokens !== 1048576 || deepseek.outputTokens !== 32768) throw new Error("context/output not mapped: " + JSON.stringify(deepseek));
    console.log("listModels ok:", JSON.stringify(ids));

    const conn = await provider.testConnection({ eventPayload: payloadBase });
    if (!conn.success) throw new Error("testConnection failed: " + JSON.stringify(conn));
    console.log("testConnection ok:", conn.message);

    // 普通流 + 头 + auto 解析成默认模型 + 安装密钥
    captured.length = 0;
    const reply = await provider.sendMessage({ eventPayload: { ...payloadBase, chatHistory: [{ kind: "USER", content: "你好" }] } });
    if (reply.text !== "你好，世界！") throw new Error("plain reply failed: " + JSON.stringify(reply));
    if (!reply.usage || reply.usage.input !== 5 || reply.usage.output !== 3) throw new Error("usage failed: " + JSON.stringify(reply));
    const state = await store.loadState();
    if (!/^fpi_[0-9a-f]{64}$/.test(state.secret)) throw new Error("secret format: " + state.secret);
    if (state.installId.length !== 32) throw new Error("installId length: " + state.installId);
    if (lastChat.headers.authorization !== `Bearer ${state.secret}`) throw new Error("authorization header: " + lastChat.headers.authorization);
    if (lastChat.headers["x-freepi-client"] !== "dsh") throw new Error("client header: " + lastChat.headers["x-freepi-client"]);
    if (lastChat.headers["x-freepi-client-version"] !== "0.1.0-beta.3") throw new Error("client version header: " + lastChat.headers["x-freepi-client-version"]);
    if (lastChat.body.model !== "particle") throw new Error("auto model not resolved to default_model: " + lastChat.body.model);
    if (lastChat.body.stream !== true || lastChat.body.stream_options.include_usage !== true) throw new Error("stream flags: " + JSON.stringify(lastChat.body));
    console.log("plain stream ok:", JSON.stringify({ text: reply.text, usage: reply.usage, model: lastChat.body.model }));

    // 思考流
    captured.length = 0;
    const think = await provider.sendMessage({ eventPayload: { ...payloadBase, chatHistory: [{ kind: "USER", content: "THINK_TEST 说说" }] } });
    const thinkStreamed = captured.filter((x) => x.chunk).map((x) => x.chunk).join("");
    if (!thinkStreamed.startsWith("<think>") || !thinkStreamed.includes("先想想，") || !thinkStreamed.includes("</think>\n")) throw new Error("thinking stream: " + JSON.stringify(thinkStreamed));
    if (think.text !== "答案是 42") throw new Error("final text should stay clean: " + JSON.stringify(think.text));
    console.log("thinking stream ok:", JSON.stringify(thinkStreamed));

    // 思考 + 工具调用顺序
    captured.length = 0;
    await provider.sendMessage({ eventPayload: {
        ...payloadBase, enableThinking: true, chatHistory: [{ kind: "USER", content: "THINK_TOOL 看看目录" }],
        availableTools: [{ name: "list_files", description: "列出目录", parametersStructured: [{ name: "path", type: "string", description: "目录", required: true }] }],
    } });
    const order = captured.map((x) => x.toolCall ? "toolCall" : x.toolCallsDone ? "toolCallsDone" : String(x.chunk ?? ""));
    const closeAt = order.findIndex((s) => s.includes("</think>"));
    const callAt = order.findIndex((s) => s === "toolCall");
    if (closeAt < 0 || callAt < 0 || closeAt > callAt) throw new Error("think/tool order: " + JSON.stringify(order));
    console.log("think+tool order ok:", JSON.stringify(order));

    // 工具调用 + 透传 tools
    captured.length = 0;
    const toolReply = await provider.sendMessage({ eventPayload: {
        ...payloadBase, chatHistory: [{ kind: "USER", content: "CALL_TOOL 读取目录" }],
        availableTools: [{ name: "list_files", description: "列出目录", parametersStructured: [{ name: "path", type: "string", description: "目录", required: true }] }],
    } });
    if (!Array.isArray(lastChat.body.tools) || lastChat.body.tools[0].function.name !== "list_files") throw new Error("tools not forwarded: " + JSON.stringify(lastChat.body.tools));
    if (!toolReply.toolCalls || toolReply.toolCalls.length !== 1 || toolReply.toolCalls[0].function.arguments !== "{\"path\":\".\"}") throw new Error("toolReply: " + JSON.stringify(toolReply));
    if (!captured.some((x) => x.toolCallsDone)) throw new Error("toolCallsDone missing");
    console.log("tool call ok");

    // 429 concurrent：短暂重试后成功
    concurrentLeft = 2;
    chatHits = 0;
    const retried = await provider.sendMessage({ eventPayload: { ...payloadBase, chatHistory: [{ kind: "USER", content: "你好" }] } });
    if (retried.text !== "你好，世界！" || chatHits !== 3) throw new Error("concurrent retry failed: hits=" + chatHits + " " + JSON.stringify(retried));
    console.log("concurrent retry ok: hits=" + chatHits);

    // ads_required：给可读提示
    failAdsonce = true;
    let adsError = "";
    try {
        await provider.sendMessage({ eventPayload: { ...payloadBase, chatHistory: [{ kind: "USER", content: "你好" }] } });
    } catch (e) { adsError = String(e.message); }
    if (!adsError.includes("广告条")) throw new Error("ads_required message: " + adsError);
    console.log("ads_required ok:", adsError);

    // 上下文估算
    const counted = provider.calculateInputTokens({ eventPayload: { ...payloadBase, chatHistory: [
        { kind: "USER", content: "帮我看下文件" },
        { kind: "ASSISTANT", content: "", parts: [
            { kind: "tool_call", toolName: "read_file", toolCallId: "t1", arguments: { values: { path: { kind: "string", text: "/tmp/a.txt" } } } },
            { kind: "tool_result", toolName: "read_file", toolCallId: "t1", content: "文件内容" + "x".repeat(400) },
        ] },
    ] } });
    if (!(counted.tokens > 100 && counted.tokens < 400)) throw new Error("tokens implausible: " + counted.tokens);
    console.log("input tokens estimate ok:", counted.tokens);

    server.close();
    console.log("ALL OK");
}

main().catch((error) => { console.error("FAIL:", error && error.stack || error); process.exit(1); });
