import type { SnapshotStore } from '@deepseek-ai/dsh-client-store';
/**
 * 外层 Turn 的 disclosure 重置版本存储。
 *
 * `AutoNodeSeat` 把自己已有的 `disclosureReset` 放进 Provider；两条内层链路
 * 通过 {@link useDisclosureResetVersion} 订阅。
 */
export declare const DisclosureResetContext: import("react").Context<SnapshotStore<number> | undefined>;
/**
 * 订阅当前外层 Turn 的 disclosure 重置版本。
 *
 * 版本变化会触发订阅组件重渲染；`useAutoDisclosure(autoOpen, resetVersion)`
 * 据此清空人工覆盖并按当前 `autoOpen` 重新派生。
 * @returns 当前重置版本；无外层座位时为 `0`。
 */
export declare function useDisclosureResetVersion(): number;
