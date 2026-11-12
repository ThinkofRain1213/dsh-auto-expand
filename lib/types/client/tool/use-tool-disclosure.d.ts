import type { UseDisclosure } from '../contract/slots.ts';
/**
 * 官方工具行的自动展开状态。
 *
 * 契约与官方 `UseDisclosure` 完全一致：无参、每次调用独立持有状态、
 * 返回 `{ expanded, setExpanded, toggle }`。
 * @returns 当前展开状态与用户操作。
 */
export declare function useAutoToolDisclosure(): ReturnType<UseDisclosure>;
