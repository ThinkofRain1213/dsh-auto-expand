import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client';
/** 完整 props：槽位运行时 + locale 座位。 */
export type SettingsCardProps = PropsRuntime<'plugins.bundle.config'> & PropsLocale<'autoExpand'>;
/**
 * 渲染七个分组、十七个设置项。
 *
 * 没有卡片级标题：插件详情页顶部已经写着插件名和描述。
 *
 * 设置状态来自模块级 `settingsSource`（见 `settings.ts`），因此本卡片与
 * 渲染层的展开策略读的是**同一个**快照，不可能不一致。
 * @param props - 槽位运行时与 locale 座位。
 * @returns 设置卡片。
 */
export declare function SettingsCard({ t }: SettingsCardProps): import("react").JSX.Element;
