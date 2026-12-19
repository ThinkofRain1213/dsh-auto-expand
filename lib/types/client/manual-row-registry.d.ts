import { type AutoDisclosure } from './auto-disclosure.ts';
import { type RegisterGroupRow } from './group-open-context.ts';
/** 可订阅的手动展开行数量源。 */
export interface ManualRowRegistry {
    /** 订阅数量变化；返回取消订阅函数。 */
    subscribe(listener: () => void): () => void;
    /** 当前手动展开行数量；数值在未变化时保持稳定。 */
    getSnapshot(): number;
    /** 更新或注销一行。 */
    registerRow: RegisterGroupRow;
}
/** 创建一份按组隔离的手动展开行登记源。 */
export declare function createManualRowRegistry(): ManualRowRegistry;
/**
 * 使用当前组的 reset 代次，并在 committed render 后登记本行的手动意图。
 *
 * 同时接收外层 Turn 的官方 reset 版本：两者任一变化都只清空一次手动 override，
 * 然后按当前自动判据重新派生（主线的手动意图语义；`autoOpen` 翻转本身不清覆盖）。
 *
 * @param autoOpen - 行级原有自动判据的结果。
 * @param turnResetVersion - 外层 Turn 的官方 `disclosureReset` 版本，缺省为 0。
 * @returns 与原 disclosure 相同的展开状态和手动操作。
 */
export declare function useRegisteredAutoDisclosure(autoOpen: boolean, turnResetVersion?: number): AutoDisclosure;
