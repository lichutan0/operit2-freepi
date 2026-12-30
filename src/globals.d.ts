/** 宿主注入的运行时全局补充声明。 */

declare function setTimeout(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): any;
declare function clearTimeout(handle?: any): void;
declare function setInterval(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): any;
declare function clearInterval(handle?: any): void;
declare function getLang(): string;

/** 宿主日志（Node 自测环境也提供同名函数）。 */
interface ConsoleLike {
    log(...args: any[]): void;
    warn?(...args: any[]): void;
    error?(...args: any[]): void;
}
declare const console: ConsoleLike;
