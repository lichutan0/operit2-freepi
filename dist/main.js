"use strict";
/**
 * ToolPkg 主入口：注册 AI 提供商 + 聊天输入框上方的 FreePi 广告条 + 侧边栏状态页。
 *
 * 广告条（above_input 插槽）是常驻的：FreePi 只在广告条在屏时回答模型请求，
 * 所以它必须跟着聊天输入框，而不是放在需要手动打开的页面里。
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerToolPkg = registerToolPkg;
const constants_js_1 = require("./shared/constants.js");
const index_ui_js_1 = __importStar(require("./ui/bar/index.ui.js"));
const index_js_1 = require("./provider/index.js");
function registerToolPkg() {
    ToolPkg.registerUiRoute({
        id: "freepi_status",
        route: constants_js_1.UI_ROUTE,
        runtime: "compose_dsl",
        screen: index_ui_js_1.StatusScreen,
        params: {},
        title: { zh: `${constants_js_1.SIDEBAR_TITLE} 状态`, en: `${constants_js_1.SIDEBAR_TITLE} Status` },
    });
    ToolPkg.registerNavigationEntry({
        id: "freepi_sidebar",
        route: constants_js_1.UI_ROUTE,
        surface: "main_sidebar_plugins",
        title: { zh: constants_js_1.SIDEBAR_TITLE, en: constants_js_1.SIDEBAR_TITLE },
        icon: "Campaign",
        order: constants_js_1.NAV_ORDER,
    });
    ToolPkg.registerNavigationEntry({
        id: "freepi_toolbox",
        route: constants_js_1.UI_ROUTE,
        surface: "toolbox",
        title: { zh: constants_js_1.SIDEBAR_TITLE, en: constants_js_1.SIDEBAR_TITLE },
        icon: "Campaign",
        order: constants_js_1.NAV_ORDER,
    });
    // 聊天输入框上方常驻的广告条（FreePi 要求在屏）
    try {
        ToolPkg.registerChatComposerSlot({
            id: "freepi_bar",
            slot: "above_input",
            screen: index_ui_js_1.default,
            order: 50,
            keepAlive: true,
        });
    }
    catch (error) {
        // 老宿主没有这个插槽：只是少了广告条，provider 仍会注册
        console.error?.("freepi bar slot unavailable", error);
    }
    ToolPkg.registerAiProvider({
        id: constants_js_1.PROVIDER_ID,
        displayName: "FreePi（广告支持）",
        displayNames: { zh: "FreePi（广告支持）", en: "FreePi (ad-supported)" },
        category: "vendor",
        description: "FreePi（api.freepi.ai）的免费模型：广告条挂在聊天输入框上方，只有它显示在屏幕上时服务端才回答；需在广告条里用 GitHub 登录。",
        defaultEndpoint: `${constants_js_1.DEFAULT_GATEWAY}/v1`,
        endpointOptions: [{ endpoint: `${constants_js_1.DEFAULT_GATEWAY}/v1`, label: "FreePi (api.freepi.ai)" }],
        authMethods: [{ id: "none", kind: "none", label: "无需 API Key（安装密钥自动生成）", labels: { zh: "无需填写 Key：安装密钥由插件生成；登录在聊天输入框上方的 FreePi 广告条里完成" } }],
        listModels: { function: index_js_1.listModels },
        sendMessage: { function: index_js_1.sendMessage },
        testConnection: { function: index_js_1.testConnection },
        calculateInputTokens: { function: index_js_1.calculateInputTokens },
    });
    return true;
}
