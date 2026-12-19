/**
 * `cordis_define` 卡片使用的 Define 视图模型切片。
 *
 * 上游版本：`@deepseek-ai/dsh-client-ui-cordis@0.3.0-rc.4`（`card-model.ts`），
 * commit 22a53e17f6。
 *
 * 克隆说明：上游 `card-model.ts` 同时含 `cordis_run` / `cordis_stop` /
 * `cordis_undefine` 的模型；本插件目前只接管 `cordis_define`，因此只保留
 * Define 卡片实际依赖的 `CordisToolState` / `CordisDefineCard` /
 * `cordisDefineCard` 及其私有 helper（函数体逐字保留，仅把 `events.ts` 的
 * branded id 换成 `cordis-types.ts` 的本地声明）。
 */
import type { StartedToolBlock } from './types.ts';
import type { CordisDynamicPackageId, CordisDynamicPluginId } from './cordis-types.ts';
type Block = StartedToolBlock;
/** Lifecycle of the tool call itself. */
export type CordisToolState = 'running' | 'ok' | 'error' | 'stopped';
/** Frozen `cordis_define` presentation data. */
export interface CordisDefineCard {
    readonly pluginId: CordisDynamicPluginId | null;
    readonly packageId: CordisDynamicPackageId | null;
    readonly name: string | null;
    readonly purpose: string | null;
    readonly hostCode: string | null;
    readonly clientCode: string | null;
    readonly output: string | null;
    readonly errorSummary: string | null;
    readonly state: CordisToolState;
}
/**
 * Derive one Define card from its frozen call/result slice.
 * @param block - active or settled tool-call block.
 * @returns normalized Define card fields.
 */
export declare function cordisDefineCard(block: Block): CordisDefineCard;
export {};
