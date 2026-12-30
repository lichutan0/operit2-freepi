/**
 * ToolPkg 主入口：注册 AI 提供商 + 聊天输入框上方的 FreePi 广告条 + 侧边栏状态页。
 *
 * 广告条（above_input 插槽）是常驻的：FreePi 只在广告条在屏时回答模型请求，
 * 所以它必须跟着聊天输入框，而不是放在需要手动打开的页面里。
 */

import { NAV_ORDER, PROVIDER_ID, SIDEBAR_TITLE, UI_ROUTE, DEFAULT_GATEWAY } from "./shared/constants.js";
import BarScreen, { StatusScreen } from "./ui/bar/index.ui.js";
import {
    calculateInputTokens,
    listModels,
    sendMessage,
    testConnection,
} from "./provider/index.js";

export function registerToolPkg(): boolean {
    ToolPkg.registerUiRoute({
        id: "freepi_status",
        route: UI_ROUTE,
        runtime: "compose_dsl",
        screen: StatusScreen,
        params: {},
        title: { zh: `${SIDEBAR_TITLE} 状态`, en: `${SIDEBAR_TITLE} Status` },
    });

    ToolPkg.registerNavigationEntry({
        id: "freepi_sidebar",
        route: UI_ROUTE,
        surface: "main_sidebar_plugins",
        title: { zh: SIDEBAR_TITLE, en: SIDEBAR_TITLE },
        icon: "Campaign",
        order: NAV_ORDER,
    });

    ToolPkg.registerNavigationEntry({
        id: "freepi_toolbox",
        route: UI_ROUTE,
        surface: "toolbox",
        title: { zh: SIDEBAR_TITLE, en: SIDEBAR_TITLE },
        icon: "Campaign",
        order: NAV_ORDER,
    });

    // 聊天输入框上方常驻的广告条（FreePi 要求在屏）
    try {
        ToolPkg.registerChatComposerSlot({
            id: "freepi_bar",
            slot: "above_input",
            screen: BarScreen,
            order: 50,
            keepAlive: true,
        });
    }
    catch (error) {
        // 老宿主没有这个插槽：只是少了广告条，provider 仍会注册
        console.error?.("freepi bar slot unavailable", error);
    }

    ToolPkg.registerAiProvider({
        id: PROVIDER_ID,
        displayName: "FreePi（广告支持）",
        displayNames: { zh: "FreePi（广告支持）", en: "FreePi (ad-supported)" },
        category: "vendor",
        description: "FreePi（api.freepi.ai）的免费模型：广告条挂在聊天输入框上方，只有它显示在屏幕上时服务端才回答；需在广告条里用 GitHub 登录。",
        defaultEndpoint: `${DEFAULT_GATEWAY}/v1`,
        endpointOptions: [{ endpoint: `${DEFAULT_GATEWAY}/v1`, label: "FreePi (api.freepi.ai)" }],
        authMethods: [{ id: "none", kind: "none", label: "无需 API Key（安装密钥自动生成）", labels: { zh: "无需填写 Key：安装密钥由插件生成；登录在聊天输入框上方的 FreePi 广告条里完成" } }],
        listModels: { function: listModels },
        sendMessage: { function: sendMessage },
        testConnection: { function: testConnection },
        calculateInputTokens: { function: calculateInputTokens },
    });

    return true;
}
