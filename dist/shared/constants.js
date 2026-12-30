"use strict";
/** FreePi (api.freepi.ai) 的协议常量。
 *
 * 与官方 DeepSeek Harness 插件 (dsh-free-pi-official 0.1.0-beta.3) 保持一致的客户端头与版本号：
 * 网关只接受带这些头的请求，换别的会被判成 "did not come from the Freepi CLI"。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SESSION_BRIDGE_PATH = exports.WRAPPER_URL = exports.WRAPPER_PATH = exports.WRAPPER_ORIGIN = exports.FRAME_PATH = exports.CLIENT_VERSION = exports.CLIENT = exports.DEFAULT_GATEWAY = exports.SIDEBAR_TITLE = exports.NAV_ORDER = exports.PROVIDER_ID = exports.UI_ROUTE = exports.TOOLPKG_ID = void 0;
exports.TOOLPKG_ID = "com.operit.freepi";
exports.UI_ROUTE = `toolpkg:${exports.TOOLPKG_ID}:ui:freepi_login`;
exports.PROVIDER_ID = "freepi";
exports.NAV_ORDER = 121;
exports.SIDEBAR_TITLE = "FreePi";
exports.DEFAULT_GATEWAY = "https://api.freepi.ai";
exports.CLIENT = "dsh";
exports.CLIENT_VERSION = "0.1.0-beta.3";
/** 广告条 iframe 的路径（由 api.freepi.ai 提供）。 */
exports.FRAME_PATH = "/dsh/frame";
/** 本地包装页的合成来源：必须落在 frame 的 CSP frame-ancestors 允许列表里（127.0.0.1:*）。 */
exports.WRAPPER_ORIGIN = "http://127.0.0.1:8799";
exports.WRAPPER_PATH = "/freepi/bar";
exports.WRAPPER_URL = `${exports.WRAPPER_ORIGIN}${exports.WRAPPER_PATH}`;
/** 在 api.freepi.ai 源上写 localStorage 的桥接路径（由 onInterceptRequest 合成响应）。 */
exports.SESSION_BRIDGE_PATH = "/__freepi_session__";
