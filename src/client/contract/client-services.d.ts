/**
 * 本插件用到、但未作为依赖引入的官方服务声明。
 *
 * ## 为什么需要一份显式的运行时上下文契约
 *
 * cordis 的 `Context` 是**动态代理**：`ctx.get(name)`、`ctx.effect(...)`、
 * `ctx.slots` 等成员由反射层在运行时提供，**不在 `Context` 静态类型上**
 * （见 `cordis/lib/types/context.d.ts` 的注释："The reflection layer backing
 * the context proxy"）。因此直接 `ctx.get(...)` 会让 TypeScript 报
 * "Property 'get' does not exist"。
 *
 * 官方各插件是在自己的 `apply.ts` 里用 `ClientContext` 这类**交叉类型**
 * 补全成员形状的。本文件照同样思路，声明本插件实际用到的成员。
 *
 * ## 为什么手写而不安装对应包
 *
 * `@deepseek-ai/dsh-client-ui-settings`（`configForms`）的依赖树很大，而本
 * 插件只用到一个 `get()`。设置表单类型与 `LocaleService.register(ns, dicts)`
 * 都只镜像本插件实际消费的成员，避免把整棵客户端依赖树带进类型检查。
 *
 * **维护要点**：权威定义位置（与 `scripts/upstream-manifest.mjs` 的
 * `client-services.d.ts` 条目一一对应）
 *  - `ui-settings/src/client/config-form-types.ts`（`ConfigFormSnapshot` /
 *    `ConfigForm`）
 *  - `ui-settings/src/client/config-form.ts`（`ConfigForms` 服务）
 *  - `locale/src/client/index.ts`（`LocaleRuntime.register` 的 `(ns, dicts)`
 *    重载）
 *
 * 上游版本（rc.4 核对）：`@deepseek-ai/dsh-client-ui-settings@0.3.0-rc.4`、
 * `@deepseek-ai/dsh-client-locale@0.3.0-rc.4`，commit 22a53e17f6。
 * - `config-form-types.ts` / `config-form.ts` 在 rc.2→rc.4 未变：
 *   `ConfigFormSnapshot<T>.value` 仍为可选，`ConfigForm<T>` 仍有
 *   `getSnapshot` / `subscribe` / `set(field, value)`，`ConfigForms.get<T>(entryId)`
 *   签名不变。
 * - `locale` 的 `LocaleRuntime.register` 仍有两个重载：
 *   `(ns, locale, dict)` 与 `(ns, localeOrDicts: string | Record<string, LocaleDict>, dict?)`
 *   （`locale/src/client/index.ts:403-404`）；本文件只镜像用到的
 *   `register(ns, { zh, en })` 调用形状，与第二个重载兼容。
 * - rc.4 把模块增强目标迁到 `@deepseek-ai/dsh-client-ui-slots/client`
 *   （`LocaleNamespaceMap` 词法声明在 `ui-slots/src/client/index.ts:39`）；
 *   下方 `import type {} from .../client` 也同步为 `/client`。本文件只做类型
 *   引用，不镜像任何上游 `declare module` 增强。
 *
 * 本文件**没有**镜像 `ui-plugin-manager` 的 `slot-contract.ts`：槽位契约由
 * `slot-declarations.ts` 另行登记。
 */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/**
 * 表单快照里本插件关心的部分（只取 `value`，其余字段不使用）。
 *
 * `value` 是 `Partial<T>`：Host 设置文档可能只包含用户改过的字段，
 * 缺省字段由 `settings.ts` 的 `read()` 逐字段回落到默认值。把它声明成完整
 * `T` 会让「字段缺失」在类型上不可见。
 */
export interface ConfigFormSnapshot<T> {
  readonly value?: Partial<T> | undefined
}

/**
 * 一个命名空间的配置表单。
 *
 * 上游 `ConfigForm<T>` 还有 `status`/`base`/`user`/`revision`/`writable`
 * 与 `mutate`/`unset`；本插件只用 `getSnapshot`/`subscribe`/`set`。
 */
export interface ConfigForm<T> {
  /** @returns 当前同步快照。 */
  getSnapshot(): ConfigFormSnapshot<T>
  /** @param listener - 快照变化的监听器。 @returns 取消订阅函数。 */
  subscribe(listener: () => void): () => void
  /**
   * 写入一个字段。
   * @param field - 字段名。
   * @param value - 新值。
   * @returns 写入是否被 Host 接受。
   */
  set(field: string, value: unknown): Promise<boolean>
}

/** 官方配置表单服务。 */
export interface ConfigFormsService {
  /**
   * 取得某个 Host 插件 entry 的表单。
   *
   * 返回**真实设置泛型**（`AutoExpandSettings` 等），而不是
   * `Record<string, boolean>` 或本地复制的结构契约：字段名写错时由类型系统
   * 直接报错，而不是运行时被静默忽略。
   * @param entryId - Host 插件 entry id（= 本插件 patch 里的 `id`）。
   * @returns 该 entry 的表单。
   */
  get<T>(entryId: string): ConfigForm<T>
}

/** 官方 locale 服务（只用注册）。 */
export interface LocaleService {
  /**
   * 注册一个命名空间的双语文案。
   * @param ns - 命名空间。
   * @param dictionaries - 各语言的文案。
   * @returns 注销函数。
   */
  register(ns: string, dictionaries: { zh: object; en: object }): () => void
}

/**
 * 本插件通过可选注入使用的服务，**按依赖名**索引。
 *
 * 这张映射是 `inject` 泛型的唯一事实来源：`ctx.inject(['configForms'], cb)`
 * 里的 `scope` 由依赖名自动收窄成 `AutoExpandClientContext & Pick<…, 'configForms'>`。
 * 这样调用点既不需要 `as unknown as` 双重断言，也不会出现「声明了 A、实际
 * 注入了 B」的漂移。
 */
export interface AutoExpandServices {
  readonly configForms: ConfigFormsService
  readonly locale: LocaleService
}

/**
 * 本插件实际使用的客户端 context 形状。
 *
 * 把动态代理提供的成员显式列出来，供 `apply(ctx as AutoExpandClientContext)`
 * 使用。这是官方插件在各自 `apply.ts` 里的同款做法。
 */
export interface AutoExpandClientContext {
  /** 取一个可选服务；不存在时返回 undefined。 */
  get(name: string): unknown
  /**
   * 以**可选依赖**方式启动一个子作用域：`deps` 全部就绪时才执行回调，
   * 缺失则永不执行；父 fiber 销毁时子作用域一并销毁。
   *
   * 这是 `ctx.plugin({ inject, apply })` 的简写。相比 `ctx.get()` 判空，
   * 它没有启动顺序竞态：服务晚到也会补上。
   *
   * `Name` 由 `deps` 的**依赖名**推断，回调作用域据此自动获得对应服务成员
   * （见 {@link AutoExpandServices}）。因此调用点不需要、也不允许用
   * `as unknown as` 把作用域再收窄一次。
   * @param deps - 必须就绪的服务名。
   * @param callback - 就绪后执行的插件体。
   */
  inject<Name extends keyof AutoExpandServices>(
    deps: readonly Name[],
    callback: (scope: AutoExpandClientContext & Pick<AutoExpandServices, Name>) => void,
  ): unknown
  /** 注册一个由本插件 fiber 拥有的副作用，返回其 disposer。 */
  effect(callback: () => () => void, label?: string): () => void
  /** 订阅 context 事件（如 `slots/changed`）。 */
  on(name: string, listener: (...args: never[]) => void): () => void
  /** slot 注册表。 */
  slots: {
    entries(key: string): readonly never[]
    inject(key: string, callback: () => () => void): () => void
    register(options: Record<string, unknown>, component: unknown): () => void
  }
}
