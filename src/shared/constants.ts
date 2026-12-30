/** FreePi (api.freepi.ai) 的协议常量。
 *
 * 与官方 DeepSeek Harness 插件 (dsh-free-pi-official 0.1.0-beta.3) 保持一致的客户端头与版本号：
 * 网关只接受带这些头的请求，换别的会被判成 "did not come from the Freepi CLI"。
 */

export const TOOLPKG_ID = "com.operit.freepi";

export const UI_ROUTE = `toolpkg:${TOOLPKG_ID}:ui:freepi_login`;

export const PROVIDER_ID = "freepi";

export const NAV_ORDER = 121;

export const SIDEBAR_TITLE = "FreePi";

export const DEFAULT_GATEWAY = "https://api.freepi.ai";

export const CLIENT = "dsh";

export const CLIENT_VERSION = "0.1.0-beta.3";

/** 广告条 iframe 的路径（由 api.freepi.ai 提供）。 */
export const FRAME_PATH = "/dsh/frame";

/** 本地包装页的合成来源：必须落在 frame 的 CSP frame-ancestors 允许列表里（127.0.0.1:*）。 */
export const WRAPPER_ORIGIN = "http://127.0.0.1:8799";
export const WRAPPER_PATH = "/freepi/bar";

export const WRAPPER_URL = `${WRAPPER_ORIGIN}${WRAPPER_PATH}`;

/** 在 api.freepi.ai 源上写 localStorage 的桥接路径（由 onInterceptRequest 合成响应）。 */
export const SESSION_BRIDGE_PATH = "/__freepi_session__";
