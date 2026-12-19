/**
 * 模型思考的显示文本准备。
 *
 * 克隆自 `reasoning-text.ts`（0.2.2-rc.1 新增）。
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 某些模型在思考流里夹带 `<signature>` 协议块，它不是给人看的。这里把整块
 * 连同其后的空行剥掉；若剥完什么都不剩，调用方必须整行不渲染，否则页面上
 * 会留下一个空白的思考行。
 */
/**
 * 把完整或流式的思考文本整理成可显示文本。
 * @param text - 原始的完整或流式思考。
 * @returns 可显示文本；没有可显示内容时返回空串。
 */
export declare function reasoningText(text: string): string;
