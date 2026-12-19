/**
 * `cordis_define` 卡片克隆使用的最小类型结构。
 *
 * 上游版本：`@deepseek-ai/dsh-client-ui-cordis@0.3.0-rc.4` 的 `events.ts` /
 * `dynamic-port.ts` / `inventory.ts` / `slots.ts` / `locales.ts`，以及
 * `cordis-host-runner` / `cordis-client-runner` 的动态插件契约。
 *
 * `ui-cordis` 不在本包依赖里（不安装、不导入），因此这里只声明卡片实际读取的
 * 字段形状；运行时对象由官方 entry 的 `inject` 原样合成后传入。身份类型在
 * 上游是 branded string，本克隆只做相等比较与查找，按 `string` 声明即可。
 */
/** 稳定插件实例标识（上游 `CordisDynamicPluginId`，branded string）。 */
export type CordisDynamicPluginId = string;
/** 某一次不可变源码版本的标识（上游 `CordisDynamicPackageId`，branded string）。 */
export type CordisDynamicPackageId = string;
/** 某一次激活尝试的标识（上游 `CordisDynamicPluginRunId`，branded string）。 */
export type CordisDynamicPluginRunId = string;
/** 清单的一行里本卡片用到的面板字段（上游 `DynamicCordisInventoryPackage`）。 */
export interface DynamicCordisInventoryPackage {
    readonly packageId: CordisDynamicPackageId;
    readonly hasClientHalf: boolean;
    readonly name?: string | undefined;
    readonly purpose?: string | undefined;
    readonly hasHostHalf?: boolean | undefined;
}
/** 清单行里当前激活尝试的最小形状（上游 `DynamicCordisInventoryRow.activeRun`）。 */
export interface DynamicCordisActiveRun {
    readonly pluginRunId: CordisDynamicPluginRunId;
    readonly packageId: CordisDynamicPackageId;
}
/** 面板读取的一行插件清单（上游 `DynamicCordisInventoryRow` 的最小切片）。 */
export interface DynamicCordisInventoryRow {
    readonly pluginId: CordisDynamicPluginId;
    readonly packages: readonly DynamicCordisInventoryPackage[];
    readonly activeRun?: DynamicCordisActiveRun | undefined;
    readonly agentId?: string | undefined;
    readonly currentPackageId?: CordisDynamicPackageId | undefined;
    readonly nextPackageId?: CordisDynamicPackageId | undefined;
}
/** 本页已加载的包（上游 `DynamicCordisLivePackage` 的最小切片）。 */
export interface DynamicCordisLivePackage {
    readonly pluginId: CordisDynamicPluginId;
    readonly packageId: CordisDynamicPackageId;
    readonly pluginRunId: CordisDynamicPluginRunId;
    readonly name?: string | undefined;
    readonly slots?: readonly string[] | undefined;
    readonly styleCount?: number | undefined;
}
/** 官方 `inject` 把 `CordisInventory` observable 暴露成 `useInventory` 选择器 hook。 */
export interface CordisInventorySnapshot {
    readonly rows: readonly DynamicCordisInventoryRow[];
    /** 已通过本页显式移除的插件；历史卡片据此显示「已移除」。 */
    readonly removed: ReadonlySet<CordisDynamicPluginId>;
    readonly read?: boolean | undefined;
    readonly error?: string | undefined;
}
/** 只读快照源（上游 `HostObservable<T>` 的最小形状）。 */
export interface HostObservable<T> {
    getSnapshot(): T;
    subscribe(listener: () => void): () => void;
}
/** 官方 selector hook 签名（上游 `SnapshotSelectorHook<T>`）。 */
export type SnapshotSelectorHook<T> = <Selected>(selector: (snapshot: T) => Selected, equal?: (left: Selected, right: Selected) => boolean) => Selected;
/**
 * 官方 `cordis_define` entry 的 `inject: cardFace` 经框架绑定后注入的 hooks。
 * 上游 `CordisCardFace`：
 * `{ hooks: { inventory: CordisInventory; loaded: HostObservable<readonly DynamicCordisLivePackage[]> } }`
 */
export interface CordisDefineInjectedProps {
    readonly useInventory: SnapshotSelectorHook<CordisInventorySnapshot>;
    readonly useLoaded: SnapshotSelectorHook<readonly DynamicCordisLivePackage[]>;
}
/**
 * 本卡片（含准备阶段）用到的 locale 键。
 *
 * `row.*` / `a11y.*` / `purpose.*` / `status.*` / `body.*` / `panel.*` /
 * `action.*` 来自官方 `ui-cordis` 的 `cordis` 命名空间；`codeBlock.*` 来自
 * 公共词表（上游 `locale/src/locales/*`）。克隆不注册字典，仅把键交给
 * props 里的 `t`。
 */
export type CordisLocaleKey = 'row.defineTitle' | 'a11y.preparing' | 'a11y.defining' | 'a11y.failed' | 'a11y.stopped' | 'purpose.missing' | 'status.idle' | 'status.clientPending' | 'status.running' | 'status.removed' | 'body.source' | 'body.hostCode' | 'body.clientCode' | 'body.output' | 'body.copy' | 'body.copied' | 'codeBlock.title' | 'codeBlock.wrap' | 'codeBlock.unwrap' | 'panel.hint' | 'action.inspect';
