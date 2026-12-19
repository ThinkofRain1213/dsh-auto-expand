window.__ModuleLoader__.load({
	id: "dsh-auto-expand",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		let _deepseek_ai_dsh_client_ui_primitives_client = require("@deepseek-ai/dsh-client-ui-primitives/client");
		let _deepseek_ai_dsh_client_store = require("@deepseek-ai/dsh-client-store");
		//#region src/client/wrap-error-boundary.tsx
		/**
		* 插件包裹层的一次性错误回退边界。
		*
		* 为什么需要它：`wrapEntry` 用插件组件**原地替换**官方 `entry.component`。
		* 一旦插件自身的渲染代码抛错（例如上游数据结构变化、hook 抛错），官方 Slot
		* 的错误边界会把整行/整组替换成空——表现为「这一行凭空消失」。包裹层应当
		* 在**首次**失败时退回官方组件，让用户至少看到官方渲染结果。
		*
		* 契约：
		*  - 成功路径：原样渲染插件 `outer`，不增加任何行为；
		*  - 首次失败：用**原始 props** 渲染官方 `inner`。插件自己的 `useDisclosure`、
		*    `inspectCall`、`ToolRowContext` 都在 `outer` 子树内，不会进入回退分支；
		*  - 回退是**一次性**（latch）的：失败后即使 props 变化也不再尝试 `outer`。
		*    官方 `inner` 若再次失败，错误直接抛给更上层（官方 Slot）边界——本组件
		*    不重试、不伪装成可恢复，也不替上游修其自身异常；
		*  - 失败本身记录一次错误日志（与 `wrapEntry` 其余降级一致）。
		*
		* 该边界由 `wrapEntry` 在**最终**写入 `entry.component` 之前套上，因此 Task 1
		* 的 owner 记录看到的 `wrapper` 就是这个边界，接管/还原语义不受影响。
		*/
		/** 日志前缀；与 `wrapEntry` 的 tag 无关，边界本身不接收 tag。 */
		const TAG = "[dsh-auto-expand]";
		/**
		* 用官方 `inner` 作为插件 `outer` 的一次性错误回退。
		*
		* 返回一个**新的** class 组件：每个包裹点各自一份，避免不同 slot 之间共享
		* 错误状态。返回类型保持 `ComponentType<never>`，与 `wrapEntry` 的
		* `WrapperFactory` 契约一致（调用方无需了解 props 形状）。
		*
		* @param inner - 官方组件（回退目标）。
		* @param outer - 插件组件（正常渲染目标）。
		* @returns 先渲染 `outer`、失败后渲染 `inner` 的边界组件。
		*/
		function withInnerFallback(inner, outer) {
			const Inner = inner;
			const Outer = outer;
			class InnerFallbackBoundary extends react.Component {
				state = { failed: false };
				static getDerivedStateFromError() {
					return { failed: true };
				}
				componentDidCatch(error, info) {
					console.error(`${TAG} 插件包裹层渲染失败，已回退官方组件`, error, info.componentStack);
				}
				render() {
					return this.state.failed ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Inner, { ...this.props }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Outer, { ...this.props });
				}
			}
			return InnerFallbackBoundary;
		}
		//#endregion
		//#region src/client/wrap.ts
		/**
		* 原地包裹工具。
		*
		* 为什么不是重新注册 slot：`SlotCore.register` 拒绝为已声明的子 slot 再声明一次
		* （`packages/client/ui-slots/src/client/index.ts` 的 "is already declared" 检查，
		* 0.3.0-rc.4 在 :1320；rc.2 在 `src/index.ts`），
		* 而官方 flow entry 已声明 `conversation.chat.node`。不声明 children 就收不到
		* `renderSlot`，也就渲染不了任何行。因此只能改写 `entry.component`：
		* entry 的 children 声明、inject 工厂、locale 与 store 全部保留。
		*
		* 代价：这是未公开 API。所有失败都降级为"插件不生效"，绝不让 DSH 崩溃。
		*
		* ## rc.4 核对（`@deepseek-ai/dsh-client-ui-slots@0.3.0-rc.4`，commit 22a53e17f6）
		*
		* - `StoredEntry`（`ui-slots/src/client/index.ts:900`）仍有可写的 `component`
		*   与 `options.key`；插件只读写这两个字段，`StoredEntryLike` 的最小形状仍成立。
		* - rc.4 为渲染选举新增了 `entriesOfSlot(key)`（`:1430`），但返回的仍是 `rec.entries`
		*   里同一批 entry 对象；渲染器在渲染期直接读 `entry.component`
		*   （`ui-renderer/src/client/scoped-slots.tsx:746/757/838`），
		*   `SlotRegistry.entries(key)`（`ui-renderer/src/client/registry.ts:422`）也仍转发给
		*   `SlotCore.entries(key)`（`:1413`，原始 ledger，含未当选的条目）。
		*   因此原地改写 / 还原 `entry.component` 的包裹机制与 rc.2 完全相同。
		* - `SlotMap` / `LocaleNamespaceMap` 的模块增强目标在 rc.4 迁到 `/client`；
		*   本工具只拿到 `entries` 数组，不涉及类型增强，无需改逻辑。
		*/
		/**
		* 已包裹的组件 → 它包裹的**原始**组件。
		*
		* 用 Map 而不是 Set：接管一个既有包裹时需要知道该还原成什么。
		*/
		const wrappedComponents = /* @__PURE__ */ new WeakMap();
		/**
		* entry 对象 → 活跃 owner 栈（末尾为当前 owner）。
		*
		* 为什么是栈而不是单个令牌：插件被重新应用时，新实例可能**先**跑起来、旧
		* 实例的异步销毁**后**才完成，销毁顺序本身也没有保证。单个令牌下，只要
		* 「接管者先销毁」或「先登记者后销毁」，它的还原就会无条件把 component 写回
		* 官方版本，把仍活跃的包裹一起抹掉——表现就是「自动展开突然失效，直到重启」。
		* 栈让任意顺序 dispose 只移除自己的记录，最后一个 owner 离开时才恢复官方组件。
		*
		* 键是 entry **对象身份**：槽位条目被重建时是全新对象，不串旧所有权。
		*/
		const ownerStacks = /* @__PURE__ */ new WeakMap();
		/**
		* 从候选组件中筛出可包裹的（函数或 exotic component）。
		* @param value - 待检查的组件值。
		* @returns 是否是可包裹的组件。
		*/
		function isWrappable(value) {
			return typeof value === "function" || typeof value === "object" && value !== null && "$$typeof" in value;
		}
		/**
		* 统一的 component 写入：捕获异常并**读回**确认。
		*
		* 为什么必须读回：ESM/严格模式下写入冻结对象会抛错，而 classic 脚本
		* （非严格模式）下同样的赋值会**静默丢弃**。只 try/catch 会把后者误报成
		* 成功并登记所有权，之后既不会重试、也还原不了。两种模式都以读回为准。
		*
		* @param entry - 目标 entry。
		* @param value - 要写入的组件。
		* @param target - 目标 slot 与 key（仅用于日志）。
		* @param tag - 日志前缀。
		* @param phase - 写入阶段（包裹 / 还原），只影响日志文案。
		* @returns 写入确实生效时为真。
		*/
		function assignComponent(entry, value, target, tag, phase) {
			const label = `${target.slot}${target.key === void 0 ? "" : `:${target.key}`}`;
			const consequence = phase === "包裹" ? "插件在该位置不生效" : "该位置的包裹未能恢复";
			try {
				entry.component = value;
			} catch (error) {
				console.error(`${tag} 无法${phase} ${label} 的 component（entry 可能被冻结），${consequence}`, error);
				return false;
			}
			if (entry.component !== value) {
				console.error(`${tag} 无法${phase} ${label} 的 component（写入被静默丢弃，entry 可能被冻结），${consequence}`);
				return false;
			}
			return true;
		}
		/**
		* 登记一个 owner。
		* @param entry - 目标 entry。
		* @param record - 新的 owner 记录。
		*/
		function pushOwner(entry, record) {
			const stack = ownerStacks.get(entry) ?? [];
			stack.push(record);
			ownerStacks.set(entry, stack);
		}
		/**
		* 释放一个 owner：只移除它自己的记录。
		*
		* 若它正好是当前 owner（栈末尾），回退到**前一个活跃 owner** 的包裹；没有
		* 活跃 owner 时才恢复官方组件。若 component 已被第三方改写，保留第三方写入
		* （与既有语义一致：不覆盖别人的修改）。
		*
		* @param entry - 目标 entry。
		* @param record - 要释放的 owner 记录。
		* @param target - 目标 slot 与 key。
		* @param tag - 日志前缀。
		*/
		function releaseOwner(entry, record, target, tag) {
			const stack = ownerStacks.get(entry);
			if (stack === void 0) return;
			const index = stack.indexOf(record);
			if (index < 0) return;
			stack.splice(index, 1);
			if (stack.length === 0) ownerStacks.delete(entry);
			if (index !== stack.length) return;
			if (entry.component !== record.wrapper) return;
			const previous = stack.length === 0 ? void 0 : stack[stack.length - 1];
			assignComponent(entry, previous === void 0 ? record.original : previous.wrapper, target, tag, "还原");
		}
		/**
		* 在目标 entry 上原地替换 component。
		*
		* 幂等与所有权：
		*  - 同一 `inner` 不会被**叠加**包裹两次；
		*  - 若 `entry.component` 已经是本插件此前某个实例的包裹，本次调用**接管**
		*    所有权（登记为新的当前 owner）并返回受记录保护的还原函数，而不是返回
		*    NOOP 放任旧实例稍后把包裹撤掉；
		*  - dispose 顺序任意：只有最后一个 owner 离开才恢复官方组件。
		*
		* 安全：entry 不存在、组件不可包裹、赋值被拒或被静默丢弃时都不抛错，只返回
		* NOOP 或记录警告。写入 `entry.component` 的是官方 Inner 的回退边界（见
		* `wrap-error-boundary.tsx`），插件渲染失败时自动退回官方组件。
		*
		* @param entries - 当前 slot 的全部注册项（来自 `ctx.slots.entries(slot)`）。
		* @param target - 目标 slot 与 key。
		* @param make - 包装器工厂。
		* @param tag - 日志前缀，便于定位是哪个包裹点失败。
		* @returns 还原函数；未发生包裹时返回空操作。
		*/
		function wrapEntry(entries, target, make, tag) {
			const entry = entries.find((candidate) => target.key === void 0 || candidate.options.key === target.key);
			if (entry === void 0) return NOOP$1;
			const current = entry.component;
			if (wrappedComponents.has(current)) {
				const record = {
					wrapper: current,
					original: wrappedComponents.get(current)
				};
				pushOwner(entry, record);
				return () => releaseOwner(entry, record, target, tag);
			}
			const inner = current;
			if (!isWrappable(inner)) {
				console.warn(`${tag} 无法包裹 ${target.slot}${target.key === void 0 ? "" : `:${target.key}`}：组件不可包裹，插件在该位置不生效`);
				return NOOP$1;
			}
			let outer;
			try {
				outer = make(inner);
			} catch (error) {
				console.error(`${tag} 构造 ${target.slot} 包装器失败，插件在该位置不生效`, error);
				return NOOP$1;
			}
			if (!isWrappable(outer)) {
				console.error(`${tag} 为 ${target.slot} 构造的包装器不是组件，插件在该位置不生效`);
				return NOOP$1;
			}
			let boundary;
			try {
				boundary = withInnerFallback(inner, outer);
			} catch (error) {
				console.error(`${tag} 构造 ${target.slot} 回退边界失败，插件在该位置不生效`, error);
				return NOOP$1;
			}
			if (!assignComponent(entry, boundary, target, tag, "包裹")) return NOOP$1;
			wrappedComponents.set(boundary, inner);
			const record = {
				wrapper: boundary,
				original: inner
			};
			pushOwner(entry, record);
			return () => releaseOwner(entry, record, target, tag);
		}
		/** 空操作。 */
		const NOOP$1 = () => {};
		//#endregion
		//#region src/client/install-wrappers.ts
		/** 包裹目标：flow（single slot，无 key）。 */
		const FLOW_TARGET = { slot: "conversation.chat.flow" };
		/** 包裹目标：assistant-step（keyed slot）。 */
		const ASSISTANT_TARGET = {
			slot: "conversation.chat.node",
			key: "assistant-step"
		};
		/** 包裹目标：tool-call（keyed slot）。 */
		const TOOL_TARGET = {
			slot: "conversation.chat.node",
			key: "tool-call"
		};
		/**
		* 在 slot 变化后重新尝试包裹，直到三个目标都成功。
		*
		* 包裹必须等官方 entry 注册之后才能进行，而插件激活顺序与 slot 注册顺序
		* 没有硬保证，因此这里订阅 `slots/changed` 做重试。每次事件后重新读取
		* `ctx.slots.entries(...)`，因为 entry 数组会在注册变化时被替换。
		* @param ctx - 客户端 context。
		* @param components - 三个目标各自的组件实现。
		* @param tag - 日志前缀。
		* @returns 还原全部包裹并停止监听的函数。
		*/
		function installWrappers(ctx, components, tag = "[dsh-auto-expand]") {
			/**
			* 已安装记录：target id → 当前 entry、写后组件与还原闭包。
			*
			* 不能用一个只增不减的 `done` 集合：槽位条目可能被重建（新对象、组件回到
			* 官方实现），那时必须释放旧闭包并重新包裹；否则 `slots/changed` 来了也会
			* 被当成「已完成」跳过，自动展开静默失效。
			*
			* 按 target 管理当前 restore：替换/重建时释放旧闭包，避免旧 entry 的
			* 所有者记录无限累积。
			*/
			const installed = /* @__PURE__ */ new Map();
			/**
			* Step 0 诊断：`tool-call` 包裹的生效报告只打印一次。
			*
			* 为什么需要它：`wrapEntry` 在 entry 不存在、组件不可包裹、或 entry 被
			* 上游冻结时，都会**静默**降级为 NOOP（刻意设计——绝不让 DSH 崩溃）。
			* 但这意味着「插件不生效」与「官方行为」在真机上一模一样。
			*
			* 注意：它**只控制日志**。每次 `sync` 都必须重新 attempt tool，否则 tool
			* 条目单独重建后永远不会再被包裹（日志标志把重试一起短路了）。
			*/
			let toolReportDone = false;
			/**
			* 释放一条安装记录（best-effort）。
			* @param record - 要释放的记录。
			*/
			const release = (record) => {
				try {
					record.restore();
				} catch (error) {
					console.error(`${tag} 释放包裹失败（继续清理其余目标）`, error);
				}
			};
			/**
			* 尝试包裹一个目标。
			* @param id - 去重标识。
			* @param target - slot 名与可选 key。
			* @param make - 包装器工厂。
			* @returns 该目标是否已包裹（本次成功，或此前已成功）。
			*/
			const attempt = (id, target, make) => {
				const entries = ctx.slots.entries(target.slot);
				const entry = entries.find((candidate) => target.key === void 0 || candidate.options.key === target.key);
				if (entry === void 0) return false;
				const record = installed.get(id);
				if (record !== void 0 && record.entry === entry && record.component === entry.component) return true;
				if (record !== void 0) {
					release(record);
					installed.delete(id);
				}
				const restore = wrapEntry(entries, target, make, tag);
				if (restore === NOOP$1) return false;
				installed.set(id, {
					entry,
					component: entry.component,
					restore
				});
				return true;
			};
			const sync = () => {
				attempt("flow", FLOW_TARGET, () => components.flow);
				attempt("assistant", ASSISTANT_TARGET, () => components.assistant);
				if (attempt("tool", TOOL_TARGET, components.tool) && !toolReportDone) {
					toolReportDone = true;
					console.info(`${tag} tool-call 包裹已生效（Step 0 诊断：未出现此行即表示包裹被静默降级）`);
				}
				for (const target of components.extra ?? []) attempt(target.id, {
					slot: target.slot,
					...target.key === void 0 ? {} : { key: target.key }
				}, target.make);
			};
			sync();
			const retrySlots = /* @__PURE__ */ new Set([
				FLOW_TARGET.slot,
				ASSISTANT_TARGET.slot,
				...(components.extra ?? []).map((target) => target.slot)
			]);
			const off = ctx.on("slots/changed", (key) => {
				if (retrySlots.has(key)) sync();
			});
			return () => {
				off();
				for (const record of installed.values()) release(record);
				installed.clear();
			};
		}
		//#endregion
		//#region src/client/contract/chat-contract.ts
		/** 位置深度表（与官方同值）。 */
		const DEPTH = {
			exchange: 0,
			input: 1,
			turn: 2,
			process: 3
		};
		/**
		* 克隆自 `contract/group-tree.ts:35-37`。
		*
		* 判断 Node 是否位于某个分组树位置或其外层。
		* @param node - Chat Node（只需 groupTree 字段）。
		* @param position - 要比较的分组树位置。
		* @returns Node 的位置是 `position` 或更外层。
		*/
		function isAtOrOutside(node, position) {
			return node.groupTree !== void 0 && DEPTH[node.groupTree] <= DEPTH[position];
		}
		/**
		* 克隆自 `contract/turn-process.ts:53-58`。
		*
		* 让进行中、已停止、已失败的 Turn 保持展开。
		* @param node - 承载所属 Turn 的 Node。
		* @returns 整轮折叠是否不可用。
		*/
		function turnProcessAlwaysOpen(node) {
			const location = node?.location;
			if (location?.kind !== "turn" && location?.kind !== "step") return false;
			const reason = location.turn.end?.data.reason.kind;
			return location.turn.status === "open" || reason === "aborted" || reason === "interrupted" || reason === "error";
		}
		/**
		* 克隆自 `stores.ts:21-26`。
		*
		* 读取某个 Turn 的手动展开选择。
		* @param state - Chat store 快照。
		* @param turn - 所属 Turn。
		* @returns 该 Turn 的存储条目（若存在）。
		*/
		function storedTurnProcessEntry(state, turn) {
			return state.turnProcesses.find((entry) => entry.turn === turn);
		}
		/**
		* 克隆自 `stores.ts:36-44`。
		*
		* 一个可折叠 Turn 的 process 是否展开：读者对当前回答代际的选择优先；
		* 否则最新已完成的 Turn 保持展开直到下一次输入，更早的 Turn 折叠。
		* @param state - Chat store 快照。
		* @param spec - 该 Turn 的 process 规格。
		* @param defaultOpen - 该 Turn 是否豁免自动折叠。
		* @returns 生效的展开状态。
		*/
		function turnProcessOpen(state, spec, defaultOpen) {
			const stored = storedTurnProcessEntry(state, spec.turn);
			if (stored === void 0 || stored.answerStep !== (spec.answerStep ?? 0)) return defaultOpen;
			return stored.collapsed !== true;
		}
		/**
		* 克隆自 `contract/assistant-content.ts`（0.2.2-rc.1 新增）。
		*
		* 判断助理块里是否有面向用户的回复，而不是只有思考或工具调用协议内容。
		* 供 `foldedReplies` 决定哪些行留在整轮折叠之外。
		* @param blocks - 助理内容块。
		* @returns 是否含有可见的回复内容。
		*/
		function hasAssistantReplyContent(blocks) {
			return blocks.some((block) => {
				if (block.kind === "reasoning" || block.kind === "tool-call") return false;
				if (block.kind === "text") return block.text.trim() !== "";
				return true;
			});
		}
		//#endregion
		//#region src/client/disclosure-reset-context.ts
		/**
		* 外层 Turn 的 disclosure 重置版本，供内层行（思考行、工具行）订阅。
		*
		* ## 为什么需要这条通道
		*
		* 官方 `ChatNodeSeat` 在 process 被隐藏且正在收起时递增 `disclosureReset`，
		* 官方 `useDisclosure` 检测版本变化即重置（rc.4 `ChatNodeSeat.tsx` 的 disclosureReset 消费）。
		* 本插件把内层行的 disclosure 换成了 `useAutoDisclosure`，若不订阅这个版本，
		* 用户手动展开的思考/工具行在整轮折叠再展开后**不会**回到官方的折叠态。
		*
		* 这是真实语义缺口，不是有意差异：官方的 reset 是给「临时展开」兜底的，
		* 那个上下文消失后状态本就该复位。
		*
		* ## 为什么用 Context 而不是 props
		*
		* 官方的 `UseDisclosure` 契约是**无参调用**（rc.4 `contract/slots.ts:178`），
		* `AutoReasoningRow` 与 `useAutoToolDisclosure` 都深埋在官方组件树里，拿不到
		* 调用它的那一行的任何数据。Context 是在不克隆官方组件的前提下，把版本送到
		* 两处的唯一通道。
		*
		* 契约与语义：
		* - `resetVersion` 变化清空**所有**人工 override（手动展开与手动收起，不区分
		*   来源），随后按**当前** `autoOpen` 重新派生；
		* - 无 Provider 时版本恒为 `0`：没有外层 Turn 座位就不会有官方 reset；
		*   内层行的手动 override 只在 reset 代次变化时清除（还包括组级三维收起
		*   的 `rowResetVersion`），`autoOpen` 翻转本身不会抢回用户的手动选择。
		*
		* ## 与官方 `useDisclosure` 的差异（有意）
		*
		* 官方 reset 是**强制折叠**：`useDisclosure` 直接回到 `expanded = false`。
		* 本插件把 reset 视为「丢弃人工覆盖」，随后按**当前** `autoOpen` 重新派生：
		* 若该行此刻仍处于自动展开窗口（当前轮、组展开、最新一批/最新一条），
		* 它保持展开，而不是被强制收起。因此「整轮折叠再展开」之后，两边的可见
		* 时间点可能不同——插件的行要等自动判据本身把它收起。
		*
		* 共同点是**人工覆盖被清除**、内层行不再与自动策略分叉。这样取舍是因为
		* 官方 reset 的原意是「临时上下文消失后复位」，而手动展开的当前轮内容正是
		* 用户正在看的工作，强制折叠会与「保持当前工作可见」的目标冲突。
		*
		* ## 为什么默认值是 `undefined`
		*
		* `SnapshotStore` 由官方 `@deepseek-ai/dsh-client-store` 提供，而该包的引擎
		* 依赖（`zustand`）只在宿主侧可用；测试进程加载不到它（见
		* `tests/disclosure-reset.spec.mjs` 的替身说明）。因此本模块只做**类型**导入，
		* 运行时不需要任何包即可工作。
		*/
		/**
		* 外层 Turn 的 disclosure 重置版本存储。
		*
		* `AutoNodeSeat` 把自己已有的 `disclosureReset` 放进 Provider；两条内层链路
		* 通过 {@link useDisclosureResetVersion} 订阅。
		*/
		const DisclosureResetContext = (0, react.createContext)(void 0);
		/** 无 Provider 时的订阅：永不通知。 */
		function subscribeNothing() {
			return () => {};
		}
		/** 无 Provider 时的版本读取。 */
		function readZero() {
			return 0;
		}
		/**
		* 订阅当前外层 Turn 的 disclosure 重置版本。
		*
		* 版本变化会触发订阅组件重渲染；`useAutoDisclosure(autoOpen, resetVersion)`
		* 据此清空人工覆盖并按当前 `autoOpen` 重新派生。
		* @returns 当前重置版本；无外层座位时为 `0`。
		*/
		function useDisclosureResetVersion() {
			const store = (0, react.useContext)(DisclosureResetContext);
			return (0, react.useSyncExternalStore)(store?.subscribe ?? subscribeNothing, store?.getSnapshot ?? readZero, store?.getSnapshot ?? readZero);
		}
		//#endregion
		//#region src/client/turn-auto-open-context.ts
		/**
		* 当前节点所属 Turn 是否仍处于打开状态。
		*
		* 顶层独立提示行（turn-trigger / model-retry）不在操作组内，没有
		* GroupOpenContext 的 `auto` 窗口可用。AutoNodeSeat 已按官方规则算出
		* `turnOpen`，这里只把它下发给这两类行：仅当前活跃轮自动展开，历史轮
		* 保持官方折叠。默认值 false 保证没有 Provider 时不会误展开。
		*/
		/** 当前节点所属 Turn 是否仍打开；仅由 AutoNodeSeat 提供。 */
		const TurnAutoOpenContext = (0, react.createContext)(false);
		//#endregion
		//#region src/client/flow/flow-utils.ts
		/**
		* 克隆自 `chat/step-process.ts`：判断 Turn 的步骤是否以操作组标题展示。
		* @param grouping - 工作细节模式的分组策略。
		* @param turnOpen - Turn 是否仍在运行。
		* @param deferCollapse - 最近完成的 Turn 是否保持平铺直到下一次输入。
		* @returns 使用操作组标题时为真。
		*/
		function stepRunsGrouped(grouping, turnOpen, deferCollapse) {
			return grouping === "collapsed" || grouping === "history" && !turnOpen && !deferCollapse;
		}
		/**
		* 克隆自 `chat/render-entry.ts`（16 行）。
		*
		* 为两种分组引用生成稳定的 React key。切换展示模式时 key 不变，
		* 这是滚动位置与组件身份保持稳定的前提。
		* @param entry - 与展示模式无关的渲染引用。
		* @returns 无冲突的 React key。
		*/
		function chatRenderKey(entry) {
			switch (entry.kind) {
				case "node": return JSON.stringify([
					"node",
					entry.key,
					entry.groupPart ?? null
				]);
				case "group": return JSON.stringify(["group", entry.key]);
				default: throw new Error(`未知的 RenderEntry：${JSON.stringify(entry)}`);
			}
		}
		/**
		* 克隆自 `chat/flow-motion.ts:98-100`。
		*
		* 判断一行是否已隐藏或正在折叠。`ChatNodeSeat` 用它决定何时重置内层 disclosure。
		* @param element - 受 Turn 级可见性控制的元素。
		* @returns 已有 hidden 属性或折叠过渡未完成。
		*/
		function hiddenOrCollapsing(element) {
			return element.hasAttribute("hidden") || element.dataset.chatMotion === "collapse";
		}
		/**
		* 克隆自 `chat/step-process.ts`（28 行）。
		*
		* 用已关闭 group 的前三个活动类别组合本地化标题，不显示计数。
		* @param summary - 该区间的排名活动与阶段证据。
		* @param t - Chat 命名空间翻译函数。
		* @returns 次级 disclosure 的标题。
		*/
		function processTitle(summary, t) {
			const labels = summary.counts.slice(0, 3).map(({ kind }) => t(`message.stepProcess.done.${kind}`));
			const first = labels[0];
			if (first === void 0) return t("message.stepProcess.done.thinking");
			const continuation = (label) => label.charAt(0).toLowerCase() + label.slice(1);
			const second = labels[1];
			if (second === void 0) return first;
			if (labels.length === 2) {
				const prefix = t("message.stepProcess.sharedPrefix");
				return t("message.stepProcess.joinTwo", {
					first,
					second: continuation(prefix !== "" && first.startsWith(prefix) && second.startsWith(prefix) ? second.slice(prefix.length) : second)
				});
			}
			const title = [first, ...labels.slice(1).map(continuation)].join(t("message.stepProcess.comma"));
			return summary.counts.length > 3 ? t("message.stepProcess.more", { title }) : title;
		}
		/**
		* 克隆自 `chat/step-process.ts`：没有工具运行时的运行中标题。
		* @param summary - 该区间的排名活动与阶段证据。
		* @param t - Chat 命名空间翻译函数。
		* @returns 不带详情的运行中标题。
		*/
		function thinkingTitle(summary, t) {
			const first = summary.counts[0];
			if (first === void 0 || first.kind === "context") return t("message.stepProcess.thinking");
			return t("message.stepProcess.thinkingNext", { title: processTitle(summary, t) });
		}
		/**
		* 克隆自 `chat/message-chrome.ts:54-64`。
		*
		* 生成已运行时长的片段（数字 + 本地化单位）。
		* @param ms - 毫秒；负数归零，小数向下取整。
		* @param t - 提供单位与尾随空格的翻译函数。
		* @returns 按显示顺序排列的数字与单位，无前导零。
		*/
		function formatRunDuration(ms, t) {
			const total = Math.max(0, Math.floor(ms / 1e3));
			const hours = Math.floor(total / 3600);
			const minutes = Math.floor(total / 60) % 60;
			const seconds = total % 60;
			const parts = [];
			if (hours > 0) parts.push({
				text: String(hours),
				numeric: true
			}, {
				text: t("duration.hourUnit"),
				numeric: false
			});
			if (total >= 60) parts.push({
				text: String(minutes),
				numeric: true
			}, {
				text: t("duration.minuteUnit"),
				numeric: false
			});
			parts.push({
				text: String(seconds),
				numeric: true
			}, {
				text: t("duration.secondUnit"),
				numeric: false
			});
			return parts;
		}
		/** 克隆自 `chat/message-chrome.ts:13`：整秒实时时钟的刷新间隔。 */
		const LIVE_RUN_CLOCK_INTERVAL_MS = 1e3;
		//#endregion
		//#region \0dsh-css:src/client/flow/chat-flow.module.css.mjs
		var chat_flow_module_css_default = {
			"flowItem": "fLNFyq_flowItem",
			"running": "fLNFyq_running",
			"running-enters-slot": "fLNFyq_running-enters-slot",
			"runningContent": "fLNFyq_runningContent",
			"runningDivider": "fLNFyq_runningDivider",
			"runningIcon": "fLNFyq_runningIcon",
			"runningText": "fLNFyq_runningText",
			"runningWhaleAnimated": "fLNFyq_runningWhaleAnimated",
			"runningWhaleStill": "fLNFyq_runningWhaleStill"
		};
		//#endregion
		//#region src/client/flow/AutoNodeSeat.tsx
		/**
		* 克隆自 `chat/ChatNodeSeat.tsx`（189 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（两处）：
		*   - 由 `AutoFlow` 分发到本插件自己的 `AutoAssistantNodeView`（在 `renderSlot`
		*     的 fallback 里），而不是官方 `AssistantNodeView`。
		*   - 把官方 `disclosureReset` 通过 `DisclosureResetContext` 提供给内层行
		*     （思考行与工具行），使整轮折叠再展开时人工覆盖被清除。
		*
		* 其余逻辑逐字保留，包括第一层（整轮折叠）的全部判定、`disclosureReset`
		* 机制、以及 `data-*` 属性。第一层不属本插件范围，必须与官方完全一致。
		*/
		/** 取 Node 所属 Turn 的数据存储。 */
		function turnDataOf(node) {
			const location = node?.location;
			return location?.kind === "turn" || location?.kind === "step" ? location.turn.data : void 0;
		}
		/** 取 Node 所属 Turn 编号。 */
		function turnOf(node) {
			const location = node?.location;
			return location?.kind === "turn" || location?.kind === "step" ? location.turn.turn : void 0;
		}
		/**
		* 订阅、应用 Turn 级可见性，并按稳定的 Context key 分发。
		*
		* 策略读取只选择本座位自己的结论，因此模式变化只重渲染可见性真正改变的座位。
		*/
		const AutoNodeSeat = (0, react.memo)(function AutoNodeSeat({ nodeKey, groupPart, useChatNode, useChatNodeProcess, usePresentation, cwd, openFile, inspectCall, inspectRequest, forkAt, loadImage, useStore, actions, renderSlot, t, useChatNodeBottom, deferCollapse, useGroupAction }) {
			const bottom = useChatNodeBottom(nodeKey);
			const node = useChatNode(nodeKey);
			const routedNode = node;
			const turn = turnOf(routedNode);
			const processPresentation = useChatNodeProcess(nodeKey);
			const processSpec = processPresentation?.spec;
			const storedOpen = useStore((state) => processSpec !== void 0 && turnProcessOpen(state, processSpec, bottom === true && deferCollapse));
			const liveProcess = processPresentation !== void 0 && !processPresentation.turnClosed;
			const interleavedInput = processPresentation?.hasInterleavedInput === true;
			const alwaysOpen = liveProcess || interleavedInput || turnProcessAlwaysOpen(routedNode);
			const processOpen = alwaysOpen || storedOpen;
			const setOpen = (0, react.useCallback)((open) => {
				if (processSpec !== void 0 && !alwaysOpen) actions.setTurnProcessOpen(processSpec.turn, processSpec.answerStep ?? 0, open);
			}, [
				actions,
				processSpec,
				alwaysOpen
			]);
			const foldCompleted = usePresentation((policy) => policy.foldCompletedTurns);
			const keepReplies = usePresentation((policy) => policy.foldedReplies === "all");
			const processWindowReady = processSpec !== void 0 && processPresentation !== void 0 && foldCompleted && processPresentation.turn === processSpec.turn && (processPresentation.turnStarted || processPresentation.turnClosed);
			const replyRow = keepReplies && routedNode?.kind === "assistant-step" && groupPart !== "reasoning" && hasAssistantReplyContent(routedNode.data.blocks);
			const processMember = routedNode !== void 0 && processWindowReady && !replyRow && !isAtOrOutside(routedNode, "turn") && routedNode.anchorSeq >= processSpec.processStartSeq && (liveProcess || processSpec.answerAnchorSeq === null || routedNode.anchorSeq < processSpec.answerAnchorSeq || groupPart === "reasoning" && routedNode.kind === "assistant-step" && routedNode.data.step === processSpec.answerStep);
			const processAnswer = routedNode !== void 0 && processWindowReady && !liveProcess && groupPart !== "reasoning" && routedNode.kind === "assistant-step" && routedNode.data.step === processSpec.answerStep;
			const ownsDisclosure = routedNode?.kind === "turn-process" || processAnswer || replyRow;
			const foldable = processWindowReady && (liveProcess || processMember || ownsDisclosure);
			const turnProcess = (0, react.useMemo)(() => processSpec === void 0 ? void 0 : {
				spec: processSpec,
				foldable,
				hasContent: !interleavedInput && (processSpec.inlineReasoning || (keepReplies ? processPresentation?.hasNonReplyProcess === true : processPresentation?.hasExternalProcess === true)),
				open: processOpen,
				setOpen
			}, [
				foldable,
				interleavedInput,
				keepReplies,
				processOpen,
				processSpec,
				processPresentation?.hasExternalProcess,
				processPresentation?.hasNonReplyProcess,
				setOpen
			]);
			const processHidden = routedNode?.kind === "turn-process" && foldCompleted && !foldable || foldable && processMember && !processOpen;
			const revealProcess = (0, react.useCallback)(() => {
				if (processMember) setOpen(true);
			}, [processMember, setOpen]);
			const truncatedLabel = (0, react.useCallback)((total) => t("json.truncated", { total }), [t]);
			const wrapperRef = useGroupAction(processHidden, revealProcess);
			const [disclosureReset] = (0, react.useState)(() => (0, _deepseek_ai_dsh_client_store.createSnapshotStore)(0));
			const turnData = turnDataOf(routedNode);
			const hookContext = (0, react.useMemo)(() => ({
				turnData,
				disclosureReset,
				useGroupAction,
				usePresentation
			}), [
				turnData,
				disclosureReset,
				useGroupAction,
				usePresentation
			]);
			(0, react.useEffect)(() => {
				if (processMember && processHidden && wrapperRef.current !== null && hiddenOrCollapsing(wrapperRef.current)) disclosureReset.set(disclosureReset.getSnapshot() + 1);
			}, [
				processMember,
				processHidden,
				wrapperRef,
				disclosureReset
			]);
			const turnOpen = routedNode?.location.kind === "turn" || routedNode?.location.kind === "step" ? routedNode.location.turn.status === "open" : false;
			const stepRunsGroupedHere = usePresentation((policy) => stepRunsGrouped(policy.stepGrouping, turnOpen, bottom === true && deferCollapse));
			const owner = (0, react.useMemo)(() => node === void 0 ? null : {
				...groupPart === void 0 ? {} : { groupPart },
				cwd,
				openFile,
				inspectCall,
				inspectRequest,
				forkAt,
				loadImage,
				turnProcess,
				stepRunsGrouped: stepRunsGroupedHere
			}, [
				node,
				groupPart,
				cwd,
				openFile,
				inspectCall,
				inspectRequest,
				forkAt,
				loadImage,
				turnProcess,
				stepRunsGroupedHere
			]);
			if (routedNode === void 0 || owner === null) return null;
			const routedOwner = {
				...owner,
				node: routedNode
			};
			const flowKey = groupPart === void 0 || groupPart === "response" ? routedNode.key : JSON.stringify([routedNode.key, groupPart]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				ref: wrapperRef,
				className: chat_flow_module_css_default.flowItem,
				"data-chat-anchor-key": flowKey,
				"data-chat-flow-key": flowKey,
				"data-chat-paging-anchor": routedNode.kind !== "turn-process" || void 0,
				"data-chat-node-key": routedNode.key,
				"data-chat-group-part": groupPart,
				"data-chat-flow-kind": routedNode.kind,
				"data-chat-turn": turn,
				"data-turn-process-member": processMember || void 0,
				"data-turn-process-hidden": processHidden || void 0,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(DisclosureResetContext.Provider, {
					value: disclosureReset,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TurnAutoOpenContext.Provider, {
						value: turnOpen,
						children: renderSlot("conversation.chat.node", routedOwner, {
							entryKey: routedNode.kind,
							hookContext,
							fallback: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.JsonBlock, {
								label: t("message.unknownSurface", { type: routedNode.kind }),
								payload: routedNode.data,
								truncatedLabel
							})
						})
					})
				})
			});
		});
		//#endregion
		//#region src/client/auto-disclosure.ts
		/**
		* 自动状态 + 手动覆盖的 disclosure。
		*
		* 自动判据只影响仍跟随自动的行；用户一旦手动操作，其 override 会跨自动翻转保留。
		* 只有 resetVersion 变化代表的一次性 reset 才能清除 override。
		*
		* 为什么用派生态而非 useEffect：`useEffect` 会在 reset 后先渲染一帧旧状态，
		* 视觉上是一次闪烁。渲染期 setState 会让 React 立即重跑本组件，不产生额外帧。
		* 这与 `ui-renderer` 的 `useMaybeIncarnation`（scoped-slots.tsx:737-765）同源。
		*/
		/**
		* 跟随自动状态的 disclosure，允许用户覆盖，并仅在 reset 代次变化时清除覆盖。
		*
		* @param autoOpen - 当前"应当处于"的自动状态。
		* @param resetVersion - 一次性 reset 代次；只有值变化才清除手动 override。
		* @returns 当前展开状态、是否仍跟随自动，以及用户操作。
		*/
		function useAutoDisclosure(autoOpen, resetVersion = 0) {
			const [seenResetVersion, setSeenResetVersion] = (0, react.useState)(resetVersion);
			const [override, setOverride] = (0, react.useState)(void 0);
			if (resetVersion !== seenResetVersion) {
				setSeenResetVersion(resetVersion);
				setOverride(void 0);
			}
			const open = override ?? autoOpen;
			const setOpen = (0, react.useCallback)((next) => {
				setOverride(next);
			}, []);
			const toggle = (0, react.useCallback)(() => {
				setOverride((prev) => !(prev ?? autoOpen));
			}, [autoOpen]);
			return {
				open,
				following: override === void 0,
				setOpen,
				toggle
			};
		}
		//#endregion
		//#region src/client/collapse-timing.ts
		/**
		* 全部时机取值，顺序 = 下拉展示顺序 = 收起由早到晚。
		*
		* 思考行与工具行**共用这一份**：两者的坐标齐全，四个时机都成立。
		* Host 侧的 schema 也用它，从而两端不可能出现取值集合不一致。
		*/
		const COLLAPSE_TIMINGS = [
			"self",
			"next-call",
			"next-node",
			"group"
		];
		/**
		* 判断某行所属节点是否属于所属操作组的**最新一批**（按 `step`）。
		*
		* 这是「下一批操作出现时」用的批次级判据：同一次模型输出里并行发起的多个
		* 操作共享同一个 `step`，因此它们会被判定为同一批、**一起**保持展开。
		*
		* 用 `>=` 而不是 `==`：组内最新 `step` 单调不减，正常流程下两者等价；但成员
		* 列表暂时不完整时 `>=` 只会多展开、不会误收，是安全的一侧。
		*
		* `latestStep === undefined`（空组、或尚未拿到成员）时**视为最新**：
		* 拿不到信息时保守地保持展开，而不是错误地收起。
		*
		* `step === undefined`（本行坐标未知）时同样**视为最新**：`result` 重挂载后
		* 若 `location` 也不可用，本行就没有批次坐标。把它当成 `0` 会立刻判成
		* 「非最新」而收起——那不是保守的一侧。未知只能 fail-open。
		* @param step - 该行所属节点的 `step`（模型输出轮次）；未知时为 `undefined`。
		* @param latestStep - 所属操作组最新成员的 `step`。
		* @returns 是否属于最新一批。
		*/
		function isLatestStep(step, latestStep) {
			return latestStep === void 0 || step === void 0 || step >= latestStep;
		}
		/**
		* 判断某行所属节点是否为所属操作组的**最新一条已开始的操作**（按 `anchorSeq`）。
		*
		* 这是「下一条操作出现时」用的操作级判据：只有组内**已开始**的成员里
		* `anchorSeq` 最大的那一条展开；下一条开始执行时，前一条立刻收起。
		* 已经做完但还没有后续操作接手的，保持展开（`anchorSeq` 不变，判据仍为真）。
		*
		* `latestAnchorSeq === undefined` 时同样**视为最新**——与 {@link isLatestStep}
		* 保持一致：信号缺失时不要误收用户正在看的内容。
		* @param anchorSeq - 该行所属节点的 `anchorSeq`（节点序号）。
		* @param latestAnchorSeq - 所属操作组**最新一条已开始**成员的 `anchorSeq`（`GroupOpenContext.latestStartedAnchorSeq`）。
		* @returns 是否是最新一条已开始的操作。
		*/
		function isLatestAnchor(anchorSeq, latestAnchorSeq) {
			return latestAnchorSeq === void 0 || anchorSeq >= latestAnchorSeq;
		}
		/**
		* 从一个 Chat 节点里取出它的 `step`（模型输出轮次）。
		*
		* ## 读取顺序（关键）
		*
		* | # | 来源 | 说明 |
		* |---|---|---|
		* | 1 | `node.location` 的 `kind === 'step'` → `location.step.step` | 引擎给的稳定坐标，**`result` 阶段仍存在** |
		* | 2 | `assistant-step → data.step` / `tool-call → data.root.step` | `start` 阶段的回退 |
		* | 3 | 未知 | 返回 `undefined`，由 {@link isLatestStep} 做 fail-open |
		*
		* ## 为什么 location 优先
		*
		* 上游把工具调用的生命周期分成三段（`ToolCallBlock`）：
		*
		* | 节点 | `data.root` |
		* |---|---|
		* | `preparing` | `PreparingToolCall`（有 `step`） |
		* | `start` | `StartedToolCall`（有 `step`） |
		* | `result` | `ToolResultNode`（**没有 `step`**） |
		*
		* 因此工具一进入 `result` 阶段，`data.root.step` 就消失。`location` 由引擎按
		* 事件在 Session 层级里的位置解析（`tool/result` 事件仍落在它所属的 step
		* 里），所以同一节点的 step 在整个生命周期内、以及卸载重挂载之后都保持稳定。
		*
		* 其它节点（`user`、`turn-trigger`、`context` 等）没有 step，返回 `undefined`。
		* @param node - 任意 Chat 节点，或 undefined。
		* @returns 该节点的 step；不适用或未知时为 undefined。
		*/
		function stepOfNode(node) {
			if (node === null || typeof node !== "object") return void 0;
			const record = node;
			const location = record.location;
			if (location !== null && typeof location === "object" && location.kind === "step") {
				const step = location.step?.step;
				if (typeof step === "number") return step;
			}
			if (record.kind === "assistant-step") {
				const step = record.data?.step;
				return typeof step === "number" ? step : void 0;
			}
			if (record.kind === "tool-call") {
				const step = record.data?.root?.step;
				return typeof step === "number" ? step : void 0;
			}
		}
		/**
		* 判断「一条操作」是否**已经开始执行**（工具行侧）。
		*
		* 上游把工具调用的生命周期分成三段（`ToolCallBlock`）：
		*
		* | 阶段 | 含义 | 是否已开始 |
		* |---|---|---|
		* | `preparing` | 参数还在流式输出，尚未派发 | **否** |
		* | `start` | `tool/call` 已到达，正在执行 | 是 |
		* | `result` | `tool/result` 已到达，执行完毕 | 是 |
		*
		* 这个区分是「下一条操作出现时」能正确工作的前提：同一次模型输出里的多条
		* 工具在**流式阶段就全部建好了节点**，若把 `preparing` 也算作「已出现」，
		* 它们会从第一帧起就互相取代，最后只剩节点序号最大的那条能展开。
		*
		* ## 未知阶段必须 fail-**closed**
		*
		* 判据只认两个**合法**的已开始形态：`phase === 'start'`，或带 `kind` 的
		* `result` 节点。早先的写法是 `phase !== 'preparing'`——任何不认识的 phase
		* （上游新增阶段、字段缺失、损坏的存档）都会**直接算作已开始**，于是
		* 「未开始的行不展开」这条门在未知阶段上静默失效。未知阶段没有证据表明
		* 操作已经派发，只能保守地算作「未开始」。
		*
		* 注意这与**坐标**的未知不同：坐标未知走 fail-open（{@link isLatestStep}），
		* 因为「拿不到信息」时多展开是安全的一侧，而「未开始」的误判会弹出还没轮到
		* 的行。
		* @param root - `node.data.root`（工具根调用块），可为 undefined。
		* @returns 是否已经开始执行。
		*/
		function toolStarted(root) {
			if (root === null || typeof root !== "object") return false;
			if ("kind" in root) return root.kind === "tool-result";
			return root.phase === "start";
		}
		/**
		* 从一个 Chat 节点里取出「它**开始执行**时的节点序号」；尚未开始时返回 `undefined`。
		*
		* 这是「下一条操作出现时」用的操作坐标。与 {@link stepOfNode} 的区别：
		*
		* | 坐标 | 表达 | 未开始时 |
		* |---|---|---|
		* | `step` | 批次（同一次模型输出） | 有值 |
		* | 本函数 | 单条操作**实际开始**的先后 | **`undefined`** |
		*
		* 为什么要过滤未开始的：工具节点在**流式阶段**（`preparing`）就被创建，
		* `anchorSeq` 此时已经定死。若直接拿它比较，同一次模型输出派发的多条工具会
		* 在执行前就分出「谁最大」，于是只有序号最大的那条能展开。只把**已开始**的
		* 成员纳入比较，最新者才会随执行推进而前移——这正是「当前跑哪条就展示哪条，
		* 下一条开始执行时上一条才收起」。
		*
		* 两类节点的判定：
		*
		* | 节点类型 | 视为已开始的条件 |
		* |---|---|
		* | `assistant-step` | 一出现即在流式产出内容，恒为已开始 |
		* | `tool-call` | `root` 是合法的 `start` / `result` 阶段（见 {@link toolStarted}；未知 phase 不算） |
		* @param node - 任意 Chat 节点，或 undefined。
		* @returns 已开始时返回该节点的 `anchorSeq`；未开始或不适用时返回 `undefined`。
		*/
		function startedAnchorOfNode(node) {
			if (node === null || typeof node !== "object") return void 0;
			const record = node;
			const anchorSeq = record.anchorSeq;
			if (typeof anchorSeq !== "number") return void 0;
			if (record.kind === "assistant-step") return anchorSeq;
			if (record.kind !== "tool-call") return void 0;
			return toolStarted(record.data?.root) ? anchorSeq : void 0;
		}
		/**
		* 计算所属操作组**最新一批**的 `step`（批次坐标）。
		*
		* 成员坐标走 {@link stepOfNode}——即 location 优先。这保证工具进入 `result`
		* 阶段后组级坐标**不回退**：成员的 `data.root.step` 消失，但 `location` 仍
		* 读出同一个 step。
		*
		* 全部成员都拿不到坐标时返回 `undefined`（由 {@link isLatestStep} 做
		* fail-open）。**不保存历史最大值**：组件重挂载时从当前可证明的坐标重新
		* 派生，宁可保守展开，也不虚构一个过去的值。
		* @param members - 组内成员引用。
		* @param nodeOf - 按 key 取快照节点。
		* @returns 最新一批的 step；无坐标可证明时为 `undefined`。
		*/
		function latestStepOf(members, nodeOf) {
			let latest;
			for (const member of members) {
				const step = stepOfNode(nodeOf(member.key));
				if (step !== void 0 && (latest === void 0 || step > latest)) latest = step;
			}
			return latest;
		}
		/**
		* 计算所属操作组**最新一条已开始的操作**的 `anchorSeq`（操作坐标）。
		*
		* 只统计已开始的成员（{@link startedAnchorOfNode}）：工具节点在流式阶段就
		* 已创建、`anchorSeq` 定死，若把未执行的也算进来，同批多条会在执行前分出
		* 胜负，只有序号最大的那条能展开。
		* @param members - 组内成员引用。
		* @param nodeOf - 按 key 取快照节点。
		* @returns 最新已开始操作的 `anchorSeq`；无已开始成员时为 `undefined`。
		*/
		function latestStartedAnchorOf(members, nodeOf) {
			let latest;
			for (const member of members) {
				const started = startedAnchorOfNode(nodeOf(member.key));
				if (started !== void 0 && (latest === void 0 || started > latest)) latest = started;
			}
			return latest;
		}
		/**
		* 组内某一类可展开行的最新 anchorSeq。
		*
		* 新增的 context/system-prompt 与 command/compaction 行没有「assistant-step /
		* tool-call 的已开始」语义，不能用 {@link latestStartedAnchorOf} 的坐标范围
		* 比较：context 的 anchor 是输入事件 seq，system-prompt 锚定请求前，通常小于
		* 后续 assistant-step 的 firstVisibleSeq；反之只有命令/上下文时该坐标又为
		* undefined，会让所有行都判「最新」。因此每类行只在本类内部比较「谁是最新
		* 一条」，既能让后续同类行取代前一条，也不会被无关类别的锚点误收。
		* @param members - 组内成员引用。
		* @param nodeOf - 按 key 取快照节点。
		* @param kinds - 参与本类比较的 ChatNode kind 集合。
		* @returns 本类最新 anchorSeq；本类尚无成员时为 undefined。
		*/
		function latestAnchorOfKinds(members, nodeOf, kinds) {
			let latest;
			for (const member of members) {
				const node = nodeOf(member.key);
				if (node === null || typeof node !== "object") continue;
				const record = node;
				if (typeof record.kind !== "string" || !kinds.has(record.kind)) continue;
				if (typeof record.anchorSeq !== "number") continue;
				if (latest === void 0 || record.anchorSeq > latest) latest = record.anchorSeq;
			}
			return latest;
		}
		const CONTEXT_ANCHOR_KINDS = /* @__PURE__ */ new Set(["context", "system-prompt"]);
		const COMMAND_ANCHOR_KINDS = /* @__PURE__ */ new Set([
			"command",
			"manual-compaction",
			"compaction"
		]);
		/**
		* 组内上下文/系统提示类行（context、system-prompt）的最新 anchorSeq。
		* @param members - 组内成员引用。
		* @param nodeOf - 按 key 取快照节点。
		* @returns 最新同类 anchorSeq；无成员时为 undefined（由行判据 fail-open）。
		*/
		function latestContextAnchorOf(members, nodeOf) {
			return latestAnchorOfKinds(members, nodeOf, CONTEXT_ANCHOR_KINDS);
		}
		/**
		* 组内命令结果类行（command、manual-compaction、compaction）的最新 anchorSeq。
		* @param members - 组内成员引用。
		* @param nodeOf - 按 key 取快照节点。
		* @returns 最新同类 anchorSeq；无成员时为 undefined（由行判据 fail-open）。
		*/
		function latestCommandAnchorOf(members, nodeOf) {
			return latestAnchorOfKinds(members, nodeOf, COMMAND_ANCHOR_KINDS);
		}
		/**
		* 判断某行此刻是否应处于自动展开状态。
		*
		* 思考行与工具行调用的是同一个函数、同一组字段——两者的差别只在**信号怎么
		* 取**（`done` 是 `!running` 还是 `result` 阶段、`step` 从 `data.step` 还是
		* `location` 派生），不在判据本身。
		* @param input - 收起时机与两个判据信号。
		* @returns 是否自动展开。
		*/
		function autoOpenFor(input) {
			if (!input.enabled) return false;
			switch (input.timing) {
				case "self": return !input.done;
				case "next-call": return input.isLatestNode;
				case "next-node": return input.isLatestBatch;
				case "group": return true;
			}
		}
		//#endregion
		//#region src/client/settings-write.ts
		/**
		* 乐观写入一个开关。
		*
		* 三条规则，缺一条都会留下"显示与实际不一致"或"互相覆盖"的窗口：
		*
		*  1. **没有写入通道就不改本地状态**。否则开关视觉上切换了、Host 从未收到
		*     写入，重启后变回去。
		*  2. **只投影一次**。乐观值通过 `set` 同步到快照后，不再写第二次——
		*     拒绝/抛错都不回滚；Host 拒绝由官方 recovery 对账，传输失败由调用方
		*     的 `syncFrom(form)` 对账。
		*  3. **传输失败不抛出**。调用方是 `void setAutoExpandSetting(...)`，抛出会
		*     变成未捕获的 promise rejection。
		*
		* 已知边界：官方对**传输失败**不做 recovery，也不会再发一次通知。插件不再
		* 用第二次回滚掩盖它，而是在本函数返回 false 后立刻从 form 的当前快照
		* 对账（见 `setAutoExpandSetting`），因此不存在「等下一次通知」的无界窗口。
		*
		* @param store - 本地快照存储。
		* @param form - 官方配置表单；`undefined` 表示没有写入通道。
		* @param field - 字段名。
		* @param value - 目标值。
		* @returns 写入是否被接受（无变化时也算接受）。
		*/
		async function writeOptimistic(store, form, field, value) {
			const previous = store.getSnapshot();
			if (previous[field] === value) return true;
			if (form === void 0) return false;
			store.set({
				...previous,
				[field]: value
			});
			try {
				return await form.set(String(field), value);
			} catch {
				return false;
			}
		}
		//#endregion
		//#region src/client/inspect-button-scope.ts
		/**
		* 全部取值，顺序 = 下拉展示顺序 = **从松到紧**。
		*
		* Host 侧的 schema 也用它，从而两端不可能出现取值集合不一致。
		*/
		const INSPECT_BUTTON_HIDE_SCOPES = [
			"off",
			"current",
			"all"
		];
		/**
		* 按隐藏范围决定**透传给官方组件**的 `inspectCall`。
		*
		* 返回 `undefined` 时，官方会把 `inspect` 也算成 `undefined`，于是按钮、它
		* 预留的那一行高度、以及详情卡右侧给按钮让位的 88px 内边距**一起消失**。
		*
		* 返回原回调时，行为与未安装本插件完全一致。
		*
		* ## 三档
		*
		* | 取值 | 运行中（`autoOpen` 真） | 已收起（`autoOpen` 假） |
		* |---|---|---|
		* | `'off'` | 原回调 | 原回调 |
		* | `'current'` | **`undefined`** | 原回调（交回官方） |
		* | `'all'` | `undefined` | `undefined` |
		*
		* ## 绝不能返回空函数
		*
		* 官方判的是 `inspect !== undefined`，不是「按钮能不能用」。返回一个空函数
		* 会造出一个**渲染出来、点了没反应**的按钮——比不隐藏更糟。
		*
		* @param input - 档位、这一行是否运行中、上游回调。
		* @returns 应透传的回调；`undefined` 表示不渲染按钮。
		*/
		function inspectCallFor(input) {
			if (input.inspectCall === void 0) return void 0;
			switch (input.scope) {
				case "current": return input.autoOpen ? void 0 : input.inspectCall;
				case "all": return;
				default: return input.inspectCall;
			}
		}
		//#endregion
		//#region src/shared/group-height-validation.ts
		/**
		* 操作组高度百分比的共享判据。
		*
		* ## 为什么需要一个共享模块
		*
		* 百分比在三个地方被消费，三处的合法集合**必须逐字相同**：
		*
		*  1. 设置写入边界 `setAutoExpandSetting`（`src/client/settings.ts`）——决定
		*     什么值能**新写进**设置文档；
		*  2. 客户端纯函数 `groupHeight()`——决定什么值能生成内联样式；
		*  3. 设置卡的草稿判定（`settings-card.tsx`）——决定什么输入算「非法」。
		*
		* ⚠️ **Host 设置 schema（`src/index.ts`）故意不在这里**：它由 Loader 在
		* **激活期**解析用户已经存着的文档，在那里拒绝非有限值会让存量
		* `NaN` / `1e308` 直接掐死激活 —— `apply` 不运行、`configForms` 接管不上，
		* 用户连改成 100 的修复入口都没有。Host 只做宽容解析；「新写入必须合法」
		* 由第 1 处守住，存量值的**渲染安全**由第 2 处兜底。
		*
		* 任何一处自己写一份 `Number.isFinite` 判断，另外两处就会出现「Host 接受、
		* 渲染层生成非法 CSS」或「UI 判非法、Host 其实能存」的裂缝。裂缝不报错：
		* 表现只是「设了值却没反应」。
		*
		* ## 为什么是「派生乘法仍有限」的上界
		*
		* 内联样式是 `min(percent*4 px, percent*0.5 vh)`。只要 `percent * 4` 溢出成
		* `Infinity`，整条 CSS 声明就是**无效声明**——浏览器静默忽略，用户看到的是
		* 高度完全没变。
		*
		* `Number.MAX_VALUE / 4` 是「乘以 4 仍有限」的精确边界（除以 4 是指数平移，
		* 可精确表示）。这不是任意产品上界：设计明确禁止编造 1000 / 10000 之类的
		* 上限，只拒绝无法生成合法 CSS 的输入。
		*
		* ## 为什么 UI 测试可以「复述」判据
		*
		* 判据本身是纯数学；`settings-card.tsx` 依赖 React 与 slot 运行时，Node 里
		* 加载不了，因此 `tests/group-height.spec.mjs` 直接消费本模块的谓词复现
		* 草稿判定 —— 消费的是**同一份**实现，不是第二份副本。
		*/
		/**
		* 高度百分比的合法上界：派生乘法（`* 4`）仍有限的精确边界。
		*
		* 多于这个值时 `percent * 4` 会溢出成 `Infinity`，生成的
		* `min(Infinitypx, …)` 是无效声明。
		*/
		const MAX_GROUP_HEIGHT_PERCENT = Number.MAX_VALUE / 4;
		/**
		* 判断一个高度百分比是否合法。
		*
		* 合法 = 非负、有限、且派生乘法（`* 4` / `* 0.5`）仍有限。等价地：
		* `0 <= value <= MAX_GROUP_HEIGHT_PERCENT`。
		*
		* 拒绝的输入与原因：
		*
		* | 输入 | 结果 | 原因 |
		* |---|---|---|
		* | `NaN` | 非法 | 生成 `NaNpx`，浏览器忽略整条声明 |
		* | `±Infinity` | 非法 | 生成 `Infinitypx`，同上 |
		* | `1e308` / `Number.MAX_VALUE` | 非法 | 乘以 4 溢出成 `Infinity` |
		* | 负数 | 非法 | `min(-10px, …)` 是无效声明 |
		* | `null` / 非数值 | 非法 | 不属于数值契约 |
		* | `2.5` | 合法 | `min(10px, 1.25vh)` 是合法 CSS；不设任意产品上界 |
		*
		* @param value - 待判定的百分比（运行时可能来自任意来源）。
		* @returns 合法时为 `true`。
		*/
		function isValidGroupHeightPercent(value) {
			return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_GROUP_HEIGHT_PERCENT;
		}
		//#endregion
		//#region src/client/group-height.ts
		/**
		* 操作组自定义高度的判据（纯函数）。
		*
		* ## 它控制什么
		*
		* 操作组 body 的高度上限写在 `AutoGroupSeat.module.css` 的 `.body` 上：
		*
		* ```css
		* .body          { max-height: min(400px, 50vh); overflow-y: auto; }
		* .body.expanded { max-height: none; overflow-y: visible; }
		* ```
		*
		* 本模块把「组状态 × 用户设置」翻译成一个内联 style，由 `AutoGroupSeat`
		* 贴在 body 上。**组件不再自己判断任何高度逻辑。**
		*
		* ## 为什么不重算 `grouped`
		*
		* 「这一组该不该有上限」是官方算好的：
		*
		* ```ts
		* const capped = grouped && (!deferCompletedTurns || open)
		* ```
		*
		* 本模块**消费** `capped`，不自己推导。官方 detailed 模式下 `capped` 恒假，
		* 若这里重算就会给本应无上限的组强加上限。
		*
		* ## 应用范围三档 × 高度值两态
		*
		* 「自定义高度应用范围」由 {@link GroupHeightMode} 给出（设置页的下拉）：
		*
		* | 值 | 含义 |
		* |---|---|
		* | `'off'` | 当前组与历史组都不写自定义高度 |
		* | `'auto-expand'` | 只在自动展开窗口内生效：总开关开 + 当前组 |
		* | `'all'` | 当前组与历史组都生效，**不受自动展开总开关限制** |
		*
		* 高度值本身只有两个**本质不同**的状态：
		*
		* | 状态 | 含义 |
		* |---|---|
		* | 有上限 | `min(N*4px, N*0.5vh)` |
		* | 无上限 | 内容随对话滚动 |
		*
		* 「官方默认」不是第三种高度状态 —— 它是「有上限」在 `N = 100` 时的特例：
		* `min(100*4px, 100*0.5vh)` 恰好等于官方的 `min(400px, 50vh)`，逐像素相同。
		*
		* 因此 `percent === 100` 时返回 `null`（不写内联样式），完全交给 CSS ——
		* 「100% 等于官方默认」因此是**字面意义上**的等价，不是一个还需要特殊处理的档位。
		*
		* ⚠️ 早先的版本用 `percent: number | null`、以「留空」表示无上限。那让
		* schema 不能加 `.default()`、`read()` 不能写 `??`、类型四处传染 `null` ——
		* 都是**用一个特殊值去补偿缺失的状态槽位**的代价。现在无上限由独立布尔表达，
		* 这些代价全部消失。
		*/
		/** 自定义高度的应用范围（顺序即设置页下拉顺序）。 */
		const GROUP_HEIGHT_MODES = [
			"off",
			"auto-expand",
			"all"
		];
		/**
		* 算出某一组 body 应有的高度。
		*
		* 规则按顺序命中，先命中先返回：
		*
		* | # | 条件 | 结果 |
		* |---|---|---|
		* | 0 | `mode === 'off'` | `null`（关闭自定义高度） |
		* | 1 | `!capped` | `null`（官方本就不设上限） |
		* | 2 | `mode === 'auto-expand' && (!groupAutoExpand \|\| !isCurrent)` | `null`（窗口外 / 历史组不应用） |
		* | 3 | `unlimited` | 无上限，成对给 `overflow-y` |
		* | 4 | 百分比非法 | `null`（交给官方 CSS，不生成无效声明） |
		* | 5 | `percent === 100` | `null`（与官方逐像素相同，不干预） |
		* | 6 | 其他 | `min(percent*4 px, percent*0.5 vh)` |
		*
		* 第 4 条守的是「绝不生成 `NaNpx` / `Infinitypx`」：`1e308 * 4` 溢出成
		* `Infinity`，而 `min(Infinitypx, …)` 是无效声明，浏览器会静默忽略整条规则。
		*
		* 第 5 条是「100% = 官方默认」的实现：不写任何内联样式，让 `.body` 的
		* `min(400px, 50vh)` 原样生效。这样默认状态与未安装插件**完全一致**。
		*
		* @param input - 组状态与当前设置。
		* @returns 内联样式；`null` 表示不写 style，交给 CSS class。
		*/
		function groupHeight(input) {
			if (input.mode === "off") return null;
			if (!input.capped) return null;
			if (input.mode === "auto-expand" && (!input.groupAutoExpand || !input.isCurrent)) return null;
			if (input.unlimited) return {
				maxHeight: "none",
				overflowY: "visible"
			};
			if (!isValidGroupHeightPercent(input.percent)) return null;
			if (input.percent === 100) return null;
			return { maxHeight: `min(${input.percent * 4}px, ${input.percent * .5}vh)` };
		}
		//#endregion
		//#region src/shared/group-collapse.ts
		/**
		* 操作组三维自动收起的共享判据。
		*
		* 本模块是 **Host 与 Client 两个 bundle 的单一数据源**：取值列表、类型与默认值
		* 都在这里定义，`src/index.ts` 与 `src/client/settings.ts` 各自 import，不再复写。
		* 两份 bundle 没有类型系统能把字面量串起来，`contract-consistency` 测试守住
		* 「取值列表只在共享模块里出现一次」。
		*
		* 本模块必须保持**零依赖**（不 import React、不 import Host 服务）：它同时被
		* 浏览器 bundle 与 Node bundle 打包。
		*
		* 语义（设计文档 §8.2）：
		*
		*  - `due`：时机为 `'group'` 取组结束信号，`'turn'` 取整轮结束信号，
		*    `'never'` 恒假；
		*  - `conditionAllows`：`'always'` 恒真，`'no-manual-rows'` 仅当本组没有
		*    手动展开行（`open && !following`）时为真；
		*  - `shouldCollapse = groupAutoExpand && due && conditionAllows`；
		*  - `resetRows`：只有**实际收起**且策略为 `'collapse'` 时才清行 override。
		*
		* 只有 `shouldCollapse` 为真才执行组级收起、组 reset 与焦点交接。
		*/
		/** 操作组收起时机，**顺序 = 下拉展示顺序**。 */
		const GROUP_COLLAPSE_TIMINGS = [
			"group",
			"turn",
			"never"
		];
		/** 操作组收起条件，**顺序 = 下拉展示顺序**。 */
		const GROUP_COLLAPSE_CONDITIONS = ["always", "no-manual-rows"];
		/** 实际收起时对手动展开行的处理，**顺序 = 下拉展示顺序**。 */
		const GROUP_MANUAL_ROW_POLICIES = ["collapse", "preserve"];
		/**
		* 三个默认值：`group + always + collapse`。
		*
		* 旧存档缺字段时由 Host schema 的 `.default(...)` 读出这三个值，无需迁移。
		*/
		const DEFAULT_GROUP_COLLAPSE_TIMING = "group";
		const DEFAULT_GROUP_COLLAPSE_CONDITION = "always";
		const DEFAULT_GROUP_MANUAL_ROW_POLICY = "collapse";
		/**
		* 按三维设置计算一个操作组的收起判定。
		* @param input - 该组的时机、条件、策略与当前状态信号。
		* @returns 组级收起判定。
		*/
		function decideGroupCollapse(input) {
			const due = input.timing === "group" ? input.groupClosed : input.timing === "turn" ? input.turnClosed : false;
			const conditionAllows = input.condition === "always" ? true : input.manualOpenCount === 0;
			const shouldCollapse = input.groupAutoExpand && due && conditionAllows;
			return {
				due,
				conditionAllows,
				shouldCollapse,
				resetRows: shouldCollapse && input.manualRowPolicy === "collapse"
			};
		}
		//#endregion
		//#region src/client/locales.ts
		/** 设置卡片的 locale 命名空间。 */
		const SETTINGS_NS = "autoExpand";
		/** 中文文案。 */
		const zh = {
			workGroupTitle: "自动展开操作组",
			workGroupDesc: "当前运行的一轮里，操作组默认展开，并按下方收起时机自动收起。",
			groupTimingTitle: "操作组收起时机",
			groupTimingDesc: "操作组什么时候自动收起。",
			groupTimingGroup: "每个操作组结束时",
			groupTimingTurn: "本轮回答完成时",
			groupTimingNever: "不自动收起",
			groupConditionTitle: "操作组收起条件",
			groupConditionDesc: "到达收起时机后，组内仍有手动展开的行时是否仍收起。",
			groupConditionAlways: "总是允许",
			groupConditionNoManualRows: "仅在没有手动展开行时",
			manualRowPolicyTitle: "实际收起时，手动展开行",
			manualRowPolicyDesc: "组真正收起时，对手动展开的行如何处理。",
			manualRowPolicyCollapse: "一并收起",
			manualRowPolicyPreserve: "保留展开状态",
			reasoningTitle: "自动展开思考过程",
			reasoningDesc: "思考内容默认展开；按下方时机自动折叠。",
			toolTitle: "自动展开工具结果",
			toolDesc: "工具调用的结果默认展开；按下方时机自动折叠。",
			commandTitle: "自动展开命令结果",
			commandDesc: "操作组内的多行命令结果、/team 与压缩进度错误默认展开；按下方时机自动折叠。",
			commandTimingTitle: "命令结果收起时机",
			commandTimingDesc: "这条命令结果什么时候收起。",
			contextTitle: "自动展开上下文与提示",
			contextDesc: "开启后，上下文注入、系统提示词及其更新默认展开；按下方时机自动折叠。",
			contextTimingTitle: "上下文与提示收起时机",
			contextTimingDesc: "这些上下文与提示行什么时候收起。",
			turnNoticeTitle: "自动展开当前轮提示",
			turnNoticeDesc: "当前活跃轮的唤醒提示与模型重试状态默认展开；历史轮保持折叠，没有单独的收起时机。",
			reasoningTimingTitle: "思考收起时机",
			reasoningTimingDesc: "这条思考什么时候收起。",
			toolTimingTitle: "工具收起时机",
			toolTimingDesc: "这条工具结果什么时候收起。",
			timingSelf: "本条完成时",
			timingNextCall: "下一条操作出现时",
			timingNextNode: "下一批操作出现时",
			timingGroup: "所属操作组结束时",
			inspectScopeTitle: "隐藏查看按钮",
			inspectScopeDesc: "只影响工具行，思考行没有这个按钮。",
			inspectScopeDescCurrent: "只影响工具行。工具行收起后不再控制，交回官方默认行为。",
			inspectScopeDescCurrentWorkGroupOff: "「运行中」依赖操作组自动展开，当前已关闭；选此档等同于「不隐藏」。",
			inspectScopeDescCurrentToolOff: "「运行中」依赖工具行自动展开，当前已关闭；选此档等同于「不隐藏」。",
			inspectScopeOff: "不隐藏",
			inspectScopeCurrent: "仅运行中隐藏",
			inspectScopeAll: "全部隐藏",
			gatedByWorkGroup: "由「自动展开操作组」控制，现已关闭",
			gatedByReasoning: "由「自动展开思考过程」控制，现已关闭",
			gatedByTool: "由「自动展开工具结果」控制，现已关闭",
			gatedByCommand: "由「自动展开命令结果」控制，现已关闭",
			gatedByContext: "由「自动展开上下文与提示」控制，现已关闭",
			gatedByNeverTiming: "收起时机为「不自动收起」，没有收起事件，收起条件与手动行处理两项都无意义",
			gatedByNoManualRows: "收起条件为「仅在没有手动展开行时」，真正收起时必无手动行，此项无意义",
			heightUnlimitedTitle: "不限制高度",
			heightUnlimitedDesc: "操作组内容全部展开，随对话滚动；开启时百分比不生效。",
			heightPercentTitle: "展开高度（%）",
			heightPercentDesc: "按官方高度的百分比缩放；100 等于官方默认。",
			heightPercentTooSmall: "高度过小，内容几乎不可见",
			heightPercentNotNumber: "请填数字",
			heightPercentNegative: "请填非负数",
			heightPercentTooLarge: "数值过大，无法生成有效高度",
			heightOverridden: "已覆盖",
			heightReset: "恢复默认",
			heightModeTitle: "自定义高度应用范围",
			heightModeDesc: "自定义高度应用到哪些操作组；高度值由下方两项决定。",
			heightModeOff: "关闭自定义高度",
			heightModeAutoExpand: "仅自动展开",
			heightModeAll: "全部应用",
			gatedByHeightUnlimited: "「不限制高度」已开启，百分比不生效",
			gatedByHeightModeOff: "「自定义高度应用范围」为「关闭自定义高度」，高度值不生效",
			gatedByHeightModeAutoExpand: "「自动展开操作组」已关闭，范围「仅自动展开」没有生效窗口，高度值暂不生效",
			saveFailed: "设置未能保存，请重试",
			groupWorkGroup: "操作组",
			groupReasoning: "思考",
			groupTool: "工具",
			groupCommand: "命令结果",
			groupContext: "上下文与提示",
			groupTurnNotice: "当前轮提示",
			groupHeight: "高度"
		};
		/** 英文文案。 */
		const en = {
			workGroupTitle: "Auto-expand process groups",
			workGroupDesc: "Show each process group in the running turn; it folds at the collapse timing set below.",
			groupTimingTitle: "Process group collapse timing",
			groupTimingDesc: "When process groups collapse automatically.",
			groupTimingGroup: "When each process group ends",
			groupTimingTurn: "When the turn completes",
			groupTimingNever: "Never collapse automatically",
			groupConditionTitle: "Process group collapse condition",
			groupConditionDesc: "Whether a group still collapses when it holds rows you expanded manually.",
			groupConditionAlways: "Always allow",
			groupConditionNoManualRows: "Only when no manually expanded rows",
			manualRowPolicyTitle: "Manually expanded rows on collapse",
			manualRowPolicyDesc: "How rows you expanded manually are handled when the group actually collapses.",
			manualRowPolicyCollapse: "Collapse them too",
			manualRowPolicyPreserve: "Keep them expanded",
			reasoningTitle: "Auto-expand reasoning",
			reasoningDesc: "Show reasoning by default; fold it at the timing below.",
			toolTitle: "Auto-expand tool results",
			toolDesc: "Show tool results by default; fold them at the timing below.",
			commandTitle: "Auto-expand command results",
			commandDesc: "Multiline command output, /team results, and compaction errors inside a process group expand by default; they fold at the timing below.",
			commandTimingTitle: "Command result collapse timing",
			commandTimingDesc: "When this command result row folds.",
			contextTitle: "Auto-expand context & prompts",
			contextDesc: "When enabled, context injections, system prompts, and prompt updates expand by default; they fold at the timing below.",
			contextTimingTitle: "Context & prompt collapse timing",
			contextTimingDesc: "When these context and prompt rows fold.",
			turnNoticeTitle: "Auto-expand current-turn notices",
			turnNoticeDesc: "Wake-up notices and model retries in the active turn expand by default; older turns stay folded, with no separate collapse timing.",
			reasoningTimingTitle: "Reasoning collapse timing",
			reasoningTimingDesc: "When this reasoning row folds.",
			toolTimingTitle: "Tool collapse timing",
			toolTimingDesc: "When this tool row folds.",
			timingSelf: "When this row finishes",
			timingNextCall: "When the next operation appears",
			timingNextNode: "When the next batch appears",
			timingGroup: "When its process group ends",
			inspectScopeTitle: "Hide the Inspect button",
			inspectScopeDesc: "Only affects tool rows — reasoning rows have no such button.",
			inspectScopeDescCurrent: "Only affects tool rows. Once a row folds, the plugin stops controlling it and official behavior returns.",
			inspectScopeDescCurrentWorkGroupOff: "\"While running\" needs auto-expanded process groups, which are off. This option currently behaves like \"Do not hide\".",
			inspectScopeDescCurrentToolOff: "\"While running\" needs auto-expanded tool rows, which are off. This option currently behaves like \"Do not hide\".",
			inspectScopeOff: "Do not hide",
			inspectScopeCurrent: "While running",
			inspectScopeAll: "Always",
			gatedByWorkGroup: "Controlled by \"Auto-expand process groups\"; currently off",
			gatedByReasoning: "Controlled by \"Auto-expand reasoning\"; currently off",
			gatedByTool: "Controlled by \"Auto-expand tool results\"; currently off",
			gatedByCommand: "Controlled by \"Auto-expand command results\"; currently off",
			gatedByContext: "Controlled by \"Auto-expand context & prompts\"; currently off",
			gatedByNeverTiming: "Collapse timing is \"Never collapse automatically\", so there is no collapse event and both the collapse condition and the manual-row handling have no effect",
			gatedByNoManualRows: "Collapse condition is \"Only when no manually expanded rows\", so no manual rows exist when the group actually collapses and this setting has no effect",
			heightUnlimitedTitle: "No height limit",
			heightUnlimitedDesc: "Show the whole group, scrolling with the conversation; the percentage is ignored.",
			heightPercentTitle: "Expanded height (%)",
			heightPercentDesc: "A percentage of the official height; 100 equals the official default.",
			heightPercentTooSmall: "Too small — content is barely visible",
			heightPercentNotNumber: "Enter a number",
			heightPercentNegative: "Enter a non-negative number",
			heightPercentTooLarge: "Too large to produce a valid height",
			heightOverridden: "Overridden",
			heightReset: "Reset",
			heightModeTitle: "Custom height scope",
			heightModeDesc: "Which process groups use the custom height; the values below decide the height itself.",
			heightModeOff: "Turn off custom height",
			heightModeAutoExpand: "Auto-expanded only",
			heightModeAll: "All groups",
			gatedByHeightUnlimited: "\"No height limit\" is on, so the percentage has no effect",
			gatedByHeightModeOff: "Custom height scope is \"Turn off custom height\", so the height values have no effect",
			gatedByHeightModeAutoExpand: "\"Auto-expand process groups\" is off, so the \"Auto-expanded only\" scope has no window and the height values have no effect yet",
			saveFailed: "The setting could not be saved; try again",
			groupWorkGroup: "Process group",
			groupReasoning: "Reasoning",
			groupTool: "Tools",
			groupCommand: "Command results",
			groupContext: "Context & prompts",
			groupTurnNotice: "Current-turn notices",
			groupHeight: "Height"
		};
		//#endregion
		//#region src/client/settings.ts
		/**
		* 浏览器侧的设置源。
		*
		* 设置通过官方 `configForms` 读写（Host 设置文档），因此跨重启保留。
		*
		* 为什么用模块级单例而不是 React Context：
		*  - `AutoGroupSeat` 与 `AutoReasoningRow` 都深埋在克隆组件树里，
		*    用 Context 要逐层透传；
		*  - 本插件每个页面只有一个实例，单例不会串状态；
		*  - 组件通过 `useAutoExpandSettings()` 订阅，快照只在两个布尔真正变化时替换。
		*
		* 生命周期：模块加载时以默认值起步（默认全开），`apply()` 拿到
		* `configForms` 后接管真实值。因此即使设置服务缺失，插件仍以默认行为工作。
		*/
		/** 本插件设置命名空间（= Host 半边在 `cordis.patch.yml` 里的 entry id）。 */
		const AUTO_EXPAND_NAMESPACE = "auto-expand";
		/** 字段名（与 Host schema 一致）。 */
		const GROUP_AUTO_EXPAND_FIELD = "groupAutoExpand";
		const GROUP_COLLAPSE_TIMING_FIELD = "groupCollapseTiming";
		const GROUP_COLLAPSE_CONDITION_FIELD = "groupCollapseCondition";
		const GROUP_MANUAL_ROW_POLICY_FIELD = "groupManualRowPolicy";
		const REASONING_AUTO_EXPAND_FIELD = "reasoningAutoExpand";
		const TOOL_AUTO_EXPAND_FIELD = "toolAutoExpand";
		const REASONING_COLLAPSE_TIMING_FIELD = "reasoningCollapseTiming";
		const TOOL_COLLAPSE_TIMING_FIELD = "toolCollapseTiming";
		const INSPECT_BUTTON_HIDE_SCOPE_FIELD = "inspectButtonHideScope";
		const COMMAND_AUTO_EXPAND_FIELD = "commandAutoExpand";
		const COMMAND_COLLAPSE_TIMING_FIELD = "commandCollapseTiming";
		const CONTEXT_AUTO_EXPAND_FIELD = "contextAutoExpand";
		const CONTEXT_COLLAPSE_TIMING_FIELD = "contextCollapseTiming";
		const TURN_NOTICE_AUTO_EXPAND_FIELD = "turnNoticeAutoExpand";
		const GROUP_HEIGHT_MODE_FIELD = "groupHeightMode";
		const GROUP_HEIGHT_UNLIMITED_FIELD = "groupHeightUnlimited";
		const GROUP_HEIGHT_PERCENT_FIELD = "groupHeightPercent";
		/** 默认设置：思考/工具/命令/当前轮提示开启，上下文与提示关闭；行级时机均为「下一条操作出现时」；高度关闭；查看按钮全隐藏。 */
		const DEFAULT_SETTINGS = {
			groupAutoExpand: true,
			groupCollapseTiming: DEFAULT_GROUP_COLLAPSE_TIMING,
			groupCollapseCondition: DEFAULT_GROUP_COLLAPSE_CONDITION,
			groupManualRowPolicy: DEFAULT_GROUP_MANUAL_ROW_POLICY,
			reasoningAutoExpand: true,
			toolAutoExpand: true,
			reasoningCollapseTiming: "next-call",
			toolCollapseTiming: "next-call",
			inspectButtonHideScope: "all",
			commandAutoExpand: true,
			commandCollapseTiming: "next-call",
			contextAutoExpand: false,
			contextCollapseTiming: "next-call",
			turnNoticeAutoExpand: true,
			groupHeightMode: "off",
			groupHeightUnlimited: false,
			groupHeightPercent: 100
		};
		/**
		* `syncFrom` 用来做浅比较的字段清单。
		*
		* 等值链写成 `a === b && c === d && …` 时，新增字段忘记扩展就会**静默失去
		* 通知**：UI 能改、写进 Host 也成功，但渲染层读到的还是旧值——不报错，
		* 只是不生效。把「比较哪些字段」集中到一份清单，并让
		* `tests/host-lifecycle.spec.mjs` 逐字段发布变化来钉住它。
		*
		* 顺序 = Host 设置文档的字段顺序（`tests/contract-consistency.spec.mjs`
		* 会钉住）。
		*/
		const SETTINGS_KEYS = [
			"groupAutoExpand",
			"groupCollapseTiming",
			"groupCollapseCondition",
			"groupManualRowPolicy",
			"reasoningAutoExpand",
			"toolAutoExpand",
			"reasoningCollapseTiming",
			"toolCollapseTiming",
			"inspectButtonHideScope",
			"commandAutoExpand",
			"commandCollapseTiming",
			"contextAutoExpand",
			"contextCollapseTiming",
			"turnNoticeAutoExpand",
			"groupHeightMode",
			"groupHeightUnlimited",
			"groupHeightPercent"
		];
		/**
		* 两份设置快照是否逐字段相等。
		*
		* 只比较 `SETTINGS_KEYS` 里的字段：快照对象上不携带 `status`/`revision`
		* 之类的表单元数据，但集中比较仍然比手写等值链更不容易漏字段。
		* @param left - 一份设置快照。
		* @param right - 另一份设置快照。
		* @returns 所有字段都相等时为真。
		*/
		function sameSettings(left, right) {
			return SETTINGS_KEYS.every((key) => left[key] === right[key]);
		}
		/**
		* 模块级设置源。
		*
		* 默认值起步；`attachSettingsForm()` 成功后跟随 Host 的真实值。
		*/
		const settingsSource = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)(DEFAULT_SETTINGS);
		/** 已接管的表单，保证重复接管不会叠加订阅。 */
		let attached;
		/**
		* 单调递增的本地写入序号。
		*
		* 每次 `setAutoExpandSetting` 开始时取号；只有「最新一次本地写入」的失败
		* 结算才有权从 form 快照对账。官方 queue 是串行的：更早的传输失败会在
		* 更新的乐观投影之后才结算，无序号保护的 `syncFrom` 会用旧快照覆盖后者。
		*/
		let writeSeq = 0;
		/**
		* 从 form 的当前快照读取本插件设置（缺失字段回落默认值）。
		* @param form - 官方 configForms 表单。
		* @returns 规范化后的设置快照。
		*/
		function readSettings(form) {
			const value = form.getSnapshot().value;
			return {
				groupAutoExpand: value?.groupAutoExpand ?? DEFAULT_SETTINGS.groupAutoExpand,
				groupCollapseTiming: value?.groupCollapseTiming ?? DEFAULT_SETTINGS.groupCollapseTiming,
				groupCollapseCondition: value?.groupCollapseCondition ?? DEFAULT_SETTINGS.groupCollapseCondition,
				groupManualRowPolicy: value?.groupManualRowPolicy ?? DEFAULT_SETTINGS.groupManualRowPolicy,
				reasoningAutoExpand: value?.reasoningAutoExpand ?? DEFAULT_SETTINGS.reasoningAutoExpand,
				toolAutoExpand: value?.toolAutoExpand ?? DEFAULT_SETTINGS.toolAutoExpand,
				reasoningCollapseTiming: value?.reasoningCollapseTiming ?? DEFAULT_SETTINGS.reasoningCollapseTiming,
				toolCollapseTiming: value?.toolCollapseTiming ?? DEFAULT_SETTINGS.toolCollapseTiming,
				inspectButtonHideScope: value?.inspectButtonHideScope ?? DEFAULT_SETTINGS.inspectButtonHideScope,
				commandAutoExpand: value?.commandAutoExpand ?? DEFAULT_SETTINGS.commandAutoExpand,
				commandCollapseTiming: value?.commandCollapseTiming ?? DEFAULT_SETTINGS.commandCollapseTiming,
				contextAutoExpand: value?.contextAutoExpand ?? DEFAULT_SETTINGS.contextAutoExpand,
				contextCollapseTiming: value?.contextCollapseTiming ?? DEFAULT_SETTINGS.contextCollapseTiming,
				turnNoticeAutoExpand: value?.turnNoticeAutoExpand ?? DEFAULT_SETTINGS.turnNoticeAutoExpand,
				groupHeightMode: value?.groupHeightMode ?? (value?.groupHeightHistory === true ? "all" : value?.groupHeightHistory === false ? "auto-expand" : DEFAULT_SETTINGS.groupHeightMode),
				groupHeightUnlimited: value?.groupHeightUnlimited ?? DEFAULT_SETTINGS.groupHeightUnlimited,
				groupHeightPercent: value?.groupHeightPercent ?? DEFAULT_SETTINGS.groupHeightPercent
			};
		}
		/**
		* 用 form 的**当前权威快照**对账 `settingsSource`。
		*
		* 只在设置值真正变化时替换快照，因此 form 的 `status`/`revision` 抖动
		* 不会引起下游重渲染；Host 拒绝路径上官方 `recover` 已经通知过，这里的
		* 等值比较让对账成为 no-op（不产生额外通知）。
		* @param form - 官方 configForms 表单。
		*/
		function syncFrom(form) {
			const next = readSettings(form);
			if (sameSettings(next, settingsSource.getSnapshot())) return;
			settingsSource.set(next);
		}
		/**
		* 订阅一个 `configForms` 表单，并在任一设置变化时更新 `settingsSource`。
		*
		* 只在**设置值真正变化**时替换快照，因此表单的 `status`/`revision`
		* 抖动不会引起下游重渲染。
		* @param form - 官方 configForms 表单，命名空间为本插件 entry id。
		* @returns 释放订阅的函数。
		*/
		function attachSettingsForm(form) {
			attached?.dispose();
			syncFrom(form);
			const unsubscribe = form.subscribe(() => syncFrom(form));
			const dispose = () => {
				unsubscribe();
				if (attached?.form === form) attached = void 0;
			};
			attached = {
				form,
				dispose
			};
			return dispose;
		}
		/**
		* 安装两个**互相独立**的可选注入。
		*
		* 为什么必须拆开：`configForms` 决定「写入权威是否存在」，`locale` 决定
		* 「设置卡片是否显示」。把它们绑在同一个 inject 里，任何一个晚到/缺失都会
		* 连带禁掉另一个：
		*
		*  - 只有 `locale` 晚到 → 写入接管被无谓推迟，用户这段时间的修改没有持久化；
		*  - 只有 `configForms` 缺失 → 卡片也不渲染，用户看不到「默认开启」的选项。
		*
		* 拆分后的降级契约（**缺服务不关闭插件**）：
		*
		*  - `configForms` 缺失 → 不接管表单（`setAutoExpandSetting` 返回 false，本地
		*    快照保持默认值），但插件默认开启的行为不变；
		*  - `locale` 缺失 → 不注册字典/卡片，但写入接管照常生效。
		*
		* 这里**不**使用 `ready=false`、缺服务禁用或超时后禁用：缺服务只降低可配置性，
		* 不改变默认行为。晚到窗口内默认值可能先生效，作为已知限制记录。
		*
		* @param ctx - 客户端 context。
		* @param registerCard - 注册设置卡片的回调（需要 `locale` 与 `slots` 就绪）。
		*/
		function installOptionalSettings(ctx, registerCard) {
			ctx.inject(["configForms"], (scope) => {
				scope.effect(() => attachSettingsForm(scope.configForms.get(AUTO_EXPAND_NAMESPACE)), "dsh-auto-expand: 接管设置");
			});
			ctx.inject(["locale"], (scope) => {
				scope.effect(() => scope.locale.register(SETTINGS_NS, {
					zh,
					en
				}), "dsh-auto-expand: 字典");
				registerCard(scope);
			});
		}
		/**
		* 一个高度百分比是否是**新的可写值**。
		*
		* ## 为什么拒绝新非法写入的责任在这里，而不在 Host schema
		*
		* Host schema 由 Loader 在**激活期**解析用户已经存着的设置文档。在那里拒绝
		* 非有限值会让存量 `NaN` / `1e308` 直接掐死激活（`apply` 不运行、
		* `configForms` 接管不上，用户连修复入口都没有）。因此 Host schema 保持宽容，
		* 「新写入必须合法」这一半责任落在本模块 —— 它是 UI 的唯一写入口
		* （`settings-card.tsx` 的 `applySetting`）。
		*
		* 判据与渲染层（`groupHeight`）、设置卡草稿（`isInvalidDraft`）**共用同一份**
		* 实现（`shared/group-height-validation.ts`），三处不可能漂移。
		*
		* @param field - 设置字段名。
		* @param value - 待写入的值（运行时来自任意来源）。
		* @returns 可以交给 Host 时为真。
		*/
		function isWritableSettingValue(field, value) {
			if (field !== "groupHeightPercent") return true;
			return isValidGroupHeightPercent(value);
		}
		/**
		* 写入一个开关。
		*
		* 乐观：先更新本地快照，再写 Host。Host 明确拒绝时官方 `recover` 会通知
		* 对账；传输失败时官方**没有**对账者，因此本函数在写入未被接受后，从 form
		* 的当前权威快照再对账一次。
		*
		* 为什么不是「回滚 previous 快照」：previous 是整份旧快照，会把别的字段已经
		* 成功的写入一起抹掉；`syncFrom(form)` 读的是 form 的当前值，只让真正领先
		* Host 的字段回到 Host 真值。
		*
		* 为什么要 `writeSeq` 守卫：官方 queue 串行，一次传输失败的结算可能晚于
		* 更新的乐观投影；只有最新一次本地写入才有资格对账，过期失败必须放手，
		* 否则会用旧快照覆盖更新的写入。
		*
		* 为什么**同值写入不占序号**：`writeOptimistic` 对「与当前快照相同」的值直接
		* 返回 true（不写 Host）。若它照样递增 `writeSeq`，就会「取代」更早一次
		* 尚未结算的失败——那次失败的 `seq` 落后，失去对账资格，本地快照永远停在
		* 乐观值上，而 Host 从未接受它。no-op 不发起写入，自然也不该有结算权。
		*
		* 为什么**非法高度值在投影之前就返回 false**：`writeOptimistic` 会先把值写进
		* 本地快照再交给 Host。非法值一旦投影，UI 会显示一个 Host 永远不会接受的高度，
		* 而 `groupHeight` 又必须丢弃它——用户看到的是「输入被接受、但没反应」。
		* 拒绝必须早于投影，也必须早于 `form.set`（Host 文档里绝不能出现新的非法值）。
		* @param field - 字段名。
		* @param value - 新值。
		* @returns 写入是否被 Host 接受。
		*/
		async function setAutoExpandSetting(field, value) {
			if (!isWritableSettingValue(field, value)) return false;
			const form = attached?.form;
			const seq = settingsSource.getSnapshot()[field] === value ? writeSeq : ++writeSeq;
			const accepted = await writeOptimistic(settingsSource, form, field, value);
			if (!accepted && form !== void 0 && seq === writeSeq) syncFrom(form);
			return accepted;
		}
		/**
		* 订阅本插件的设置。
		* @returns 当前设置快照。
		*/
		function useAutoExpandSettings() {
			return (0, react.useSyncExternalStore)(settingsSource.subscribe, settingsSource.getSnapshot, settingsSource.getSnapshot);
		}
		//#endregion
		//#region src/client/group-open-context.ts
		/**
		* 所属操作组的展开状态、两个坐标与行登记接口，供内层思考行和工具行使用。
		*
		* `open` 与 `auto` 必须分开：历史操作组被用户手动展开时 `open === true` 但
		* `auto === false`，若内层行只看 `open`，用户一展开历史大段，里面的行就会全部
		* 自动弹出，直接破坏「历史轮次完全不受影响」的承诺（`CAPABILITY-MATRIX.md` E1）。
		*
		* ## 两个坐标
		*
		* | 坐标 | 语义 | 用途 |
		* |---|---|---|
		* | `step` | **批次**：一次模型输出派发的全部操作共享同一值 | 同批多条**一起**展开 |
		* | `anchorSeq` | **单条**：每个节点唯一 | 串行时「永远只留最新的一条操作」 |
		*
		* 操作坐标只统计**已开始**（走出 `preparing`）的成员，避免同批并行工具在准备阶段
		* 就被最大的 anchorSeq 提前收起。信息缺失时两个坐标都保守地视为「最新」。
		*
		* ## 行登记与 reset
		*
		* `registerRow` 在 committed render 后接收 `{ open, following }`，卸载时接收 null；
		* `rowResetVersion` 只在组级策略要求清除行手动意图时递增。没有 Provider 时默认代次
		* 为 0 且没有登记接口，行仍可独立使用 disclosure。
		*
		* ## 默认值
		*
		* `open: true` 沿用 P3 以来的取值：`groupPart === 'response'` 的渲染发生在
		* 组之外、没有 Provider，取默认值不影响——响应区没有思考块。
		* `auto: false` 保证没有 Provider 时不会有任何内层行被自动展开。
		*/
		/** 所属操作组的状态；无 Provider 时按「展开、但不自动展开内层行」处理。 */
		const GroupOpenContext = (0, react.createContext)({
			open: true,
			auto: false,
			latestStep: void 0,
			latestStartedAnchorSeq: void 0,
			latestContextAnchorSeq: void 0,
			latestCommandAnchorSeq: void 0,
			rowResetVersion: 0
		});
		//#endregion
		//#region src/client/flow/closing-height.ts
		/**
		* 算出本帧应贴到组 body 上的高度样式。
		*
		* 规则只有一条，与官方 `capped = … (shownCap ?? closingCap)` 的取值方式
		* 逐字对应：
		*
		* | `shownCap` | 含义 | 结果 |
		* |---|---|---|
		* | `undefined` | 正在关闭 | `previous`（上一次实际显示的样式） |
		* | `true` / `false` | 正在展示 | `current`（按当前设置重算） |
		*
		* @param previous - 上一次 `shownCap` 有定义时记录的实际样式；`null` 表示没有历史。
		* @param shownCap - 官方 `shownCap`；`undefined` 表示 body 正在关闭。
		* @param current - 按当前设置算出的样式（`groupHeight()` 的结果）。
		* @returns 本帧实际应贴到 body 上的样式；`null` 表示交给 CSS。
		*/
		function resolveClosingHeight(previous, shownCap, current) {
			return shownCap === void 0 ? previous : current;
		}
		//#endregion
		//#region src/client/flow/use-scroll-follow.ts
		/**
		* 克隆自 `chat/use-scroll-follow.ts`（182 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 逐字保留，仅去掉对 `useState` 之外无关内容的依赖。这是 process group
		* 内部滚动跟随的内核，任何简化都会改变手感（边缘渐变、scrollend 处理、
		* 平滑动画中断），因此不做精简。
		*
		* 独立于分页与 DOM 观察器的底部跟随意图与原生滚动。
		*/
		/**
		* 读取一个滚动容器，不测量其子元素。
		* @param element - 滚动元素。
		* @returns 当前位置与范围。
		*/
		function scrollMetrics(element) {
			const height = element.clientHeight;
			return {
				top: element.scrollTop,
				height,
				floor: Math.max(0, element.scrollHeight - height)
			};
		}
		/** 一个滚动容器的跟随意图；原生动画进度不算读者移动。 */
		var ScrollFollow = class ScrollFollow {
			following;
			threshold;
			static owners = /* @__PURE__ */ new WeakMap();
			target = null;
			sampledTop;
			/**
			* @param following - 初始跟随意图。
			* @param threshold - 距底部可接受的距离（像素）。
			*/
			constructor(following, threshold) {
				this.following = following;
				this.threshold = threshold;
			}
			/**
			* 找到已挂载的控制器，用于阅读位置补偿。
			* @param element - 可选的跟随所有者所在的滚动容器。
			* @returns 其控制器（若已绑定）。
			*/
			static forElement(element) {
				return this.owners.get(element);
			}
			/**
			* 与同一滚动容器的阅读位置补偿共享此控制器。
			* @param element - 被拥有的滚动容器。
			* @returns 卸载或关闭时解除关联。
			*/
			bind(element) {
				ScrollFollow.owners.set(element, this);
				return () => {
					if (ScrollFollow.owners.get(element) === this) ScrollFollow.owners.delete(element);
				};
			}
			/**
			* 独立于当前偏移量暴露跟随意图。
			* @returns 内容增长时是否应跟随底部。
			*/
			get active() {
				return this.following;
			}
			/**
			* 在接受读者输入前暴露未完成的原生运动。
			* @returns 原生跟随动画是否有未完成的目标。
			*/
			get animating() {
				return this.target !== null;
			}
			/**
			* 使用此滚动容器自己的容差判定到达底部。
			* @param metrics - 当前滚动几何。
			* @returns 位置是否在跟随阈值内。
			*/
			nearBottom(metrics) {
				return Math.abs(metrics.floor - metrics.top) <= this.threshold;
			}
			/**
			* 提交调用方拥有的跟随决策，不移动滚动容器。
			* @param active - 外部提交的跟随意图。
			*/
			setFollowing(active) {
				this.following = active;
				if (!active) this.target = null;
			}
			/** 将下一次可见布局采纳为新的阅读位置。 */
			reset() {
				this.setFollowing(false);
				this.sampledTop = void 0;
			}
			/**
			* 在原生动画期间保留意图的同时采纳已交付的滚动。
			* @param metrics - 当前几何。
			* @param movedByReader - 调用方归因；省略时比较上次采样位置。
			* @returns 更新后的跟随意图。
			*/
			sample(metrics, movedByReader = this.sampledTop === void 0 || Math.abs(metrics.top - this.sampledTop) > .5) {
				this.sampledTop = metrics.top;
				if (!this.animating && movedByReader) this.following = this.nearBottom(metrics);
				return this.active;
			}
			/**
			* 结算原生滚动；偏离目标的停止会释放跟随意图。
			* @param metrics - scrollend 时实际交付的几何。
			* @returns 完成或中断原生运动后的跟随意图。
			*/
			settle(metrics) {
				const target = this.target;
				this.target = null;
				return this.sample(metrics, target === null ? void 0 : Math.abs(metrics.top - Math.min(target, metrics.floor)) > this.threshold);
			}
			/**
			* 立即定位并采纳结果跟随意图。
			* @param element - 滚动元素。
			* @param metrics - 定位前的几何。
			* @param top - 请求的偏移量，被钳制到已测量范围。
			* @returns 定位后的几何。
			*/
			jump(element, metrics, top) {
				const animated = this.animating;
				this.target = null;
				const target = Math.max(0, Math.min(metrics.floor, top));
				if (animated) element.scrollTo({
					top: target,
					behavior: "instant"
				});
				else if (target !== metrics.top) element.scrollTop = target;
				const landed = {
					...metrics,
					top: element.scrollTop
				};
				this.sampledTop = landed.top;
				this.following = this.nearBottom(landed);
				return landed;
			}
			/**
			* 跟随已测量的底部，对平滑请求尊重减少动效偏好。
			* 平滑请求保留未完成目标；立即跟随更新会在内容改变底部时重定目标。
			* 容差内的定位在无未完成动画时立即执行。
			* @param element - 滚动元素。
			* @param metrics - 当前几何。
			* @param behavior - 内容增长的动画方式，或已在动画时立即定位。
			* @returns 当前几何；平滑请求在原生滚动交付前保留起始位置。
			*/
			toBottom(element, metrics, behavior) {
				this.following = true;
				if (metrics.top === metrics.floor) return this.jump(element, metrics, metrics.floor);
				if (behavior === "instant" && this.animating) {
					if (this.target !== metrics.floor) {
						this.target = metrics.floor;
						element.scrollTo({
							top: metrics.floor,
							behavior: "smooth"
						});
					}
					return metrics;
				}
				if (behavior === "instant" || !this.animating && this.nearBottom(metrics)) return this.jump(element, metrics, metrics.floor);
				if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return this.jump(element, metrics, metrics.floor);
				if (this.target === null) {
					this.target = metrics.floor;
					element.scrollTo({
						top: metrics.floor,
						behavior: "smooth"
					});
				}
				return metrics;
			}
			/**
			* 在读者手势前取消原生运动；只有后续实际移动才改变跟随意图。
			* @param element - 滚动元素。
			* @param metrics - 中断时的位置。
			*/
			interrupt(element, metrics) {
				if (!this.animating) return;
				this.target = null;
				this.sampledTop = metrics.top;
				element.scrollTo({
					top: metrics.top,
					behavior: "instant"
				});
			}
		};
		/**
		* 保留一个独立的跟随控制器，滚动采样不触发 React 更新。
		* @param initial - 初始跟随意图。
		* @param threshold - 距底部可接受的距离（像素）。
		* @returns 由调用方的滚动与尺寸处理器共享的稳定控制器。
		*/
		function useScrollFollow(initial, threshold) {
			const [follow] = (0, react.useState)(() => new ScrollFollow(initial, threshold));
			return follow;
		}
		//#endregion
		//#region src/client/flow/use-process-scroll.ts
		/**
		* 克隆自 `chat/use-process-scroll.ts`（88 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（三处，其余逐字保留）：
		*   1. `sync` 的 resize 分支不再用当次几何重判跟随意图。
		*      **根因**：body 默认开启滚动锚定（`overflow-anchor: auto`），内容在
		*      视口上方变高时浏览器会主动改 `scrollTop`。`ScrollFollow.sample()` 把
		*      「scrollTop 变了」当成「读者滚了」，于是把跟随关掉。本插件 P3 的思考
		*      自动展开正是"body 内部一次性大幅长高"的来源，因此典型触发场景是
		*      大段思考展开。跟随一旦被关掉不会自恢复（`toBottom` 是唯一恢复路径，
		*      而它的入口条件就是"已在跟随"），于是表现为滚动永久失效，直到读者
		*      手动滚到底。
		*   2. 新增 `realign()`：立即执行一次 resize 校准。
		*      `initialize()` 只是记下意图，要等**下一次** `sync('resize')` 才被消费；
		*      自动展开若在此之后没有尺寸变化，这次定位就永远丢失。`realign` 让
		*      调用方能在 DOM 更新后的同一帧里把意图兑现。
		*   3. 新增 `bodyReady` 生命周期。`AutoGroupSeat` 在 `members === undefined`
		*      时返回 `null`，因此首帧 `bodyRef.current === null`：绑定 effect 提前
		*      返回，之后 `members` 到位却没有依赖变化 —— ResizeObserver 永远不会
		*      重建，定位意图也永远没人兑现（真机表现为 body 停在顶部）。把就绪
		*      信号纳入依赖后，就绪的那一帧重新绑定并立即兑现登记过的定位；
		*      `interrupt()`、无效 body 与 cleanup 都丢弃无法兑现的意图，避免读者
		*      接管之后仍被旧 jump 拽走。
		*
		* 逐字保留其余部分：这是 group body 的内部滚动跟随与边缘渐变，与
		* `AutoGroupSeat` 的 400px 上限配合工作。简化会改变手感，因此不做精简。
		*/
		const AT_REST = {
			canScrollUp: false,
			canScrollDown: false
		};
		const SCROLL_KEYS = /* @__PURE__ */ new Set([
			"ArrowUp",
			"ArrowDown",
			"PageUp",
			"PageDown",
			"Home",
			"End",
			" "
		]);
		/**
		* 观察一个 group 的 body 与内容，不与外层转录的跟随意图耦合。
		* 滚轮、触摸开始、任意指针按下，以及未被阻止的滚动按键都会中断进行中的动画，
		* 包括来自可编辑控件的事件；随后由位置采样决定跟随意图。
		* @param bodyRef - 带上限的滚动 body。
		* @param contentRef - 无上限的内容元素，其尺寸变化报告增长。
		* @param open - 本地展开状态。
		* @param grouped - 当前展示模式是否保留 group 的高度上限。
		* @param bodyReady - body 是否已实际挂载（`AutoGroupSeat` 传 `members !== undefined`）。
		*   首帧为假时 body 不存在，观察器与定位都必须等到它变真。
		* @returns 边缘渐变、DOM 事件绑定、一次性定位意图的登记，以及立即兑现它的校准。
		*/
		function useProcessScroll(bodyRef, contentRef, open, grouped, bodyReady) {
			const follow = useScrollFollow(false, 1);
			const initialPosition = (0, react.useRef)(null);
			const [edges, setEdges] = (0, react.useState)(AT_REST);
			const initialize = (0, react.useCallback)((position) => {
				initialPosition.current = position;
			}, []);
			const sync = (0, react.useCallback)((cause) => {
				const body = bodyRef.current;
				let next = AT_REST;
				if (body !== null && body.closest("[hidden], [data-group-expanded-mode]") === null) {
					let metrics = scrollMetrics(body);
					const initial = cause === "resize" ? initialPosition.current : null;
					if (initial !== null) {
						metrics = follow.jump(body, metrics, initial === "bottom" ? metrics.floor : 0);
						if (initial === "top") follow.setFollowing(false);
						initialPosition.current = null;
					} else if (cause === "resize") {
						follow.sample(metrics, false);
						if (follow.active) metrics = follow.toBottom(body, metrics, "smooth");
					} else {
						const wasAnimating = follow.animating;
						if (cause === "scrollend") follow.settle(metrics);
						else follow.sample(metrics);
						if (follow.active && cause === "scrollend" && wasAnimating) metrics = follow.toBottom(body, metrics, "smooth");
					}
					next = {
						canScrollUp: metrics.top > 1,
						canScrollDown: metrics.top < metrics.floor - 1
					};
				} else follow.reset();
				setEdges((previous) => previous.canScrollUp === next.canScrollUp && previous.canScrollDown === next.canScrollDown ? previous : next);
			}, [bodyRef, follow]);
			const realign = (0, react.useCallback)(() => {
				sync("resize");
			}, [sync]);
			const cancelAnimation = (0, react.useCallback)(() => {
				const body = bodyRef.current;
				if (body !== null && follow.animating) follow.interrupt(body, scrollMetrics(body));
			}, [bodyRef, follow]);
			const interrupt = (0, react.useCallback)(() => {
				initialPosition.current = null;
				cancelAnimation();
			}, [cancelAnimation]);
			const events = (0, react.useMemo)(() => ({
				onScroll: () => {
					sync("scroll");
				},
				onWheel: interrupt,
				onTouchStart: interrupt,
				onPointerDown: interrupt,
				onKeyDown: (event) => {
					if (!event.defaultPrevented && SCROLL_KEYS.has(event.key)) interrupt();
				}
			}), [interrupt, sync]);
			(0, react.useLayoutEffect)(() => {
				cancelAnimation();
				follow.reset();
				if (!grouped || !open) initialPosition.current = null;
			}, [
				follow,
				grouped,
				cancelAnimation,
				open
			]);
			(0, react.useLayoutEffect)(() => {
				const body = bodyRef.current;
				if (body === null || !open || typeof ResizeObserver === "undefined") {
					initialPosition.current = null;
					return;
				}
				const unbind = follow.bind(body);
				const observer = new ResizeObserver(() => {
					sync("resize");
				});
				const onScrollEnd = (event) => {
					if (event.target === body) sync("scrollend");
				};
				body.addEventListener("scrollend", onScrollEnd);
				observer.observe(body);
				if (contentRef.current !== null) observer.observe(contentRef.current);
				sync("resize");
				return () => {
					unbind();
					observer.disconnect();
					body.removeEventListener("scrollend", onScrollEnd);
					initialPosition.current = null;
				};
			}, [
				bodyRef,
				contentRef,
				follow,
				open,
				bodyReady,
				sync
			]);
			return {
				edges,
				events,
				initialize,
				realign
			};
		}
		//#endregion
		//#region src/client/manual-row-registry.ts
		/**
		* 组内手动展开行登记源，以及思考行和工具行共用的登记 disclosure。
		*
		* 只有 `open && !following` 是手动展开行。登记更新在 layout effect 中进行，
		* 卸载注销放在另一个 layout effect 的 cleanup 中，避免状态更新先删后加造成瞬时归零。
		*/
		/** 创建一份按组隔离的手动展开行登记源。 */
		function createManualRowRegistry() {
			const rows = /* @__PURE__ */ new Map();
			const listeners = /* @__PURE__ */ new Set();
			let manualOpenCount = 0;
			const refresh = () => {
				let next = 0;
				for (const state of rows.values()) if (state.open && !state.following) next += 1;
				if (next === manualOpenCount) return;
				manualOpenCount = next;
				for (const listener of [...listeners]) listener();
			};
			return {
				subscribe(listener) {
					listeners.add(listener);
					return () => {
						listeners.delete(listener);
					};
				},
				getSnapshot() {
					return manualOpenCount;
				},
				registerRow(id, state) {
					if (state === null) rows.delete(id);
					else rows.set(id, state);
					refresh();
				}
			};
		}
		/**
		* 把两种 reset 合并为单调递增的代次：组级收敛代次与外层 Turn 的官方 reset。
		*
		* 不能简单相加：两个来源相互独立，且组切换时组级代次可能降低，可能恰好抵消
		* 外层版本的变化。这里记住两者上一组取值，任一变化就递增一次组合代次。
		*/
		function useCompositeResetVersion(groupResetVersion, turnResetVersion) {
			const [seen, setSeen] = (0, react.useState)({
				groupResetVersion,
				turnResetVersion
			});
			const [combined, setCombined] = (0, react.useState)(0);
			if (seen.groupResetVersion !== groupResetVersion || seen.turnResetVersion !== turnResetVersion) {
				setSeen({
					groupResetVersion,
					turnResetVersion
				});
				setCombined(combined + 1);
			}
			return combined;
		}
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
		function useRegisteredAutoDisclosure(autoOpen, turnResetVersion = 0) {
			const { registerRow, rowResetVersion } = (0, react.useContext)(GroupOpenContext);
			const disclosure = useAutoDisclosure(autoOpen, useCompositeResetVersion(rowResetVersion, turnResetVersion));
			const id = (0, react.useId)();
			const { open, following } = disclosure;
			(0, react.useLayoutEffect)(() => {
				registerRow?.(id, {
					open,
					following
				});
			}, [
				id,
				open,
				following,
				registerRow
			]);
			(0, react.useLayoutEffect)(() => () => {
				registerRow?.(id, null);
			}, [id, registerRow]);
			return disclosure;
		}
		//#endregion
		//#region src/client/flow/use-group-collapse.ts
		/**
		* 单个操作组的收起判据、手动行登记与一次性 reset 编排。
		*
		* reset 在渲染期派生态中收敛，避免 effect 造成一帧旧状态；只有活跃签名
		* 进入或变化才递增，签名失效（null）只记录，不产生新事件。
		*/
		/**
		* 编排一个操作组；每个 hook 实例持有独立 registry。
		* @param input - 三维设置、总开关与组/轮结束信号。
		* @returns 组 body 自动状态、reset 代次、registry 与当前判据。
		*/
		function useGroupCollapseController(input) {
			const [registry] = (0, react.useState)(createManualRowRegistry);
			const manualOpenCount = (0, react.useSyncExternalStore)(registry.subscribe, registry.getSnapshot, registry.getSnapshot);
			const { bodyWindowOpen, ...collapseInput } = input;
			const decision = decideGroupCollapse({
				...collapseInput,
				manualOpenCount
			});
			const autoOpen = input.groupAutoExpand && bodyWindowOpen && !decision.shouldCollapse;
			const signature = decision.shouldCollapse ? `${input.timing}|${input.condition}|${input.manualRowPolicy}` : null;
			const [reset, setReset] = (0, react.useState)({
				signature: null,
				groupResetVersion: 0,
				rowResetVersion: 0
			});
			if (signature !== reset.signature) {
				const active = signature !== null;
				setReset({
					signature,
					groupResetVersion: reset.groupResetVersion + (active ? 1 : 0),
					rowResetVersion: reset.rowResetVersion + (active && decision.resetRows ? 1 : 0)
				});
			}
			return {
				autoOpen,
				groupResetVersion: reset.groupResetVersion,
				rowResetVersion: reset.rowResetVersion,
				registry,
				manualOpenCount,
				decision
			};
		}
		//#endregion
		//#region src/client/flow/focus-on-collapse.ts
		/**
		* 自动收起前把 body 内的焦点交给组标题，避免官方隐藏保护重新展开 body。
		*
		* @param body - 即将自动收起的组 body。
		* @param header - 接收焦点的组标题按钮。
		* @param document - 元素所属文档；测试可注入最小 fake document。
		* @param followsAuto - 是否仍跟随自动状态；官方或手动关闭必须为 `false`，不得抢官方 reveal。
		* @returns 焦点原本位于 body 内并已交给标题时返回 `true`。
		*/
		function handoffFocusForAutoCollapse(body, header, document = globalThis.document, followsAuto = true) {
			if (!followsAuto || body === null || header === null) return false;
			const activeElement = document.activeElement;
			if (activeElement === null || !body.contains(activeElement)) return false;
			header.focus({ preventScroll: true });
			return true;
		}
		//#endregion
		//#region src/client/flow/scroll-align.ts
		/**
		* 判断是否需要为一次自动展开补做底部定位。
		*
		* 三个条件缺一不可：
		*  - `open`：折叠态没有可滚动内容；
		*  - `grouped`：平铺模式（`.expandedBody`）没有高度上限，body 不滚动；
		*  - `followsAuto`：用户手动展开时必须交给官方 `toggle` 定位，否则已完成
		*    的 group 会被强行滚到底部，与官方（滚到顶部）不一致。
		*
		* 触发时机是 `open` / `grouped` / `followsAuto` 任一翻转，以及首次挂载。
		* `grouped` 参与判定尤其关键：Turn 从"平铺"切到"带高度上限"时，body 才
		* 第一次出现内部滚动，那才是需要定位的时刻。
		* @param previous - 上一次渲染的状态；`null` 表示首次挂载。
		* @param current - 本次渲染的状态。
		* @returns 是否需要定位到底部。
		*/
		function shouldAlignBody(previous, current) {
			if (!current.open || !current.grouped || !current.followsAuto) return false;
			if (previous === null) return true;
			return previous.open !== current.open || previous.grouped !== current.grouped || previous.followsAuto !== current.followsAuto;
		}
		//#endregion
		//#region \0dsh-css:src/client/flow/AutoGroupSeat.module.css.mjs
		var AutoGroupSeat_module_css_default = {
			"activityIcon": "UnDg2G_activityIcon",
			"body": "UnDg2G_body",
			"chevron": "UnDg2G_chevron",
			"content": "UnDg2G_content",
			"expandedBody": "UnDg2G_expandedBody",
			"fadeBottom": "UnDg2G_fadeBottom",
			"fadeTop": "UnDg2G_fadeTop",
			"label": "UnDg2G_label",
			"leading": "UnDg2G_leading",
			"root": "UnDg2G_root",
			"title": "UnDg2G_title"
		};
		//#endregion
		//#region src/client/flow/AutoGroupSeat.tsx
		/**
		* 克隆自 `chat/ChatGroupSeat.tsx`（212 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* rc.4 同步：`IconAgentsOutlineRegular`、`LiveProcessTitle.thinking` + `thinkingTitle`、
		* 运行中标题选择、`stepRunsGrouped` 判断（改用插件 `flow-utils.ts` 的同名函数）。
		*
		* 修改点（九处，其余逐字保留）：
		*   1. 本地 `useDisclosure()` → `useAutoDisclosure(controller.autoOpen, groupResetVersion)`：
		*      body 跟随当前轮窗口与三维判据自动展开/收起，并保留手动覆盖语义。
		*   2. 新增自动展开时的滚动定位：官方 `toggle` 里有 `initialize(...)`，
		*      但自动展开不经过它，必须在同一帧显式补上（`initialize` + `realign`）。
		*   3. 新增 `GroupOpenContext.Provider`：把 body 展开状态下发给内层行（P3 思考块 / P7 工具行）。
		*   4. `useProcessScroll` 解构出新增的 `realign`。
		*   5. body 增加内联 `style`（自定义高度）：由 `groupHeight()` 算出 `max-height`
		*      （留空时另加 `overflow-y: visible`）。`capped` 判据本身不动——它仍决定
		*      class 与渐隐效果，判据函数只是消费它的结果。
		*   6. body 接入三维收起 controller，并通过 context 下发独立 registry 与 reset 代次；
		*      行级 `auto` 仍使用旧的自动展开窗口公式。
		*   7. 自动收起前把 body 内焦点交给标题按钮，避免官方焦点保护重新展开 body。
		*   8. 组关闭首帧保留实际高度：复用官方 `shownCap` 生命周期，
		*      `resolveClosingHeight()` 决定这一帧是记录当前设置还是沿用旧样式。
		*   9. 把 `members !== undefined` 作为 body 的**实际挂载**信号传给
		*      `useProcessScroll`：本组件在 `members === undefined` 时返回 `null`，
		*      首帧没有 body；没有这个信号，观察器与定位在就绪后永远不会重建。
		*
		* 保留不动（关键）：
		*   - `capped` 计算 → 400px 高度上限（官方逐字保留，见 spec/MOTION-PLAN.md 6.4）
		*   - `useGroupHeaderAction` → header 显隐动画
		*   - `actionBodyRef = useGroupAction(grouped && !open, reveal)` → 折叠动画与焦点保护
		*   - `useProcessScroll` → 内部滚动跟随与边缘渐变
		*   - 全部 `data-*` 属性 → 官方 CSS 与测试依赖
		*/
		/** 运行中标题变化的最小停留时长（官方同值）。 */
		const PROCESS_TITLE_MINIMUM_MS = 150;
		/** 每个活动类别的图标（官方同表）。 */
		const PROCESS_ICONS = {
			thinking: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconThinkOutlineRegular, {}),
			read: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconBrowseOutlineRegular, { size: 14 }),
			readImage: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconBrowseOutlineRegular, { size: 14 }),
			search: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconSearchOutlineRegular, { size: 14 }),
			edit: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconEditOutlineRegular, { size: 14 }),
			write: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconEditOutlineRegular, { size: 14 }),
			webSearch: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconGlobeOutlineRegular, {}),
			webFetch: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconBrowseOutlineRegular, { size: 14 }),
			subagents: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconAgentsOutlineRegular, { size: 14 }),
			plan: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconPlanOutlineRegular, {}),
			questions: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconQuestionOutlineRegular, {}),
			tools: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconSparkleRegular, { size: 14 }),
			context: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconContextInjectionOutlineRegular, { size: 14 }),
			commands: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconApiOutlineRegular, {}),
			code: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconCodeOutlineRegular, { size: 14 })
		};
		/** 两个运行中标题是否等价。 */
		function sameLiveProcessTitle(left, right) {
			return left.activity === right.activity && left.detail === right.detail && left.preparing === right.preparing && left.thinking === right.thinking;
		}
		/**
		* 两份高度样式是否逐字段相同。
		*
		* 渲染期派生 state 必须按**值**比较：`groupHeight()` 每次调用都返回新对象，
		* 直接比较引用会让每次渲染都判定为变化并 setState，形成无限渲染。
		* @param left - 上一次记录的高度样式。
		* @param right - 本帧解析出的高度样式。
		* @returns 两者语义相同时为真。
		*/
		function sameGroupHeightStyle(left, right) {
			if (left === right) return true;
			if (left === null || right === null) return false;
			return left.maxHeight === right.maxHeight && left.overflowY === right.overflowY;
		}
		/**
		* 克隆自 `chat/ChatGroupSeat.tsx:59-82`。
		*
		* 让运行中标题至少停留 150ms，避免高频抖动。
		* @param desired - 期望显示的标题状态。
		* @param active - 该 group 是否仍在运行。
		* @returns 当前应显示的标题状态。
		*/
		function useStableLiveProcessTitle(desired, active) {
			const [displayed, setDisplayed] = (0, react.useState)(desired);
			const displayedRef = (0, react.useRef)(displayed);
			const desiredRef = (0, react.useRef)(desired);
			const displayedAtRef = (0, react.useRef)(Date.now());
			(0, react.useEffect)(() => {
				desiredRef.current = desired;
				if (!active || sameLiveProcessTitle(displayedRef.current, desired)) return;
				const remaining = PROCESS_TITLE_MINIMUM_MS - (Date.now() - displayedAtRef.current);
				const commit = () => {
					const next = desiredRef.current;
					displayedRef.current = next;
					displayedAtRef.current = Date.now();
					setDisplayed(next);
				};
				if (remaining <= 0) {
					commit();
					return;
				}
				const timer = setTimeout(commit, remaining);
				return () => {
					clearTimeout(timer);
				};
			}, [
				active,
				desired.activity,
				desired.detail,
				desired.preparing,
				desired.thinking
			]);
			return active ? displayed : desired;
		}
		/** 组内成员的渲染列表。 */
		const GroupMembers = (0, react.memo)(function GroupMembers({ members, ...props }) {
			return members.map((member) => /* @__PURE__ */ (0, react.createElement)(AutoNodeSeat, {
				...props,
				key: chatRenderKey(member),
				nodeKey: member.key,
				...member.groupPart === void 0 ? {} : { groupPart: member.groupPart }
			}));
		});
		/** process group 的标题按钮。 */
		const ProcessGroupHeader = (0, react.memo)(function ProcessGroupHeader({ groupKey, useChatGroup, usePresentation, t, open, bodyId, toggle, titleButtonRef }) {
			const data = useChatGroup(groupKey, (group) => group?.data);
			const detailed = usePresentation((policy) => data?.closed === false && policy.liveProcessDetail);
			const live = useStableLiveProcessTitle({
				activity: data?.summary.running ?? "thinking",
				detail: data?.summary.runningDetail ?? "",
				preparing: data?.summary.preparing === true,
				thinking: data === void 0 || data.closed || data.summary.running !== void 0 ? "" : thinkingTitle(data.summary, t)
			}, data !== void 0 && !data.closed);
			if (data === void 0) return null;
			const label = data.closed ? processTitle(data.summary, t) : live.preparing ? t(`message.stepProcess.prepare.${live.activity === "thinking" ? "tools" : live.activity}`) : live.activity === "thinking" ? live.thinking : t(`message.stepProcess.${live.activity}`);
			const detail = detailed && !data.closed ? live.detail : "";
			const title = detail === "" ? label : `${label}${t("message.turnProcess.separator")}${detail}`;
			const activity = data.closed ? data.summary.counts[0]?.kind ?? "thinking" : live.activity;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				ref: titleButtonRef,
				type: "button",
				className: AutoGroupSeat_module_css_default.title,
				"aria-expanded": open,
				"aria-controls": bodyId,
				"data-process-activity": activity,
				onClick: (event) => {
					event.currentTarget.focus();
					toggle();
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: AutoGroupSeat_module_css_default.leading,
					"aria-hidden": "true",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: AutoGroupSeat_module_css_default.activityIcon,
						"data-step-process-icon": true,
						children: PROCESS_ICONS[activity]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: AutoGroupSeat_module_css_default.chevron,
						"data-step-process-chevron": true,
						children: open ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconChevronUpOutlineRegular, {}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconChevronDownOutlineRegular, {})
					})]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.TextShimmer, {
					active: !data.closed,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.TextShimmer, {
						className: AutoGroupSeat_module_css_default.label,
						children: title
					})
				})]
			});
		});
		/**
		* 渲染一个 process group：本地自动展开策略 + 现有的外层 Turn 可见性。
		*
		* body 的自动展开与一次性 reset 由当前轮窗口和三维判据编排，而非官方恒为折叠。
		*/
		const AutoGroupSeat = (0, react.memo)(function AutoGroupSeat({ groupKey, useChatGroup, useGroupHeaderAction, ...props }) {
			const members = useChatGroup(groupKey, (group) => group?.members);
			const turn = useChatGroup(groupKey, (group) => group?.data.turn);
			const closed = useChatGroup(groupKey, (group) => group?.data.closed);
			const foldCompleted = props.usePresentation((policy) => policy.foldCompletedTurns);
			const settings = useAutoExpandSettings();
			const firstKey = members?.[0]?.key ?? "";
			const presentation = props.useChatNodeProcess(firstKey);
			const bodyWindowOpen = closed !== true || presentation?.turnClosed === false;
			const controller = useGroupCollapseController({
				timing: settings.groupCollapseTiming,
				condition: settings.groupCollapseCondition,
				manualRowPolicy: settings.groupManualRowPolicy,
				groupAutoExpand: settings.groupAutoExpand,
				groupClosed: closed === true,
				turnClosed: presentation?.turnClosed === true,
				bodyWindowOpen
			});
			const autoOpen = settings.groupAutoExpand && closed !== true;
			const { open, setOpen, toggle: toggleDisclosure, following: followsAuto } = useAutoDisclosure(controller.autoOpen, controller.groupResetVersion);
			const latestStep = props.useChat((snapshot) => latestStepOf(members ?? [], (key) => snapshot.nodes.get(key)));
			const latestStartedAnchorSeq = props.useChat((snapshot) => latestStartedAnchorOf(members ?? [], (key) => snapshot.nodes.get(key)));
			const latestContextAnchorSeq = props.useChat((snapshot) => latestContextAnchorOf(members ?? [], (key) => snapshot.nodes.get(key)));
			const latestCommandAnchorSeq = props.useChat((snapshot) => latestCommandAnchorOf(members ?? [], (key) => snapshot.nodes.get(key)));
			const groupOpenState = (0, react.useMemo)(() => ({
				open,
				auto: autoOpen,
				latestStep,
				latestStartedAnchorSeq,
				latestContextAnchorSeq,
				latestCommandAnchorSeq,
				rowResetVersion: controller.rowResetVersion,
				registerRow: controller.registry.registerRow
			}), [
				open,
				autoOpen,
				latestStep,
				latestStartedAnchorSeq,
				latestContextAnchorSeq,
				latestCommandAnchorSeq,
				controller.rowResetVersion,
				controller.registry.registerRow
			]);
			const deferCollapse = props.useChatNodeBottom(firstKey) === true && props.deferCollapse;
			const turnLocation = props.useChatNode(firstKey, (node) => {
				const location = node?.location;
				return location?.kind === "turn" || location?.kind === "step" ? location.turn : void 0;
			});
			const grouped = props.usePresentation((policy) => stepRunsGrouped(policy.stepGrouping, turnLocation?.status === "open", deferCollapse));
			const reason = turnLocation?.end?.data.reason.kind;
			const alwaysOpen = presentation?.turnClosed === false || presentation?.hasInterleavedInput === true || reason === "aborted" || reason === "interrupted" || reason === "error";
			const spec = presentation?.spec;
			const selectOpen = (0, react.useCallback)((state) => spec !== void 0 && turnProcessOpen(state, spec, deferCollapse), [spec, deferCollapse]);
			const storedOpen = props.useStore(selectOpen);
			const outerHidden = foldCompleted && presentation?.turnClosed === true && spec !== void 0 && !alwaysOpen && !storedOpen;
			const revealOuter = (0, react.useCallback)(() => {
				if (spec !== void 0 && !alwaysOpen) props.actions.setTurnProcessOpen(spec.turn, spec.answerStep ?? 0, true);
			}, [
				props.actions,
				spec,
				alwaysOpen
			]);
			const rootRef = props.useGroupAction(outerHidden, revealOuter);
			const headerRef = (0, react.useRef)(null);
			const deferCompletedTurns = props.usePresentation((policy) => policy.collapseTiming === "next-input");
			useGroupHeaderAction(headerRef, !grouped || deferCompletedTurns && outerHidden);
			(0, react.useEffect)(() => {
				if (outerHidden && rootRef.current !== null && hiddenOrCollapsing(rootRef.current)) setOpen(false);
			}, [
				outerHidden,
				rootRef,
				setOpen
			]);
			const reveal = (0, react.useCallback)(() => {
				setOpen(true);
			}, [setOpen]);
			const bodyElementRef = (0, react.useRef)(null);
			const titleButtonRef = (0, react.useRef)(null);
			(0, react.useLayoutEffect)(() => {
				if (controller.decision.shouldCollapse && grouped && !open && followsAuto) handoffFocusForAutoCollapse(bodyElementRef.current, titleButtonRef.current, globalThis.document, followsAuto);
			}, [
				controller.decision.shouldCollapse,
				grouped,
				open,
				followsAuto
			]);
			const actionBodyRef = props.useGroupAction(grouped && !open, reveal);
			const bodyRef = (0, react.useCallback)((element) => {
				bodyElementRef.current = element;
				actionBodyRef.current = element;
			}, [actionBodyRef]);
			const contentRef = (0, react.useRef)(null);
			const bodyId = (0, react.useId)();
			const { edges, events, initialize, realign } = useProcessScroll(actionBodyRef, contentRef, open, grouped, members !== void 0);
			const previousShape = (0, react.useRef)(null);
			(0, react.useLayoutEffect)(() => {
				const current = {
					open,
					grouped,
					followsAuto
				};
				if (shouldAlignBody(previousShape.current, current)) {
					initialize("bottom");
					realign();
				}
				previousShape.current = current;
			}, [
				open,
				grouped,
				followsAuto,
				initialize,
				realign
			]);
			const toggle = (0, react.useCallback)(() => {
				if (!open) initialize(closed === false ? "bottom" : "top");
				toggleDisclosure();
			}, [
				closed,
				initialize,
				open,
				toggleDisclosure
			]);
			const shownCap = !grouped ? false : open ? true : void 0;
			const [closingCap, setClosingCap] = (0, react.useState)(shownCap ?? true);
			if (shownCap !== void 0 && shownCap !== closingCap) setClosingCap(shownCap);
			const capped = grouped && (!deferCompletedTurns || (shownCap ?? closingCap));
			const height = groupHeight({
				groupAutoExpand: settings.groupAutoExpand,
				capped,
				isCurrent: closed === false,
				unlimited: settings.groupHeightUnlimited,
				mode: settings.groupHeightMode,
				percent: settings.groupHeightPercent
			});
			const [closingHeight, setClosingHeight] = (0, react.useState)(shownCap === void 0 ? null : height);
			const heightStyle = resolveClosingHeight(closingHeight, shownCap, height);
			if (shownCap !== void 0 && !sameGroupHeightStyle(closingHeight, heightStyle)) setClosingHeight(heightStyle);
			if (members === void 0) return null;
			const classes = [
				AutoGroupSeat_module_css_default.body,
				!capped ? AutoGroupSeat_module_css_default.expandedBody : "",
				capped && edges.canScrollUp ? AutoGroupSeat_module_css_default.fadeTop : "",
				capped && edges.canScrollDown ? AutoGroupSeat_module_css_default.fadeBottom : ""
			];
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				ref: rootRef,
				className: AutoGroupSeat_module_css_default.root,
				"data-chat-group-key": groupKey,
				"data-chat-flow-key": groupKey,
				"data-chat-anchor-key": `group:${groupKey}`,
				"data-chat-turn": turn,
				"data-chat-paging-anchor": grouped && !open || void 0,
				"data-step-process": true,
				"data-group-expanded-mode": !grouped || void 0,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					ref: headerRef,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ProcessGroupHeader, {
						groupKey,
						useChatGroup,
						usePresentation: props.usePresentation,
						t: props.t,
						open,
						bodyId,
						toggle,
						titleButtonRef
					})
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					ref: bodyRef,
					id: bodyId,
					className: classes.join(" "),
					"data-step-process-body": true,
					style: heightStyle ?? void 0,
					"data-scroll-up": edges.canScrollUp || void 0,
					"data-scroll-down": edges.canScrollDown || void 0,
					...events,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						ref: contentRef,
						className: AutoGroupSeat_module_css_default.content,
						"data-step-process-content": true,
						"data-chat-flow": "",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(GroupOpenContext.Provider, {
							value: groupOpenState,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(GroupMembers, {
								...props,
								members
							})
						})
					})
				})]
			});
		});
		//#endregion
		//#region src/client/flow/message-chrome.ts
		/**
		* 克隆自 `chat/message-chrome.ts`（100 行）中的时间与时长工具。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 只保留 pending bubble 的时钟与运行时长需要的部分。
		*/
		/** 本地日历日的零时刻（本地午夜的毫秒）。 */
		function startOfLocalDay(ms) {
			const d = new Date(ms);
			d.setHours(0, 0, 0, 0);
			return d.getTime();
		}
		/** 距 `ms` 之后下一个本地午夜的毫秒数（至少 1ms）。 */
		function msUntilNextLocalMidnight(ms) {
			const next = new Date(ms);
			next.setHours(24, 0, 0, 0);
			return Math.max(next.getTime() - ms, 1);
		}
		/**
		* 为消息 IconActions 生成紧凑的本地时间戳。
		* 同一日历日 → `HH:mm`；今年更早 → `clock.md` 模板 + 时钟；其他年份 → `clock.ymd`。
		* @param time - 源 Session 事件的 Unix 毫秒。
		* @param t - 提供 `clock.md` / `clock.ymd` 模板的翻译函数。
		* @param now - 日/年切分的参考时刻（默认当前时钟）。
		* @returns 带日期判断的时钟字符串（24 小时制，零填充）。
		*/
		function formatMessageClock(time, t, now = Date.now()) {
			const pad2 = (n) => String(n).padStart(2, "0");
			const d = new Date(time);
			const n = new Date(now);
			const clock = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
			if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return clock;
			const params = {
				y: d.getFullYear(),
				m: d.getMonth() + 1,
				d: d.getDate()
			};
			return `${d.getFullYear() === n.getFullYear() ? t("clock.md", params) : t("clock.ymd", params)} ${clock}`;
		}
		//#endregion
		//#region src/client/flow/use-calendar-day.ts
		/**
		* 克隆自 `chat/use-calendar-day.ts`（25 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 组件本地的日历日跳动：memo 化的消息行在跨午夜时 props 保持稳定，
		* 因此 IconActions 的时钟需要一个本地日座位，在下一个本地午夜重新触发。
		*/
		/**
		* 每个本地午夜前进的本地日历日零时刻。
		* @returns 当前本地日的午夜毫秒；跨过边界后更新。
		*/
		function useCalendarDay() {
			const [day, setDay] = (0, react.useState)(() => startOfLocalDay(Date.now()));
			(0, react.useEffect)(() => {
				let timer;
				const arm = () => {
					const now = Date.now();
					setDay(startOfLocalDay(now));
					timer = setTimeout(arm, msUntilNextLocalMidnight(now));
				};
				timer = setTimeout(arm, msUntilNextLocalMidnight(Date.now()));
				return () => {
					clearTimeout(timer);
				};
			}, []);
			return day;
		}
		//#endregion
		//#region \0dsh-css:src/client/flow/pending-bubbles.module.css.mjs
		var pending_bubbles_module_css_default = {
			"action": "i71NNW_action",
			"actions": "i71NNW_actions",
			"timeEnd": "i71NNW_timeEnd",
			"timeStart": "i71NNW_timeStart",
			"userRow": "i71NNW_userRow"
		};
		//#endregion
		//#region src/client/flow/PendingIconActions.tsx
		/**
		* 克隆自 `chat/MessageIconActions.tsx` 中 pending bubble 用到的部分。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* pending bubble 只用到"时钟 + 复制"这一条 actions 行，不带 branch / usage。
		* 因此这里只保留 `text` / `time` / `clock` / `className` 四个输入，去掉
		* `onBranch`、`branchUnavailable`、`extraActions`、`usageAction` 分支。
		*
		* rc.1 起复制反馈改用官方 `useClipboardCopy`（内部同样带重复点击闸门与
		* 卸载清理），因此这里不再手写 copied/copyPending/copyTimer/copyEpoch。
		*/
		/**
		* 用户与 pending bubble 共用的"复制 / 时钟"图标行。
		* @param props - 复制文本、事件时间、时钟侧与额外类名。
		* @returns actions 行元素。
		*/
		function PendingIconActions({ text, time, clock, className, t }) {
			const day = useCalendarDay();
			const { copied, onCopy } = (0, _deepseek_ai_dsh_client_ui_primitives_client.useClipboardCopy)(text);
			const clockEl = time === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: clock === "start" ? pending_bubbles_module_css_default.timeStart : pending_bubbles_module_css_default.timeEnd,
				children: formatMessageClock(time, t, day)
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: className === void 0 ? pending_bubbles_module_css_default.actions : `${pending_bubbles_module_css_default.actions} ${className}`,
				"data-clock": clock,
				children: [
					clock === "start" ? clockEl : null,
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.Tooltip, {
						label: copied ? t("copied") : t("copy"),
						side: "bottom",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: pending_bubbles_module_css_default.action,
							"aria-label": copied ? t("copied") : t("copy"),
							onClick: onCopy,
							children: copied ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconCheckOutlineRegular, {}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconCopyOutlineRegular, {})
						})
					}),
					clock === "end" ? clockEl : null
				]
			});
		}
		//#endregion
		//#region src/client/flow/pending-bubbles.tsx
		/**
		* 克隆自 `chat/MessageItem.tsx:209-355`（`UserStyleBubble` 与两个 pending bubble）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* `AutoFlow` 只用到 `PendingSteeringBubble` 与 `PendingSubmissionBubble`。
		* 这两个 bubble 只在"用户刚提交、durable 消息尚未到达"的短暂窗口渲染，
		* 但它们是用户能直接感知的视觉反馈，因此完整保留其外观与行为。
		*
		* 未克隆的部分（本插件用不到）：
		*   - `UserMessageNodeView` / `ContextMessageNodeView` 等 keyed renderer
		*     （它们由官方 `conversation.chat.node` 注册，我们只包裹 assistant-step）
		*   - `CompactionItem` / `ContextInjectionRow`（同上）
		*   - `RetryNodeView` / `TurnErrorNodeView` / `TurnMaxTokensNodeView`（同上）
		*/
		const EMPTY_TEXT_FACTS = {};
		/** 把原始 content 数组拆成文本、附件与其余块。 */
		function contentParts(content) {
			const texts = [];
			const attachments = [];
			const rest = [];
			for (const block of content) {
				const b = block;
				if (b.type === "text" && typeof b.text === "string") texts.push(b.text);
				else if (b.type === "image" && b.attachment !== void 0) attachments.push({
					type: "image",
					image: { attachment: b.attachment }
				});
				else if (b.type === "file" && b.attachment !== void 0) attachments.push({
					type: "file",
					file: b.attachment
				});
				else rest.push(block);
			}
			return {
				text: texts.join(""),
				attachments,
				rest
			};
		}
		/** 用户与 steering 行共用的右对齐气泡。 */
		function UserStyleBubble({ content, loadImage, renderFactorySlot, actions, pending = false, echo = false, referenceLabels, previewAttachments, facts: inputFacts = EMPTY_TEXT_FACTS, interactive = false }) {
			const parts = (0, react.useMemo)(() => contentParts(content), [content]);
			const prepared = (0, react.useMemo)(() => ({
				text: parts.text,
				attachments: previewAttachments ?? parts.attachments,
				extraBlocks: parts.rest,
				...referenceLabels === void 0 ? {} : { referenceLabels }
			}), [
				parts,
				previewAttachments,
				referenceLabels
			]);
			const facts = (0, react.useMemo)(() => ({
				...inputFacts,
				...referenceLabels === void 0 ? {} : { sessionLabels: referenceLabels }
			}), [inputFacts, referenceLabels]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: pending_bubbles_module_css_default.userRow,
				"data-pending-steering": pending || void 0,
				"data-submission-echo": echo || void 0,
				children: [renderFactorySlot("conversation.chat.user.content", {
					content: prepared,
					loadImage,
					facts,
					interactive
				}), actions?.(prepared.text)]
			});
		}
		/**
		* 渲染一条 Host 权威的待处理 steering 项，视觉语言与其最终的 durable 转录节点一致。
		* @param props - 待处理内容、已授权的图片加载器与 Factory/locale 座位。
		* @returns pending steering 气泡。
		*/
		function PendingSteeringBubble({ content, loadImage, renderFactorySlot, t }) {
			const renderActions = (0, react.useCallback)((text) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PendingIconActions, {
				text,
				clock: "start",
				className: pending_bubbles_module_css_default.actions,
				t
			}), [t]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(UserStyleBubble, {
				content,
				renderFactorySlot,
				loadImage,
				pending: true,
				actions: renderActions
			});
		}
		/**
		* 渲染一条本地转录或 steering 提交回声，外观与替换它的 Host 出现一致：
		* 草稿文本加对象 URL 预览，从提交点击可见直到 durable `user/message` 或
		* steering 出现渲染。
		* @param props - 待处理提交、已授权的图片加载器与渲染座位。
		* @returns 回声用户气泡。
		*/
		function PendingSubmissionBubble({ submission, loadImage, renderFactorySlot, t }) {
			const content = (0, react.useMemo)(() => submission.text === "" ? [] : [{
				type: "text",
				text: submission.text
			}], [submission.text]);
			const previewAttachments = (0, react.useMemo)(() => submission.attachments.map((attachment) => attachment.type === "image" ? {
				type: "image",
				image: { preview: {
					url: attachment.value.previewUrl,
					...attachment.value.name === void 0 ? {} : { name: attachment.value.name },
					...attachment.value.width === void 0 ? {} : { width: attachment.value.width },
					...attachment.value.height === void 0 ? {} : { height: attachment.value.height }
				} }
			} : {
				type: "file",
				file: attachment.value
			}), [submission.attachments]);
			const renderActions = (0, react.useCallback)((text) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PendingIconActions, {
				text,
				time: submission.time,
				clock: "start",
				className: pending_bubbles_module_css_default.actions,
				t
			}), [submission.time, t]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(UserStyleBubble, {
				content,
				previewAttachments,
				renderFactorySlot,
				loadImage,
				pending: submission.placement === "steering",
				echo: true,
				actions: renderActions
			});
		}
		//#endregion
		//#region src/client/flow/RunningWhaleTail.tsx
		/**
		* 克隆自 `chat/RunningWhaleTail.tsx`（19 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 逐字保留。APNG 资源由构建期插件转成 data URL（见 tsdown.config.ts）。
		*/
		/** 鲸鱼尾部的静止轮廓路径（官方同值）。 */
		const REST_PATH = "M8.844 13.742C8.967 12.328 8.45 10.4 8.45 9.65C8.45 8.94 8.88 8.43 9.6 8.43C11.285 8.43 12.106 8.281 12.685 8.104C13.71 7.791 14.585 6.768 15.055 5.945C15.137 5.803 14.99 5.641 14.829 5.671C13.829 5.86 12.828 5.376 11.827 4.978C10.659 4.514 9.491 4.707 8.935 4.876C8.805 4.915 8.658 4.819 8.636 4.686C8.468 3.643 7.405 2.615 5.498 2.238C4.54 2.048 3.748 1.574 3.347 1.202C3.252 1.113 3.088 1.125 3.03 1.242C2.628 2.059 2.168 3.82 5.248 6.115C5.82 6.494 6.31 6.785 6.574 7.637C6.72 8.104 6.157 9.168 6.061 9.368C5.157 11.27 5.089 12.19 4.926 13.742";
		/**
		* 渲染装饰性运行图标；动画时序由 APNG 资源自身决定。
		* @returns 按浏览器能力与无障碍偏好选择的遮罩或静态 SVG。
		*/
		function RunningWhaleTail() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: chat_flow_module_css_default.runningIcon,
				"aria-hidden": "true",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: chat_flow_module_css_default.runningWhaleAnimated }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
					className: chat_flow_module_css_default.runningWhaleStill,
					width: "100%",
					height: "100%",
					viewBox: "0 0 16 16",
					fill: "none",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
						d: REST_PATH,
						stroke: "currentColor",
						strokeWidth: 1
					})
				})]
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/flow/accessibility.module.css.mjs
		var accessibility_module_css_default = { "visuallyHidden": "_6uU8na_visuallyHidden" };
		//#endregion
		//#region src/client/flow/RunningStatus.tsx
		/**
		* 克隆自 `chat/RunningStatus.tsx`。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 逐字保留（含 `RunningWhaleTail`），仅改 import 路径。这是 flow 尾部的
		* 运行指示器，与折叠策略无关，必须与官方完全一致。
		*
		* rc.1 新增两态：
		*   - `paused`：Client 观察不到 Session 时冻结已用时长，避免计时器空转。
		*   - `holding`：Session 已停但 Turn 尚未关闭 —— 保留槽位但不显示、不播报，
		*     这样 Turn 的动作行接替它时尾部不会抖动。
		*/
		/**
		* 在当前 Turn 内容之后显示实时已用时长，不播报每一次跳动。
		* @param props - 当前 Turn 的开始时间、暂停状态与本地化文案。
		* @returns 蓝色运行指示器；Session 运行时挂载，或在 Turn 的动作行接替它之前
		* 隐身占住槽位。
		*/
		const RunningStatus = (0, react.memo)(function RunningStatus({ startTime, paused, holding = false, t }) {
			const [now, setNow] = (0, react.useState)(Date.now);
			(0, react.useEffect)(() => {
				if (startTime === void 0 || paused || holding) return;
				setNow(Date.now());
				const timer = setInterval(() => {
					setNow(Date.now());
				}, LIVE_RUN_CLOCK_INTERVAL_MS);
				return () => {
					clearInterval(timer);
				};
			}, [
				startTime,
				paused,
				holding
			]);
			const label = startTime === void 0 ? t("chat.deepDiving") : t("chat.deepDivingFor", { duration: formatRunDuration(Math.max(1e3, now - startTime), t).map((part) => part.text).join("") });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: chat_flow_module_css_default.running,
				"data-chat-running": true,
				"data-holding": holding ? "" : void 0,
				"aria-hidden": holding || void 0,
				children: [
					holding ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: accessibility_module_css_default.visuallyHidden,
						role: "status",
						"aria-live": "polite",
						"aria-atomic": "true",
						children: t("chat.deepDiving")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: chat_flow_module_css_default.runningDivider,
						"aria-hidden": "true"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: chat_flow_module_css_default.runningContent,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(RunningWhaleTail, {}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.TextShimmer, {
							active: !holding,
							className: chat_flow_module_css_default.runningText,
							children: label
						})]
					})
				]
			});
		});
		//#endregion
		//#region src/client/flow/AutoFlow.tsx
		/**
		* 克隆自 `chat/ChatFlow.tsx`。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（仅一处）：
		*   - `ChatNodeSeat` → `AutoNodeSeat`，`ChatGroupSeat` → `AutoGroupSeat`。
		*
		* 不可改动（关键）：
		*   - `entries` 的顺序与 `chatRenderKey` 的用法 → React key 稳定性与滚动锚点
		*   - `pendingRows` 的三段分组与 splice 位置 → 本地回声的挂载身份
		*   - `RunningStatus` 的尾部位置
		*/
		/**
		* 回声是否是本地提交，而不是 Host 侧待处理 steering 项。
		* @param item - 待处理输入项。
		* @returns 是本地提交时为真。
		*/
		function isLocalSubmission(item) {
			return "requestId" in item;
		}
		/**
		* 回声是否是会开启新 Turn 的本地提交。
		* @param item - 待处理输入项。
		* @returns 是转录回声时为真。
		*/
		function isTranscriptEcho(item) {
			return isLocalSubmission(item) && item.placement === "transcript";
		}
		/**
		* 渲染 flow，不添加 DOM 父节点、不改变 keyed 行的位置。
		*/
		const AutoFlow = (0, react.memo)(function AutoFlow({ entries, pendingInputs, lastInputTurn, deferCollapse, useSession, useChat, useChatNode, useChatNodeBottom, useChatNodeProcess, useChatGroup, usePresentation, useConnectionState, useStore, actions, renderSlot, renderFactorySlot, t, useGroupAction, useGroupHeaderAction, cwd, openFile, inspectCall, inspectRequest, forkAt, loadImage }) {
			const nodeStore = useChat((snapshot) => snapshot.nodes);
			const running = useSession((snapshot) => snapshot.running);
			const disconnected = useConnectionState((state) => state === "disconnected" || state === "connecting");
			const latestTurnAnchor = useChat((snapshot) => snapshot.navigation.items().at(-1)?.anchorKey);
			const runningStartTime = useChatNode(latestTurnAnchor ?? "", (node) => {
				const location = node?.location;
				return location?.kind === "turn" || location?.kind === "step" ? location.turn.status === "open" ? location.turn.start?.time : void 0 : void 0;
			});
			const latestTurnOpen = useChatNode(latestTurnAnchor ?? "", (node) => {
				const location = node?.location;
				return (location?.kind === "turn" || location?.kind === "step") && location.turn.status === "open";
			});
			const holding = !running && latestTurnOpen;
			const seatProps = {
				nodeStore,
				useChatNode,
				useChatNodeBottom,
				useChatNodeProcess,
				usePresentation,
				useStore,
				actions,
				renderSlot,
				t,
				useGroupAction,
				deferCollapse,
				cwd,
				openFile,
				inspectCall,
				inspectRequest,
				forkAt,
				loadImage
			};
			const rows = entries.map((entry) => {
				switch (entry.kind) {
					case "node": return /* @__PURE__ */ (0, react.createElement)(AutoNodeSeat, {
						...seatProps,
						key: chatRenderKey(entry),
						nodeKey: entry.key,
						...entry.groupPart === void 0 ? {} : { groupPart: entry.groupPart }
					});
					case "group": return /* @__PURE__ */ (0, react.createElement)(AutoGroupSeat, {
						...seatProps,
						key: chatRenderKey(entry),
						groupKey: entry.key,
						useChat,
						useChatGroup,
						useGroupHeaderAction
					});
					default: throw new Error(`未知的 RenderEntry：${JSON.stringify(entry)}`);
				}
			});
			const firstTranscript = pendingInputs.findIndex(isTranscriptEcho);
			const leadingRows = [];
			const openingRows = [];
			const pendingRows = [];
			for (const [index, item] of pendingInputs.entries()) {
				const row = isLocalSubmission(item) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PendingSubmissionBubble, {
					submission: item,
					loadImage,
					renderFactorySlot,
					t
				}, item.requestId) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PendingSteeringBubble, {
					content: item.content,
					loadImage,
					renderFactorySlot,
					t
				}, item.id);
				if (index <= firstTranscript) leadingRows.push(row);
				else if (isTranscriptEcho(item)) openingRows.push(row);
				else pendingRows.push(row);
			}
			const tail = entries.at(-1);
			const node = tail?.kind === "node" ? nodeStore.get(tail.key) : void 0;
			if (node?.kind === "turn-process" && node.location.kind === "turn" && node.location.turn.status === "open" && node.location.turn.turn !== lastInputTurn) rows.splice(rows.length - 1, 0, ...leadingRows.splice(0));
			return [
				...rows,
				...leadingRows,
				...openingRows,
				...running || holding ? [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(RunningStatus, {
					startTime: runningStartTime,
					paused: disconnected,
					holding,
					t
				}, "running")] : [],
				...pendingRows
			];
		});
		//#endregion
		//#region node_modules/@deepseek-ai/dsh-util-workspace-path/lib/index.js
		/**
		* Browser-safe Workspace path and display helpers.
		* @module @deepseek-ai/dsh-util-workspace-path
		*/
		/** Whether a path uses a Windows drive or UNC prefix. */
		function isWindowsStylePath(value) {
			return /^[A-Za-z]:[/\\]/.test(value) || value.startsWith("\\\\");
		}
		/**
		* Whether a path is absolute in either spelling the Host accepts: POSIX (`/a/b`) or Windows drive or UNC.
		* @param path - the path to classify.
		* @returns `true` for an absolute path; `false` for a Workspace-relative one.
		*/
		function isAbsoluteWorkspacePath(path) {
			return path.startsWith("/") || isWindowsStylePath(path);
		}
		/**
		* Address a decoded absolute file path through the authenticated file route.
		* @param base - HTTP(S) application base, including its deployment prefix, or `dsh-app://app/`.
		* @param path - Native file path; URL escapes in authored Markdown must already be decoded.
		* @returns File URL, or undefined for unsupported transports and non-absolute paths.
		*/
		function fileMediaUrl(base, path) {
			if (!/^https?:/u.test(base) && !base.startsWith("dsh-app://app/") || !isAbsoluteWorkspacePath(path) || /^[/\\]{2}/u.test(path) || /[\u0000-\u001f\u007f]/u.test(path)) return void 0;
			return new URL(`api/file?path=${encodeURIComponent(path)}`, base).href;
		}
		//#endregion
		//#region src/client/assistant/markdown-labels.ts
		/**
		* 为一次 locale 修订构建完整的 Markdown chrome 文案。
		* @param t - Chat locale 座位。
		* @returns 代码块与脚注的文案。
		*/
		function markdownLabels(t) {
			const translate = t;
			return {
				code: {
					copyLabel: translate("copy"),
					copiedLabel: translate("copied"),
					toolbarLabels: {
						codeLabel: translate("codeBlock.title"),
						wrapLabel: translate("codeBlock.wrap"),
						unwrapLabel: translate("codeBlock.unwrap")
					}
				},
				footnotes: translate("markdown.footnotes")
			};
		}
		//#endregion
		//#region src/client/assistant/reasoning-text.ts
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
		function reasoningText(text) {
			if (text[0] !== "<") return text;
			const opening = "<signature>";
			if (opening.startsWith(text)) return "";
			if (!text.startsWith(opening)) return text;
			const end = text.indexOf("</signature>", 11);
			if (end === -1) return "";
			let start = end + 12;
			while (start < text.length) if (text[start] === "\n") start++;
			else if (text[start] === "\r" && text[start + 1] === "\n") start += 2;
			else break;
			return text.slice(start);
		}
		//#endregion
		//#region \0dsh-css:src/client/assistant/AutoReasoningRow.module.css.mjs
		var AutoReasoningRow_module_css_default = {
			"leading": "_7kZaiW_leading",
			"root": "_7kZaiW_root",
			"row": "_7kZaiW_row",
			"separator": "_7kZaiW_separator",
			"summary": "_7kZaiW_summary",
			"summaryText": "_7kZaiW_summaryText",
			"thinkBody": "_7kZaiW_thinkBody",
			"title": "_7kZaiW_title"
		};
		//#endregion
		//#region src/client/assistant/AutoReasoningRow.tsx
		/**
		* 克隆自 `chat/ReasoningRow.tsx`（112 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（两处）：
		*   - `useDisclosure()` → `useRegisteredAutoDisclosure(autoOpenFor(...), resetVersion)`（可配置的收起时机与手动行登记）；
		*   - 新增 `useDisclosureResetVersion()` 订阅——外层 Turn 的官方 reset
		*     必须能清除本行的人工覆盖（见 `disclosure-reset-context.ts`）。
		*
		* 收起时机这一层是 2026-10-23 的修订：此前思考行只有「流式中 && 组展开」这一
		* 条硬编码规则（等价于时机 1「本条完成时」），现在与工具行**共用同一套四个
		* 时机、同一段判据**（`collapse-timing.ts`）。两者的差别只在信号怎么取：
		* 思考的 `done` 是「不再是流式尾部」，坐标直接来自所属 `assistant-step` 节点。
		*
		* 保留不动：
		*   - 折叠态的首行摘要预览与 `TextShimmer`
		*   - 全部 `data-*` 属性（官方 CSS 依赖）
		*   - 展开时通过 `renderSlot('conversation.chat.reasoning.body')` 渲染正文
		*     ——这是**官方 binding**，因此正文排版与官方完全一致
		*   - `running` 的无障碍播报
		*/
		/** 思考行的图标（官方同值）。 */
		const THINK_ICON = /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconThinkOutlineRegular, { size: 14 });
		/**
		* 取文本首行。
		* @param text - 完整文本。
		* @returns 第一行（不含换行）。
		*/
		function firstLine$2(text) {
			const newline = text.indexOf("\n");
			return newline === -1 ? text : text.slice(0, newline);
		}
		/**
		* 克隆自 `chat/ReasoningRow.tsx:16-32`。
		*
		* 流式期间，取"最新的、已完成的段落"的首行作为摘要。
		* 未完成的单行没有摘要，因此预览不会因半行文本而跳动。
		* @param text - 完整或流式思考文本。
		* @returns 摘要文本；无可用段落时为空串。
		*/
		function latestCompletedParagraphFirstLine(text) {
			let summary = "";
			let paragraphStart = 0;
			const separator = /\r?\n(?:[\t ]*\r?\n)+/g;
			while (true) {
				const nextParagraph = separator.exec(text);
				const paragraphEnd = nextParagraph === null ? text.length : nextParagraph.index + nextParagraph[0].indexOf("\n");
				const newline = text.indexOf("\n", paragraphStart);
				if (newline !== -1 && newline <= paragraphEnd) {
					const candidate = text.slice(paragraphStart, newline).trim();
					if (candidate !== "") summary = candidate;
				}
				if (nextParagraph === null) return summary;
				paragraphStart = nextParagraph.index + nextParagraph[0].length;
			}
		}
		/**
		* 渲染一段助手思考，收起时机由设置决定（默认「下一条操作出现时」）。
		*
		* 折叠态的摘要省略双星号标记；展开态渲染完整 Markdown。
		* 模式变化只切换 CSS 显示，不卸载折叠态摘要。
		* @param props - 思考文本、两个坐标、流式状态、渲染座位与本地化。
		* @returns 思考的 disclosure。
		*/
		const AutoReasoningRow = (0, react.memo)(function AutoReasoningRow({ step, anchorSeq, text, running, textInteractionSource = false, usePresentation, renderSlot, t }) {
			const group = (0, react.useContext)(GroupOpenContext);
			const settings = useAutoExpandSettings();
			const resetVersion = useDisclosureResetVersion();
			const { open: expanded, toggle } = useRegisteredAutoDisclosure(autoOpenFor({
				timing: settings.reasoningCollapseTiming,
				done: !running,
				isLatestBatch: isLatestStep(step, group.latestStep),
				isLatestNode: isLatestAnchor(anchorSeq, group.latestStartedAnchorSeq),
				enabled: settings.reasoningAutoExpand && group.open && group.auto
			}), resetVersion);
			const { text: displayText, hidden } = (0, react.useMemo)(() => {
				const next = reasoningText(text);
				return {
					text: next,
					hidden: next !== text && next.trim() === ""
				};
			}, [text]);
			const summaryText = running ? latestCompletedParagraphFirstLine(displayText) : firstLine$2(displayText);
			const summary = (0, react.useMemo)(() => summaryText.replaceAll("**", ""), [summaryText]);
			const preview = usePresentation((policy) => !expanded && summary !== "" && (running || policy.settledReasoningPreview));
			const collapsedContent = (0, react.useMemo)(() => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: AutoReasoningRow_module_css_default.separator,
				"data-shimmer-decoration": true,
				"aria-hidden": true
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: AutoReasoningRow_module_css_default.summary,
				"data-streaming": running || void 0,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: AutoReasoningRow_module_css_default.summaryText,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.TextShimmer, { children: summary })
				})
			})] }), [running, summary]);
			const content = (0, react.useMemo)(() => expanded ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: AutoReasoningRow_module_css_default.thinkBody,
				"data-text-interaction-source": textInteractionSource && !running ? "" : void 0,
				children: renderSlot("conversation.chat.reasoning.body", {
					rawText: text,
					text: displayText,
					running
				})
			}) : void 0, [
				expanded,
				renderSlot,
				running,
				text,
				displayText,
				textInteractionSource
			]);
			if (hidden) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: AutoReasoningRow_module_css_default.root,
				"data-variant": "think",
				"data-state": running ? "running" : "ok",
				"data-expanded": expanded || void 0,
				"data-preview": preview || void 0,
				children: [running && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: accessibility_module_css_default.visuallyHidden,
					children: t("row.running")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					rowClassName: AutoReasoningRow_module_css_default.row,
					leadingClassName: AutoReasoningRow_module_css_default.leading,
					titleClassName: AutoReasoningRow_module_css_default.title,
					icon: THINK_ICON,
					title: t("message.think"),
					running,
					open: expanded,
					expandable: true,
					expandOnRowClick: true,
					onToggle: toggle,
					collapsedContent,
					children: content
				})]
			});
		});
		//#endregion
		//#region \0dsh-css:src/client/assistant/AutoAssistantMarkdown.module.css.mjs
		var AutoAssistantMarkdown_module_css_default = {
			"actions": "w0qR0G_actions",
			"body": "w0qR0G_body",
			"reasoning": "w0qR0G_reasoning",
			"root": "w0qR0G_root",
			"stopped": "w0qR0G_stopped"
		};
		//#endregion
		//#region src/client/assistant/AutoAssistantMarkdown.tsx
		/**
		* 克隆自 `chat/AssistantMarkdown.tsx`（171 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（一处）：
		*   - `ReasoningRow` → `AutoReasoningRow`（接自动展开策略）。
		*   - 不再接收 `useDisclosure` prop（思考行自己用 `useAutoDisclosure`）。
		*   - 额外接收节点的 `step` 与 `anchorSeq`，原样转发给每个思考行。
		*
		* 为什么必须完整重写而不是包裹：官方 `AssistantNodeView` 内部固定引用
		* 官方 `AssistantMarkdown`，无法从外部替换其中一层。而官方
		* `AssistantNodeView` 的 children 声明（`conversation.chat.reasoning.body`
		* 与 `conversation.chat.message.images`）必须保留，因此走原地包裹 +
		* 自实现 Markdown 层（见 spec/DESIGN.md 4.4）。
		*
		* 必须逐条对齐的 6 个细节（遗漏有可见后果）：
		*   1. `hasVisible` 判定 —— 否则工具组之间出现空壳行
		*   2. `groupPart` 过滤 —— 否则 reasoning/response 重复渲染
		*   3. 空白 reasoning 跳过 —— 否则出现空思考行
		*   4. 图片组以**首块索引**为 key —— 否则流式追加时 gallery remount
		*   5. `interrupted` stopped 标记 —— 否则中断态缺标记
		*   6. `reasoningHidden` —— 否则整轮折叠时思考泄漏（第一层失效）
		*/
		/**
		* 克隆自 `chat/AssistantMarkdown.tsx:23-28`。
		*
		* 图片目标（忽略 query/fragment 后缀）的独立回退解析。
		* @param base - 渲染时的规范 `document.baseURI`。
		* @param value - 作者书写的 Markdown 目标；URL 转义只解码一次。
		* @returns 绝对 Web 或 Desktop file-API URL；不支持的协议与非本地路径返回 undefined。
		*/
		function localPathMediaUrl(base, value) {
			let path;
			try {
				path = decodeURIComponent(value.split(/[?#]/u)[0] ?? "");
			} catch {
				return;
			}
			return fileMediaUrl(base, path);
		}
		/** 把非空白 reasoning 块渲染为独立 disclosure，与回复并列。 */
		const AutoAssistantMarkdown = (0, react.memo)(function AutoAssistantMarkdown({ step, anchorSeq, blocks, streaming, textInteractionSource = false, interrupted, loadImage, groupPart, reasoningHidden = false, usePresentation, revealProcess, mentions, renderSlot, useGroupAction, t }) {
			const labels = (0, react.useMemo)(() => markdownLabels(t), [t]);
			const pathImages = (0, react.useMemo)(() => {
				return { resolve: (value) => localPathMediaUrl(document.baseURI, value) };
			}, []);
			const truncatedLabel = (0, react.useCallback)((total) => t("json.truncated", { total }), [t]);
			const last = blocks.length - 1;
			if (!(streaming || interrupted === true || blocks.some((block) => block.kind !== "tool-call"))) return null;
			const rendered = [];
			for (let i = 0; i < blocks.length; i++) {
				const block = blocks[i];
				if (block === void 0) continue;
				if (groupPart === "reasoning" && block.kind !== "reasoning") continue;
				if (groupPart === "response" && block.kind === "reasoning") continue;
				switch (block.kind) {
					case "text":
						rendered.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.MarkdownText, {
							text: block.text,
							streaming,
							labels,
							fileMentions: mentions,
							pathImages,
							textInteractionSource
						}, i));
						break;
					case "reasoning":
						if (reasoningText(block.text).trim() === "") break;
						rendered.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ProcessReasoning, {
							hidden: reasoningHidden,
							reveal: revealProcess,
							useGroupAction,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoReasoningRow, {
								step,
								anchorSeq,
								text: block.text,
								running: streaming && i === last,
								usePresentation,
								renderSlot,
								textInteractionSource,
								t
							})
						}, i));
						break;
					case "image": {
						const start = i;
						const group = [block];
						while (i + 1 < blocks.length) {
							const next = blocks[i + 1];
							if (next === void 0 || next.kind !== "image") break;
							group.push(next);
							i += 1;
						}
						rendered.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)(react.Fragment, { children: renderSlot("conversation.chat.message.images", {
							images: group.map(({ attachment }) => ({ attachment })),
							loadImage,
							align: "start"
						}) }, start));
						break;
					}
					case "tool-call": break;
					default: rendered.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.JsonBlock, {
						label: t("message.unknownBlock"),
						payload: block.block,
						truncatedLabel
					}, i));
				}
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: AutoAssistantMarkdown_module_css_default.root,
				"data-streaming": streaming || void 0,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: AutoAssistantMarkdown_module_css_default.body,
					children: [rendered, interrupted && (groupPart === void 0 || groupPart === "response" || !blocks.some((block) => block.kind !== "reasoning" && block.kind !== "tool-call")) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: AutoAssistantMarkdown_module_css_default.stopped,
						children: t("message.stopped")
					})]
				})
			});
		});
		/**
		* 克隆自 `chat/AssistantMarkdown.tsx:157-165`。
		*
		* 把一段思考包进受 Turn 级可见性控制的容器。`useGroupAction` 绑定折叠
		* 动画与浏览器查找的 reveal。
		*/
		function ProcessReasoning({ hidden, reveal, useGroupAction, children }) {
			const ref = useGroupAction(hidden, reveal ?? NOOP);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				ref,
				className: AutoAssistantMarkdown_module_css_default.reasoning,
				"data-turn-process-inline": hidden || void 0,
				children
			});
		}
		/** 空操作。 */
		const NOOP = () => {};
		//#endregion
		//#region src/client/assistant/AutoAssistantNodeView.tsx
		/**
		* 克隆自 `chat/AssistantNodeView.tsx`（67 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（两处）：
		*   - 渲染 `AutoAssistantMarkdown` 而非官方 `AssistantMarkdown`。
		*   - 不再向 Markdown 层传 `useDisclosure`（思考行自己管状态）。
		*   - 额外下传节点的 `step` 与 `anchorSeq`（思考行收起时机的两个坐标）。
		*   - **可选宿主注入降级**：`useContextMenu` / `fileMentions` /
		*     `resolveFilePath` 可能缺失或形状不对，逐项校验后退化为「没有右键
		*     手势」，绝不让整行渲染崩掉（见 `wrap.ts` 的约定）。
		*
		* 保留不动（关键）：
		*   - `reasoningHidden` 的计算 —— 这是第一层（整轮折叠）的职责。
		*     当整轮折叠、该 step 是 answer step、且 `inlineReasoning` 时，
		*     思考必须隐藏。漏掉会让第一层失效、思考泄漏。
		*   - `turn-tail` 订阅与 `owner`/`mentions` 计算 —— 决定是否显示文件提及链接。
		*   - `revealProcess` —— 展开整轮。
		*
		* 为什么必须重写而非包裹：官方组件内部固定引用官方 `AssistantMarkdown`，
		* 无法从外部替换其中一层（见 spec/DESIGN.md 4.4）。
		*/
		/**
		* 没有任何右键手势时使用的稳定空实现。
		*
		* 必须是**模块级常量**：它的引用进入 `useMemo` 依赖，每次渲染新建函数会让
		* `mentions` 每帧重算。
		* @returns 空的触发属性。
		*/
		const NO_GESTURES = () => ({});
		/**
		* 流式、已结算与已中断的 Assistant 状态共享同一个 keyed 渲染实例。
		*
		* ## 为什么按注入**存在性**分派组件（而不是条件调用 hook）
		*
		* React 按**调用顺序**记录 Hook；同一个组件实例的 Hook 数量在渲染之间变化
		* 会抛「Rendered more/fewer hooks than during the previous render」。
		* `useContextMenu` 是宿主注入的 hook，缺失时**根本不能调用**，因此
		* 「存在就调、缺失就跳过」在运行中增删注入时必然崩溃。
		*
		* 这里把两种形态做成**两个组件**：宿主注入的形状决定渲染哪一个。两者内部的
		* Hook 顺序各自恒定；注入增删只会切换实现（子树重新挂载），不会再改变任何
		* 一个组件实例的 Hook 数量。降级路径上唯一的代价是切换瞬间内层 disclosure
		* 状态复位——这远好于整行崩溃，且注入本身只在插件装载时变化。
		* @param props - 完整 node 视图 props。
		* @returns 注入齐全或有降级实现。
		*/
		const AutoAssistantNodeView = (0, react.memo)(function AutoAssistantNodeView(props) {
			const { useContextMenu } = props;
			return typeof useContextMenu === "function" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoAssistantNodeViewWithMenu, {
				...props,
				useContextMenu
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoAssistantNodeViewWithoutMenu, { ...props });
		});
		/**
		* 注入齐全的形态：调用宿主的 `useContextMenu` 并把它包装成文件手势绑定。
		*
		* Hook 顺序恒定：`useContextMenu()` → `useCallback` → 内层视图的 Hook。
		* 返回值形状在 `getFileTriggerProps` 里校验（宿主版本不匹配时 `useContextMenu`
		* 可能返回 `undefined` 或缺 `getTriggerProps`）。
		* @param props - 完整 node 视图 props（`useContextMenu` 由分派保证存在）。
		* @returns 渲染结果。
		*/
		function AutoAssistantNodeViewWithMenu({ useContextMenu, resolveFilePath, sessionId, ...props }) {
			const menu = useContextMenu();
			const getFileTriggerProps = (0, react.useCallback)((path) => {
				if (typeof menu?.getTriggerProps !== "function" || typeof resolveFilePath !== "function") return NO_GESTURES();
				return menu.getTriggerProps(() => ({
					kind: "file",
					value: {
						sessionId,
						path: resolveFilePath(path)
					}
				}));
			}, [
				menu,
				resolveFilePath,
				sessionId
			]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoAssistantNodeViewBody, {
				...props,
				resolveFilePath,
				sessionId,
				getFileTriggerProps
			});
		}
		/**
		* 降级形态：宿主没有注入 `useContextMenu`，不产生任何右键手势。
		* @param props - 完整 node 视图 props。
		* @returns 渲染结果。
		*/
		function AutoAssistantNodeViewWithoutMenu(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoAssistantNodeViewBody, {
				...props,
				getFileTriggerProps: NO_GESTURES
			});
		}
		/**
		* 两种注入形态共享的视图主体。
		*
		* 这里只消费已经归一化的 `getFileTriggerProps`，因此 Hook 顺序与宿主注入
		* 形状无关。
		* @param props - 完整 node 视图 props 与归一化的手势绑定。
		* @returns 渲染结果。
		*/
		function AutoAssistantNodeViewBody({ node, groupPart, useGroupAction, useTurnData, turnProcess, openFile, loadImage, fileMentions, usePresentation, renderSlot, t, getFileTriggerProps }) {
			const data = node.data;
			const turn = node.location.kind === "turn" || node.location.kind === "step" ? node.location.turn : void 0;
			const tail = useTurnData("turn-tail");
			const owner = (0, react.useMemo)(() => {
				if (turn?.status !== "closed" || data.finalNode === void 0) return void 0;
				if (tail?.closing?.finalNode.seq !== data.finalNode.seq) return void 0;
				return {
					turn,
					seq: data.finalNode.seq,
					openFile
				};
			}, [
				data.finalNode,
				openFile,
				tail,
				turn
			]);
			const mentions = (0, react.useMemo)(() => owner === void 0 || typeof fileMentions !== "function" ? void 0 : fileMentions(owner, getFileTriggerProps), [
				fileMentions,
				owner,
				getFileTriggerProps
			]);
			const keepReplies = usePresentation((policy) => policy.foldedReplies === "all");
			const reasoningHidden = turnProcess !== void 0 && turnProcess.foldable && (keepReplies ? groupPart !== "reasoning" : turnProcess.spec.answerStep === data.step && turnProcess.spec.inlineReasoning) && !turnProcess.open;
			const revealProcess = (0, react.useCallback)(() => {
				turnProcess?.setOpen(true);
			}, [turnProcess]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoAssistantMarkdown, {
				step: data.step,
				anchorSeq: node.anchorSeq,
				blocks: data.blocks,
				groupPart,
				streaming: data.status === "running",
				textInteractionSource: data.status === "settled" && data.finalNode?.messageId !== void 0,
				interrupted: data.status === "interrupted",
				loadImage,
				reasoningHidden,
				useGroupAction,
				usePresentation,
				renderSlot,
				revealProcess,
				mentions,
				t
			});
		}
		//#endregion
		//#region src/client/tool/tool-auto-open.ts
		/**
		* 工具行自动展开的判据（纯函数）。
		*
		* 单独成模块的理由与 `scroll-align.ts` / `settings-card-state.ts` 相同：
		* 这是有分支的判定逻辑，必须能被直接断言。hook 需要 React dispatcher，
		* 但「这一行该不该自动展开」是纯数据推导。
		*
		* ## 为什么是三个条件的合取
		*
		* ```
		* toolAutoOpen = 开关 && 本组 body 展开 && 本组处于当前轮的自动展开窗口
		* ```
		*
		* **第三个条件是最容易漏掉的一个。** `groupOpen` 单独用会出问题：
		* 用户手动展开一个**历史** group 时 `groupOpen` 为真，若只看它，历史大段里
		* 的工具行就会全部自动弹出，直接破坏本插件「历史轮次完全不受影响」的核心
		* 承诺（`spec/CAPABILITY-MATRIX.md` E1）。
		*
		* `groupAuto` 取 `AutoGroupSeat` 里已有的
		* `settings.groupAutoExpand && !(closed === true)`——它恰好就是「这一组是不是
		* 当前轮里正在自动展开的那一组」。
		*
		* 四种组合的语义见 `spec/P7-PLAN.md` §3.1。
		*/
		/**
		* 判断某个工具行是否应处于自动展开状态。
		* @param input - 用户开关与本组的两个状态。
		* @returns 是否自动展开。
		*/
		function toolAutoOpen(input) {
			return input.toolAutoExpand && input.groupOpen && input.groupAuto;
		}
		/**
		* 判断某个工具行**此刻是否应处于自动展开状态**。
		*
		* 这把「三合取」（{@link toolAutoOpen}）与「收起时机」（`autoOpenFor`）合成
		* 一个判据，是工具行状态的**唯一来源**：
		*
		* | 调用方 | 用途 |
		* |---|---|
		* | `use-tool-disclosure.ts` | 决定这一行是否展开 |
		* | `AutoToolCallTree.tsx` | 决定「查看」按钮是否隐藏（P9） |
		*
		* ## 为什么必须共用
		*
		* 「运行中隐藏查看按钮」的语义就是「这一行还展开着 → 藏按钮；收起了 → 交回
		* 官方」。若两处各算各的，就会出现「行已经收起了、按钮却还藏着」这种不一致。
		* 因此这里抽成一个纯函数，两处调用**同一个**。
		*
		* ## `started === false` 是四个时机共享的否决门
		*
		* 早先只在 `next-call` 上乘了 `started`：`self` 看 `!done`、`next-node` 看
		* `step >= latestStep`、`group` 恒真——三者都不看「有没有开始」。于是参数还在
		* 流式（`preparing`）的行会被提前弹出，正是「还没轮到却先亮一下」的错觉。
		*
		* 未开始就意味着「这一行还没轮到这个时机」，因此四个时机**一律**不展开。
		* 判据本身（`autoOpenFor`）保持不变：`started` 在它之前短路。
		*
		* ## 坐标未知是 fail-open
		*
		* `step === undefined` 不是 `0`：未知交给 `isLatestStep` 保守地保持展开，
		* 而 `0` 会被判成「非最新一批」而误收起（`result` 重挂载后曾出现）。
		*
		* @param input - 三合取条件、收起时机与两个坐标。
		* @returns 是否应自动展开。
		*/
		function toolRowAutoOpen(input) {
			if (!input.started) return false;
			return autoOpenFor({
				timing: input.timing,
				done: input.done,
				isLatestBatch: isLatestStep(input.step, input.latestStep),
				isLatestNode: isLatestAnchor(input.anchorSeq, input.latestStartedAnchorSeq),
				enabled: toolAutoOpen({
					toolAutoExpand: input.toolAutoExpand,
					groupOpen: input.groupOpen,
					groupAuto: input.groupAuto
				})
			});
		}
		//#endregion
		//#region src/client/tool/tool-row-context.ts
		/**
		* 官方工具行所在节点的信号（P8 信号层）。
		*
		* 工具行需要三个信号，分别服务于不同的收起时机：
		*
		* | 信号 | 服务时机 | 说明 |
		* |---|---|---|
		* | `done` | `'self'` | 根调用是否已进入 `result` 阶段 |
		* | `anchorSeq` | `'next-call'` | 节点序号，每节点唯一 → 永远只留最新一条 |
		* | `step` | `'next-node'` | 模型输出轮次，同批共享 → 同批一起展开 |
		*
		* ## 两个坐标
		*
		* `step` 表达「**批次**」：一次模型输出里派发的多个工具共享同一个 `step`，
		* 它们是同一批，要一起展开。`anchorSeq` 表达「**单条操作**」：串行命令时
		* 「下一条操作出现」意味着新节点一出现，前一个就收起。
		*
		* 两者缺一不可——初版只有 `anchorSeq` 导致并行工具只剩最后一个展开；
		* 只用 `step` 又无法表达「永远只留单条」。
		*
		* 思考行读的是**同一组坐标**（来自 `GroupOpenContext` 与所属 `assistant-step`
		* 节点），所以两者能用同一套时机判据。
		*
		* ## 为什么单独成文件
		*
		* `AutoToolCallTree.tsx`（Provider）与 `use-tool-disclosure.ts`（消费）都要它。
		* 若定义在 `AutoToolCallTree.tsx` 里，两者会形成**循环依赖**；而
		* `createContext()` 在模块顶层求值，循环依赖下可能拿到 `undefined`。
		*/
		/**
		* 工具行节点信号的默认值。
		*
		* 工具行一定渲染在 Provider 内，此默认值只作防御：`step: undefined`（未知，
		* 不编造坐标）、`started: false` / `done: false` 表示「视为未开始、未完成」
		* ——信息缺失时不自动展开，也不误判完成。
		*/
		const ToolRowContext = (0, react.createContext)({
			step: void 0,
			anchorSeq: 0,
			started: false,
			done: false
		});
		//#endregion
		//#region src/client/tool/use-tool-disclosure.ts
		/**
		* 工具行的自动展开 hook。
		*
		* 它会被交给官方 `ToolCallTree` 的 `useDisclosure` prop，因此必须满足官方契约
		* （`ui-chat/src/client/contract/slots.ts:178`，rc.4 仍从
		* `@deepseek-ai/dsh-client-ui-chat/client` 导出；rc.2 在 :159，形状未变）：
		* 上游版本：`@deepseek-ai/dsh-client-ui-tool@0.3.0-rc.4`、
		* `@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4`，commit 22a53e17f6。
		*
		* ```ts
		* type UseDisclosure = () => { expanded, setExpanded, toggle }
		* ```
		*
		* 即「无参调用、每次调用拥有独立状态」。rc.4 的类型注释补充了
		* 「Each invocation has independent open state; display-mode changes do not reset it.」
		* 官方 `ToolRow`（`ui-tool/.../components/ToolRow.tsx:201`）、rc.4 新增的
		* `ProgramCallBranch`（`ui-tool/.../ToolCallTree.tsx:134`）、`QuestionToolRow`
		* 与 `BashRow` 都按这个契约无条件调用它。
		*
		* ## rc.4：程序/代码行
		*
		* rc.4 `ToolCallTree.tsx` 对 `run_code` / `cua_run_code` 多渲染一层
		* `ProgramCallBranch`，其头行调用 `useDisclosure()` 后取
		* `expanded = programCallsOpen || opened`（`programCallsOpen` 来自官方
		* `usePresentation` 的 verbose 策略，不由本 hook 负责）。该调用发生在插件的
		* `ToolRowContext.Provider` 之内，因此本 hook 对它同样成立：拿到的是根节点的
		* `step/anchorSeq/started/done`，展开状态自动跟随四时机；`programCallsOpen`
		* 为真时官方以外层 OR 强制展开且不可折叠，本 hook 返回的 `toggle` 只影响
		* 底层 `opened`，不与该策略冲突。每个 `ProgramCallBranch` 的调用都会经
		* `useId` 在 manual-row-registry 里独立登记。`usePresentation` 不进入本 hook，
		* 其变化也不会清除本 hook 的人工 override（与官方「display-mode changes do not
		* reset it」一致；清 override 仍只由后续的组 reset / Turn reset 版本触发）。
		*
		* ## 判据由两段组成
		*
		* 1. **`enabled`** —— 由 `toolAutoOpen()` 算：开关 && 组展开 && 当前轮自动展开窗口；
		* 2. **时机** —— 由 `autoOpenFor()` 算：`self`（本条完成即收）/ `next-call`
		*    （下一条操作出现即收）/ `next-node`（下一批操作出现即收）/ `group`（随组收）。
		*
		* 四个时机、同一段判据，与思考行**逐字相同**——两者的差别只在信号怎么取，
		* 不在判据本身（见 `collapse-timing.ts` 头部）。
		*
		* ## 信号来源
		*
		* | 信号 | 来源 |
		* |---|---|
		* | `done` | `ToolRowContext.done`（根调用进入 `result` 阶段） |
		* | `isLatestBatch` | `ToolRowContext.step` vs `GroupOpenContext.latestStep` |
		* | `isLatestNode` | `ToolRowContext.anchorSeq` vs `GroupOpenContext.latestStartedAnchorSeq`，且本行 `started` 为真 |
		* | `timing` | `settings.toolCollapseTiming` |
		*
		* ## 外层 Turn 的 reset
		*
		* 本 hook 还订阅 `DisclosureResetContext`（`AutoNodeSeat` 的官方
		* `disclosureReset`）。整轮被隐藏再显示时，外层版本递增，人工覆盖被清除并
		* 按当前自动状态重新派生——与官方 `useDisclosure` 的 reset 语义一致。
		*
		* ## 引用稳定性（关键）
		*
		* 官方 `ToolCall` 把 `useDisclosure` 列入 `useMemo` 的依赖
		* （`ui-tool/.../ToolCallTree.tsx:32-42`），工厂引用一旦每次渲染都变，官方的
		* `owner` 对象就会反复重建。本文件导出的是**模块级函数**，引用天然恒定，
		* 所以调用方不需要再包一层 `useMemo`；rc.4 的 `ProgramCallBranch` 也是经由
		* 同一个 prop 取到本函数。
		*/
		/**
		* 官方工具行的自动展开状态。
		*
		* 契约与官方 `UseDisclosure` 完全一致：无参、每次调用独立持有状态、
		* 返回 `{ expanded, setExpanded, toggle }`。
		* @returns 当前展开状态与用户操作。
		*/
		function useAutoToolDisclosure() {
			const settings = useAutoExpandSettings();
			const group = (0, react.useContext)(GroupOpenContext);
			const row = (0, react.useContext)(ToolRowContext);
			const resetVersion = useDisclosureResetVersion();
			const { open, setOpen, toggle } = useRegisteredAutoDisclosure(toolRowAutoOpen({
				timing: settings.toolCollapseTiming,
				done: row.done,
				started: row.started,
				step: row.step,
				anchorSeq: row.anchorSeq,
				latestStep: group.latestStep,
				latestStartedAnchorSeq: group.latestStartedAnchorSeq,
				toolAutoExpand: settings.toolAutoExpand,
				groupOpen: group.open,
				groupAuto: group.auto
			}), resetVersion);
			return {
				expanded: open,
				setExpanded: setOpen,
				toggle
			};
		}
		//#endregion
		//#region src/client/tool/AutoToolCallTree.tsx
		/**
		* 官方 `ToolCallTree` 的**包裹层**（P7）。
		*
		* ## 为什么是「包裹」而不是「替换」
		*
		* P4 曾用**替换**的方式接管 `tool-call`：写一个极简组件顶替官方渲染器，
		* 结果把官方 `GenericToolCard` 这条 fallback 主路径一起顶掉——`pwsh`
		* （没有专用 toolview，走 fallback）从终端卡片退化成一行纯文本。
		* 全过程见 `spec/P4-ROLLBACK.md`。
		*
		* 本文件的思路相反：官方 `ToolCallTree` **原样渲染在包裹层内部**，
		* 只覆盖它从 props 接收的那一个 `useDisclosure`，并额外提供一个状态 context。
		* 因此 toolview 的 keyed 分派、`GenericToolCard` fallback、`SubCalls` 递归
		* 全部仍是官方代码，**不需要克隆 `ui-tool` 的任何文件**。
		*
		* 上游版本：`@deepseek-ai/dsh-client-ui-tool@0.3.0-rc.4`，commit 22a53e17f6。
		* 包裹契约以 `ui-tool/src/client/tool/ToolCallTree.tsx` 与
		* `ui-tool/src/client/contract/slots.ts`（`ToolTreeProps`）为准。
		*
		* ## 为什么必须包裹而不是重新注册
		*
		* `SlotCore.register` 拒绝为已声明的子 slot 再声明一次（`tool.call.toolview`），
		* 而不声明 children 就拿不到 `renderSlot`，也就渲染不出任何工具行。
		* 详见 `wrap.ts` 与 `spec/DESIGN.md` 第 4 节。
		*
		* ## P8 信号层
		*
		* 包裹层把本节点的三个信号通过 `ToolRowContext` 送进每一行
		* `useAutoToolDisclosure`：
		*
		* | 信号 | 用途 |
		* |---|---|
		* | `step` | 批次坐标（「下一批操作出现时」） |
		* | `anchorSeq` | 操作坐标（「下一条操作出现时」） |
		* | `started` | 是否已走出 `preparing`（未开始的行不自动展开） |
		* | `done` | 是否已进入 `result`（「本条完成时」） |
		*
		* 为什么必须用 context：官方 `useDisclosure` 的契约是**无参调用**，hook 拿不到
		* 调用它的那一行的任何数据。context 是在不克隆官方组件的前提下，把这些
		* 节点级信号送到每一行 hook 里的唯一通道。
		*
		* ## 稳定坐标：`location` 优先，不用渲染期 ref
		*
		* `step` 由 `stepOfNode(node)` 派生：节点的 `location`（`kind === 'step'`）
		* 优先，其次回退 `data.root.step`，两者都没有时保持**未知**（`undefined`）。
		*
		* 早先的实现用 `useStableToolStep` 在**渲染期写 ref**，把 `start` 阶段的
		* step 记下来给 `result` 阶段用。那样有两个问题：
		*
		* | 问题 | 后果 |
		* |---|---|
		* | 渲染期写 ref 违反 React 的纯渲染约定 | 并发渲染 / 严格模式下不可预测 |
		* | ref 只在同一实例里活着 | 卸载重挂载（分页、虚拟滚动、整轮折叠再展开）后归零 |
		*
		* 归零后的 `0` 会被判成「非最新一批」而**误收起**，且所有行都变 0 时又会
		* 「全部展开」——正是真机上看到的诡异跳变。`location` 是引擎按事件在 Session
		* 层级里的位置解析出来的，`result` 事件仍落在所属 step 里，因此全阶段、
		* 跨重挂载都稳定（见 `collapse-timing.ts` 的 `stepOfNode`）。
		*
		* ## P9：覆盖 `inspectCall`（第二个被覆盖的 prop）
		*
		* 官方工具行的「查看」按钮由 `inspect !== undefined` 一个信号决定，而 `inspect`
		* 由 `ToolCallTree` 从 props 的 `inspectCall` 派生（rc.4 `ToolCallTree.tsx:41`）。
		* 包裹层因此按用户设置决定**是否把 `inspectCall` 透传下去**：置空后，
		* `ToolRow`（含 rc.4 新增的 `SourceCodeRow` 程序源码行）、`QuestionToolRow`、
		* `bash-sample` 上的 `InspectButton`（`ToolRow.tsx:448-450` 等）、`ToolDetails`
		* 给按钮让位的 88px 内边距（`ToolRow.tsx:416` 的 `hasInspect` →
		* `ToolDetails.module.css` 的 `[data-inspect]`），以及按钮预留的那一行高度会
		* **一起**消失——不改 CSS，不克隆 `ToolRow`。
		*
		* ⚠️ 上游的「查看」按钮只出现在**展开内容**分支里
		* （`ui-tool/src/client/tool/components/ToolRow.tsx:337-457`：`expandedContent`
		* 是 `open ? (…) : undefined`，按钮位于展开臂内部；`QuestionToolRow.tsx:57`、
		* `bash-sample.tsx:128` 同样在 `open` 的门内），收起时它本就不渲染。因此
		* 「收起后交回官方 `inspectCall`」不会凭空多出按钮——这是 M-3 驳回
		* per-row expanded 的依据。判据（`inspect-button-scope.ts`）保持现状。
		*
		* rc.4 把按钮抽成 `@deepseek-ai/dsh-client-ui-primitives/client` 的
		* `InspectButton`，悬停显隐改由 `[data-inspect-scope]:hover` 驱动
		* （`InspectButton.module.css:29-32`，各工具行根节点加 `data-inspect-scope`）。
		* 这只是样式归属变化：是否渲染仍只由 `inspect !== undefined` 决定，空函数
		* 仍会造出可见但无反应的按钮，所以 `inspectCallFor` 的语义不变。
		*
		* ## rc.4：程序/代码行（`ProgramCallBranch`）
		*
		* rc.4 的 `ToolCallTree.tsx` 把 `run_code` / `cua_run_code` 归为 `code`
		* （`models/tool-call-model.ts` 的 `TOOL_VARIANTS`），并在 `ToolCallBranch`
		* 外面多包一层 `ProgramCallBranch`（`ToolCallTree.tsx:130-141`）：
		*
		* - 程序头行**自己**调用 `useDisclosure()`（`ToolCallTree.tsx:134`），
		*   `expanded = programCallsOpen || opened`；
		* - `usePresentation(policy => policy.programCallsOpen)` 由官方 `ToolCallTree`
		*   自己从 props 读取（`ToolCallTree.tsx:231`）；`programCallsOpen` 只对
		*   verbose 工作详情模式为 `true`（`ui-chat/src/client/presentation-policy.ts:52-59`），
		*   此时官方强制程序头行展开且不可折叠（`collapsible={!programCallsOpen}`）；
		* - 程序头行展开时 `children` 才挂载：程序自身的 toolview（`SourceCodeRow` →
		*   `ToolRow`）与 `SubCallList` 的子调用行，它们各自照常调用 `useDisclosure()`。
		*
		* 本包裹层在 rc.4 不需要额外适配，契约仍然成立：
		*
		* - `ToolCallTree` 仍从 props 接收 `useDisclosure` 并层层透传（`ProgramCallBranch`
		*   `:195`、`ToolCallBranch` `:166/:179`、`SubCallList` → `ToolCallBranch`、
		*   根节点 `:241`）。`ProgramCallBranch` 渲染在包裹层的
		*   `ToolRowContext.Provider` 之内，`GroupOpenContext` /
		*   `DisclosureResetContext` 在更外层，因此它调用的是插件的
		*   `useAutoToolDisclosure`：无参、每次调用独立状态（由 `useId` 各自登记）、
		*   共享根节点的 `step/anchorSeq/started/done`，并照常参与
		*   manual-row-registry、四时机与 Turn reset。程序头行因此和源码行、子调用行
		*   一起自动展开/收起；用户手动点击头行只覆盖头行自己的 disclosure。
		* - `usePresentation` 经 `{...props}` 原样透传给官方，包裹层不读取、不覆盖，
		*   所以官方 verbose 模式的「程序行强制展开」语义保持原样；插件仍决定内层
		*   toolview / 子调用行各自的自动展开。
		* - `inspectCall` 仍只在 `ToolCall`（`ToolCallTree.tsx:41`）由
		*   `inspectCall === undefined` 派生为 `inspect`，再经 `ToolCallBranch` /
		*   `SubCallList` 传给每个 `ToolCall`（含 `SourceCodeRow` 与子调用行）；
		*   程序头行 `ProgramCallRow` 本身没有查看按钮。因此在根 props 上置空
		*   `inspectCall` 后，程序源码行与子调用行的 `InspectButton` 一样被隐藏，
		*   机制未被 rc.4 的 `InspectButton` 抽离或 `data-inspect-scope` 改变。
		*
		* 判据见 `../inspect-button-scope.ts`。
		*/
		/**
		* 构造 `tool-call` 的包装器：把官方 `ToolCallTree` 渲染在包裹层内部。
		*
		* 与 `makeAutoFlow` / `makeAutoAssistant` 的根本不同：那两者**替代** `inner`
		* （完全不使用它），本包装器**使用** `inner`——这正是「包裹而非替换」。
		* @param inner - 官方 `ToolCallTree` 组件。
		* @returns 覆盖 `useDisclosure`、其余 props 透传的包裹组件。
		*/
		function makeAutoToolCallTree(inner) {
			const Inner = inner;
			/**
			* 官方工具行的包裹层。
			* @param props - 官方 `ToolCallTree` 的全部 props。
			* @returns 官方工具行（使用插件的自动展开状态）。
			*/
			function AutoToolCallTree(props) {
				const node = props.node;
				const root = node?.data.root;
				const done = root !== null && typeof root === "object" && "kind" in root;
				const started = toolStarted(root);
				const step = stepOfNode(node);
				const anchorSeq = node?.anchorSeq ?? 0;
				const state = (0, react.useMemo)(() => ({
					step,
					anchorSeq,
					started,
					done
				}), [
					step,
					anchorSeq,
					started,
					done
				]);
				const settings = useAutoExpandSettings();
				const group = (0, react.useContext)(GroupOpenContext);
				const autoOpen = toolRowAutoOpen({
					timing: settings.toolCollapseTiming,
					done,
					started,
					step,
					anchorSeq,
					latestStep: group.latestStep,
					latestStartedAnchorSeq: group.latestStartedAnchorSeq,
					toolAutoExpand: settings.toolAutoExpand,
					groupOpen: group.open,
					groupAuto: group.auto
				});
				const inspectCall = inspectCallFor({
					scope: settings.inspectButtonHideScope,
					autoOpen,
					inspectCall: props.inspectCall
				});
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToolRowContext.Provider, {
					value: state,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Inner, {
						...props,
						useDisclosure: useAutoToolDisclosure,
						inspectCall
					})
				});
			}
			return AutoToolCallTree;
		}
		//#endregion
		//#region src/client/tool/toolviews/card-model.ts
		function firstLine$1(text) {
			const newline = text.indexOf("\n");
			return newline === -1 ? text : text.slice(0, newline);
		}
		function stringAt(source, key) {
			const value = source[key];
			return typeof value === "string" && value !== "" ? value : null;
		}
		function objectAt(source, key) {
			const value = source[key];
			return typeof value === "object" && value !== null ? value : null;
		}
		function parseArgs(argsRaw) {
			try {
				const parsed = JSON.parse(argsRaw);
				return typeof parsed === "object" && parsed !== null ? parsed : null;
			} catch {
				return null;
			}
		}
		function resultText$1(block) {
			const text = block.content.map((item) => item.type === "text" ? item.text : JSON.stringify(item, null, 2)).join("\n");
			if (text !== "") return text;
			return block.error === void 0 ? null : `${block.error.name}: ${block.error.code}`;
		}
		function stateOf(block) {
			if (!("kind" in block)) return "running";
			if (block.error?.code === "interrupted") return "stopped";
			return block.isError ? "error" : "ok";
		}
		function metaObject(block) {
			if (!("kind" in block) || block.isError || typeof block.meta !== "object" || block.meta === null) return null;
			return block.meta;
		}
		/**
		* Derive one Define card from its frozen call/result slice.
		* @param block - active or settled tool-call block.
		* @returns normalized Define card fields.
		*/
		function cordisDefineCard(block) {
			const settled = "kind" in block;
			const argsRaw = (settled ? block.call?.argsRaw : block.argsRaw) ?? "";
			const args = parseArgs(argsRaw);
			const code = args === null ? null : objectAt(args, "code");
			const state = stateOf(block);
			const output = settled ? resultText$1(block) : null;
			const meta = metaObject(block);
			const rawName = argsRaw === "" ? null : firstLine$1(argsRaw);
			return {
				pluginId: meta === null ? null : stringAt(meta, "pluginId"),
				packageId: meta === null ? null : stringAt(meta, "packageId"),
				name: args === null ? rawName : stringAt(args, "name") ?? rawName,
				purpose: args === null ? null : stringAt(args, "purpose"),
				hostCode: code === null ? null : stringAt(code, "host"),
				clientCode: code === null ? null : stringAt(code, "client"),
				output,
				errorSummary: state === "error" && output !== null ? firstLine$1(output) : null,
				state
			};
		}
		//#endregion
		//#region src/client/tool/toolviews/status.ts
		/**
		* Locate one immutable Package inside a Plugin row.
		* @param row - owning Plugin inventory row.
		* @param packageId - immutable Package identity to locate.
		* @returns the matching Package metadata, or `undefined` when absent.
		*/
		function packageOf(row, packageId) {
			return row.packages.find((pkg) => pkg.packageId === packageId);
		}
		/**
		* Derive the visible state of one Package.
		* @param row - owning Plugin inventory row.
		* @param packageId - Package being described.
		* @param loaded - Client activations loaded in this page.
		* @returns idle, Host-running/Client-pending, or fully running.
		*/
		function cordisVisibleStatus(row, packageId, loaded) {
			const run = row.activeRun;
			if (run === void 0 || run.packageId !== packageId) return "idle";
			if (packageOf(row, packageId)?.hasClientHalf !== true) return "running";
			return loaded.some((live) => live.pluginId === row.pluginId && live.packageId === packageId && live.pluginRunId === run.pluginRunId) ? "running" : "client-pending";
		}
		//#endregion
		//#region \0dsh-css:src/client/tool/toolviews/CordisDefineRow.module.css.mjs
		var CordisDefineRow_module_css_default = {
			"approvalPrompt": "_1onH8G_approvalPrompt",
			"bodyWrap": "_1onH8G_bodyWrap",
			"card": "_1onH8G_card",
			"chevron": "_1onH8G_chevron",
			"codeSection": "_1onH8G_codeSection",
			"errorSummary": "_1onH8G_errorSummary",
			"name": "_1onH8G_name",
			"notice": "_1onH8G_notice",
			"output": "_1onH8G_output",
			"panelHint": "_1onH8G_panelHint",
			"purpose": "_1onH8G_purpose",
			"readout": "_1onH8G_readout",
			"requestError": "_1onH8G_requestError",
			"row": "_1onH8G_row",
			"sectionLabel": "_1onH8G_sectionLabel",
			"separator": "_1onH8G_separator",
			"sourceCard": "_1onH8G_sourceCard",
			"sourceCode": "_1onH8G_sourceCode",
			"sourcePanel": "_1onH8G_sourcePanel",
			"sourceTab": "_1onH8G_sourceTab",
			"sourceTabActive": "_1onH8G_sourceTabActive",
			"sourceTabs": "_1onH8G_sourceTabs",
			"statusLabel": "_1onH8G_statusLabel",
			"switch": "_1onH8G_switch",
			"title": "_1onH8G_title",
			"visuallyHidden": "_1onH8G_visuallyHidden"
		};
		//#endregion
		//#region src/client/tool/toolviews/CordisPreparingRow.tsx
		/* v8 ignore next -- Non-expandable rows never invoke DisclosureRow's required toggle callback. */
		const noop$2 = () => void 0;
		/**
		* Render a Cordis-owned prefix without disclosure.
		* @param props - Cordis prefix, styling, and locale.
		* @returns the preparation row.
		*/
		function CordisPreparingRow({ toolName, t, icon, title, className, rowClassName, titleClassName }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				"data-tool": toolName,
				"data-state": "preparing",
				"aria-label": t("a11y.preparing"),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					icon,
					title,
					className,
					rowClassName,
					titleClassName,
					open: false,
					expandable: false,
					onToggle: noop$2,
					running: true
				})
			});
		}
		//#endregion
		//#region src/client/tool/toolviews/CordisDefineRow.tsx
		/**
		* `cordis_define` 工具视图的受控克隆：只读定义卡片，含 Host / Client 源码
		* 页签与结果输出。
		*
		* 上游版本：`@deepseek-ai/dsh-client-ui-cordis@0.3.0-rc.4`（`CordisDefineRow.tsx`），
		* commit 22a53e17f6。
		*
		* 修改点（仅此一处）：`StartedCordisDefineRow` 原来用本地 `useState(false)` +
		* `useCallback` 管理展开；现在改为调用 props 注入的 `useDisclosure()`，由外层
		* 官方工具树传下来的 hook（本插件在 `AutoToolCallTree` 中替换为
		* `useAutoToolDisclosure`）提供 `expanded` 与 `toggle`，沿用「工具」开关与
		* 收起时机，不新增设置。
		*
		* 保留不动：`selectedSource` 本地页签状态（默认 Client 有源码时选 Client，
		* 否则 Host；不可用的页签禁用）、`activeSource` / `activeCode` 派生、
		* Host / Client 源码视图、输出与错误样式、准备阶段前缀行、inspect 透传、
		* 官方 entry 的 `inject` 注入的 `useInventory` / `useLoaded`、全部 `data-*`
		* 属性与文案键。文案继续走 props 的 `t`，克隆不注册字典。
		*/
		const READING_LABELS = {
			idle: "status.idle",
			"client-pending": "status.clientPending",
			running: "status.running",
			removed: "status.removed"
		};
		function stateStatus$1(state) {
			switch (state) {
				case "running": return "a11y.defining";
				case "error": return "a11y.failed";
				case "stopped": return "a11y.stopped";
				default: return null;
			}
		}
		/** Render one immutable Package definition. */
		function CordisDefineRow(props) {
			if (props.phase === "preparing") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(CordisPreparingRow, {
				...props,
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconCodeOutlineRegular, { size: 14 }),
				title: props.t("row.defineTitle"),
				className: CordisDefineRow_module_css_default.card,
				rowClassName: CordisDefineRow_module_css_default.row,
				titleClassName: CordisDefineRow_module_css_default.title
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(StartedCordisDefineRow, { ...props });
		}
		function StartedCordisDefineRow({ callId, block, inspect, useInventory, useLoaded, t, useDisclosure }) {
			const card = cordisDefineCard(block);
			const inventory = useInventory((snapshot) => snapshot);
			const loaded = useLoaded((snapshot) => snapshot);
			const { expanded, toggle: onToggle } = useDisclosure();
			const [selectedSource, setSelectedSource] = (0, react.useState)(card.clientCode !== null ? "client" : "host");
			const sourcePanelId = (0, react.useId)();
			const row = card.pluginId === null ? void 0 : inventory.rows.find((candidate) => candidate.pluginId === card.pluginId);
			const reading = card.pluginId !== null && inventory.removed.has(card.pluginId) ? "removed" : row !== void 0 && card.packageId !== null ? cordisVisibleStatus(row, card.packageId, loaded) : "idle";
			const name = card.name ?? callId;
			const expandable = card.hostCode !== null || card.clientCode !== null || card.output !== null;
			const open = expanded && expandable;
			const a11yState = stateStatus$1(card.state);
			const hasSource = card.clientCode !== null || card.hostCode !== null;
			const activeSource = selectedSource === "client" && card.clientCode !== null ? "client" : selectedSource === "host" && card.hostCode !== null ? "host" : card.clientCode !== null ? "client" : "host";
			const activeCode = activeSource === "client" ? card.clientCode : card.hostCode;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: CordisDefineRow_module_css_default.card,
				"data-inspect-scope": true,
				"data-tool": "cordis_define",
				"data-state": card.state,
				"data-terminal": reading === "removed" || void 0,
				"data-cordis-plugin-id": card.pluginId ?? void 0,
				"data-cordis-package-id": card.packageId ?? void 0,
				"data-cordis-status": reading,
				children: [a11yState !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: CordisDefineRow_module_css_default.visuallyHidden,
					children: t(a11yState)
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					rowClassName: CordisDefineRow_module_css_default.row,
					titleClassName: CordisDefineRow_module_css_default.title,
					chevronClassName: CordisDefineRow_module_css_default.chevron,
					icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconCodeOutlineRegular, { size: 14 }),
					title: t("row.defineTitle"),
					open,
					expandable,
					expandOnRowClick: true,
					keepContentWhenOpen: true,
					onToggle,
					collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: CordisDefineRow_module_css_default.separator,
							"aria-hidden": true
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: card.errorSummary === null ? CordisDefineRow_module_css_default.name : CordisDefineRow_module_css_default.errorSummary,
							children: card.errorSummary ?? name
						}),
						card.errorSummary === null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: CordisDefineRow_module_css_default.purpose,
							children: card.purpose ?? t("purpose.missing")
						}),
						card.pluginId !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: CordisDefineRow_module_css_default.readout,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: CordisDefineRow_module_css_default.statusLabel,
								children: t(READING_LABELS[reading])
							})
						})
					] }),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: CordisDefineRow_module_css_default.bodyWrap,
						children: [
							hasSource && activeCode !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
								className: CordisDefineRow_module_css_default.sourceCard,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: CordisDefineRow_module_css_default.sourceTabs,
									role: "tablist",
									"aria-label": t("body.source"),
									children: ["client", "host"].map((source) => {
										const available = source === "client" ? card.clientCode !== null : card.hostCode !== null;
										return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											id: `${sourcePanelId}-${source}`,
											type: "button",
											role: "tab",
											"aria-controls": sourcePanelId,
											"aria-selected": activeSource === source,
											className: activeSource === source ? `${CordisDefineRow_module_css_default.sourceTab} ${CordisDefineRow_module_css_default.sourceTabActive}` : CordisDefineRow_module_css_default.sourceTab,
											disabled: !available,
											onClick: () => {
												setSelectedSource(source);
											},
											children: t(source === "client" ? "body.clientCode" : "body.hostCode")
										}, source);
									})
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									id: sourcePanelId,
									className: CordisDefineRow_module_css_default.sourcePanel,
									role: "tabpanel",
									"aria-labelledby": `${sourcePanelId}-${activeSource}`,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.CodeBlock, {
										toolbarLabels: {
											codeLabel: t("codeBlock.title"),
											wrapLabel: t("codeBlock.wrap"),
											unwrapLabel: t("codeBlock.unwrap")
										},
										code: activeCode,
										lang: "javascript",
										copyLabel: t("body.copy"),
										copiedLabel: t("body.copied"),
										className: CordisDefineRow_module_css_default.sourceCode
									})
								})]
							}),
							card.output !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
								className: CordisDefineRow_module_css_default.codeSection,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: CordisDefineRow_module_css_default.sectionLabel,
									children: t("body.output")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
									className: CordisDefineRow_module_css_default.output,
									"data-error": card.state === "error" || void 0,
									children: card.output
								})]
							}),
							card.pluginId !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: CordisDefineRow_module_css_default.panelHint,
								children: t("panel.hint")
							}),
							inspect !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.InspectButton, {
								label: t("action.inspect"),
								onClick: inspect
							})
						]
					})
				})]
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/tool/toolviews/PresentRow.module.css.mjs
		var PresentRow_module_css_default = {
			"output": "CORXCa_output",
			"paths": "CORXCa_paths",
			"summary": "CORXCa_summary"
		};
		//#endregion
		//#region src/client/tool/toolviews/PresentRow.tsx
		/**
		* `present` 工具视图的受控克隆：调用状态与可展开的持久化结果文本。
		*
		* 上游版本：`@deepseek-ai/dsh-client-ui-deliverables@0.3.0-rc.4`
		* （`PresentRow.tsx`），commit 22a53e17f6。
		*
		* 修改点（仅此一处）：`StartedPresentRow` 原来用本地 `useState(false)` +
		* `useCallback` 管理展开；现在改为调用 props 注入的 `useDisclosure()`，由外层
		* 官方工具树传下来的 hook（本插件在 `AutoToolCallTree` 中替换为
		* `useAutoToolDisclosure`）提供 `expanded` 与 `toggle`，沿用「工具」开关与
		* 收起时机，不新增设置。
		*
		* 保留不动：Preparing 分支（不可展开）、`details` / `expandable` 派生、
		* `open = expanded && details !== ''` 的槽位门控、inspect 的透传、全部
		* `data-*` 属性、CSS 与文案键。上游 `PropsLocale<typeof NS>` 换成等价的本地
		* 文案键联合，运行时仍由 entry 注入 `t`。
		*/
		/* v8 ignore next -- Non-expandable rows never invoke DisclosureRow's required toggle callback. */
		const noop$1 = () => void 0;
		/** Raw arguments can be partial while a call is streaming. */
		function fileNames(raw) {
			let args;
			try {
				args = JSON.parse(raw);
			} catch {
				return raw;
			}
			if (typeof args !== "object" || args === null || !("files" in args) || !Array.isArray(args.files)) return raw;
			return args.files.flatMap((file) => typeof file === "object" && file !== null && "path" in file && typeof file.path === "string" ? [file.path] : []).join(", ");
		}
		/**
		* Render a present call using its recorded arguments and result.
		* @param props - tool call and localized status copy.
		* @returns a status row with a result disclosure.
		*/
		function PresentRow(props) {
			return props.phase === "preparing" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PreparingPresentRow, { ...props }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(StartedPresentRow, { ...props });
		}
		function PreparingPresentRow({ t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				"data-tool": "present",
				"data-state": "preparing",
				"aria-label": t("row.preparing"),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					title: t("row.title"),
					icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconDeliverDocRegular, { size: 14 }),
					open: false,
					expandable: false,
					onToggle: noop$1,
					running: true
				})
			});
		}
		function StartedPresentRow({ block, inspect, t, useDisclosure }) {
			const settled = "kind" in block;
			const state = !settled ? "running" : block.error?.code === "interrupted" ? "stopped" : block.isError ? "error" : "ok";
			const args = (settled ? block.call?.argsRaw : block.argsRaw) ?? "";
			const details = (settled ? block.content.map((item) => item.type === "text" ? item.text : JSON.stringify(item)).join("\n") : "") || (settled && block.error ? `${block.error.name}: ${block.error.code}` : "");
			const { expanded, toggle: toggleExpanded } = useDisclosure();
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				"data-tool": "present",
				"data-state": state,
				"data-inspect-scope": true,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					title: t("row.title"),
					icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconDeliverDocRegular, { size: 14 }),
					open: expanded && details !== "",
					expandable: details !== "",
					expandOnRowClick: true,
					keepContentWhenOpen: true,
					onToggle: toggleExpanded,
					collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: PresentRow_module_css_default.summary,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(`row.${state}`) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: PresentRow_module_css_default.paths,
							children: fileNames(args)
						})]
					}),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
						className: PresentRow_module_css_default.output,
						children: details
					}), inspect && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.InspectButton, {
						label: t("row.inspect"),
						onClick: inspect
					})]
				})
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/tool/toolviews/SkillRow.module.css.mjs
		var SkillRow_module_css_default = {
			"bodyWrap": "qxAAmq_bodyWrap",
			"card": "qxAAmq_card",
			"errorSummary": "qxAAmq_errorSummary",
			"instructions": "qxAAmq_instructions",
			"instructionsCard": "qxAAmq_instructionsCard",
			"instructionsHeader": "qxAAmq_instructionsHeader",
			"separator": "qxAAmq_separator",
			"stoppedSummary": "qxAAmq_stoppedSummary",
			"summary": "qxAAmq_summary",
			"visuallyHidden": "qxAAmq_visuallyHidden"
		};
		//#endregion
		//#region src/client/tool/toolviews/SkillRow.tsx
		/**
		* `skill` 工具视图的受控克隆。
		*
		* 上游版本：`@deepseek-ai/dsh-client-ui-skill@0.3.0-rc.4`（`SkillRow.tsx`），
		* commit 22a53e17f6。
		*
		* 修改点（仅此一处）：`StartedSkillRow` 原来用本地 `useState(false)` +
		* `useCallback` 管理展开；现在改为调用 props 注入的 `useDisclosure()`，由外层
		* 官方工具树传下来的 hook（本插件在 `AutoToolCallTree` 中替换为
		* `useAutoToolDisclosure`）提供 `expanded` 与 `toggle`，沿用「工具」开关与
		* 收起时机，不新增设置。
		*
		* 保留不动：preparing 分支、`expandable = output !== null`、
		* `open = expanded && expandable` 的槽位门控、状态文案键、inspect 按钮的
		* 隐藏/透传、全部 `data-*` 属性、CSS 类与 `SKILL_ICON`。
		*/
		const SKILL_ICON = /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconSkillOutlineRegular, { size: 14 });
		/* v8 ignore next -- Non-expandable rows never invoke DisclosureRow's required toggle callback. */
		const noop = () => void 0;
		/** First physical line for the collapsed error summary and malformed-args fallback. */
		function firstLine(text) {
			const newline = text.indexOf("\n");
			return newline === -1 ? text : text.slice(0, newline);
		}
		/** Skill names are the only call argument the compact row presents. */
		function skillName(argsRaw, callId) {
			let parsed;
			try {
				parsed = JSON.parse(argsRaw);
			} catch (_truncatedArgs) {}
			if (typeof parsed === "object" && parsed !== null) {
				const name = parsed.name;
				if (typeof name === "string" && name !== "") return firstLine(name);
			}
			return argsRaw === "" ? callId : firstLine(argsRaw);
		}
		/** Flatten durable result blocks under the generic Tool-row text contract.
		*  Keep aligned with ui-tool's models/tool-call-model.ts `resultText`. */
		function resultText(block) {
			if (!("kind" in block)) return null;
			const parts = [];
			for (const item of block.content) parts.push(item.type === "text" ? item.text : JSON.stringify(item, null, 2));
			if (parts.length === 0 && block.error !== void 0) parts.push(`${block.error.name}: ${block.error.code}`);
			return parts.join("\n") || null;
		}
		/** Derive display state without consulting the live skill catalog. */
		function skillRowModel(block) {
			const settled = "kind" in block;
			const argsRaw = (settled ? block.call?.argsRaw : block.argsRaw) ?? "";
			const state = !settled ? "running" : block.error?.code === "interrupted" ? "stopped" : block.isError ? "error" : "ok";
			const output = resultText(block);
			return {
				name: skillName(argsRaw, block.callId),
				output,
				errorSummary: state === "error" && output !== null ? firstLine(output) : null,
				state
			};
		}
		/** Visually hidden state copy for the color-only running sweep and error tone. */
		function stateStatus(state, t) {
			switch (state) {
				case "running": return t("row.running");
				case "error": return t("row.failed");
				default: return null;
			}
		}
		/**
		* Render one `skill` tool call as an accent summary and instructions disclosure.
		* @param props - keyed toolview payload plus the skill locale seat.
		* @returns the dedicated skill row.
		*/
		function SkillRow(props) {
			if (props.phase === "preparing") return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: SkillRow_module_css_default.card,
				"data-tool": "skill",
				"data-state": "preparing",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: SkillRow_module_css_default.visuallyHidden,
					children: props.t("row.preparing")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					icon: SKILL_ICON,
					title: props.t("row.title"),
					open: false,
					expandable: false,
					onToggle: noop,
					running: true
				})]
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(StartedSkillRow, { ...props });
		}
		function StartedSkillRow({ block, inspect, t, useDisclosure }) {
			const model = skillRowModel(block);
			const { expanded, toggle: toggleExpanded } = useDisclosure();
			const expandable = model.output !== null;
			const open = expanded && expandable;
			const status = stateStatus(model.state, t);
			const summary = model.state === "stopped" ? t("row.stopped") : model.errorSummary ?? model.name;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: SkillRow_module_css_default.card,
				"data-inspect-scope": true,
				"data-tool": "skill",
				"data-state": model.state,
				children: [status !== null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: SkillRow_module_css_default.visuallyHidden,
					children: status
				}) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					icon: SKILL_ICON,
					title: t("row.title"),
					running: model.state === "running",
					open,
					expandable,
					expandOnRowClick: true,
					keepContentWhenOpen: true,
					onToggle: toggleExpanded,
					collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: SkillRow_module_css_default.separator,
						"data-shimmer-decoration": true,
						"aria-hidden": true
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: `${SkillRow_module_css_default.summary}${model.state === "error" ? ` ${SkillRow_module_css_default.errorSummary}` : model.state === "stopped" ? ` ${SkillRow_module_css_default.stoppedSummary}` : ""}`,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.TextShimmer, { children: summary })
					})] }),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: SkillRow_module_css_default.bodyWrap,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
							className: SkillRow_module_css_default.instructionsCard,
							"aria-label": t("row.instructions"),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: SkillRow_module_css_default.instructionsHeader,
								children: t("row.instructions")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
								className: SkillRow_module_css_default.instructions,
								"data-error": model.state === "error" || void 0,
								children: model.output
							})]
						}), inspect !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.InspectButton, {
							label: t("row.inspect"),
							onClick: inspect
						}) : null]
					})
				})]
			});
		}
		//#endregion
		//#region src/client/tool/toolviews/index.ts
		/** 三个受控克隆组件（顺序固定：skill → present → cordis_define）。 */
		const AUTO_TOOLVIEW_COMPONENTS = Object.freeze([
			{
				key: "skill",
				component: SkillRow
			},
			{
				key: "present",
				component: PresentRow
			},
			{
				key: "cordis_define",
				component: CordisDefineRow
			}
		]);
		//#endregion
		//#region src/client/row-auto-open.ts
		/**
		* 新增组内行（命令结果 / 上下文与提示）的纯自动展开判据。
		*
		* 不依赖 React 或 settings 单例，便于 node:test 直接断言；运行时由
		* `row-disclosure.ts` 读取设置与 GroupOpenContext 后调用。
		*/
		/**
		* 从任意 ChatNode（或带 anchorSeq/location 的合成对象）取出行坐标。
		* @param node - ChatNode 或 undefined。
		* @returns 组内四时机需要的两个坐标。
		*/
		function nodeRowCoordinates(node) {
			const anchorSeq = node !== null && typeof node === "object" && typeof node.anchorSeq === "number" ? node.anchorSeq : void 0;
			return {
				step: stepOfNode(node),
				anchorSeq
			};
		}
		/**
		* 组内新增行的纯自动判据。
		*
		* 与工具行相同：开关 && 组展开 && 组自动；四时机只决定哪一条/哪一批留下。
		* `anchorSeq` 缺失时 fail-open（视为最新），避免未知坐标让刚出现的行被收起。
		* @param input - 开关、时机、坐标与组状态。
		* @returns 此刻是否应自动展开。
		*/
		function groupRowAutoOpen(input) {
			const enabled = input.enabled && input.groupOpen && input.groupAuto;
			const latestNode = input.anchorSeq === void 0 || input.latestCategoryAnchorSeq === void 0 || isLatestAnchor(input.anchorSeq, input.latestCategoryAnchorSeq);
			return autoOpenFor({
				timing: input.timing,
				done: input.done,
				isLatestBatch: input.step !== void 0 ? isLatestStep(input.step, input.latestStep) : latestNode,
				isLatestNode: latestNode,
				enabled
			});
		}
		//#endregion
		//#region src/client/row-disclosure.ts
		/**
		* 新增行级披露的公共自动展开适配。
		*
		* 复用的仍是现有自动展开内核：
		*   - useAutoDisclosure / useRegisteredAutoDisclosure（手动 override 与 reset）；
		*   - autoOpenFor（四时机）；
		*   - GroupOpenContext（操作组状态与坐标）；
		*   - useDisclosureResetVersion（外层 Turn 的官方 reset 代次）。
		*
		* 与工具行/思考行的差别只在「autoOpen 的输入从哪里来」：
		*   - 组内的 context/system-prompt/命令类行使用本文件的 group hook；
		*   - turn-trigger/model-retry 是组外独立行，只用当前轮是否打开作为自动窗口；
		*   - 工具视图由现有 useAutoToolDisclosure 控制，不经过这里。
		*/
		/** 命令节点子树的行坐标；缺省时按未知坐标处理。 */
		const RowCoordinatesContext = (0, react.createContext)(void 0);
		/**
		* 组内新增行的自动 disclosure（复用手动 override、组级/Turn reset 与手动行登记）。
		* @param options - 类别、节点坐标来源与完成状态。
		* @returns 与现有自动行相同的 AutoDisclosure。
		*/
		function useAutoGroupRowDisclosure({ category, node, done }) {
			const settings = useAutoExpandSettings();
			const group = (0, react.useContext)(GroupOpenContext);
			const contextCoordinates = (0, react.useContext)(RowCoordinatesContext);
			const resetVersion = useDisclosureResetVersion();
			const coordinates = node === void 0 ? contextCoordinates ?? nodeRowCoordinates(void 0) : nodeRowCoordinates(node);
			const enabled = category === "command" ? settings.commandAutoExpand : settings.contextAutoExpand;
			const timing = category === "command" ? settings.commandCollapseTiming : settings.contextCollapseTiming;
			const latestCategoryAnchorSeq = category === "command" ? group.latestCommandAnchorSeq ?? group.latestStartedAnchorSeq : group.latestContextAnchorSeq ?? group.latestStartedAnchorSeq;
			return useRegisteredAutoDisclosure(groupRowAutoOpen({
				enabled,
				timing,
				done,
				step: coordinates.step,
				anchorSeq: coordinates.anchorSeq,
				latestStep: group.latestStep,
				latestCategoryAnchorSeq,
				groupOpen: group.open,
				groupAuto: group.auto
			}), resetVersion);
		}
		/**
		* 组外当前轮独立行（turn-trigger / model-retry）的自动 disclosure。
		*
		* 已批准规则：只需要一个开关，仅当前活跃轮自动展开；没有四时机下拉。
		* 仍复用手动 override 与官方 Turn reset 代次；历史轮 turnOpen=false 即不自动展开。
		* @returns AutoDisclosure。
		*/
		function useAutoTurnNoticeDisclosure() {
			const settings = useAutoExpandSettings();
			const turnOpen = (0, react.useContext)(TurnAutoOpenContext);
			const resetVersion = useDisclosureResetVersion();
			return useAutoDisclosure(settings.turnNoticeAutoExpand && turnOpen, resetVersion);
		}
		//#endregion
		//#region \0dsh-css:src/client/rows/ContextBody.module.css.mjs
		var ContextBody_module_css_default = {
			"catalogNotice": "_3GVj2q_catalogNotice",
			"entries": "_3GVj2q_entries",
			"entry": "_3GVj2q_entry",
			"entryDescription": "_3GVj2q_entryDescription",
			"entryName": "_3GVj2q_entryName",
			"field": "_3GVj2q_field",
			"fieldKey": "_3GVj2q_fieldKey",
			"fieldValue": "_3GVj2q_fieldValue",
			"fields": "_3GVj2q_fields",
			"file": "_3GVj2q_file",
			"fileAction": "_3GVj2q_fileAction",
			"filePath": "_3GVj2q_filePath",
			"files": "_3GVj2q_files",
			"recall": "_3GVj2q_recall",
			"recallCounts": "_3GVj2q_recallCounts",
			"recallLabel": "_3GVj2q_recallLabel",
			"recalls": "_3GVj2q_recalls",
			"relaySender": "_3GVj2q_relaySender",
			"section": "_3GVj2q_section",
			"sectionName": "_3GVj2q_sectionName",
			"sectionNotice": "_3GVj2q_sectionNotice",
			"sectionText": "_3GVj2q_sectionText",
			"sections": "_3GVj2q_sections",
			"text": "_3GVj2q_text"
		};
		//#endregion
		//#region src/client/rows/ContextBody.tsx
		/**
		* 克隆自 `chat/ContextBody.tsx`（625 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 只做了两处**类型导入路径**调整，展示逻辑逐字保留（forms、data-*、
		* 截断上限、未知块 fallback、SystemSectionsBody、NoticeBody 等）：
		*   - `ContextMessageNode` 改从官方 client 面导出（本仓库 contract/snapshot.ts 未转出）；
		*   - 其余类型取自本仓库的 `../contract/slots.ts` 与 ui-conversation 的 type-only 导出。
		*/
		/** Model-facing text stays bounded at the disclosure, not at the producer. */
		const MAX_CHARS = 2e4;
		/** Rows a list body materializes before summarizing the remainder. */
		const MAX_ENTRIES = 200;
		/** One durable source narrowed to the readable-record shape; null for anything else. */
		function asRecord(value) {
			return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
		}
		/**
		* The content blocks as runs, IN THE ORDER the model received them.
		*
		* Adjacent text blocks join with no separator, matching how provider adapters
		* flatten them — inserting a line break would show the reader a line the model
		* never saw. An unknown block breaks the run and keeps its own fallback rather
		* than being hoisted past the text around it or vanishing; the block union is
		* merge-extensible, so a foreign log may interleave shapes this build does not
		* know.
		*/
		function contentRuns(content) {
			const runs = [];
			for (const block of content) {
				if (block.type !== "text") {
					runs.push({ block });
					continue;
				}
				const last = runs[runs.length - 1];
				if (last !== void 0 && "text" in last) last.text += block.text;
				else runs.push({ text: block.text });
			}
			return runs;
		}
		/** Only the blocks this UI version does not know, for bodies that replace the text. */
		function unknownBlocks(content) {
			return contentRuns(content).flatMap((run) => "block" in run ? [run.block] : []);
		}
		/** The model-facing text, truncated to the display bound. */
		function boundedText(text, t) {
			return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n${t("json.truncated", { total: text.length })}` : text;
		}
		/**
		* One source field rendered as a value row; nested shapes stay compact JSON.
		* Bounded on its own, because source fields are as unbounded as the text: an unknown
		* producer may record an arbitrarily large string or array.
		*/
		function fieldValue(value, t) {
			return boundedText(typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value), t);
		}
		/**
		* Source fields as a key/value list. `kind` is always omitted because the
		* row header already names the producer. `form` is omitted only when a
		* dedicated body rendered for it — then the presentation the reader is looking
		* at IS that value. On the opaque fallback the declaration is kept, because
		* that is the one place a form this version cannot present would otherwise
		* disappear from the UI entirely.
		*/
		function SourceFields({ source, formRendered, t }) {
			const record = asRecord(source);
			if (record === null) return null;
			const hidden = formRendered ? ["kind", "form"] : ["kind"];
			const rows = Object.entries(record).filter(([key]) => !hidden.includes(key));
			if (rows.length === 0) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dl", {
				className: ContextBody_module_css_default.fields,
				"data-context-fields": true,
				children: rows.map(([key, value]) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: ContextBody_module_css_default.field,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
						className: ContextBody_module_css_default.fieldKey,
						children: key
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
						className: ContextBody_module_css_default.fieldValue,
						children: fieldValue(value, t)
					})]
				}, key))
			});
		}
		/**
		* Content blocks this UI version does not know, kept visible rather than
		* dropped: the block union is merge-extensible, so a newer or foreign log may
		* carry a shape this build has no presentation for.
		* @param props - The unrecognized blocks and the locale seat.
		* @returns One generic JSON block per unknown entry.
		*/
		function UnknownBlocks({ blocks, t }) {
			const truncatedLabel = (0, react.useCallback)((total) => t("json.truncated", { total }), [t]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: blocks.map((block, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.JsonBlock, {
				label: t("message.unknownBlock"),
				payload: block,
				truncatedLabel
			}, index)) });
		}
		/**
		* The model-facing content of one context, shared by every form that shows it:
		* the text with its real line breaks, then any block this UI version does not
		* know, which keeps its own fallback rather than vanishing.
		* @param props - Durable content and the locale seat.
		* @returns The content blocks as the model received them.
		*/
		function ModelFacingContent({ content, t }) {
			const truncatedLabel = (0, react.useCallback)((total) => t("json.truncated", { total }), [t]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: contentRuns(content).map((run, index) => "text" in run ? run.text !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
				className: ContextBody_module_css_default.text,
				"data-context-text": true,
				children: boundedText(run.text, t)
			}, index) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.JsonBlock, {
				label: t("message.unknownBlock"),
				payload: run.block,
				truncatedLabel
			}, index)) });
		}
		/**
		* Default presentation: the model-facing text as text, with its real line
		* breaks, and the remaining source fields beneath it. This is what every form
		* this UI version does not recognize renders as.
		* @param props - Durable content, its source, and the locale seat.
		* @returns The opaque context body.
		*/
		function OpaqueBody({ content, source, t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ModelFacingContent, {
				content,
				t
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SourceFields, {
				source,
				formRendered: false,
				t
			})] });
		}
		/**
		* Instruction changes read off the source, or null when the record is not a
		* usable instruction list.
		*
		* The read is all-or-nothing: silently dropping one unreadable entry would show
		* a confident, incomplete file list for a log this version cannot fully read.
		* Paths are deduplicated in first-seen order, matching how the header label is
		* derived from the same array.
		*/
		function instructionChanges(source) {
			const record = asRecord(source);
			const list = record === null ? void 0 : record["changes"];
			if (!Array.isArray(list)) return null;
			const changes = [];
			const seen = /* @__PURE__ */ new Set();
			for (const entry of list) {
				const change = asRecord(entry);
				if (change === null) return null;
				const path = change["path"];
				if (typeof path !== "string" || path === "") return null;
				const action = change["action"];
				if (action !== "set" && action !== "replace" && action !== "remove") return null;
				const digest = change["digest"];
				if (seen.has(path)) continue;
				seen.add(path);
				changes.push({
					action,
					path,
					...typeof digest === "string" ? { digest } : {}
				});
			}
			return changes.length === 0 ? null : changes;
		}
		/**
		* Locale key for one reconciled file. The baseline loads a file; a later delta
		* distinguishes a newly reconciled path from a rewritten one, which `set` and
		* `replace` already separate at the producer.
		* @param action - the durable change action.
		* @param baseline - whether this context is the startup/resume baseline.
		* @returns the key naming what happened to that file.
		*/
		function instructionAction(action, baseline) {
			if (action === "remove") return "message.context.instructions.removed";
			if (baseline) return "message.context.instructions.loaded";
			return action === "set" ? "message.context.instructions.added" : "message.context.instructions.updated";
		}
		/**
		* `instructions` form: the files this context reconciled, then their text.
		*
		* The text keeps its `<system-reminder>` framing verbatim — the framing is part
		* of what the model read, so hiding it would misreport the request.
		* @param props - Durable content, its source, and the locale seat.
		* @returns The instructions context body, or the opaque body when the change
		* list is unreadable.
		*/
		function InstructionsBody({ content, source, t }) {
			const changes = instructionChanges(source);
			if (changes === null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpaqueBody, {
				content,
				source,
				t
			});
			const baseline = asRecord(source)?.["baseline"] === true;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				className: ContextBody_module_css_default.files,
				"data-context-files": true,
				children: changes.map((change) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
					className: ContextBody_module_css_default.file,
					title: change.digest,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: ContextBody_module_css_default.filePath,
						children: change.path
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: ContextBody_module_css_default.fileAction,
						children: t(instructionAction(change.action, baseline))
					})]
				}, change.path))
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ModelFacingContent, {
				content,
				t
			})] });
		}
		/**
		* Catalog entries read off the source, or null when the record is not a usable
		* catalog. All-or-nothing for the same reason as the instruction list: this body
		* replaces the model-facing text, so a partial list would hide the only complete
		* account of what the model read.
		*/
		function catalogEntries(source) {
			const record = asRecord(source);
			const list = record === null ? void 0 : record["entries"];
			if (!Array.isArray(list)) return null;
			const entries = [];
			for (const item of list) {
				const entry = asRecord(item);
				if (entry === null) return null;
				const name = entry["name"];
				const description = entry["description"];
				if (typeof name !== "string" || name === "" || typeof description !== "string") return null;
				entries.push({
					name,
					description
				});
			}
			return entries;
		}
		/**
		* `catalog` form: the published entries as a list, read from the source rather
		* than re-parsed out of the model-facing prose.
		*
		* A catalog whose source carries no usable entries falls through to the opaque
		* body, so an older or hand-edited log still shows its text.
		* @param props - Durable content, its source, and the locale seat.
		* @returns The catalog context body, or the opaque body when the entry list is
		* unreadable.
		*/
		function CatalogBody({ content, source, t }) {
			const entries = catalogEntries(source);
			if (entries === null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpaqueBody, {
				content,
				source,
				t
			});
			const update = asRecord(source)?.["update"] === true;
			const shown = entries.slice(0, MAX_ENTRIES);
			const rest = unknownBlocks(content);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				update && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: ContextBody_module_css_default.catalogNotice,
					"data-context-catalog-update": true,
					children: t("message.context.catalog.replaced")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
					className: ContextBody_module_css_default.entries,
					"data-context-entries": true,
					children: shown.map((entry, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: ContextBody_module_css_default.entry,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
							className: ContextBody_module_css_default.entryName,
							children: entry.name
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: ContextBody_module_css_default.entryDescription,
							children: entry.description
						})]
					}, index))
				}),
				shown.length < entries.length && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: ContextBody_module_css_default.catalogNotice,
					"data-context-entries-truncated": true,
					children: t("message.context.catalog.more", { count: entries.length - shown.length })
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(UnknownBlocks, {
					blocks: rest,
					t
				})
			] });
		}
		/** Snapshot sections read off the source, or null when the record is unusable. */
		function snapshotSections(source) {
			const record = asRecord(source);
			const list = record === null ? void 0 : record["sections"];
			if (!Array.isArray(list)) return null;
			const sections = [];
			for (const item of list) {
				const section = asRecord(item);
				if (section === null) return null;
				const name = section["name"];
				const text = section["text"];
				if (typeof name !== "string" || name === "" || typeof text !== "string") return null;
				sections.push({
					name,
					text
				});
			}
			return sections.length === 0 ? null : sections;
		}
		/**
		* `snapshot` form: the named contributions this snapshot assembled, in order.
		*
		* The sections are the same bytes the model read, split at the boundaries the
		* producer assembled them on, so a reader sees which subsystem contributed
		* which state instead of one undifferentiated wall.
		*
		* One sentence of the model-facing text is NOT in any section: the producer's
		* framing line declaring that this snapshot supersedes earlier ones. Unlike the
		* `<system-reminder>` wrapper an instruction context carries — which wraps
		* content and cannot be separated from it — that line states the form's own
		* semantics, so the body states them as a caption instead of reprinting the
		* joined prose beside the sections it was split from.
		* @param props - Durable content, its source, and the locale seat.
		* @returns The snapshot context body, or the opaque body when unreadable.
		*/
		function SnapshotBody({ content, source, t }) {
			const sections = snapshotSections(source);
			/* v8 ignore next -- contextBody reads the sections before choosing this body. */
			if (sections === null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpaqueBody, {
				content,
				source,
				t
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: ContextBody_module_css_default.catalogNotice,
				"data-context-snapshot-supersedes": true,
				children: t("message.context.snapshot.supersedes")
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dl", {
				className: ContextBody_module_css_default.sections,
				"data-context-sections": true,
				children: sections.map((section, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: ContextBody_module_css_default.section,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
						className: ContextBody_module_css_default.sectionName,
						children: section.name
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
						className: ContextBody_module_css_default.sectionText,
						children: boundedText(section.text, t)
					})]
				}, index))
			})] });
		}
		/**
		* One incremental system message split by the sources it names, in the order the model read them:
		* what each source did, the notices attached to it, then the text the message carries for it.
		* @param props - Section-attributed reading of the message and the locale seat.
		* @returns The system update body.
		*/
		function SystemSectionsBody({ message, t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				message.reset && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: ContextBody_module_css_default.catalogNotice,
					"data-system-reset": true,
					children: t("message.systemPromptReset")
				}),
				message.notices.map((notice, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: ContextBody_module_css_default.catalogNotice,
					"data-system-notice": true,
					children: boundedText(notice, t)
				}, index)),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dl", {
					className: ContextBody_module_css_default.sections,
					"data-system-sections": true,
					children: message.changes.map((change) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: ContextBody_module_css_default.section,
						"data-system-section": change.change,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
								className: ContextBody_module_css_default.sectionName,
								children: t(`message.systemSection.${change.change}`, { name: change.name })
							}),
							change.notices.map((notice, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
								className: ContextBody_module_css_default.sectionNotice,
								"data-system-notice": true,
								children: boundedText(notice, t)
							}, index)),
							change.text !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
								className: ContextBody_module_css_default.sectionText,
								children: boundedText(change.text, t)
							})
						]
					}, change.name))
				})
			] });
		}
		/**
		* `notice` form: what just happened, with the model-facing text beneath it.
		*
		* The one-line account also rides the collapsed row ({@link contextBody}), so a
		* notice is usually readable without expanding at all.
		* @param props - Durable content, its source, and the locale seat.
		* @returns The notice context body.
		*/
		function NoticeBody({ content, t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ModelFacingContent, {
				content,
				t
			});
		}
		/**
		* `relay` form: which agent sent this, then what it said.
		*
		* The sender is an opaque session id; it is shown as a field rather than a
		* label, because this client cannot resolve it to a title.
		* @param props - Durable content, its source, and the locale seat.
		* @returns The relay context body.
		*/
		function RelayBody({ content, source, t }) {
			const sender = relaySender(source);
			/* v8 ignore next -- contextBody resolves the sender before choosing this body. */
			if (sender === null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpaqueBody, {
				content,
				source,
				t
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: ContextBody_module_css_default.relaySender,
				"data-context-relay-sender": true,
				children: t("message.context.relay.from", { session: sender })
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ModelFacingContent, {
				content,
				t
			})] });
		}
		/** The sending agent's session id, or null when the record does not name one. */
		function relaySender(source) {
			const sender = asRecord(source)?.["senderSessionId"];
			return typeof sender === "string" && sender !== "" ? sender : null;
		}
		/** Recalled sessions read off the source, or null when the record is unusable. */
		function recalledSessions(source) {
			const record = asRecord(source);
			const list = record === null ? void 0 : record["references"];
			if (!Array.isArray(list)) return null;
			const sessions = [];
			for (const item of list) {
				const reference = asRecord(item);
				if (reference === null) return null;
				const label = reference["label"];
				const retained = reference["retainedMessages"];
				const omitted = reference["omittedMessages"];
				const truncated = reference["truncated"];
				if (typeof label !== "string" || label === "" || typeof retained !== "number" || typeof omitted !== "number" || typeof truncated !== "boolean") return null;
				sessions.push({
					label,
					retained,
					omitted,
					truncated
				});
			}
			return sessions.length === 0 ? null : sessions;
		}
		/**
		* `recall` form: which sessions this material came from and how much of each
		* survived the read, then the material itself.
		*
		* Completeness is the fact a reader needs first: recalled context is bounded on
		* the way in, so a card that hid the omitted count would overstate what the
		* model received.
		* @param props - Durable content, its source, and the locale seat.
		* @returns The recall context body, or the opaque body when unreadable.
		*/
		function RecallBody({ content, source, t }) {
			const sessions = recalledSessions(source);
			if (sessions === null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpaqueBody, {
				content,
				source,
				t
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				className: ContextBody_module_css_default.recalls,
				"data-context-recalls": true,
				children: sessions.map((session, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
					className: ContextBody_module_css_default.recall,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: ContextBody_module_css_default.recallLabel,
							children: session.label
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: ContextBody_module_css_default.recallCounts,
							children: t("message.context.recall.counts", {
								retained: session.retained,
								omitted: session.omitted
							})
						}),
						session.truncated && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: ContextBody_module_css_default.recallCounts,
							children: t("message.context.recall.truncated")
						})
					]
				}, index))
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ModelFacingContent, {
				content,
				t
			})] });
		}
		/** The one-line account a `notice` puts on its collapsed row, when it records one. */
		function noticeSummary(source) {
			const summary = asRecord(source)?.["summary"];
			return typeof summary === "string" && summary !== "" ? summary : null;
		}
		/**
		* Choose the body for one context node.
		*
		* Returns the form the body actually rendered as, which is not always the
		* declared one: a declared form whose fields are unreadable falls back to
		* opaque, and the caller labels the row with what it really shows.
		* `summary` is the collapsed row's one-line account, which only a `notice`
		* records: its whole point is being readable without expanding.
		* @param form - the producer-declared form projected onto the node.
		* @param props - durable content, its source, and the locale seat.
		* @returns the rendered form (null for opaque), its collapsed summary, and its body.
		*/
		function contextBody(form, props) {
			const opaque = {
				rendered: null,
				summary: null,
				body: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpaqueBody, { ...props })
			};
			switch (form) {
				case "instructions": return instructionChanges(props.source) === null ? opaque : {
					rendered: "instructions",
					summary: null,
					body: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(InstructionsBody, { ...props })
				};
				case "catalog": return catalogEntries(props.source) === null ? opaque : {
					rendered: "catalog",
					summary: null,
					body: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(CatalogBody, { ...props })
				};
				case "snapshot": return snapshotSections(props.source) === null ? opaque : {
					rendered: "snapshot",
					summary: null,
					body: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SnapshotBody, { ...props })
				};
				case "notice": {
					const summary = noticeSummary(props.source);
					return summary === null ? opaque : {
						rendered: "notice",
						summary,
						body: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(NoticeBody, { ...props })
					};
				}
				case "relay": return relaySender(props.source) === null ? opaque : {
					rendered: "relay",
					summary: null,
					body: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RelayBody, { ...props })
				};
				case "recall": return recalledSessions(props.source) === null ? opaque : {
					rendered: "recall",
					summary: null,
					body: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RecallBody, { ...props })
				};
				case null: return opaque;
				/* v8 ignore next 4 -- closed-union backstop; the compiler rejects a new
				KnownContextForm here rather than letting it degrade to opaque silently. */
				default: throw new Error(`unreachable context form: ${String(form)}`);
			}
		}
		//#endregion
		//#region \0dsh-css:src/client/rows/ContextInjectionRow.module.css.mjs
		var ContextInjectionRow_module_css_default = {
			"body": "tSKgEa_body",
			"chevron": "tSKgEa_chevron",
			"root": "tSKgEa_root",
			"sep": "tSKgEa_sep",
			"source": "tSKgEa_source",
			"summary": "tSKgEa_summary",
			"toolChanges": "tSKgEa_toolChanges"
		};
		//#endregion
		//#region src/client/rows/ContextInjectionRow.tsx
		/**
		* Render logged context with the Tool calls disclosure chrome from Figma.
		*
		* The header names the role the context plays and, beside it, the producer the
		* durable source identifies, so a reader can tell an injected skill catalog
		* from a workspace instruction file or a recalled session without expanding.
		* The expanded body follows the producer-declared form; an absent or unknown
		* form renders the opaque body.
		* @param props - Durable content, its projected producer role/name and form, the owning node, and the locale seat.
		* @returns A collapsed context row with a bounded, form-specific body.
		*/
		function AutoContextInjectionRow({ content, source, producer, form, node, t }) {
			const { open, toggle } = useAutoGroupRowDisclosure({
				category: "context",
				node,
				done: true
			});
			const { rendered, summary, body } = contextBody(form, {
				content,
				source,
				t
			});
			const toolBlocks = content.length > 0 && content.every((block) => block.type === "tool-addition" || block.type === "tool-removal") ? content : void 0;
			const added = toolBlocks?.flatMap((block) => block.type === "tool-addition" ? [block.toolName] : []) ?? [];
			const removed = toolBlocks?.flatMap((block) => block.type === "tool-removal" ? [block.toolName] : []) ?? [];
			const single = toolBlocks?.length === 1 ? toolBlocks[0] : void 0;
			const toolSummary = toolBlocks === void 0 || single !== void 0 ? null : added.length > 0 && removed.length > 0 ? t("message.toolsChanged", {
				added: added.length,
				removed: removed.length
			}) : added.length > 0 ? t("message.toolsAddedCount", { count: added.length }) : t("message.toolsRemovedCount", { count: removed.length });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
				className: ContextInjectionRow_module_css_default.root,
				icon: toolBlocks !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconBrowseOutlineRegular, { size: 14 }) : producer.role === "recall" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					"data-context-recall-icon": true,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.ReferenceIconRegular, { kind: "session" })
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconContextInjectionOutlineRegular, { size: 14 }),
				chevronClassName: ContextInjectionRow_module_css_default.chevron,
				title: single !== void 0 ? t(single.type === "tool-addition" ? "message.toolAdded" : "message.toolRemoved", { name: single.toolName }) : t(toolBlocks !== void 0 ? "message.toolsUpdated" : producer.role === "recall" ? "message.contextRecall" : "message.contextInjection"),
				collapsedContent: toolSummary !== null ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: ContextInjectionRow_module_css_default.sep,
					"aria-hidden": true
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: ContextInjectionRow_module_css_default.summary,
					children: toolSummary
				})] }) : toolBlocks !== void 0 || producer.label === null ? void 0 : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: ContextInjectionRow_module_css_default.sep,
						"aria-hidden": true
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: ContextInjectionRow_module_css_default.source,
						"data-context-source": true,
						children: producer.label
					}),
					summary !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: ContextInjectionRow_module_css_default.sep,
						"aria-hidden": true
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: ContextInjectionRow_module_css_default.summary,
						"data-context-summary": true,
						children: summary
					})] })
				] }),
				keepContentWhenOpen: true,
				open: open && single === void 0,
				expandable: single === void 0,
				expandOnRowClick: true,
				onToggle: toggle,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: ContextInjectionRow_module_css_default.body,
					"data-context-injection-body": true,
					"data-context-form": rendered ?? void 0,
					children: toolBlocks === void 0 ? body : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: ContextInjectionRow_module_css_default.toolChanges,
						children: [added.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: t("message.toolsAdded", { names: added.join(", ") }) }), removed.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: t("message.toolsRemoved", { names: removed.join(", ") }) })]
					})
				})
			});
		}
		//#endregion
		//#region src/client/rows/AutoContextNodeView.tsx
		/**
		* 克隆自 `chat/MessageItem.tsx` 中的 `ContextMessageNodeView`（403-415 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（一处）：把 `node` 一并传给 `AutoContextInjectionRow`，供自动展开 hook
		* 读取该节点的 `step` / `anchorSeq` 坐标。其余 props 透传与原组件完全一致。
		*
		* 入口兼容性：官方 entry 把完整的 `ChatNodeViewProps<'context'>` 传入；本组件
		* 只消费其中的 `node` 与 `t`（其余 props 忽略），可直接写回
		* `conversation.chat.node` 的 `context` entry.component，无需工厂或额外注入。
		*/
		/** Injected-context keyed Chat renderer. */
		const AutoContextNodeView = (0, react.memo)(function AutoContextNodeView({ node, t }) {
			const data = node.data;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoContextInjectionRow, {
				node,
				content: data.content,
				source: data.source,
				producer: data.producer,
				form: data.form,
				t
			});
		});
		//#endregion
		//#region src/client/rows/AutoSystemPromptNodeView.tsx
		/**
		* 克隆自 `chat/SystemPromptRow.tsx`（67 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（两处）：
		*   - `SystemPromptRow` 的 `const [open, setOpen] = useState(false)` + 本地 toggle
		*     → `useAutoGroupRowDisclosure({ category: 'context', node, done: true })`。
		*     系统提示是静态行，视为已完成；坐标取自所属 Chat 节点。
		*   - 新增 `node` prop（由 `AutoSystemPromptNodeView` 传入）供 hook 取坐标。
		*
		* 保留不动：标题（prompt / in-history update）、来源列表摘要（超过两个计数）、
		* `expandOnRowClick`、`keepContentWhenOpen`、`data-system-prompt-body` /
		* `data-system-sources`、OpaqueBody 与 SystemSectionsBody 分支、全部文案 key。
		* 样式复用同一目录下克隆的 `ContextInjectionRow.module.css`（上游即复用）。
		*/
		/**
		* Render one complete system prompt as a collapsed disclosure whose expanded
		* body is the same opaque context chrome: 141px code-block scrollport and
		* model-facing text with its real line breaks. An in-history update uses the
		* same row under its own title; one carrying section metadata names its sources
		* beside the title and splits the body by source.
		* @param props - Prompt text, whether it is an update, its section reading, the owning node, and the locale seat.
		* @returns The system-prompt disclosure row.
		*/
		function AutoSystemPromptRow({ text, update = false, message, node, t }) {
			const { open, toggle } = useAutoGroupRowDisclosure({
				category: "context",
				node,
				done: true
			});
			const names = message?.changes.map((change) => change.name) ?? [];
			const summary = names.length > 2 ? t("message.systemPromptSections", { count: names.length }) : names.join(", ");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
				className: ContextInjectionRow_module_css_default.root,
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconBrowseOutlineRegular, { size: 14 }),
				chevronClassName: ContextInjectionRow_module_css_default.chevron,
				title: t(update ? "message.systemPromptUpdate" : "message.systemPrompt"),
				collapsedContent: summary === "" ? void 0 : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: ContextInjectionRow_module_css_default.sep,
					"aria-hidden": true
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: ContextInjectionRow_module_css_default.summary,
					"data-system-sources": true,
					children: summary
				})] }),
				keepContentWhenOpen: true,
				open,
				expandable: true,
				expandOnRowClick: true,
				onToggle: toggle,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: ContextInjectionRow_module_css_default.body,
					"data-system-prompt-body": true,
					children: message === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpaqueBody, {
						content: [{
							type: "text",
							text
						}],
						source: null,
						t
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SystemSectionsBody, {
						message,
						t
					})
				})
			});
		}
		/** System-prompt keyed Chat renderer. */
		const AutoSystemPromptNodeView = (0, react.memo)(function AutoSystemPromptNodeView({ node, t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoSystemPromptRow, {
				node,
				text: node.data.text,
				update: node.data.update === true,
				message: node.data.message,
				t
			});
		});
		//#endregion
		//#region src/client/rows/turn-trigger.ts
		function record(value) {
			return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
		}
		function field(source, key) {
			return typeof source[key] === "string" ? source[key] : "";
		}
		/** Missing or malformed historical reasons stay generic; unfamiliar reasons never imply success. */
		function subagentTitle(reason) {
			if (typeof reason !== "string" || reason === "") return "message.trigger.subagent";
			switch (reason) {
				case "completed": return "message.trigger.subagent.completed";
				case "aborted": return "message.trigger.subagent.aborted";
				case "error": return "message.trigger.subagent.error";
				case "max-tokens": return "message.trigger.subagent.maxTokens";
				case "refusal": return "message.trigger.subagent.refusal";
				default: return "message.trigger.subagent.unknown";
			}
		}
		/**
		* Describe a waking message using its recorded source.
		* @param node - durable context, including the original notification body.
		* @returns localized title, source-family icon, and compact presentation for continuation receipts.
		*/
		function turnTriggerDetails(node) {
			const source = record(node.source);
			const kind = field(source, "kind");
			let title = "message.trigger.request";
			let icon = "request";
			switch (kind) {
				case "retry":
					if (node.content.length === 0) return {
						title: "message.continuation.requested",
						icon: "continue",
						compact: true
					};
					break;
				case "goal":
					title = "message.trigger.goal";
					icon = "goal";
					break;
				case "agent-message":
					title = "message.trigger.agent";
					icon = "agent";
					break;
				case "team-message":
					title = "message.trigger.team";
					icon = "team";
					break;
				case "subagent-settled":
					title = subagentTitle(source.stopReason);
					icon = "subagent";
					break;
				case "webhook": {
					const github = field(source, "provider") === "github";
					title = github ? "message.trigger.github" : "message.trigger.webhook";
					icon = github ? "github" : "webhook";
					break;
				}
				case "schedule":
					title = "message.trigger.schedule";
					icon = "schedule";
					break;
				case "tool-jobs":
					title = "message.trigger.job";
					icon = "job";
					break;
				case "cordis-host-runner":
					title = "message.trigger.plugin";
					icon = "plugin";
			}
			return {
				title,
				icon
			};
		}
		//#endregion
		//#region \0dsh-css:src/client/rows/TurnTriggerNodeView.module.css.mjs
		var TurnTriggerNodeView_module_css_default = {
			"body": "rSIBGa_body",
			"chevron": "rSIBGa_chevron",
			"content": "rSIBGa_content",
			"continuation": "rSIBGa_continuation",
			"explanation": "rSIBGa_explanation",
			"header": "rSIBGa_header",
			"icon": "rSIBGa_icon",
			"openChevron": "rSIBGa_openChevron",
			"root": "rSIBGa_root",
			"time": "rSIBGa_time",
			"title": "rSIBGa_title"
		};
		//#endregion
		//#region src/client/rows/AutoTurnTriggerNodeView.tsx
		/**
		* 克隆自 `chat/TurnTriggerNodeView.tsx`（57 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（一处）：`const [open, setOpen] = useState(false)` + 按钮上的
		* `setOpen(!open)` → `useAutoTurnNoticeDisclosure()` 的 `open` / `toggle`。
		* turn-trigger 是组外当前轮独立行：仅当前活跃轮自动展开，历史轮折叠；默认
		* 开关 `turnNoticeAutoExpand` 为开，手动点击按钮仍可覆盖自动结果。
		*
		* 保留不动（关键）：
		*   - 自绘 `<button aria-expanded aria-controls>` 与 `{open && body}` 结构；
		*   - `compact` 分支（手动续写的收据）直接渲染一行，没有按钮/正文，不可展开；
		*   - 图标分派、时钟格式化（`formatMessageClock`）、`NoticeBody`、全部样式与文案。
		*
		* 入口兼容性：官方 entry 传入完整 `ChatNodeViewProps<'turn-trigger'>`；本组件只
		* 消费 `node` / `t`，可直接写回 `conversation.chat.node` 的 `turn-trigger`
		* entry.component，无需工厂或额外注入。
		*/
		const TRIGGER_ICONS = {
			continue: _deepseek_ai_dsh_client_ui_primitives_client.IconPlayOutlineRegular,
			request: _deepseek_ai_dsh_client_ui_primitives_client.IconContextInjectionOutlineRegular,
			goal: _deepseek_ai_dsh_client_ui_primitives_client.IconGoalOutlineRegular,
			agent: _deepseek_ai_dsh_client_ui_primitives_client.IconPaperPlaneOutlineRegular,
			team: _deepseek_ai_dsh_client_ui_primitives_client.IconAgentsOutlineRegular,
			subagent: _deepseek_ai_dsh_client_ui_primitives_client.IconAgentsOutlineRegular,
			github: _deepseek_ai_dsh_client_ui_primitives_client.IconBranchOutlineRegular,
			webhook: _deepseek_ai_dsh_client_ui_primitives_client.IconGlobeOutlineRegular,
			schedule: _deepseek_ai_dsh_client_ui_primitives_client.IconClockOutlineRegular,
			job: _deepseek_ai_dsh_client_ui_primitives_client.IconTerminalOutlineRegular,
			plugin: _deepseek_ai_dsh_client_ui_primitives_client.IconCordisPluginOutlineRegular
		};
		/** Render recorded trigger attribution above the whole-Turn disclosure. */
		function AutoTurnTriggerNodeView({ node, t }) {
			const { open, toggle } = useAutoTurnNoticeDisclosure();
			const bodyId = (0, react.useId)();
			const details = turnTriggerDetails(node.data);
			const TriggerIcon = TRIGGER_ICONS[details.icon];
			if (details.compact) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: TurnTriggerNodeView_module_css_default.continuation,
				"data-generation-continuation": true,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: TurnTriggerNodeView_module_css_default.icon,
					"aria-hidden": true,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TriggerIcon, { size: 14 })
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(details.title) })]
			});
			const date = new Date(node.data.time);
			const time = formatMessageClock(node.data.time, t);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: TurnTriggerNodeView_module_css_default.root,
				"data-turn-trigger": true,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					className: TurnTriggerNodeView_module_css_default.header,
					type: "button",
					"aria-expanded": open,
					"aria-controls": bodyId,
					onClick: toggle,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: TurnTriggerNodeView_module_css_default.icon,
							"aria-hidden": true,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TriggerIcon, { size: 14 })
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: TurnTriggerNodeView_module_css_default.title,
							children: t(details.title)
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("time", {
							className: TurnTriggerNodeView_module_css_default.time,
							dateTime: date.toISOString(),
							children: time
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconChevronDownOutlineRegular, {
							size: 12,
							className: open ? TurnTriggerNodeView_module_css_default.openChevron : TurnTriggerNodeView_module_css_default.chevron
						})
					]
				}), open && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					id: bodyId,
					className: TurnTriggerNodeView_module_css_default.body,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: TurnTriggerNodeView_module_css_default.explanation,
						children: t("message.trigger.explanation")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: TurnTriggerNodeView_module_css_default.content,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(NoticeBody, {
							content: node.data.content,
							source: node.data.source,
							t
						})
					})]
				})]
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/rows/AutoRetryNodeView.module.css.mjs
		var AutoRetryNodeView_module_css_default = {
			"retryBesideGroups": "CEIywa_retryBesideGroups",
			"retryDetailLabel": "CEIywa_retryDetailLabel",
			"retryDetails": "CEIywa_retryDetails",
			"retryLeading": "CEIywa_retryLeading",
			"retryProgress": "CEIywa_retryProgress",
			"retryRow": "CEIywa_retryRow",
			"retrySeparator": "CEIywa_retrySeparator",
			"retryTitle": "CEIywa_retryTitle"
		};
		//#endregion
		//#region src/client/rows/AutoRetryNodeView.tsx
		/**
		* 克隆自 `chat/MessageItem.tsx` 中的 `RetryNodeView`、`ModelRetryItem` 及其
		* 最小 helper（`retrySeconds` / `RetryCountdown` / `failureMessage` / `retryIcon`，
		* 上游 47-159 行与 452-459 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（一处）：`ModelRetryItem` 的 `const [open, setOpen] = useState(false)`
		* + 本地 toggle → `useAutoTurnNoticeDisclosure()` 的 `open` / `toggle`。
		* model-retry 是组外当前轮独立行：仅当前活跃轮自动展开，历史轮折叠；默认开关
		* `turnNoticeAutoExpand` 为开，手动 toggle 仍可覆盖自动结果。
		*
		* 保留不动（关键）：
		*   - 倒计时：deadline 锚定在首次渲染、仅在 `active` 时启动 250ms interval、
		*     到 1 秒即停的 effect，以及 `RetryCountdown` 的派生；
		*   - `active` / `inFlight` / `failed` / `grouped` 的派生与 `retrying` 合并标签；
		*   - `DisclosureRow` 的全部属性（`running` / `open` / `expandable` /
		*     `expandOnRowClick` / `keepContentWhenOpen` / 各 className / collapsedContent）；
		*   - `data-retry-row`、`data-inspect-scope`、`data-active`、`data-failed`；
		*   - 状态文案 key、失败码映射、图标分派、`InspectButton` 与 `inspectRequest` 透传。
		*
		* 样式：所需的重试类名逐字复制到 `AutoRetryNodeView.module.css`（见该文件头部）。
		*
		* 入口兼容性：官方 entry 传入完整 `ChatNodeViewProps<'model-retry'>`；本组件消费
		* `node` / `t` / `inspectRequest` / `stepRunsGrouped`，可直接写回
		* `conversation.chat.node` 的 `model-retry` entry.component，无需工厂或额外注入。
		*/
		function retrySeconds(milliseconds) {
			return Math.max(1, Math.ceil(milliseconds / 1e3));
		}
		function failureMessage(message, code, t) {
			if (code === "ACCOUNT_SIGNED_OUT") return t("message.failure.accountSignedOut");
			if (code === "INTERRUPTED") return t("message.failure.interrupted");
			if (code === "ACCOUNT_SIGN_IN_REQUIRED") return t("message.failure.accountSignInRequired");
			if (code === "QUOTA" || code === "ACCOUNT_QUOTA") return t("message.failure.quota");
			return code === "AUTH" ? t("message.failure.auth") : message;
		}
		/** The retry glyph: an empty model answer is a warning; other failures read as connection trouble. */
		function retryIcon(node, failed) {
			if (node.failure.code === "EMPTY_RESPONSE") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconWarningOutlineRegular, {});
			return failed ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconWifiOffOutlineRegular, {}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconWifiOutlineRegular, {});
		}
		function ModelRetryItem({ node, active, inFlight, failed, grouped, inspect, t }) {
			const { open, toggle } = useAutoTurnNoticeDisclosure();
			const deadline = (0, react.useMemo)(() => Date.now() + node.delayMs, [node.delayMs, node.seq]);
			const scheduledSeconds = retrySeconds(node.delayMs);
			const maximum = node.mode === "normal" ? node.maxRetries : "∞";
			const [countdown, setCountdown] = (0, react.useState)(() => ({
				deadline,
				seconds: retrySeconds(deadline - Date.now())
			}));
			const remainingSeconds = countdown.deadline === deadline ? countdown.seconds : retrySeconds(deadline - Date.now());
			(0, react.useEffect)(() => {
				if (!active) return;
				const updateCountdown = () => {
					const next = retrySeconds(deadline - Date.now());
					setCountdown((current) => current.deadline === deadline && current.seconds === next ? current : {
						deadline,
						seconds: next
					});
					return next;
				};
				if (updateCountdown() === 1) return;
				const timer = window.setInterval(() => {
					if (updateCountdown() === 1) window.clearInterval(timer);
				}, 250);
				return () => {
					window.clearInterval(timer);
				};
			}, [active, deadline]);
			const retrying = active || inFlight;
			const label = retrying ? t("message.retry.active") : node.retryState === "cancelled" ? t("message.retry.cancelled") : node.retryState === "started" ? t("message.retry.started") : t("message.retry.scheduled");
			const seconds = active ? remainingSeconds : scheduledSeconds;
			const status = t("message.retry.status", {
				label,
				retry: node.retry,
				maximum,
				seconds
			});
			const title = t("message.retry.title", {
				label,
				retry: node.retry,
				maximum
			});
			const remaining = t("message.retry.countdown", { seconds });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: grouped ? AutoRetryNodeView_module_css_default.retryBesideGroups : void 0,
				"data-retry-row": true,
				"data-inspect-scope": true,
				"data-active": retrying || void 0,
				"data-failed": failed || void 0,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: accessibility_module_css_default.visuallyHidden,
					role: "status",
					"aria-atomic": "true",
					children: status
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					icon: retryIcon(node, failed),
					title,
					rowClassName: AutoRetryNodeView_module_css_default.retryRow,
					leadingClassName: AutoRetryNodeView_module_css_default.retryLeading,
					titleClassName: AutoRetryNodeView_module_css_default.retryTitle,
					running: retrying,
					open,
					expandable: true,
					expandOnRowClick: true,
					keepContentWhenOpen: true,
					onToggle: toggle,
					collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: AutoRetryNodeView_module_css_default.retrySeparator,
						"data-shimmer-decoration": true,
						"aria-hidden": true
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: AutoRetryNodeView_module_css_default.retryProgress,
						children: remaining
					})] }),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: AutoRetryNodeView_module_css_default.retryDetails,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: AutoRetryNodeView_module_css_default.retryDetailLabel,
							children: t("message.retry.delay")
						}), t("duration.milliseconds", { milliseconds: Math.round(node.delayMs) })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: AutoRetryNodeView_module_css_default.retryDetailLabel,
							children: t("message.retry.failure")
						}), failureMessage(node.failure.message, node.failure.code, t)] })]
					}), inspect !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.InspectButton, {
						label: t("message.retry.inspect"),
						onClick: inspect
					})]
				})]
			});
		}
		/** Correlated retry-chain keyed Chat renderer. */
		const AutoRetryNodeView = (0, react.memo)(function AutoRetryNodeView({ node, inspectRequest, stepRunsGrouped, t }) {
			const { current, failed, inFlight } = node.data;
			const inspect = (0, react.useMemo)(() => inspectRequest === void 0 ? void 0 : () => {
				inspectRequest(current.turn, current.step);
			}, [
				inspectRequest,
				current.turn,
				current.step
			]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ModelRetryItem, {
				node: current,
				active: current.retryState === "scheduled",
				inFlight,
				failed,
				grouped: stepRunsGrouped === true,
				inspect,
				t
			});
		});
		//#endregion
		//#region \0dsh-css:src/client/command/AutoCommandStatusRow.module.css.mjs
		var AutoCommandStatusRow_module_css_default = {
			"body": "qlQk1a_body",
			"leading": "qlQk1a_leading",
			"root": "qlQk1a_root",
			"separator": "qlQk1a_separator",
			"summary": "qlQk1a_summary",
			"title": "qlQk1a_title"
		};
		//#endregion
		//#region src/client/command/AutoCommandStatusRow.tsx
		/**
		* 克隆自 `ui-chat/src/client/chat/CommandStatusRow.tsx`（60 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（一处）：
		*   - 官方 `useState(false)` → `useAutoGroupRowDisclosure({ category: 'command',
		*     done: state !== 'running' })`。行坐标由外层 `AutoCommandNodeView` /
		*     压缩节点 wrapper 的 `RowCoordinatesContext.Provider` 提供；自动展开继续走
		*     autoOpenFor 判据（设置卡对命令结果只提供三档，无「本条完成时」）、手动
		*     override、Turn reset 与手动行登记核心。没有 Provider 时
		*     `GroupOpenContext` 的默认 `auto` 为假，保持官方恒折叠行为。
		*
		* 保留不动：`open = expanded && body !== null`、`expandable = body !== null`、
		* `onToggle`、`running`、state 文案、错误样式、`TextShimmer`、全部 `data-*`、
		* a11y 播报与 `memo`。
		*/
		const COMMAND_ICON = /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconApiOutlineRegular, { size: 14 });
		/**
		* 渲染运行中或已结算的命令状态，支持可选的多行详情自动展开。
		* @param props - 本地化文案、状态与可展开正文。
		* @returns 状态行。
		*/
		const AutoCommandStatusRow = (0, react.memo)(function AutoCommandStatusRow({ title, state, summary, body, t }) {
			const { open: expanded, toggle } = useAutoGroupRowDisclosure({
				category: "command",
				done: state !== "running"
			});
			const running = state === "running";
			const open = expanded && body !== null;
			const collapsedContent = (0, react.useMemo)(() => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: AutoCommandStatusRow_module_css_default.separator,
				"data-shimmer-decoration": true,
				"aria-hidden": true
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: AutoCommandStatusRow_module_css_default.summary,
				"data-error": state === "error" || void 0,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.TextShimmer, { children: summary })
			})] }), [state, summary]);
			const content = (0, react.useMemo)(() => open ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
				className: AutoCommandStatusRow_module_css_default.body,
				"data-error": state === "error" || void 0,
				children: body
			}) : void 0, [
				body,
				open,
				state
			]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: AutoCommandStatusRow_module_css_default.root,
				"data-variant": "others",
				"data-state": state,
				children: [
					state === "running" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: accessibility_module_css_default.visuallyHidden,
						children: t("row.running")
					}),
					state === "error" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: accessibility_module_css_default.visuallyHidden,
						children: t("row.failed")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
						leadingClassName: AutoCommandStatusRow_module_css_default.leading,
						titleClassName: AutoCommandStatusRow_module_css_default.title,
						icon: COMMAND_ICON,
						title,
						running,
						open,
						expandable: body !== null,
						expandOnRowClick: true,
						keepContentWhenOpen: true,
						onToggle: toggle,
						collapsedContent,
						children: content
					})
				]
			});
		});
		//#endregion
		//#region src/client/command/AutoGenericCommandCard.tsx
		/**
		* 克隆自 `ui-chat/src/client/chat/GenericCommandCard.tsx`（28 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（一处）：`CommandStatusRow` → `AutoCommandStatusRow`（受控自动展开）。
		* 保留不动：title/state/summary/body 推导、`runningSummary`、memo 与 props 形状。
		*/
		/**
		* 渲染命令摘要与按需挂载的多行输出。
		* @param props - 命令、locale 与可选运行中文案。
		* @returns 命令 disclosure。
		*/
		const AutoGenericCommandCard = (0, react.memo)(function AutoGenericCommandCard({ node, t, runningSummary }) {
			const text = node.outcome?.text;
			const summary = node.outcome === null ? runningSummary ?? t("command.running") : text ?? (node.outcome.kind === "error" ? t("command.failed") : t("command.done"));
			const title = node.name ?? t("command.title");
			const state = node.outcome === null ? "running" : node.outcome.kind === "error" ? "error" : "ok";
			const body = text !== void 0 && text.includes("\n") ? text : null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoCommandStatusRow, {
				title,
				state,
				summary,
				body,
				t
			});
		});
		//#endregion
		//#region src/client/command/AutoCompactionCommandCard.tsx
		/**
		* 渲染未形成结构化压缩的手动压缩命令生命周期。
		* @param props - 命令与 locale。
		* @returns generic 命令卡片。
		*/
		function AutoCompactionCommandCard({ node, t }) {
			if (node.outcome !== null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoGenericCommandCard, {
				node,
				t
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoGenericCommandCard, {
				node,
				t,
				runningSummary: t("message.compaction.running")
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/command/AutoCommandNodeView.module.css.mjs
		var AutoCommandNodeView_module_css_default = { "callRow": "gWrD-W_callRow" };
		//#endregion
		//#region src/client/command/AutoCommandNodeView.tsx
		/**
		* 克隆自 `ui-chat/src/client/chat/CommandNodeView.tsx` 的 `CommandNodeView`（25 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（两处）：
		*   - 用 `RowCoordinatesContext.Provider` 包住 commandview 的 `renderSlot`
		*     与 fallback：官方 owner 只有 `{ node: data }`（命令数据没有坐标），
		*     受控的 commandview（generic 卡、`commandview:team` 的
		*     `AutoTeamCommandRow` 等）需要从外层 ChatNode 读取 `{ step, anchorSeq }`。
		*   - fallback `GenericCommandCard` → `AutoGenericCommandCard`。
		*
		* 保留不动：`entryKey: command.name ?? ''`、`owner` 的 `useMemo`、`css.callRow`、
		* `memo`、其余 props 透传。`ManualCompactionNodeView` / `CompactionNodeView`
		* 的受控包装工厂在 `AutoCompactionNodeViews.tsx`。
		*/
		/** 普通命令生命周期渲染器：按命令名分派专用 commandview，缺省用受控 generic 卡。 */
		const AutoCommandNodeView = (0, react.memo)(function AutoCommandNodeView({ node, renderSlot, t }) {
			const command = node.data;
			const owner = (0, react.useMemo)(() => ({ node: command }), [command]);
			const coordinates = (0, react.useMemo)(() => nodeRowCoordinates(node), [node]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RowCoordinatesContext.Provider, {
				value: coordinates,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: AutoCommandNodeView_module_css_default.callRow,
					children: renderSlot("conversation.chat.commandview", owner, {
						entryKey: command.name ?? "",
						fallback: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoGenericCommandCard, {
							...owner,
							t
						})
					})
				})
			});
		});
		//#endregion
		//#region src/client/command/AutoCompactionNodeViews.tsx
		/**
		* 手动压缩回退路径中侧栏打开器的可用性门控（官方 `available ? openCompaction : undefined`）。
		* @param available - `useCompactionPreview` 选出的预览/导航可用性。
		* @param openCompaction - 宿主注入的打开函数。
		* @returns 可用时原样返回打开函数，否则 undefined。
		*/
		function availableCompactionOpener(available, openCompaction) {
			return available ? openCompaction : void 0;
		}
		/**
		* `manual-compaction` 的无结构化压缩回退。自身作为独立组件调用注入 hook：
		* 当节点从 null 压缩切到结构化压缩（或反向）时整组件挂载/卸载，wrapper 的
		* Hook 数量不随分支变化。
		*/
		function AutoManualCompactionFallback({ command, openCompaction, useCompactionPreview, t }) {
			const available = useCompactionPreview((value) => value);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoCompactionCommandCard, {
				node: command,
				openCompaction: availableCompactionOpener(available, openCompaction),
				t
			});
		}
		/**
		* 构造 `conversation.chat.node:manual-compaction` 的包裹组件。
		* @param inner - 官方 `ManualCompactionNodeView`。
		* @returns 结构化压缩委托 inner、纯命令生命周期走受控 generic 卡的包裹组件。
		*/
		function makeAutoManualCompactionNodeView(inner) {
			const Inner = inner;
			function AutoManualCompactionNodeView(props) {
				const node = props.node;
				const data = node?.data;
				if (data === void 0 || data.compaction !== null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Inner, { ...props });
				const t = props.t;
				const useCompactionPreview = props.useCompactionPreview;
				if (t === void 0 || useCompactionPreview === void 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Inner, { ...props });
				const openCompaction = props.openCompaction;
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RowCoordinatesContext.Provider, {
					value: nodeRowCoordinates(node),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: AutoCommandNodeView_module_css_default.callRow,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoManualCompactionFallback, {
							command: data.command,
							openCompaction,
							useCompactionPreview,
							t
						})
					})
				});
			}
			return AutoManualCompactionNodeView;
		}
		/**
		* 构造 `conversation.chat.node:compaction` 的包裹组件。
		* @param inner - 官方 `CompactionNodeView`。
		* @returns 非 progress 委托 inner、progress 渲染受控状态行的包裹组件。
		*/
		function makeAutoCompactionNodeView(inner) {
			const Inner = inner;
			function AutoCompactionNodeView(props) {
				const node = props.node;
				const data = node?.data;
				if (data === void 0 || data.kind !== "compaction-progress") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Inner, { ...props });
				const t = props.t;
				if (t === void 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Inner, { ...props });
				const title = t("message.compaction.commandTitle");
				let row;
				if (data.status === "running") row = /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoCommandStatusRow, {
					title,
					state: "running",
					summary: t("message.compaction.running"),
					body: null,
					t
				});
				else {
					const error = data.status === "interrupted" ? t("message.taskStopped") : data.error;
					row = /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AutoCommandStatusRow, {
						title,
						state: error === void 0 ? "ok" : "error",
						summary: error ?? t("command.done"),
						body: error?.includes("\n") ? error : null,
						t
					});
				}
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RowCoordinatesContext.Provider, {
					value: nodeRowCoordinates(node),
					children: row
				});
			}
			return AutoCompactionNodeView;
		}
		//#endregion
		//#region \0dsh-css:src/client/command/AutoTeamCommandRow.module.css.mjs
		var AutoTeamCommandRow_module_css_default = {
			"body": "tHOVsa_body",
			"root": "tHOVsa_root",
			"separator": "tHOVsa_separator",
			"summary": "tHOVsa_summary",
			"title": "tHOVsa_title"
		};
		//#endregion
		//#region src/client/command/AutoTeamCommandRow.tsx
		/**
		* 克隆自 `ui-agent-team/src/client/TeamCommandRow.tsx`（66 行）与
		* `TeamCommandRow.module.css`（44 行）。
		*
		* 上游：@deepseek-ai/dsh-client-ui-agent-team@0.3.0-rc.4，commit 22a53e17f6
		*
		* 修改点（一处）：
		*   - 官方 `useState(false)` → `useAutoGroupRowDisclosure({ category: 'command',
		*     done: !running })`。行坐标由外层 `AutoCommandNodeView` 的
		*     `RowCoordinatesContext.Provider` 提供。
		*
		* 保留不动：标题/摘要/错误样式/`TextShimmer`/`data-team-command`/`data-state`/
		* `aria-busy`、`expandable = body !== undefined && body !== '' && (failed ||
		* body.includes('\n'))`、`open = expanded && expandable`、`onToggle`、正文 pre。
		* `t` 仍由 entry 保留的 ui-agent-team locale 注入（本文件不 import 其 locale，
		* 也不值 import `@deepseek-ai/dsh-util-values`）。
		*/
		const TEAM_ICON = /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconAgentsOutlineRegular, { size: 14 });
		/**
		* 官方 `assertNever` 的本地最小替代（避免值 import 非平台包）。
		* @param value - 不可能到达的联合分支值。
		* @returns 永不返回。
		*/
		function assertNever(value) {
			throw new Error(`Unexpected Team command outcome: ${String(value)}`);
		}
		/**
		* 生成团队命令摘要（官方同逻辑）。
		* @param node - 命令数据。
		* @param t - ui-agent-team 注入的翻译函数。
		* @returns 折叠态摘要。
		*/
		function commandSummary(node, t) {
			const outcome = node.outcome;
			if (outcome === null) return t("command.running");
			switch (outcome.kind) {
				case "success": return outcome.text || t("command.done");
				case "error": {
					const reason = outcome.text?.trim().split(/\r?\n/u)[0];
					return reason ? t("command.failedReason", { reason }) : t("command.failed");
				}
				/* v8 ignore next -- CommandNode restricts outcomes to success or error. */
				default: return assertNever(outcome.kind);
			}
		}
		/**
		* 渲染记录的团队命令：共享智能体图标与受控 disclosure。
		* @param props - 命令记录与本地化 Team 文案。
		* @returns 结果行；已记录的失败与多行输出保持可展开。
		*/
		function AutoTeamCommandRow({ node, t }) {
			const running = node.outcome === null;
			const { open: expanded, toggle: toggleExpanded } = useAutoGroupRowDisclosure({
				category: "command",
				done: !running
			});
			const failed = node.outcome?.kind === "error";
			const summary = commandSummary(node, t);
			const body = node.outcome?.text;
			const expandable = body !== void 0 && body !== "" && (failed || body.includes("\n"));
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: AutoTeamCommandRow_module_css_default.root,
				"data-team-command": true,
				"data-state": running ? "running" : failed ? "error" : "ok",
				"aria-busy": running || void 0,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.DisclosureRow, {
					icon: TEAM_ICON,
					title: t("command.title"),
					titleClassName: AutoTeamCommandRow_module_css_default.title,
					running,
					open: expanded && expandable,
					expandable,
					expandOnRowClick: true,
					keepContentWhenOpen: true,
					onToggle: toggleExpanded,
					collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: AutoTeamCommandRow_module_css_default.separator,
						"data-shimmer-decoration": true,
						"aria-hidden": true
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: AutoTeamCommandRow_module_css_default.summary,
						"data-error": failed || void 0,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.TextShimmer, { children: summary })
					})] }),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
						className: AutoTeamCommandRow_module_css_default.body,
						"data-error": failed || void 0,
						children: body
					})
				})
			});
		}
		//#endregion
		//#region src/client/settings-card-state.ts
		/**
		* 推导十七行的渲染状态。
		*
		* 七条规则：
		*
		*  1. **操作组开关永不被锁**。它是这组设置里唯一能独立决策的一层；
		*  2. **操作组关闭 → 思考/工具/命令结果/上下文与提示开关被锁**。它们确实不会生效；
		*  3. **开关关闭 → 该层的时机行被锁**，且锁定原因记为 `own`；操作组关闭时
		*     记为 `workGroup`（优先），这样描述里点名的是最近的那一层的控制者；
		*  4. **组级三维逐级门控**：总开关关闭 → 三行全锁（`workGroup`）；时机为
		*     `never` → 条件与策略锁（`never`）；条件为 `no-manual-rows` → 仅策略锁
		*     （`no-manual-rows`）。原因按上层优先上报，见 §7.2；
		*  5. **组级三维不读取思考/工具开关**：即使某类行的自动展开关闭，用户仍可能
		*     手动打开它，条件与策略依然有意义；
		*  6. **高度值只由应用范围锁**：`off`，或 `auto-expand` 且总开关关闭时，
		*     百分比与「不限制高度」都无意义；`all` 永远不受总开关限制。**范围下拉
		*     本身永不锁**——用户要先能改范围，才谈得上让高度值重新生效；
		*  7. **锁住时保留原值，不强制改写**。开关行的 `checked` 原样透出；下拉行
		*     根本不带值（渲染层直接读设置），所以锁定无从抹掉用户的选择。
		*
		* @param values - 当前设置（开关 + 组级收起前两维 + 高度应用范围）。
		* @returns 十七行各自的渲染状态。
		*/
		function deriveSettingsCardState(values) {
			const innerLocked = !values.groupAutoExpand;
			/**
			* 时机行的锁定原因：先看操作组（更上层），再看本层开关。
			* @param enabled - 该层自己的自动展开开关。
			* @returns 锁定原因。
			*/
			const timingGate = (enabled) => {
				if (!values.groupAutoExpand) return "workGroup";
				if (!enabled) return "own";
				return "none";
			};
			const reasoningGate = timingGate(values.reasoningAutoExpand);
			const toolGate = timingGate(values.toolAutoExpand);
			const commandGate = timingGate(values.commandAutoExpand);
			const contextGate = timingGate(values.contextAutoExpand);
			/**
			* 组级三维的第一道门：总开关。三行都渲染在操作组分组里，总开关关闭时
			* 整组设置都不生效。
			*/
			const groupGate = values.groupAutoExpand ? "none" : "workGroup";
			/**
			* 第二道门：时机为 `never` 时没有收起事件，条件无可判断。
			* 上层原因（`workGroup`）优先，与时机行的既有规则一致。
			*/
			const conditionGate = groupGate !== "none" ? "workGroup" : values.groupCollapseTiming === "never" ? "never" : "none";
			/**
			* 第三道门：条件为 `no-manual-rows` 时，真正收起必然没有手动行，
			* 策略项无意义。直接继承上一道门，天然保证「上层原因优先」。
			*/
			const policyGate = conditionGate !== "none" ? conditionGate : values.groupCollapseCondition === "no-manual-rows" ? "no-manual-rows" : "none";
			/**
			* 高度值的锁定公式（设计文档 §5.2）：
			* `off` 恒锁；`auto-expand` 只在总开关关闭时锁；`all` 恒不锁。
			*
			* 这是**唯一**的判据——不要在这里重新引入旧的应用范围布尔，
			* 它只属于迁移层（`settings.ts` 的原始读取）。
			*/
			const heightValuesLocked = values.groupHeightMode === "off" || values.groupHeightMode === "auto-expand" && !values.groupAutoExpand;
			/**
			* 高度值被锁的具体场景；文案据此区分「范围被关掉」与「总开关关掉」。
			* `all` 与 `auto-expand + 总开关开启` 都不会锁，因此不可能落到后两支。
			*/
			const heightValueLockReason = values.groupHeightMode === "off" ? "mode-off" : heightValuesLocked ? "mode-auto-expand" : "none";
			return {
				workGroup: {
					checked: values.groupAutoExpand,
					locked: false,
					gatedText: false
				},
				groupTiming: {
					locked: groupGate !== "none",
					gate: groupGate
				},
				groupCondition: {
					locked: conditionGate !== "none",
					gate: conditionGate
				},
				manualRowPolicy: {
					locked: policyGate !== "none",
					gate: policyGate
				},
				reasoning: {
					checked: values.reasoningAutoExpand,
					locked: innerLocked,
					gatedText: innerLocked
				},
				reasoningTiming: {
					locked: reasoningGate !== "none",
					gate: reasoningGate
				},
				tool: {
					checked: values.toolAutoExpand,
					locked: innerLocked,
					gatedText: innerLocked
				},
				toolTiming: {
					locked: toolGate !== "none",
					gate: toolGate
				},
				command: {
					checked: values.commandAutoExpand,
					locked: innerLocked,
					gatedText: innerLocked
				},
				commandTiming: {
					locked: commandGate !== "none",
					gate: commandGate
				},
				context: {
					checked: values.contextAutoExpand,
					locked: innerLocked,
					gatedText: innerLocked
				},
				contextTiming: {
					locked: contextGate !== "none",
					gate: contextGate
				},
				turnNotice: {
					checked: values.turnNoticeAutoExpand,
					locked: false,
					gatedText: false
				},
				inspectScope: {
					locked: false,
					gate: "none"
				},
				inspectScopeIdle: !values.groupAutoExpand ? "workGroup" : !values.toolAutoExpand ? "own" : "none",
				heightUnlimited: {
					checked: values.groupHeightUnlimited,
					locked: heightValuesLocked
				},
				heightPercent: values.groupHeightUnlimited ? {
					locked: true,
					gate: "unlimited"
				} : heightValuesLocked ? {
					locked: true,
					gate: "mode"
				} : {
					locked: false,
					gate: "none"
				},
				heightValuesLocked,
				heightValueLockReason
			};
		}
		//#endregion
		//#region \0dsh-css:src/client/settings-card.module.css.mjs
		var settings_card_module_css_default = {
			"chevron": "nMcTHa_chevron",
			"desc": "nMcTHa_desc",
			"fieldGated": "nMcTHa_fieldGated",
			"fieldSlot": "nMcTHa_fieldSlot",
			"gated": "nMcTHa_gated",
			"heading": "nMcTHa_heading",
			"hintRow": "nMcTHa_hintRow",
			"hintText": "nMcTHa_hintText",
			"row": "nMcTHa_row",
			"rowText": "nMcTHa_rowText",
			"rule": "nMcTHa_rule",
			"saveError": "nMcTHa_saveError",
			"section": "nMcTHa_section",
			"selector": "nMcTHa_selector",
			"stack": "nMcTHa_stack",
			"title": "nMcTHa_title",
			"warnBadge": "nMcTHa_warnBadge"
		};
		//#endregion
		//#region src/client/settings-card.tsx
		/**
		* 本插件的设置卡片，渲染在「侧栏 → 插件 → dsh-auto-expand」页面。
		*
		* 槽位 `plugins.bundle.config` 是按 bundle 名分派的 keyed slot，页面把它渲染
		* 在「描述」与「包含的组件」之间。**key 必须是本包的 bundle 名**：
		* `config-ledger.ts` 把这个槽位的 key 投影成 `configured` 标志，
		* key 不匹配则整段不渲染且无任何报错。
		*
		* 样式严格遵循 DPG 的设置页规范（`spec/SETTINGS-SPEC.md`）：
		*  - `.stack` 包装器是必需的：官方 `detailSection` 容器给子元素 12px gap，
		*    若本卡片返回 Fragment，所有块会被塞进那个间隔；
		*  - **十七行、七个分组标题**（页面顶部已有插件名与描述）；
		*  - 字体两级：`.title` 13/500、`.desc` 12/400；
		*  - 行内边距 16px 0，标题↔描述 6px；
		*  - 开关用官方 `Switch`，下拉用官方 `Menu` + 自定义 anchor。
		*
		* ## 十七行按七组排列
		*
		* ```
		*  1 Switch  自动展开操作组
		*  2 下拉    操作组收起时机
		*  3 下拉    操作组收起条件
		*  4 下拉    实际收起时，手动展开行
		*  5 Switch  自动展开思考过程
		*  6 下拉    思考收起时机
		*  7 Switch  自动展开工具结果
		*  8 下拉    工具收起时机
		*  9 下拉    隐藏查看按钮
		* 10 Switch  自动展开命令结果
		* 11 下拉    命令结果收起时机（不含「本条完成时」）
		* 12 Switch  自动展开上下文与提示
		* 13 下拉    上下文与提示收起时机（不含「本条完成时」）
		* 14 Switch  自动展开当前轮提示
		* 15 下拉    自定义高度应用范围
		* 16 数字    展开高度（%）
		* 17 Switch  不限制高度
		* ```
		*
		* 同一对象的开关与时机**相邻**，读起来就是「这一层开不开、什么时候收」。
		* 操作组这一组再按「开关 → 何时收 → 什么条件下收 → 收起时怎么处理手动行」
		* 排序，与门控的层级一致，读起来是一条决策链。
		* 高度组按「先决定应用范围 → 给值 → 是否无上限」排序：范围始终可用，
		* 放在最前，用户可以先选范围，再配置下面两项高度值。
		*
		* ## 门控逐级下推
		*
		* 1. 思考/工具都渲染在 group body **内部**，操作组折叠时不可见 →
		*    操作组开关关闭时，思考/工具/命令/上下文的开关与时机行全部变灰；
		*    思考组因此整组失效，标题一并灰化。**工具组标题不灰化**：第 9 行
		*    「隐藏查看按钮」是独立设置、永不锁死（用户明确要求），所以工具组仍有可用设置；
		* 2. 没有自动展开就没有「什么时候收起」→ 某层开关关闭时，它自己的时机行
		*    也变灰，并在描述里点名控制者；
		* 3. 组级三维逐级门控（设计文档 §7.2）：总开关关闭 → 第 2~4 行全锁；
		*    时机为「不自动收起」→ 条件与手动行处理锁；条件为「仅在没有手动展开
		*    行时」→ 手动行处理锁。锁定只禁止输入，行内始终显示设置里的原值；
		* 4. 高度值只由应用范围锁：`off`，或 `auto-expand` 且总开关关闭时，百分比
		*    与「不限制高度」都变灰；`all` 永远不受总开关限制。**范围下拉始终可用**，
		*    高度分组标题也不因总开关灰化——这一组永远还有有效设置。
		*
		* 不把依赖关系显示出来，UI 就在撒谎——用户会反复拨弄一个毫无反应的控件。
		*/
		/** 每个时机的文案键。 */
		const TIMING_LABEL_KEYS = {
			self: "timingSelf",
			"next-call": "timingNextCall",
			"next-node": "timingNextNode",
			group: "timingGroup"
		};
		/** 每个隐藏范围的文案键。 */
		const SCOPE_LABEL_KEYS = {
			off: "inspectScopeOff",
			current: "inspectScopeCurrent",
			all: "inspectScopeAll"
		};
		/** 组级收起时机的文案键（顺序由 `GROUP_COLLAPSE_TIMINGS` 决定）。 */
		const GROUP_TIMING_LABEL_KEYS = {
			group: "groupTimingGroup",
			turn: "groupTimingTurn",
			never: "groupTimingNever"
		};
		/** 组级收起条件的文案键（顺序由 `GROUP_COLLAPSE_CONDITIONS` 决定）。 */
		const GROUP_CONDITION_LABEL_KEYS = {
			always: "groupConditionAlways",
			"no-manual-rows": "groupConditionNoManualRows"
		};
		/** 实际收起时手动行处理的文案键（顺序由 `GROUP_MANUAL_ROW_POLICIES` 决定）。 */
		const MANUAL_ROW_POLICY_LABEL_KEYS = {
			collapse: "manualRowPolicyCollapse",
			preserve: "manualRowPolicyPreserve"
		};
		/** 高度应用范围的文案键（顺序由 `GROUP_HEIGHT_MODES` 决定）。 */
		const HEIGHT_MODE_LABEL_KEYS = {
			off: "heightModeOff",
			"auto-expand": "heightModeAutoExpand",
			all: "heightModeAll"
		};
		/**
		* 低于这个百分比时显示橙色警告。
		*
		* `10%` 对应 `min(40px, 5vh)`，已经容不下一条完整操作行（含渐隐区）。
		* 与设计文档 §6.1.2 一致。
		*/
		const WARN_BELOW_PERCENT = 10;
		/**
		* 判断一段草稿是否是「非法数字」。
		*
		* 合法性**只有一份判据**（`shared/group-height-validation.ts`）：非负、有限、
		* 且派生乘法（`* 4`）仍有限。这里不复制 `!Number.isFinite(num) || num < 0`，
		* 因为那份副本会漏掉「1e308 是有限数但乘以 4 溢出」——那正是生成
		* `min(Infinitypx, …)` 无效声明的输入。
		*
		* 单独提出来是因为它还要回答另一个问题：「失焦后能不能用快照里的旧值重同步
		* 草稿？」答案是不能——非法草稿是用户尚未修正的输入，静默换回旧值会让用户
		* 以为输入被吞掉，红字也会一起消失。修正成合法值后，重同步自然恢复。
		* @param draft - 输入框里的原始文本。
		* @returns 草稿非法时为真。
		*/
		function isInvalidDraft(draft) {
			const trimmed = draft.trim();
			if (trimmed === "") return false;
			return !isValidGroupHeightPercent(Number(trimmed));
		}
		/**
		* 一行开关：名称 + 描述 + 右侧 Switch。
		* @param props - 标题、描述、当前值、写入回调，以及可选的"被上层开关锁住"信息。
		* @returns 一行设置。
		*/
		function SwitchRow({ title, description, checked, onChange, locked }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: settings_card_module_css_default.row,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: settings_card_module_css_default.rowText,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: locked === void 0 ? settings_card_module_css_default.title : `${settings_card_module_css_default.title} ${settings_card_module_css_default.gated}`,
						children: title
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: locked === void 0 ? settings_card_module_css_default.desc : `${settings_card_module_css_default.desc} ${settings_card_module_css_default.gated}`,
						children: description
					})]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.Switch, {
					checked,
					onChange,
					label: title,
					disabled: locked !== void 0,
					...locked === void 0 ? {} : { title: locked.hint }
				})]
			});
		}
		/**
		* 一行下拉：名称 + 描述 + 右侧 selector 按钮。
		*
		* 结构与 DPG 的设置卡片（`dsh-project-groups/src/client/settings-card.tsx:366-397`）
		* 及官方 `PreferenceRow` 一致：左侧文字，右侧一个 pill 按钮 + `Menu` 弹出选项。
		*
		* **`portal` 必须开**：卡片在插件页的滚动 detail 列里，就地展开的列表会被
		* `overflow` 裁剪（DPG 的同款注释）。
		* @param props - 标题、描述、当前值、选项、写入回调，以及可选的锁定信息。
		* @returns 一行设置。
		*/
		function SelectRow({ title, description, value, options, onChange, locked }) {
			const [open, setOpen] = (0, react.useState)(false);
			const selectedLabel = options.find((option) => option.id === value)?.label ?? "";
			/**
			* 行标题与当前值的稳定 id。
			*
			* 两个时机行的**当前值相同**（都可能是「下一批操作出现时」），只靠按钮
			* 文本做 accessible name 时屏幕阅读器无法区分。`aria-labelledby` 把
			* 「行标题 + 当前值」一起算进名称，两行就各不相同。
			*/
			const titleId = (0, react.useId)();
			const valueId = (0, react.useId)();
			(0, react.useEffect)(() => {
				if (locked !== void 0) setOpen(false);
			}, [locked]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: settings_card_module_css_default.row,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: settings_card_module_css_default.rowText,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						id: titleId,
						className: locked === void 0 ? settings_card_module_css_default.title : `${settings_card_module_css_default.title} ${settings_card_module_css_default.gated}`,
						children: title
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: locked === void 0 ? settings_card_module_css_default.desc : `${settings_card_module_css_default.desc} ${settings_card_module_css_default.gated}`,
						children: description
					})]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.Menu, {
					open,
					onClose: () => {
						setOpen(false);
					},
					items: options.map((option) => ({
						id: option.id,
						label: option.label
					})),
					selectedId: value,
					onSelect: (id) => {
						setOpen(false);
						onChange(id);
					},
					align: "end",
					portal: true,
					anchor: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: settings_card_module_css_default.selector,
						"aria-haspopup": "menu",
						"aria-expanded": open,
						"aria-labelledby": `${titleId} ${valueId}`,
						disabled: locked !== void 0,
						...locked === void 0 ? {} : { title: locked.hint },
						onClick: () => {
							setOpen((next) => !next);
						},
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							id: valueId,
							children: selectedLabel
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconChevronDownOutlineRegular, { className: settings_card_module_css_default.chevron })]
					})
				})]
			});
		}
		/**
		* 一行数字输入：标题、满宽输入框、描述行（描述 + 右侧提示）。
		*
		* ## 输入不过滤，完全照搬官方
		*
		* 官方 `SettingsValueField` 的契约写得很明确：
		*
		* > `numeric` only hints the keypad: which drafts a field accepts is decided by
		* > its spec, so **the control never silently rewrites what the user typed**.
		*
		* 因此这里**一个字符都不删**：`abc` 留在框里、`2.5` 保持 `2.5`、全角 `１５０`
		* 也原样保留（它数学上不是数字，会被判为非法——这是照搬官方的代价）。
		* 早先的实现会过滤成 `150` 并丢掉 `abc`，其中 `2.5` → `25` 是**静默篡改**。
		*
		* ## 两类提示，位置都在描述行
		*
		* | 状态 | 显示 | 颜色 |
		* |---|---|---|
		* | 非法（非数字 / 负数） | 官方 `invalid` 通道：替换描述行文字 + 红框 | 红 |
		* | 值过小（< 10） | 描述 + 右侧 ⓘ 警告 | **橙** |
		*
		* 两者互斥：有错误时「过小」没有意义。
		*
		* ## 为什么自己渲染描述行
		*
		* 官方的 `hint` 是**纯字符串**，由组件内部渲染成一个独立的 `<p>`，没有任何插槽
		* 能在它旁边加元素。要做「描述 + 右侧警告」，只能 `hint={undefined}` 并自己渲染
		* 一行 —— 代价见 CSS 里 `.hintRow` 上方的负边距说明。
		*
		* ## 为什么是受控草稿
		*
		* 开关点击即写，但数字输入有中间态：输入 `200` 是 `2` → `20` → `200`。
		* 逐字写入会让中间那个 `2%` 把操作组压到 `min(8px, 1vh)`，用户看到组闪缩三次。
		* 因此键入只改本地 `draft`，失焦才提交。
		* @param props - 标题、描述、当前值、提交回调、锁定信息与文案。
		* @returns 一行设置。
		*/
		function NumberRow({ title, description, value, onCommit, locked, warning, notNumberLabel, negativeLabel, tooLargeLabel, fieldId, overriddenLabel, resetLabel }) {
			const [draft, setDraft] = (0, react.useState)(String(value));
			const [focused, setFocused] = (0, react.useState)(false);
			(0, react.useEffect)(() => {
				if (focused) return;
				setDraft((current) => isInvalidDraft(current) ? current : String(value));
			}, [value, focused]);
			/**
			* 解析草稿。
			*
			* 「合法」只有共享判据一份（见 `isInvalidDraft`）；这里额外把它拆成三类
			* 以便给出**具体**原因：
			*
			* | 输入 | 原因 | 文案 |
			* |---|---|---|
			* | 空 | 恢复默认 100 | — |
			* | `abc` / `NaN` / `Infinity` | 不是有限数 | `heightPercentNotNumber` |
			* | `-5` | 负数 | `heightPercentNegative` |
			* | `1e308` | 有限但派生乘法溢出 | `heightPercentTooLarge` |
			*
			* 最后一行是这次补的：`1e308` 是有限数，旧判据放行后会生成
			* `min(Infinitypx, …)` —— 浏览器静默忽略整条声明，用户看到「输入没反应」。
			*/
			const trimmed = draft.trim();
			const num = trimmed === "" ? null : Number(trimmed);
			const isNegative = Number.isFinite(num) && num < 0;
			const isTooLarge = Number.isFinite(num) && num > MAX_GROUP_HEIGHT_PERCENT;
			const invalid = trimmed !== "" && !isValidGroupHeightPercent(num);
			/** 非法时给出的具体原因（负数 / 过大 / 不是数字要分开说）。 */
			const invalidLabel = isNegative ? negativeLabel : isTooLarge ? tooLargeLabel : notNumberLabel;
			/** 合法的数值；非法的草稿不参与「过小」判定。 */
			const validNum = invalid ? null : num;
			const tooSmall = locked === void 0 && validNum !== null && validNum < WARN_BELOW_PERCENT;
			/** 偏离默认值（100%）时显示「已覆盖 / 恢复默认」。 */
			const overridden = value !== 100;
			/**
			* 提交草稿。
			*
			* **空草稿写默认值 100**（不是 0 或旧值）：100 就是官方默认，
			* 「清空」因此等价于「恢复默认」，这是数字字段里最符合直觉的语义。
			*
			* **非法草稿不提交**：官方 invalid 时会禁用保存按钮，那是它的闸门；
			* 我们立即生效，闸门只能放在这里。草稿保留在框里（不删用户输入），
			* 让用户看到自己打的内容和红字提示。
			*
			* ## 为什么由外层 `<div onBlurCapture>` 触发
			*
			* 官方 `SettingsValueField` 只暴露 `onEdit` / `onReset`，没有 `onBlur` 钩子。
			* 但 React 的 `blur` 事件**不冒泡**——所以外层要用 capture 阶段才能收到。
			*
			* ## 提交后把草稿对齐到权威值
			*
			* 提交时立刻把草稿写成 `next`：`"007"` 这类草稿会回到数值形态，而
			* `next === value` 的相等短路也不会留下一个永远不会回正的文本。
			*
			* 真正的权威对账**不在这里**：`writeOptimistic` 只做立即投影，Host 拒绝
			* 由官方 `recover` 对账；未被接受的写入（含传输异常）由
			* `setAutoExpandSetting` 从 form 的**当前权威快照**对账一次，并用写入序号
			* 保证只有最新一次写入的失败才有资格对账。外部值真正变化时，上面的
			* `useEffect` 负责让草稿跟随（非法草稿除外）。
			*/
			const commit = () => {
				if (invalid) return;
				const next = trimmed === "" ? 100 : num;
				setDraft(String(next));
				if (next === value) return;
				onCommit(next);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: locked === void 0 ? settings_card_module_css_default.fieldSlot : `${settings_card_module_css_default.fieldSlot} ${settings_card_module_css_default.fieldGated}`,
				onFocusCapture: () => {
					setFocused(true);
				},
				onBlurCapture: () => {
					setFocused(false);
					commit();
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.SettingsValueField, {
					id: fieldId,
					label: title,
					text: draft,
					invalid,
					overridden,
					overriddenLabel,
					onReset: () => {
						setDraft(String(100));
						onCommit(100);
					},
					resetLabel,
					invalidLabel,
					numeric: true,
					disabled: locked !== void 0,
					...locked === void 0 ? {} : { title: locked.hint },
					onEdit: (text) => {
						setDraft(text);
					}
				}), !invalid && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: settings_card_module_css_default.hintRow,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: settings_card_module_css_default.hintText,
						children: locked === void 0 ? description : locked.hint
					}), tooSmall && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: settings_card_module_css_default.warnBadge,
						role: "img",
						"aria-label": warning,
						title: warning,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconInfoOutlineRegular, { size: 14 }), warning]
					})]
				})]
			});
		}
		/**
		* 一个一级分组：`<h3>` 标题 + 组内各行。
		*
		* ## 为什么定义在模块级而不是 `SettingsCard` 内部
		*
		* 早先它写在 `SettingsCard` 函数体里。那样**每次渲染都会创建新的组件类型**，
		* React 认为整棵子树是全新的，于是**卸载重建**每个分组——表现为：
		*
		* - 开关的切换动画消失（不是更新，是重建）；
		* - 点击开关后页面跳到顶部（DOM 节点被移除又插入，滚动位置丢失）。
		*
		* 组件定义在渲染过程中产生，是 React 里最典型的性能与状态 bug 来源。
		* 挪到模块级后，组件类型稳定，React 走正常的更新路径。
		* @param props - 分组标题、`aria-labelledby` 的锚点 id、是否在顶部画分隔线、组内各行。
		* @returns 一个分节（可能带前置分隔线）。
		*/
		function Section({ id, title, divider, gated = false, children }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [divider && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: settings_card_module_css_default.rule,
				role: "presentation"
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: settings_card_module_css_default.section,
				"aria-labelledby": id,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
					className: gated ? `${settings_card_module_css_default.heading} ${settings_card_module_css_default.gated}` : settings_card_module_css_default.heading,
					id,
					children: title
				}), children]
			})] });
		}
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
		function SettingsCard({ t }) {
			const settings = useAutoExpandSettings();
			const state = deriveSettingsCardState(settings);
			/**
			* 最近一次写入是否未被接受（Host 拒绝或传输异常）。
			*
			* 本卡片是**立即生效**的：没有「保存」按钮可以重试，所以失败必须当场
			* 用 `role="alert"` 说出来，不能静默停在乐观值上。下一次写入开始时清除。
			*/
			const [saveFailed, setSaveFailed] = (0, react.useState)(false);
			/**
			* 本地写入序号：只有**最新一次**写入的失败才有资格报告错误。
			*
			* 与 `settings.ts` 的 `writeSeq` 同构。快速连点时 A、B 两次写入会先后
			* 结算；若 A 的失败晚于 B 的成功落地，无条件 `setSaveFailed(true)` 会让
			* 一个已经不成立的错误留在页面上。
			*/
			const writeSeq = (0, react.useRef)(0);
			/**
			* 所有写入口的唯一通道。
			*
			* **必须 await**：`setAutoExpandSetting` 返回「Host 是否接受」，只有等它
			* 结算完才知道要不要报错。`writeOptimistic` 自身吞掉传输异常并返回
			* `false`，这里再兜一层 `try/catch`，保证任何拒绝/异常都变成可见提示，
			* 而不是未处理的 promise rejection。
			* @param field - 设置字段名。
			* @param value - 新值。
			* @returns 写入结算完成后 resolve（永不 reject）。
			*/
			async function applySetting(field, value) {
				const seq = ++writeSeq.current;
				setSaveFailed(false);
				let accepted = false;
				try {
					accepted = await setAutoExpandSetting(field, value);
				} catch {
					accepted = false;
				}
				if (!accepted && seq === writeSeq.current) setSaveFailed(true);
			}
			/** 分组标题的 `id` 前缀，用于 `aria-labelledby` 与 `<h3>` 的配对。 */
			const sectionId = (0, react.useId)();
			const gatedByWorkGroup = t("gatedByWorkGroup");
			/**
			* 不区分本层开关的锁定说明：操作组总开关、组级时机、组级条件三类原因。
			* @param gate - 锁定原因。
			* @returns 描述文本；未锁时为空串（调用方会回退到常规描述）。
			*/
			const lockText = (gate) => {
				if (gate === "workGroup") return gatedByWorkGroup;
				if (gate === "never") return t("gatedByNeverTiming");
				if (gate === "no-manual-rows") return t("gatedByNoManualRows");
				return "";
			};
			/**
			* 时机行被锁时的描述：点名最近的那一层控制者。
			* @param gate - 锁定原因。
			* @param ownKey - 本层开关的说明文案键（只有 `own` 用得上）。
			* @returns 描述文本。
			*/
			const timingText = (gate, ownKey) => gate === "own" ? t(ownKey) : lockText(gate);
			/** 时机选项；顺序即 `COLLAPSE_TIMINGS`。两个下拉共用。 */
			const timingOptions = COLLAPSE_TIMINGS.map((id) => ({
				id,
				label: t(TIMING_LABEL_KEYS[id])
			}));
			const rowTimingOptions = COLLAPSE_TIMINGS.filter((id) => id !== "self").map((id) => ({
				id,
				label: t(TIMING_LABEL_KEYS[id])
			}));
			/** 隐藏范围选项；顺序即 `INSPECT_BUTTON_HIDE_SCOPES`（从松到紧）。 */
			const scopeOptions = INSPECT_BUTTON_HIDE_SCOPES.map((id) => ({
				id,
				label: t(SCOPE_LABEL_KEYS[id])
			}));
			/** 组级收起时机选项；顺序即 `GROUP_COLLAPSE_TIMINGS`。 */
			const groupTimingOptions = GROUP_COLLAPSE_TIMINGS.map((id) => ({
				id,
				label: t(GROUP_TIMING_LABEL_KEYS[id])
			}));
			/** 组级收起条件选项；顺序即 `GROUP_COLLAPSE_CONDITIONS`。 */
			const groupConditionOptions = GROUP_COLLAPSE_CONDITIONS.map((id) => ({
				id,
				label: t(GROUP_CONDITION_LABEL_KEYS[id])
			}));
			/** 手动行处理选项；顺序即 `GROUP_MANUAL_ROW_POLICIES`。 */
			const manualRowPolicyOptions = GROUP_MANUAL_ROW_POLICIES.map((id) => ({
				id,
				label: t(MANUAL_ROW_POLICY_LABEL_KEYS[id])
			}));
			/** 高度应用范围选项；顺序即 `GROUP_HEIGHT_MODES`（off → auto-expand → all）。 */
			const heightModeOptions = GROUP_HEIGHT_MODES.map((id) => ({
				id,
				label: t(HEIGHT_MODE_LABEL_KEYS[id])
			}));
			/**
			* 高度值被应用范围锁住时的说明。
			*
			* 两种场景必须分开说：用户自己把范围关掉了，和范围依赖的总开关关了。
			* 同一句「高度值不生效」会让第二种场景的用户找不到原因。
			*/
			const heightValueLockText = state.heightValueLockReason === "mode-off" ? t("gatedByHeightModeOff") : state.heightValueLockReason === "mode-auto-expand" ? t("gatedByHeightModeAutoExpand") : "";
			/**
			* 百分比框被锁时的说明：先报「不限制高度」（更直接），再报应用范围。
			* 与 `state.heightPercent.gate` 的优先级严格一致。
			*/
			const heightPercentLockText = state.heightPercent.gate === "unlimited" ? t("gatedByHeightUnlimited") : heightValueLockText;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: settings_card_module_css_default.stack,
				children: [
					saveFailed && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: settings_card_module_css_default.saveError,
						role: "alert",
						children: t("saveFailed")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Section, {
						id: `${sectionId}-workgroup`,
						title: t("groupWorkGroup"),
						divider: false,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
								title: t("workGroupTitle"),
								description: t("workGroupDesc"),
								checked: state.workGroup.checked,
								onChange: (next) => {
									applySetting(GROUP_AUTO_EXPAND_FIELD, next);
								},
								...state.workGroup.locked ? { locked: { hint: gatedByWorkGroup } } : {}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
								title: t("groupTimingTitle"),
								description: state.groupTiming.gate === "none" ? t("groupTimingDesc") : lockText(state.groupTiming.gate),
								value: settings.groupCollapseTiming,
								options: groupTimingOptions,
								onChange: (next) => {
									applySetting(GROUP_COLLAPSE_TIMING_FIELD, next);
								},
								...state.groupTiming.locked ? { locked: { hint: lockText(state.groupTiming.gate) } } : {}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
								title: t("groupConditionTitle"),
								description: state.groupCondition.gate === "none" ? t("groupConditionDesc") : lockText(state.groupCondition.gate),
								value: settings.groupCollapseCondition,
								options: groupConditionOptions,
								onChange: (next) => {
									applySetting(GROUP_COLLAPSE_CONDITION_FIELD, next);
								},
								...state.groupCondition.locked ? { locked: { hint: lockText(state.groupCondition.gate) } } : {}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
								title: t("manualRowPolicyTitle"),
								description: state.manualRowPolicy.gate === "none" ? t("manualRowPolicyDesc") : lockText(state.manualRowPolicy.gate),
								value: settings.groupManualRowPolicy,
								options: manualRowPolicyOptions,
								onChange: (next) => {
									applySetting(GROUP_MANUAL_ROW_POLICY_FIELD, next);
								},
								...state.manualRowPolicy.locked ? { locked: { hint: lockText(state.manualRowPolicy.gate) } } : {}
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Section, {
						id: `${sectionId}-reasoning`,
						title: t("groupReasoning"),
						divider: true,
						gated: state.reasoning.locked,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
							title: t("reasoningTitle"),
							description: state.reasoning.gatedText ? gatedByWorkGroup : t("reasoningDesc"),
							checked: state.reasoning.checked,
							onChange: (next) => {
								applySetting(REASONING_AUTO_EXPAND_FIELD, next);
							},
							...state.reasoning.locked ? { locked: { hint: gatedByWorkGroup } } : {}
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
							title: t("reasoningTimingTitle"),
							description: state.reasoningTiming.gate === "none" ? t("reasoningTimingDesc") : timingText(state.reasoningTiming.gate, "gatedByReasoning"),
							value: settings.reasoningCollapseTiming,
							options: timingOptions,
							onChange: (next) => {
								applySetting(REASONING_COLLAPSE_TIMING_FIELD, next);
							},
							...state.reasoningTiming.locked ? { locked: { hint: timingText(state.reasoningTiming.gate, "gatedByReasoning") } } : {}
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Section, {
						id: `${sectionId}-tool`,
						title: t("groupTool"),
						divider: true,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
								title: t("toolTitle"),
								description: state.tool.gatedText ? gatedByWorkGroup : t("toolDesc"),
								checked: state.tool.checked,
								onChange: (next) => {
									applySetting(TOOL_AUTO_EXPAND_FIELD, next);
								},
								...state.tool.locked ? { locked: { hint: gatedByWorkGroup } } : {}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
								title: t("toolTimingTitle"),
								description: state.toolTiming.gate === "none" ? t("toolTimingDesc") : timingText(state.toolTiming.gate, "gatedByTool"),
								value: settings.toolCollapseTiming,
								options: timingOptions,
								onChange: (next) => {
									applySetting(TOOL_COLLAPSE_TIMING_FIELD, next);
								},
								...state.toolTiming.locked ? { locked: { hint: timingText(state.toolTiming.gate, "gatedByTool") } } : {}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
								title: t("inspectScopeTitle"),
								description: scopeDescription(settings.inspectButtonHideScope, state.inspectScopeIdle, t),
								value: settings.inspectButtonHideScope,
								options: scopeOptions,
								onChange: (next) => {
									applySetting(INSPECT_BUTTON_HIDE_SCOPE_FIELD, next);
								}
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Section, {
						id: `${sectionId}-command`,
						title: t("groupCommand"),
						divider: true,
						gated: state.command.locked,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
							title: t("commandTitle"),
							description: state.command.gatedText ? gatedByWorkGroup : t("commandDesc"),
							checked: state.command.checked,
							onChange: (next) => {
								applySetting(COMMAND_AUTO_EXPAND_FIELD, next);
							},
							...state.command.locked ? { locked: { hint: gatedByWorkGroup } } : {}
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
							title: t("commandTimingTitle"),
							description: state.commandTiming.gate === "none" ? t("commandTimingDesc") : timingText(state.commandTiming.gate, "gatedByCommand"),
							value: settings.commandCollapseTiming,
							options: rowTimingOptions,
							onChange: (next) => {
								applySetting(COMMAND_COLLAPSE_TIMING_FIELD, next);
							},
							...state.commandTiming.locked ? { locked: { hint: timingText(state.commandTiming.gate, "gatedByCommand") } } : {}
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Section, {
						id: `${sectionId}-context`,
						title: t("groupContext"),
						divider: true,
						gated: state.context.locked,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
							title: t("contextTitle"),
							description: state.context.gatedText ? gatedByWorkGroup : t("contextDesc"),
							checked: state.context.checked,
							onChange: (next) => {
								applySetting(CONTEXT_AUTO_EXPAND_FIELD, next);
							},
							...state.context.locked ? { locked: { hint: gatedByWorkGroup } } : {}
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
							title: t("contextTimingTitle"),
							description: state.contextTiming.gate === "none" ? t("contextTimingDesc") : timingText(state.contextTiming.gate, "gatedByContext"),
							value: settings.contextCollapseTiming,
							options: rowTimingOptions,
							onChange: (next) => {
								applySetting(CONTEXT_COLLAPSE_TIMING_FIELD, next);
							},
							...state.contextTiming.locked ? { locked: { hint: timingText(state.contextTiming.gate, "gatedByContext") } } : {}
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Section, {
						id: `${sectionId}-turn-notice`,
						title: t("groupTurnNotice"),
						divider: true,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
							title: t("turnNoticeTitle"),
							description: t("turnNoticeDesc"),
							checked: state.turnNotice.checked,
							onChange: (next) => {
								applySetting(TURN_NOTICE_AUTO_EXPAND_FIELD, next);
							}
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Section, {
						id: `${sectionId}-height`,
						title: t("groupHeight"),
						divider: true,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SelectRow, {
								title: t("heightModeTitle"),
								description: t("heightModeDesc"),
								value: settings.groupHeightMode,
								options: heightModeOptions,
								onChange: (next) => {
									applySetting(GROUP_HEIGHT_MODE_FIELD, next);
								}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(NumberRow, {
								title: t("heightPercentTitle"),
								fieldId: `${sectionId}-height-percent`,
								description: state.heightPercent.gate === "none" ? t("heightPercentDesc") : heightPercentLockText,
								value: settings.groupHeightPercent,
								warning: t("heightPercentTooSmall"),
								notNumberLabel: t("heightPercentNotNumber"),
								negativeLabel: t("heightPercentNegative"),
								tooLargeLabel: t("heightPercentTooLarge"),
								overriddenLabel: t("heightOverridden"),
								resetLabel: t("heightReset"),
								onCommit: (next) => {
									applySetting(GROUP_HEIGHT_PERCENT_FIELD, next);
								},
								...state.heightPercent.locked ? { locked: { hint: heightPercentLockText } } : {}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
								title: t("heightUnlimitedTitle"),
								description: state.heightUnlimited.locked ? heightValueLockText : t("heightUnlimitedDesc"),
								checked: state.heightUnlimited.checked,
								onChange: (next) => {
									applySetting(GROUP_HEIGHT_UNLIMITED_FIELD, next);
								},
								...state.heightUnlimited.locked ? { locked: { hint: heightValueLockText } } : {}
							})
						]
					})
				]
			});
		}
		/**
		* 选一条说明文案。
		*
		* 只有「运行中隐藏」才需要额外解释：它依赖自动展开，开关一关就没有「运行中」
		* 可言，此时该档等同于「不隐藏」。其余两档与开关无关，用基础说明即可。
		* @param scope - 当前档位。
		* @param idle - 「运行中」档失效的原因。
		* @param t - 本地化函数。
		* @returns 说明文案。
		*/
		function scopeDescription(scope, idle, t) {
			if (scope !== "current") return t("inspectScopeDesc");
			if (idle === "workGroup") return t("inspectScopeDescCurrentWorkGroupOff");
			if (idle === "own") return t("inspectScopeDescCurrentToolOff");
			return t("inspectScopeDescCurrent");
		}
		//#endregion
		//#region src/client/index.ts
		/**
		* 本插件依赖的 cordis 服务。
		*
		* `slots` 是硬依赖（包裹目标 + 设置卡片槽位）。`locale` 与 `configForms`
		* 通过可选注入接入：缺失时插件以默认设置与原始 key 文案工作，而不是整体失效。
		*/
		const inject = ["slots"];
		/**
		* 三个包裹目标各自的组件实现。
		*
		* 所有权与重试逻辑在 `install-wrappers.ts` 中，与 React 实现分离，
		* 因此那份逻辑可以被 `node --test` 直接覆盖。
		*/
		const WRAPPER_COMPONENTS = {
			flow: AutoFlow,
			assistant: AutoAssistantNodeView,
			tool: makeAutoToolCallTree,
			extra: [
				...AUTO_TOOLVIEW_COMPONENTS.map((item) => ({
					id: `toolview-${item.key}`,
					slot: "tool.call.toolview",
					key: item.key,
					make: () => item.component
				})),
				{
					id: "node-context",
					slot: "conversation.chat.node",
					key: "context",
					make: () => AutoContextNodeView
				},
				{
					id: "node-system-prompt",
					slot: "conversation.chat.node",
					key: "system-prompt",
					make: () => AutoSystemPromptNodeView
				},
				{
					id: "node-turn-trigger",
					slot: "conversation.chat.node",
					key: "turn-trigger",
					make: () => AutoTurnTriggerNodeView
				},
				{
					id: "node-model-retry",
					slot: "conversation.chat.node",
					key: "model-retry",
					make: () => AutoRetryNodeView
				},
				{
					id: "node-command",
					slot: "conversation.chat.node",
					key: "command",
					make: () => AutoCommandNodeView
				},
				{
					id: "node-manual-compaction",
					slot: "conversation.chat.node",
					key: "manual-compaction",
					make: makeAutoManualCompactionNodeView
				},
				{
					id: "node-compaction",
					slot: "conversation.chat.node",
					key: "compaction",
					make: makeAutoCompactionNodeView
				},
				{
					id: "commandview-team",
					slot: "conversation.chat.commandview",
					key: "team",
					make: () => AutoTeamCommandRow
				}
			]
		};
		/**
		* 挂载浏览器半边。
		*
		* 两件事：
		*  1. 包裹三个渲染组件——**核心功能**，只依赖 `slots`，永远挂载；
		*  2. 设置页——**可选功能**，拆成两个互相独立的 inject（见
		*     `installOptionalSettings`）：`configForms` 就绪才接管写入权威，
		*     `locale` 就绪才注册字典与卡片。
		*
		* 旧实现把两者绑在同一个 `inject(['locale', 'configForms'], …)` 里，任何
		* 一个服务晚到/缺失都会连带禁掉另一个。缺任意一个都应让插件以默认值
		* （全开）工作，而**不是**整体失效；禁止 `ready=false` 式禁用。
		*
		* 用 `ctx.inject(deps, cb)` 而不是 `ctx.get()` 判空：`get()` 在 `apply`
		* 时刻读，服务晚到就永久错过；`inject` 没有这个竞态，且子作用域随父 fiber
		* 一起销毁，不需要手动清理。
		* @param ctx - 客户端 context，携带 slot 注册表。
		*/
		function apply(ctx) {
			const client = ctx;
			client.effect(() => installWrappers(client, WRAPPER_COMPONENTS), "dsh-auto-expand: 包裹 flow、assistant-step 与工具/行级披露");
			installOptionalSettings(client, (scope) => {
				scope.slots.inject("plugins.bundle.config", () => scope.slots.register({
					name: "plugins.bundle.config",
					key: "dsh-auto-expand",
					locale: SETTINGS_NS
				}, SettingsCard));
			});
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	},
	meta: () => ({ stylesheets: {
		"src/client/assistant/AutoAssistantMarkdown.module.css": { text: () => ".w0qR0G_root{font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));color:var(--dsw-alias-label-primary);flex-direction:column;display:flex}.w0qR0G_body{--dsh-assistant-block-gap:16px;gap:var(--dsh-assistant-block-gap);flex-direction:column;display:flex}[data-chat-group-part=reasoning] .w0qR0G_body{--dsh-assistant-block-gap:4px}.w0qR0G_body>:where(:not(.w0qR0G_reasoning)) .md-table-wide{padding-bottom:0;overflow-x:auto}.w0qR0G_body>:where(:not(.w0qR0G_reasoning)) .md-table-wide>table{width:auto;max-width:none}.w0qR0G_body>:where(:not(.w0qR0G_reasoning)) .md-table-wide>table th:last-child{padding-right:0}.w0qR0G_body>[data-turn-process-inline][hidden],.w0qR0G_body>.w0qR0G_reasoning:empty{margin-bottom:calc(-1 * var(--dsh-assistant-block-gap))}.w0qR0G_stopped{border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary);align-self:flex-start;padding:0 6px;font-size:11px;line-height:18px}.w0qR0G_actions{margin-top:16px;margin-left:-6px}" },
		"src/client/assistant/AutoReasoningRow.module.css": { text: () => "._7kZaiW_root{flex-direction:column;display:flex}._7kZaiW_root:not([data-expanded]){contain:size layout;height:calc(24px + var(--dsh-content-font-delta,0px))}._7kZaiW_row{overflow:hidden}._7kZaiW_root[data-expanded] [data-open] [data-disclosure-header]{z-index:1;background:var(--dsw-alias-bg-base);position:sticky;top:0}._7kZaiW_leading{flex-shrink:0}._7kZaiW_title{font-weight:400}._7kZaiW_separator{background:var(--dsw-alias-label-caption);border-radius:1px;flex:none;width:2px;height:2px;margin:0 8px}._7kZaiW_summary{min-width:0;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));white-space:nowrap;flex:auto;overflow:hidden}._7kZaiW_summaryText{text-overflow:ellipsis;display:block;overflow:hidden}._7kZaiW_summary[data-streaming]{mask-image:linear-gradient(90deg,#000 calc(100% - 48px),#0000)}._7kZaiW_summary[data-streaming] ._7kZaiW_summaryText{text-overflow:clip;overflow:visible}._7kZaiW_root:not([data-preview]) ._7kZaiW_separator,._7kZaiW_root:not([data-preview]) ._7kZaiW_summary{display:none}._7kZaiW_thinkBody{padding:4px 0 4px calc(22px + var(--dsh-content-font-delta,0px));min-width:0}" },
		"src/client/command/AutoCommandNodeView.module.css": { text: () => ".gWrD-W_callRow{border-radius:var(--dsw-radius-sm)}" },
		"src/client/command/AutoCommandStatusRow.module.css": { text: () => ".qlQk1a_root{flex-direction:column;display:flex}.qlQk1a_leading{flex-shrink:0}.qlQk1a_title{font-weight:400}.qlQk1a_separator{background:var(--dsw-alias-label-caption);border-radius:1px;flex:none;width:2px;height:2px;margin:0 8px}.qlQk1a_summary{min-width:0;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));text-overflow:ellipsis;white-space:nowrap;flex:auto;overflow:hidden}.qlQk1a_summary[data-error],.qlQk1a_body[data-error]{color:var(--dsw-alias-state-error-primary)}.qlQk1a_body{border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-markdown-code-block);max-height:260px;color:var(--dsw-alias-label-primary);font:var(--dsw-font-markdown-code-block-small);white-space:pre-wrap;margin:4px 0 4px 4px;padding:12px 16px;overflow:auto}" },
		"src/client/command/AutoTeamCommandRow.module.css": { text: () => ".tHOVsa_root{flex-direction:column;display:flex}.tHOVsa_title{font-weight:400}.tHOVsa_separator{background:var(--dsw-alias-label-caption);border-radius:1px;flex:none;width:2px;height:2px;margin:0 8px}.tHOVsa_summary{min-width:0;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));text-overflow:ellipsis;white-space:nowrap;flex:auto;overflow:hidden}.tHOVsa_summary[data-error],.tHOVsa_body[data-error]{color:var(--dsw-alias-state-error-primary)}.tHOVsa_body{border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-markdown-code-block);max-height:260px;color:var(--dsw-alias-label-primary);font:var(--dsw-font-markdown-code-block-small);white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0 4px 4px;padding:12px 16px;overflow:auto}" },
		"src/client/flow/AutoGroupSeat.module.css": { text: () => ".UnDg2G_root{min-width:0}.UnDg2G_title{max-width:100%;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));text-align:left;cursor:pointer;background:0 0;border:0;align-items:center;gap:6px;padding:0;transition:color .1s;display:flex}@media (hover:hover){.UnDg2G_title:hover{color:var(--dsw-alias-label-secondary)}}.UnDg2G_leading{width:calc(16px + var(--dsh-content-font-delta,0px));height:calc(16px + var(--dsh-content-font-delta,0px));color:inherit;flex:none;justify-content:center;align-items:center;display:inline-flex;position:relative}.UnDg2G_leading svg{width:calc(14px + var(--dsh-content-font-delta,0px));height:calc(14px + var(--dsh-content-font-delta,0px))}.UnDg2G_leading svg[width=\"16\"]{width:calc(16px + var(--dsh-content-font-delta,0px));height:calc(16px + var(--dsh-content-font-delta,0px))}.UnDg2G_activityIcon,.UnDg2G_chevron{justify-content:center;align-items:center;transition:opacity .1s;display:inline-flex;position:absolute;inset:0}.UnDg2G_activityIcon{opacity:1}.UnDg2G_chevron,.UnDg2G_title:focus-visible .UnDg2G_activityIcon{opacity:0}@media (hover:hover){.UnDg2G_title:hover .UnDg2G_activityIcon{opacity:0}}.UnDg2G_title:focus-visible .UnDg2G_chevron{opacity:1}@media (hover:hover){.UnDg2G_title:hover .UnDg2G_chevron{opacity:1}}.UnDg2G_title[aria-expanded=true] .UnDg2G_activityIcon{opacity:0}.UnDg2G_title[aria-expanded=true] .UnDg2G_chevron{opacity:1}.UnDg2G_title[aria-expanded=true]{padding-bottom:8px}.UnDg2G_body{overscroll-behavior-y:auto;scrollbar-gutter:stable;overflow-anchor:none;max-height:min(400px,50vh);overflow-y:auto}.UnDg2G_label{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.UnDg2G_fadeTop{mask-image:linear-gradient(#0000 0,#000 24px 100%)}.UnDg2G_fadeBottom{mask-image:linear-gradient(#000 0 calc(100% - 24px),#0000 100%)}.UnDg2G_fadeTop.UnDg2G_fadeBottom{mask-image:linear-gradient(#0000 0,#000 24px calc(100% - 24px),#0000 100%)}@media (prefers-reduced-motion:reduce){.UnDg2G_title,.UnDg2G_activityIcon,.UnDg2G_chevron{transition:none}}.UnDg2G_content{flex-direction:column;display:flex}.UnDg2G_content>*{flex-shrink:0}.UnDg2G_content>:not([hidden]):not(:empty)~[data-chat-flow-key]:not([hidden]):not(:empty){margin-top:4px}.UnDg2G_expandedBody{scrollbar-gutter:auto;max-height:none;overflow:visible}[data-chat-motion] .UnDg2G_content>[data-chat-flow-key]:not([data-chat-motion]){transition:margin-top .16s cubic-bezier(.4,0,.2,1)}@media (prefers-reduced-motion:reduce){[data-chat-motion] .UnDg2G_content>[data-chat-flow-key]:not([data-chat-motion]){transition:none}}" },
		"src/client/flow/accessibility.module.css": { text: () => "._6uU8na_visuallyHidden{clip:rect(0 0 0 0);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}" },
		"src/client/flow/chat-flow.module.css": { text: () => "@property --dsh-chat-flow-gap{syntax:\"<length>\";inherits:false;initial-value:4px}.fLNFyq_flowItem{min-width:0}[data-slot=\"conversation.chat.flow\"]>:not([hidden]):not(.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty)))~:not([hidden]):not(.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty))){margin-top:var(--dsh-chat-flow-gap,4px)}.fLNFyq_flowItem[data-chat-group-part=response]{--dsh-chat-flow-gap:12px}[data-slot=\"conversation.chat.flow\"]>[data-chat-group-part=response]:not([hidden]):not(:empty)+:not([hidden]):not(.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty))):not(.fLNFyq_running):not(:has(>[data-slot=\"conversation.chat.node\"]>[data-chat-steering-batch])){--dsh-chat-flow-gap:12px}.fLNFyq_flowItem[data-chat-flow-kind=question-reply],[data-slot=\"conversation.chat.flow\"]>:is([data-chat-group-key],.fLNFyq_flowItem:is([data-chat-flow-kind=compaction],[data-chat-flow-kind=manual-compaction],[data-chat-flow-kind=command],[data-chat-flow-kind=context],[data-chat-flow-kind=model-retry],[data-chat-flow-kind=turn-error],[data-chat-flow-kind=turn-max-tokens])):not([hidden])+.fLNFyq_flowItem[data-chat-flow-kind=user]{--dsh-chat-flow-gap:12px}[data-slot=\"conversation.chat.flow\"]>:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering],[data-chat-flow-kind=question-reply])+.fLNFyq_flowItem[data-chat-flow-kind=question-reply],[data-slot=\"conversation.chat.flow\"]>:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering],[data-chat-flow-kind=question-reply])+[hidden]+.fLNFyq_flowItem[data-chat-flow-kind=question-reply],[data-slot=\"conversation.chat.flow\"]>[data-chat-flow-kind=question-reply]+.fLNFyq_flowItem[data-chat-group-part=response],[data-slot=\"conversation.chat.flow\"]>[data-chat-flow-kind=question-reply]+[hidden]+.fLNFyq_flowItem[data-chat-group-part=response]{--dsh-chat-flow-gap:4px}.fLNFyq_flowItem[data-chat-flow-kind=turn-process],[data-slot=\"conversation.chat.flow\"]>[data-chat-flow-kind=turn-process]:not(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty))+:not([hidden]):not(.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty))):not(.fLNFyq_running):not(:has(>[data-slot=\"conversation.chat.node\"]>[data-chat-steering-batch])),[data-slot=\"conversation.chat.flow\"]>[data-chat-flow-kind=turn-process]+:not([hidden]):not(.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty))):not(.fLNFyq_running):not([data-submission-echo],[data-pending-steering]):not(:has(>[data-slot=\"conversation.chat.node\"]>[data-chat-steering-batch])){--dsh-chat-flow-gap:16px}.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty)){height:0}[data-slot=\"conversation.chat.flow\"]>.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty)){margin-top:0!important}[data-slot=\"conversation.chat.flow\"]>.fLNFyq_flowItem:has(>[data-slot=\"conversation.chat.node\"]>[data-chat-steering-batch=start]){--dsh-chat-flow-gap:calc(44px + var(--dsh-content-font-delta,0px))}.fLNFyq_running+[data-pending-steering]{--dsh-chat-flow-gap:0px}.fLNFyq_flowItem[data-chat-flow-kind=turn-tail]+.fLNFyq_running{display:none}@media (prefers-reduced-motion:no-preference){:where([data-slot=\"conversation.chat.flow\"]>.fLNFyq_flowItem[data-chat-flow-kind=steering])+.fLNFyq_running{animation:.14s cubic-bezier(.2,.8,.2,1) fLNFyq_running-enters-slot}}@keyframes fLNFyq_running-enters-slot{0%{opacity:0;translate:0 calc(-44px - var(--dsh-content-font-delta,0px))}40%{opacity:1}}.fLNFyq_running{--dsh-chat-flow-gap:12px;--dsw-alias-label-shimmer:var(--dsw-alias-label-deep-diving-shimmer);color:var(--dsw-alias-label-deep-diving);font-size:calc(var(--dsh-content-font-size,14px) - 2px);line-height:calc(22px + var(--dsh-content-font-delta,0px));-webkit-user-select:none;user-select:none;flex-direction:column;align-items:flex-start;display:flex;position:relative}.fLNFyq_running[data-holding]{visibility:hidden;opacity:0}[data-slot=\"conversation.chat.flow\"]>:nth-last-child(2 of :not([hidden]):not([data-pending-steering]):not(.fLNFyq_flowItem:is(:empty,:has(>[data-slot=\"conversation.chat.node\"]:empty)))):is(.fLNFyq_flowItem:not([data-chat-flow-kind=user]):not([data-chat-flow-kind=steering]):not([data-chat-flow-kind=turn-trigger]),[data-chat-group-key])~.fLNFyq_running>.fLNFyq_runningDivider{opacity:1}.fLNFyq_runningDivider{background:color-mix(in srgb, var(--dsw-alias-border-l1) 75%, var(--dsw-alias-border-l2));opacity:0;pointer-events:none;height:.5px;position:absolute;top:-4px;left:0;right:0}@media (prefers-reduced-motion:no-preference){.fLNFyq_runningDivider{transition:opacity .16s}}.fLNFyq_runningContent{min-width:0;height:calc(28px + var(--dsh-content-font-delta,0px));align-items:center;gap:6px;margin-top:4px;display:inline-flex}.fLNFyq_runningText{font-variant-numeric:tabular-nums;min-width:0}.fLNFyq_runningIcon{width:calc(14px + var(--dsh-content-font-delta,0px));height:calc(14px + var(--dsh-content-font-delta,0px));contain:strict;flex:none;display:inline-flex;position:relative;overflow:hidden}.fLNFyq_runningWhaleAnimated{display:none;position:absolute;inset:0}.fLNFyq_runningWhaleStill{display:initial}@supports (mask-mode:alpha) and (mask-image:url('')){@media (prefers-reduced-motion:no-preference) and (forced-colors:none){.fLNFyq_runningWhaleAnimated{will-change:transform;background:currentColor;display:block;mask:url(data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABwAAAAcCAQAAADYBBcfAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAACGFjVEwAAAA8AAAAAO2clZcAAAAaZmNUTAAAAAAAAAAcAAAAHAAAAAAAAAAAAAEAFAAA0ML43AAAAZ1JREFUeNrdU80rRFEU/z0fjUhNLNRrMiYmNhbCZmxZm5WFZmVjISULKRul7A3+AKRGTcmsNEq9hY9SYxSjhHwkZESjkPH1m/G688ybxx1Lv9d959xzzu++c849T8EfUSi0FizBjk185HtEEG8kraMLFfnQCpDAIaZITT0bGIFLNuUXrFI6MQgNSZKTmEa5DHUbj7DpeikTjpG8zEx+xRwDh77lsEhLn1W4IrQmVpZ67wuLHdc4wiyaeUAUIexaHdLDgDPUGSzzerO+nggGUJWbOkz3LVrFvpKpNrLianRiEnFxhIaSbGovza/otijLg1EE0lS32e3FHR0+yyb66R3L7arBFR5yVuPAAmlhQ0uz0E+319BdN9poC+CZdr+5vgwmGOChdHPwE4a+XqDDfI8ZFOOSA6cycI30GI7ZzzhvdAs7bNwP8JEyTlmEdwbngTCJTsoyypA8TeV3NF2/wZ71f2hOVMGMrh+g1qr1ZmI714qun/JHU2WJ9bjHua6fcLnkiDYOdETs4ulBlyI2cEXF7il9KVJQOI8O/C98Ag5meU925KTLAAAAGmZjVEwAAAABAAAAAQAAAAEAAAAAAAAAAAABABQAANe0VH4AAAAPZmRBVAAAAAJ42mNkYAAAAAYAArYgHbAAAAAaZmNUTAAAAAMAAAABAAAAAQAAAAAAAAAAAAEAFAAAOiKHlwAAAA9mZEFUAAAABHjaY2RgAAAABgACWR24UAAAABpmY1RMAAAABQAAAAEAAAABAAAAAAAAAAAAAQAUAADX6PXtAAAAD2ZkQVQAAAAGeNpjZGAAAAAGAAK1JibPAAAAGmZjVEwAAAAHAAAAAQAAAAEAAAAAAAAAAAABABQAADp+JgQAAAAPZmRBVAAAAAh42mNkYAAAAAYAAlwX9dEAAAAaZmNUTAAAAAkAAAABAAAAAQAAAAAAAAAAAAEAFAAA1w0XWAAAAA9mZEFUAAAACnjaY2RgAAAABgACsCxrTgAAABpmY1RMAAAACwAAAAEAAAABAAAAAAAAAAAAAQAUAAA6m8SxAAAAD2ZkQVQAAAAMeNpjZGAAAAAGAAJfEc6uAAAAGmZjVEwAAAANAAAAAQAAAAEAAAAAAAAAAAABABQAANdRtssAAAAPZmRBVAAAAA542mNkYAAAAAYAArMqUDEAAAAaZmNUTAAAAA8AAAAZAAAAFwAAAAMAAAABAAEAFAAAeSllpQAAAY1mZEFUAAAAEHjajZM7LARRFIa/tRHZLRQ0Yi0hktVQUIhChVJEIqql0iGiFYVGpSFRUHlUJBQS1dIQBSHxCoVE1iMhYoVQENbj39nJ7NjX7LmZ3HvPmW9yzn/OuIB6Zlhlgh9ytiW++WWXbopzRR4JMyUotvYYpcoJyOODbe3lDLPFl7AosxRmhw74xGuevXRxLiyEOxsyp1dGbHc3K/IMZXrdpadWFbil25nlLeSBa+ZpEHrKGiepYFChWwI2z4IpR3wdqc6SZGhYgWcarXsRA9SpMj8dUvPRgrfwJKA+Q6tghvSbGFP/YpA9F9p5kqs3o0yTio4nO/3c85aatayMZQEb6mKKDSrQaVOuWin1K6UP+aet7v2z2OA0a6/QV19tmt3RZu9LwvIViuLTTG/SoikIE9G6ZF8yR9MXGDQLzNds7+Q20yEhFdo92tdzAUqV0LZ5jiitjKOfsB5VtmieL6SVyxlpNVKL25Xq8TkjAV64sRCodEIK1PtD6xYxRtMBqdFzbN3ejV8trf0BBGF5Pl9j8egAAAAaZmNUTAAAABEAAAAZAAAAFwAAAAMAAAABAAEAFAAAlSjStQAAAYlmZEFUAAAAEnjajZJLKERRGMd/IzIpKUoZI6KwYEWzk5SFjVlPZEWk7GWhlBRFdpOUYmlNeRQpFJFHJGVBjbwVFkqY699t3LnG3LnznU7ne/3P9/QANUyzygifpE0zGDqHtFGYLiTCPWNETeAeQ1S6Q54UAYrpY40PwaKKm58ass43eTHeS1AfGGyRlQoyKZcRm+xhVpoBJ3ePbgUH5BJg39J6ueOFMPWyn7BgJp5AQf16S61NEzab8XtO6cefCOqS4ZVGS85lkBA+ObYywbUJvOaCHatqUbuaYNDtUECAYbb5kkeDXd3Cg1S9jm0alXWDjL9Kn8b6/j9rsyFTAkSSzatHhlCCrpJOVWFoB+uSBR+XqUmvn3nebD170/TK4nOJUw43WpkircySKjtTIo86l+xqMg57HtJ/Y3oz1Zud9HZ6WZBys1iDxXQAPiW0GePvOXdys3e5Q5XNxfgLRfO4Q5p1V2L8lZbf7w6p0vZGLAiUukGyKeHIkp51C9wg1brHlvRhtjop/QCG1HijvqY2swAAABpmY1RMAAAAEwAAABgAAAAXAAAABAAAAAEAAQAUAACGZ5SHAAABlGZkQVQAAAAUeNqNU00oRFEU/t74SaFJDSlpZOGnUbKYhfzssDA7NUpZKBsiRUrKRhaaZmkr2VkYGysbpESIKCG/k4yhTAyhKcM3t/euN7yZ987tvXfuN+e793znnFGQjx0cYRCPsGhd+OZ6wjBc1ghzDJ/As6AFMYMmM0KAgXlcnVjCi6CtoTodYZIh7apvQz0WuQ+jJDWhAl/YSEKmSAmkCs+g3GJ0IIR9ia3DCzcu0YIG5CLORP+YA1F8yLQS1ie0aCsEH2q1nxTxbsQy7OjBvNQyxLuv6bmpqllgZyxGFkY1YiWueJbPMO0yTONBva33Fy7EKQF/Cq0KdcbwhnI9aMchKXWG4f141ZVfmofgiG5fgBq0YQCbIp3x/yeNEfbyW0T5kaRKbWmnK7rwTM5SDnv8iQUOygXu2IEw7omeYNtImEfWKYpjK3ObGEOXuDWOVfNwB8u2q/q3ommGZpNeN/s4q/rncHJnQmjls6L6N0yr1IxQhXeZSJCPMz0hmxOzJ9GIaFpaQuJPeSDRmOiKof0ApjR2SJVHJYoAAAAaZmNUTAAAABUAAAAYAAAAFwAAAAQAAAABAAEAFAAAa63m/QAAAY9mZEFUAAAAFnjajZNLKIRRFMd/w3hkogxSlEekkI1nWbGxkAUbEwuSkpSNJUVqLGdB7IRSWCIpZcHaKwvKq4iyUGTh/Rh/4+ubh3mdr9P933P//3vPPed+FsBFN9MM8k5UZhPxGzcn9JIcjaBZ5CnGeNP4xhqdJIYXtIs4oDGNIY6F3ZxSGU5QIMqSOctiXPNXysNJtngh32feqjtdER+cHCvfo58S5s3YEXYa+KSMeqF7nv/LppTGJBZzXuW5y9/3zYbqZ/cXJLGppVmfsjrUlzaacHLhkX2yThcVXkkcKwpvqiv/rY5FPozzRr1hKyMKbPsk5mvptOhubp3rZ06FGkPUskdrq4Hb5So4HYRcyIJWDn8TtvotVMvvjF441Ps/y9NGz8rexVPgTvt8UaSxzyzqA7ssM0xGsCxrRJjzoBMR8yO/2xkJaj3oUftGtBQ9uTMDn3MbihZjog4SmDDwJZmh/gqv4Lf+6wa+Vr2zIwlK9cgvDHwjjyCwkcOOGX2Qp4YXFMsPzOgrgS017QfmPW/FcBQEJgAAABpmY1RMAAAAFwAAABgAAAAYAAAABAAAAAAAAQAUAAB0xP09AAABiGZkQVQAAAAYeNqNkzlIA0EUhv+I4hG2UBFTSBQhGDUSURAstRK0UGwUAhY2ESuxsbCwFQuxiGm0srM1rQYUBUXEQhSWSAoP8EZUgnisf8Zhs1n2esPsvpn5vzc77836kLcWqNDg2UYpPkCzd+CUgIY3LHmDKinewQhuBXaIeQSdgRrK0nyXYZzy/70mnZEnShTpd2AdP4RmnIA1CuYM4whDfPNpa2H8IoeoYWaMIRbRih7UWSOzFGTRpI/9DKDJlsUKP1Q3n3xvIIYHdONKjuPoYt6quG8U9RzvYRlHuDGCSUY7R8Bi/14k8Cp2+8KCcSHO/Kisi5WVYxhbRHaLp6c4NW2TmhCecWcuagWBbQtxgNfmHR/oBEqLFvrEzcrbECb0lNainWdMsZgZc6Q0KxKSdSi0HPYxYPWVbVzcFN4xXgToYgkC/cK7x5m7XOGxVOlf4NFOVqJ7MV6IVelf8qCKGzDInpL+NXvQDYgwGxkD0OAM+NHI3BR+KaDaGQizn+iznzCXVLc/tKFt0oCr+UAAAAAaZmNUTAAAABkAAAAYAAAAGAAAAAQAAAAAAAEAFAAAmbfMYQAAAYlmZEFUAAAAGnjaY2QAATWGZwxfGIgGSQz/gcqTiddwneEzw2+gpr0MBsQoFwQqXcdgx/AASP9n2M3gx8CMX4McUNkWMMucoYfhHZB3E6gJD2Bi+MHwloENymMF+ugZUFMYPi1rgAqykPiiDK+BkA+3BlOghs8MqkgimUCRXAY9BmMGXuxa2oAKrjNIwvkS4ACAwCsMvQwqmP7YAZS6CwwxGKgAhtcMhgkM+xjeg7WtZXAHGoMEWBlWAoVPMwhgsd+eYTHDd7C2b0DHwgEjQxlYCxNWR/MDw+0sUH4FqnANUCgER9AUAuUuAzWiACGg4EosipXBQX8X5AsWFAlQWroCZgUzRDEIQ0VlGZSA5AKGEmAEo4GjDL8YpIB0MlKw/mf4wHCQwRqbK02AkgvBrCsMr8CmEgBzgBogJr1jOEdYOR8wEd6Gsm8yvMCdVmEgjoGdYSKUfZ9BnIGTkAYvIN4KZT8C5xMCGnSAEX8fyn5MWAM3MLTPwEVfA7Ewfg2aQIwImV8M6FEKBwCS9m5cEcDlsQAAABpmY1RMAAAAGwAAABgAAAAYAAAABAAAAAAAAQAUAAB0IR+IAAABn2ZkQVQAAAAceNqNk0sohFEUx39DI4wFIuVdFoSSWNqJUkQmC03KwoIyFrZKlFI2FqRslLCxIdkoxUbJbJSU5NEwKZRHInmN/3w+nxnN69y+e8/93/M/93znnGsD8mhgiXfilm387JAer3mxzAPjhD4c8RCGZNzKOK9an5ihNBZhSoZOram4WOVLu3nyoxF6ZDJq7QqY5YMbciITsnnmNuSXu+ViPZJ5Ii+aW0Rbs7B9mqjFQzPVpHHF539SikA//UHIoJm5wHhhkXo5NsVmzNVs6A430yaaRC+ZWouooEo7uGdFYZ7rdlNKOJO3yTBBJ6s+e9Z9rr+DHI4ETET413JGVKkPaoLBDA5Vh8qwhFy8ctf5H3YKHAhJeZUy5mZBqQ9NiynDgtuN8BZ5DMqUny3qgrP0I3Z8OirkjWU61Iw+7rhWyn0K1RMuzjaZj2lNUAAH8fTtqghlBuGLzdjmWWqBXVO/5DSSWYKldUmfM/VjPSt7LEKjvg1TvxCeH4tQyYOK8yNeo4+iEhzyaDWW0hmoe1RCufEOfuXdeClh5RtgrHdK0qK40wAAABpmY1RMAAAAHQAAABkAAAAYAAAAAwAAAAAAAQAUAABnMvgpAAABimZkQVQAAAAeeNqdk8krR1EUxz8/87ggkqEMmZfCysKws5CNhPwBbJQVKdkoG2XFhpKFHVmwIUqmLCgLO34SIbNChgxfD8+l9/x+nNvpnHvv+dx3zj33efiXVHPOJKl/QaZ55oUruv3FonlklhoOhb2wTDtJvpBkBU7IBtPIIk+aXcrzIRfs2X4UTdwK6/od6VNItTHP4VgrlW7hHmkMXu7J09c+pYQFJTlHge5ynXEjC1tadOo68cbKinUZn2OKOiK/IwEMasNLpr2STidV+n4+DYxY1b2PYRPr1cI1FY7ph6iyHvXvLSLM3GjmTj2qcKk6kPkf12RJIQ/sEu4A5LMqoMPprAFtFFteKEWUapTTyphafKaqHKVfSJZsLTfGjV2o7DizL18SxgFHSsLDidIbYodTtXWLbfd30KwT22QTZcf9e9VLCk2QjfAXSVPgzId/yKZbWIDh10tHP3wv2T/qdETKpDM2EuT2q5lIrn6ufRuBDF9IKCms2bMzaawvJE+6Yc8erVflKK8wQHZ7t6IvXQAAABpmY1RMAAAAHwAAABkAAAAXAAAAAwAAAAEAAQAUAgBKbYFrAAABgWZkQVQAAAAgeNqNks0rhFEUhx+mGUlsSL5KieQjSoMVWchYWFgIYWnJgqWNFVnZyMaSJmp8/AfCwoZsSEJIUSgihPD6uV5jxny953a75573PPee37lvEm5muGVM07G184HFDcNUOEWmBHzfYWmcadeQGJlVqps0uliwwVWq4iOjSvLafpI8v/aPNMZDepUyHhbplLrzeEg6p3zSHFHsCts8c8AyA+T8h+qF3NESEqkzml4FPRjP4pCAmjRC0W9KK/emb64g5NXwGHXVTHBigxaLf+eWcqTADKkxyq/CZ/rZHxrMYEOhPTKjItmsh9/xYx7mFPYTGfdxoS8napWpNdTc7FBuK2qlllydnmurCqhz19EK2OTNrJNBwRbHzNMW640KzXtAgdZruiU6XzfHtSGl9mmt0TodKyk5bNfBu7nlwYh2YHk6e8l4LinacoIMCumx/X1enBTWpLlm+0ekRP6MkUglT1wGEShJhHgo1kP+2pVmViKkTP5ucPdomhDVvgBvi3PNnkEo4AAAABpmY1RMAAAAIQAAABoAAAAXAAAAAgAAAAEAAQAUAQDtfDBJAAABl2ZkQVQAAAAieNqVkssrRVEUxn9c7+QZeXYHMpFMGMjEwEiKIsrM/2DAVCEjSvgDqJtHHqVkQDFBBsg7eRSDq4hSXl0c3zndrvu+x7dbZ6+91vrO2nutFQcU08kC1/wLLgw+6SXHLiFOckUB8aRI22eHA1a5jUXLUp51nIyyi0e6oe94rKxpvPOAw9JTaGBAmQ1OKYpOm1VQc4BlWJbF6KQK3nCTF2A7FG2GPd3ikSOmaCc3mNalkA0y/SwdsnxwwxYXqqxhrTs2OaP2L6hbxhtqAvI7vFoCjfSzJtKPoob8s7Xqj18MKiQSSnnhOegZ1CmXoU6lhaWUcS5vS6gjnRU5JkLsyQp+kmfybyL8kcoJ2VommqimkHx1rJpEVbiPETU+LA7UahNj3pqZa5sejVpElCvEpb1Iu1uFr5IWUppgQ6tkSeKUTGtWwiI+6Nymuy9rf7SebwslutScpSXyrZdgJ1O7ZN7SPFxqJmyR6iWbXv2CDJXbBqlSLXT7SGYtY5KSNCrHvtO9JC82yXzDke/0KnGEJ/0CiMJwi2GQPT4AAAAaZmNUTAAAACMAAAAZAAAAFgAAAAIAAAACAAEAFAEAK6+kfAAAAZJmZEFUAAAAJHjajZPLK4RRGIefcZlxj8h9QUlCSsRSbCxICinkv8DGylYJiVixsHFJiZUkO0LKRBmUIrmU24I0+Pya+Wb6jDEz7+l0zvl973O+c973PTZglWqmGeeJiMyGg3fc2PnmmnMO1Ta4Dw2VYTBBM7McCzPUPlkmNxSSLac1c26nmG5OpZyQGgra077WXaMYFDSlWQK1VJD+F2mUwx7xv7QjXqQZZrtikjYKpfu3Hpa8TrIF6ZXyyhYjiuWmwmP4W4/XIZZ9Lc6otEAFOqDP4mnQYedxcUe/T0xjTpCbIaL/vXMGj1wQZ5VauRS2Q2JQIF8ZM6gPlJNUCQYzf9wdytsDH9572AI+xuFUpryBaKKKHDIVpSrd9oYWDoKfeN+stVFLlHYYEPqPFcphQWOWiueWTiUyl5jQFdcnpEtjjcax4C5RAet23ljR+Oy5dASWp70XzeR+sRvJXzrUlzwztzJdEglSp75tzl2kKNxhkXKVxK0fQa8nDGKnSC/TZ3eeqgqDlKo7/av3IPH02A8cmXHtCPvvJAAAABpmY1RMAAAAJQAAABgAAAAXAAAAAwAAAAEAAQAUAABBAXmqAAABjGZkQVQAAAAmeNqNkksrRGEYx3+MQk0YUVNuC+OShcuGYoOsfAJpFGWlWDD5CBY+gJKyQtjIwkpNycKCJmWyQe6KJpFLBtP4n3E6nTHjzPxPb+9znvf5P/ccoJpbYmSNYRlfMUZ5toRN4uZ3xCLjtGYiHHOPj1l2ebOI/U6EHaJ4ElIOlfSwLsonvf8TpmQwnqQZUFW35JFPM/Vy8wdFXCiZliTdnJyE+Uok+EKQyeT3Dr65ptGm8fGutPZFXOLOrOyFPVFHfg2mpXjFb6NUUWzJbcxwbjXEhF+9irNBiUN75mURsNdiTORaZaZHl15DuOyqXE0jrkxdKcZ5KvtZlbaQ0rRt+qjRqkChZl6hhfHSTqfiXzKk4aZgVTFKdY/yYa1MnEfl78acrh0eNTGkbAtkEmNBkSI8cKIe/YOAvE3ortW9nM3mHsivkVCZCCuZzQ2/W6b8JHJa5NrkQZ01Uz6lKTOhWydoymdqqzcToUFbe2NFMFJ0JLg1pkPrL5Io3ZFQpxO2/qI6rnSEHwtTeKfI/H/kAAAAGmZjVEwAAAAnAAAAGQAAABcAAAADAAAAAQABABQBAGJuG1oAAAGPZmRBVAAAACh42o2TyytEcRTHP+M1kpApFoY8NrIkskPy2ChTFh4bioWNhT9BJJStjfJKkpWFyMRSykKzQooRE0WNBZHS9Z3br3GHeZ3br3Puud/Pr3N+53ddQCdlbPJF2pYrscWFwKx0kSYBL1oW7xwygw93KmRc4jH62OHWBi0eGU2O+CRaMnEJg6zypsxkMiRbZT1T6MiUqDOL+mTQsAQHZDgyzcqc4leJYY5ZpJvMv9C6JGsxbZ/YXQW5NP2FWKCfVlVgzM2W0udU8ZtpwWNHHgbY5dOgXxT87junxBsdCYrPU3GzUoQ1R4cNCfmmJ2HPR0J8f5N1GucTRXHkNToGi5V4O03rQ5cd5dCgdltpY4Jt+1LNayBxLNJRo3yvqrYcT0iwMVcMkMO99quQ5I5SljXkiD1yRkBdxrURiafk8+X307vVkTMply+Q30sH8Ep4bOIw14lkGTFzgQ0TX1Gd6JdzIu1afhMH9cWbGqnllQcT32hVpkLcavw8+hY53uJUSK1WIPr28W9mUfsBteV4Y87UdkEAAAAaZmNUTAAAACkAAAAYAAAAFwAAAAQAAAABAAEAFAAAaN+OnAAAAYtmZEFUAAAAKnjajZLLK0RRHMc/M14LpTw35LHxiqzJgo0oJfLYWVjIRqTEQlEekX9AyYaVLGShiJKyUBYS8kjyGJKFRxrk/Z3rumOYOzPndM/5ne/9fs85v+/vOIhnjB1GeCbE1skHnxzRRGpognnRB3jR+Mk2wxQEE6xyrTGOZkndhmwm8FljomSYcTglLGh9QIy9oF2EUR+kT8i4vSCRSxEqfLB9HulgkjkGKcbxV1IqwYNGb+sycvnp57Iix1dSpXRfabDWkTK7hVxZUU6/quSRXbOmfK3cCnAJ7LW5dibdLPEkRp0XTOXEqIhdK+KNPaJ/Q7Hs8k6eX3q8bvBI1l+4Wme0+dDy5V8rU9zrT+3/fXoE12hOMinevkLhN+W3xxGcqdbJelfT1Os5XnDLlarkkk8b/u5ZqZ2GjE3cooTQZiXI1uzUg18OTk+QQ+tm7OLYjua0okbFE2Z8SJoyCiIo07doxqfCU4IJsriTSz8CdEZAQRTpbFrojVH3gAJP0bcs9FVfmH/BF8qidimHwwo/AAAAGmZjVEwAAAArAAAAGAAAABcAAAAEAAAAAQABABQAAIVJXXUAAAGOZmRBVAAAACx42o2TSyhFURSGv+uVZzJQyGuiSEkyUyjKVBkwvCnFRMrAwKOUicTEUB4DxVwiyqPEgFsGYuBNHlGiPPL2n+M493Rv515rt9tr//v/11pn7X08wBwlDDDIN/+yIhGNsUE90f8RdIrcxiRfWh+YohZPaEG/iBVacxnm2sy1Sk4oQb0oHfaukFntr0l3FyTq+JA4B9InyYIbPZI37vASw6KNLVFONecqtIxkrngPFHnwKWazA/FanTPGOzMqO9ZPNixH8fPoVjG/FkGTYh+JXkIpVarjiRV22WfiT5hqZhkXNdjS6OLYytfuh5PYMiVulscNrxQ7oXjWJal0ac6yzuoC4XKBvQFYFPm0cKCTnuA4rYIbtaYwpmZ/O8YlDc4u/fnH6k0GL4xKdqSbMMwg7+jZPAbHr9bhkOndqoGe8O92WoIi0/tgLTw9WY/EZ/lnXLjR/BfVqN9nxPL39CVx4QQ1mvN2BsgKJyjkmRPLP9XMDi1IIJNNG703vymkoEBz20Y/A27IYT/B6HVDLs7LpAAAABpmY1RMAAAALQAAABgAAAAYAAAABAAAAAAAAQAUAACafOcmAAABkWZkQVQAAAAueNqNk0sohFEUx3/jUTMUFkTRbAnRYGNhYxZSlrJToySyUBa2HilZ2skjKTVlZUXKTnmUWFAUeS4opUnGM8Z/bt88mMc353a/e+7/nP+595xzPwfgoJ5jvslYlglxTlOm7gW8ixDSCbOUZELolvMEwzxrfWeJRjvCkByHtObSwQqf2q1TlY7QLJe56K6Icd54pTY1IZtTAhTHIR6CKkIaadMZi3+QGb7w0kAdruSUTVFG4vYdpm7h8cMuU3TijJgc5lvClqJNM8qHhfbg1lqmXDzkSXtTKdY44CyW7J7irZKTJMcuhYuc6IsZ8tkR4E+Rp5t+XmTvigedbAtqTUpwsi/b2H+4ReBkwpUqGeA2oZJGBgX3mYwWeIreOzweVAZHrEqRip1TSrle1Ty9XHJn0BD3nKgzwcT4XhlnjPbIxZ9QKcQvQr3RPlUxWymU26GlX+saKSQrqvn0wBcs/Uw9dtkR2jU3LP3OtMqGUKO/4MrSb+wJ+VToaUUkYHJKS6jWPIqi3/86FCe/J0tyewurm6sAAAAaZmNUTAAAAC8AAAAYAAAAGAAAAAQAAAAAAAEAFAEAbvEFjgAAAatmZEFUAAAAMHjalZMxaFNRGIW/NGmstMVKzVDaWLMpGYMdxEFEAgbp0KlEFGoXwaGZgrgI4lJxEqqT0uIgIoV2ErqUDkKpUEQ0EEHQVKJ0SEwVFCk8T25e8l7SvJf0v1zef88757/3nv+9ANBHhB0OEZ/4x12C3dInsMzY5irhbgTzIt/hvRH95iVTBPwFT0S8qAMlWaRiZBtE/QTXRcnY+RFu6EaWLBj2FgyyS57+xjrIQ0lWvehBOVRmhlFWbMRijctc4AuXSDDAD/ZbRQHeiXbPhczZzlXHH16RIuSQqxEzF70tx2rRy021M6/650hzXEiZN3wQ8rwuHOGjqj1ua2mM+xTt/WYdeNhIHnmac5Zfen/eDR0zd0m0pfeb1mZa4ZTArGs9RFwNvcVT3cFi4WCdrOC0nhGWKLmcsnjLpNulWoTk/VHGZOQLpvnMN/bUhSIFcmy2O+cVVXpgsooM6CKWJYibXS3WO9NP6CPZsvPvOpxH9DSya+rvMzvPcdLrZ3IESc3Xdl7QsaKdBKf5ydeGAMb9BWFOqc/1KJmm+QrOaDqCv017N8V/wFN5Jj/lbF4AAAAaZmNUTAAAADEAAAAYAAAAFwAAAAQAAAABAAEAFAAAaRRL9gAAAZBmZEFUAAAAMnjajVNPKARhFP+tYcOBJCkrf+JAIcnBvxymtii1B0opDo5OUmoP5LpHqeWoXHCRItYeONlSyH03rbCby2btQUP+/PYzMztrZ2bnfX3zvfd77/fmvffNuNCAc3xhCWdwKAv4xg/XPkadEUIMHsOlIMWxgYFihAg+IfEcxh4yghZEpR1hkyHdqi5BRpT2hUhhIf0MCBjscpwQWbN7xw4DZINdgRQeMYNlDkSGp5DggYI0RgzIluhFW1GsoFVzucTTiwO4MY1DFa1ibgUxVKMXQxgU2AvtG/g1Yg+SzOU3LbmLc8uob5vIwS14tqRkxUfvE2qNUD3ueSdtJsGlWKXnHX3/HbPMMq9bEho5dB8WWXu2nMnCTAHC42Juu3jLm1SIVMOUtCtLisI+cMTmokgINI0rhHFt1tYUM62LUhTcOvluj0lo51nG87R4eB1/o4iqJ1iQhZTo2hz1bVWPoTmvO1OClzus6g8sq6kYoQOvDPyTuLh5W4KbRdzpaIq7xp7QyZ0jKGK4pvILhIhzUM33x5YAAAAaZmNUTAAAADMAAAAZAAAAFwAAAAMAAAABAAEAFAAAelsNxAAAAZJmZEFUAAAANHjajZPLK0RRHMc/4/0oKaFEXomlpOSx8w+QlIStksdaiYXIwoKSsjQLNhLKRkohhSmPQsmbsjAiykgYX9e4cxsz7vxup3N+j889537P7zqASuYYZYh3wrZJvHpcNJAaLnLLFcN8GuAWveTZAQ5eWNecSRcrvAl7Z4Kk/yGXCuN96wTqOBS2RMR/iFMl3RY/khlFOkIfC0rY0FzMkRlN4o5zyVKqQ+6ywMFfsFVvvaLQEpkyxPh9XHSSFgj1KnFPmemnKFKvsmxqGcNtgJecSaAYP9RmaNUY4vgVDLLJh2ryrYlaHhRqCinTuLJ9gcEcHeGZ9CDlmcwKWDTkCrAeJWpML5kCdWA707wqPkJcsM37lSrXXMA8TxbNbqi23ovfErnGo0N4WaNKXXAqFd2csM1+qD5vVvGA5mhpsxVeTy8LyTZ28+rOw7AM/QCrvvVdsCb5MWu/tujLnL71sa7MYY98a7LkW18Sq11tkUIe1Zw/dqGRa4fEksWO6bmN1rRBijT2TM+jERUc+QK/OXmLuMt7VQAAABpmY1RMAAAANQAAABkAAAAXAAAAAwAAAAEAAQAUAQCOik7/AAABk2ZkQVQAAAA2eNqVk0soRVEUhr/rcS8GiJIiQp4TEiMpSWGAUkYGBkQykZSJiaTMzMy8BoxMKAOJicw8EhN5DdBNESHkdf2Oe46De9xr7fZea5/9/3vt9TguoI42RlnkH3LAKz6mqCY6NEKK4Cssa/XxxAKdxAej5Ao6IF3MINsG8YpeXH9RIvWsrzgS6cIr2tDffvb0oGzbPsHwVuYED9d8oZ5SJgT7lAfWaSeWfHpoIE+xnQjzQ2YFn8Rj+7JpRGWOOyOfyRQQZQJimNPBBmkWJYtWAaLJpIkxbizygWL3S5iK6eOWKocU1TLMmhCnuO0HHdzzTI1D1FHs8vY7KYU86p5APVDEjnz0BbprRAflhuWmhAqNSrqVnlcVuCWw+w9KgXSj4vrK2A3TJJmQ743h5ky35cjyEsc4R1xwrnXfuQ/adWO/dJL0fGhdvSpoilGnECnpAi75ba86z0HCbHaz5ozfPlTdXcEplZqml2MibO3jSMnlWoU0KZARjOIhlS1rd2n8N0EoHwXctnbPv2pmyTvVzHbUP0MzBgAAABpmY1RMAAAANwAAABgAAAAXAAAAAwAAAAEAAQAUAACt5SwPAAABj2ZkQVQAAAA4eNqNk8srRVEUxn8XxfXKuzyKSEqZGFBCYs6AmcSAopQBAwOlJDP/AZGJx8hAUjLASEmEgTwSkuSREHkdn+067uWee+/a7bPXXuv71lp773VcQANuJnkjRCnA0tikgvDQCC2CL/Oq7z2ztJESjNAmaLXyDLFvcr0zQmYgQqlAAx49h1bWtX+gzJngFuCEGC9Ls7I8kORMGRZlzMfSK8siK9xxxgKDFPkSIuSy6MNlW6IF/DrPLudmtdiQv5YeFW0kwVDmSbQpyZQTb7RsOoz3e5z8ACKZ1naVDIey06hjSYiZX5NLSd+4odiBks+zCk3wNVbxwY7O9FfC6eRK8Sv/x5mQudBoUZRQTzv9zCmvpeg1/hKPy5WltYkn+6AWt4wS91O5t8RxwZ5OEaGYYQIdq5BLDjh0esIuRevWmuV7H86ypqZINe8SEiFXsAWPfs2Wf1CYl96oOeXR93XvrmCEKs0lj36kLk4PRijgkVObAHmBCbH6z37rvjINGJCQr7lt715MQ/iRT76VdounKcE1AAAAGmZjVEwAAAA5AAAAGAAAABcAAAADAAAAAQABABQAAECWHVMAAAGYZmRBVAAAADp42o2TyyuEYRTGf4NIolwmI4kFoRRZWBA2SlnY2ykrxE6sWFj5D1yycsmChQVhclkobIhioRnKXe5CKJdnvvl84/bNzHl7e893ep73nOec93PgoBEPc4RttXxoTVIQLqFb8AuDdMYEHZSHIkwLmkE7s9wZtA9WKQlGGBKk2vQLaGGeNx4ptifUiDD+I1LBE0dE2xEcuEVp+hHrVGSBZe45ZIouioSy4OBkk1Sa6bUIqeySoHOLCDKJl3fDCts8MOMH5LOnO0eJsyhplFlfhfTgNRuy8wVIZEmfUyTZanUyKER/IBDFiAKn5NoQ8nll/1sNhp4eUdaI/AOOksIr3lVmQL1pbqok80BerHqTrkJcGmOpWnBAPYt/E48ph09HA8+mTN+6ps/oFb8zJHLCuhJHqwAY0K1XnOst79l1ok23terM0jkczstd1zvyFZRiTCWk5RiT8NstG/+DIr75dYZov3k0D0coQqX2gul71VZXKEKu/oNjKwNkByfEaEyBui+1k4MT8ozn/GUv2pH/ET4ByyhxT3GjkCMAAAAaZmNUTAAAADsAAAAZAAAAFwAAAAMAAAABAAEAFAAAeuJO4gAAAZlmZEFUAAAAPHjajZRNKERhFIafEeOnyE9JlJAmCxulLPyEKclKyobYzELJwsYWGxZsWNixHFJWSik1WZAdZSNkSAmFGI1i0njvzJ2ZO2P+zu2bOffc83z3nPd8Mzagjxrc/JC1FSs5yAVOcrNFugVc861PP/ssMIg9EzKj5BHqmedMnnHdM5oecSlp0fSrGdObDMyVDiklgJd8S8TJE7840kFz2nUrLtKvyBEe3njmgGU6scUjORwqZc2imI3zUHlX3Jr9eSXMkKSqiBXnUfhEvcSk7zIfVzLOnooPo34KIil5bCjwTkeK4ksYYFsZD6rJYpN8aT49KaAyiRKkNzHcopNwT2ESoE3jDrKUbK9VPWgPeXZa1W639p1mR6L7mErULWwrQpr1Pcyn2bBx+dikKian1exq74NGRZ+k2Tp3vGgyXhWV0ia042xI2CC72Z3qY6UasynKFqlT4oHpP3KZKs06mDEtt+nf0JBcn3jEGGLkLbc6cbWZEYcOzEMUQT+7DEi+/jROo3evWuWZkCat8+hd4N/MovYHndB3OCW2xN8AAAAaZmNUTAAAAD0AAAAZAAAAFwAAAAMAAAABAAEAFAEAjjMN2QAAAY9mZEFUAAAAPnjalZJJKEVRGMd/z1wkkY1MRVEiSSytxMKClERKrJSUrCgsbCTshbKRhaUylI2FTEki08ZQhshYT3rh+ns91/Xc6z3ndO/9hvM73/3+57iAYjro4YB/jBkMPHQRHzxyxwWHwgw26VNNVyDAhZtZIqhmkBVeBe5RGQha5Z5Qnx1NjRCDkb9rjWpJo8UPZVqRVuffghw29C5i14zGcKX+xslT1R1VXZLnN+q16yW5lsiIV46v+c4idWT8/Nk2JR4pMf1YRfIlewIVDHBswhvEfUMN2uudZocGCuhmUnmDQmu4jGuFWhxl6lR2zD+YxCnPpNgsj2BIwC5Rv1NNSjSYXhipUrKKdvYVd5NlV7xfqVJ9k5niyaLZE8PCzXP5HlHS302a2pyjXOdxzo3mCWu6fR77Bmu1X6/3/D2sB3en54Rkeps1mA8GSOSNZZ99xZHTshCL3Shvwmcfke50l63Ip1ILPvuEcNvz8UOyeODMRJByAZBI6b5lerd64gMh2Xq2Te/FK7Xt+AC1hHe5GCgxAwAAABpmY1RMAAAAPwAAABgAAAAXAAAABAAAAAEAAQAUAACEZ3qqAAABiWZkQVQAAABAeNqNk80rRGEUxn9jJPKRDZFIKaIsfJeSMhsL+QewMCFZWSoLsbGxohQ2MmWWllJiIwsL+YjyvZDIUEQ+EuPxutedZrpmztutc59znnPOe855PXhZ44teTklQGgjrvDBKDZ5ECMNyn+DK0O4I0BaPNi7HWlJoZ4FbQ9ul6T9Ch1wG//4qmeFTBVa5E7JVyIkyONJtsriIlzee6RJh9Q/boYV63aqJZjJV5ns0KZkjxeyPymGfD4J0kmabfjtSygrFjDBmoUmaSzYXil2jXD6FfGGdA86Yt4m5bCtaQK6xksMQ51a+IQfOYEvAomtzSrhReXWRUCobovhcCEuy+aPBRoHjMX0so49DWaZjowwI7jOzmeM+olNhQsI9Tpfsjh2TTwGPcu/RNS8NGlbt+0zxFBu/RcZJo4W07AlsblCEaqO9sxnfPUtN27P0C67d3JxB+TXPWUs/Is9ZBjdCq75lS/+5blE8QgWv2pWECekUajVseTCz+JdQbt6BLR9RE4qQb1QjdczlhZW3AAAAGmZjVEwAAABBAAAAGAAAABgAAAAEAAAAAAABABQAAJ22EDsAAAGXZmRBVAAAAEJ42pVTTShEURT+xk+aQfkZiikWNAuEBYsplCgLhYVsqCkW1mLBxlpZ2EjNihKykTTKVrFQfkZNLEgaFoOZlP+J5vnmuvO8GW/eG9/rvnvOuec757xzz7Mghhqc4R8YgwIvStN1z8IdCQrCmEZZOoRqOi9jhAQFUexiHHZjQj0dPdytGIVf5HpAnxHBShefqrmwJkj9RpQdOrRo9FZ84CXV92RyXWMYzVjCl7QF8IwevKKYbzuCiPylzTLHOnJUvVyU9fO8YQ7OX1eLbK0XXThGJx6lfQoOhJCHBjShgPoWFnDKPRgnZmOV0Q5RqFO2C4t4l/lmtLkmaDhhNj3kYwAHeGLhCZgkZShFLwd5doWSRGMRjZs6zhXsYZTf50RSAe1cfiH1MlM8mgNVLHiDQxpIjrSPT0YD3Jq2KryVPXToVdnIwxUh+XDPqKbwkNAmpJBmulLCxmG4kPI5M6RAhiq5SZmXcqx9uWaEbq5tKd+KVpoQ6nj9l1K+MSfYUMlJiiMsLtGQUMt1pFoj8k/RwTcRwXC5TVph5AAAABpmY1RMAAAAQwAAABgAAAAYAAAABAAAAAAAAQAUAABwIMPSAAABgmZkQVQAAABEeNqNkk0oBGEYx/+zVpKIkF3hYJuDklJcJCelHKQcOIkcOKCU5ODmJBc5OeyFm6+DAxdFziJlqY3WhnxlV0o+D+M/747X7DRfz/TOPO/z/H8z8z7Po0A3Ffd4g28bgEb5iH/glPIfQvto9CMvonQLLUjwqWEX3chxB6oo2xFeM+aR5i6OLjdAwQdSyDd2uRjEHaFeN2SVglHTvgxPeEaxM9AkqqSaIsOMTKCBmUJ7ZJaCc4TkPiQKkLnOeDLVCgR4bA2XKJGRadZrCQvYw4vANtGBsBkJipMcmZB/G0PS+No7f9ZUrSmGjm27oKAdc7hlfi07MeNS0HHmYtY/CDO4biOOYIOZpF6WYFaiTUyWbj3oQ7mchQjvy5hkdyx2iG9U8jlkKquGVxyg1amBK8KL4RG13nMbJZB5U5rV8jHmn7gw/DgenGQB6fUjD4uGf4UKOb+OQCfXtuFfc9V4AfVsfMLwb7yBAlRzkv4sxVXqDtRxncjoF6wtlfYLHx5vd5cupPQAAAAaZmNUTAAAAEUAAAAYAAAAGAAAAAQAAAAAAAEAFAAAneqxqAAAAZNmZEFUAAAARnjajVLPKwRhGH5mybIrLn6kKMVBWgkHN0rkx4UcXRBFOXBxdFJKlAtWe3Fwcd4k/gCSlMM6UFplI4vNqM2vTePZb2fGzM7OzD7TzPd9z/c87/vO+30SAB/GEMYz8sYGFLyiLV95IeJI0pLENkZQ5G6oojiIITxyVFjYCiqcDaWUhThK6GaOdK44BpwMEiWn+sqHBSTI9DlZwhT0GNZN+GIT/PaGBvzgFl4Ds8oQ42hHC0pyW6YoOGA5GjpFAzLPOZZQ+S8tEN9LRppEL3YpSOOBkneWGmFxAfRjHvVcy/g2/vo+xccoztGUUWb/FdleaNbhxRqpQ5v/rMEsYtxfNtNBUsM2lhD3jngvTGgluZ4l9KCRTYlw58Ra8DTpOY7ljJcwdErBGxYz90wyGa5Ry0fGDmZwh3uVfcIVtmixoIuRNlVJNCtUTuzR0CFmnzhzl5chxdQZRJnDBh59NsGWBdX5DaoNF8XGMMhXO7YY3zo3QwAf7EzeBj/beaGzsjgLR0OzuLMaUpYT0vEH2yF0qFx53McAAAAaZmNUTAAAAEcAAAAYAAAAGAAAAAQAAAAAAAEAFAEAaWdTAAAAAZ9mZEFUAAAASHjajZRLKERhFMd/nkMijyR5TFhQWCCykIWSsiMLsbFQykIkS7Y02bG0sJXySFFKNpRHiY3IwiOPmCw8kueM/4w7D9O9M3O+vnvOPd/5f+ee/zndGCAFO8dELQnc4WaJjGgBbQr3LCcDxEcDmFdwA3P8SN8wRk4kwKYC86Qz6WNb9icTpIYDTCqoxf9W7s14gM0aUIlLJQfLoCCTVuFxPIjUTo448ft26KZO3LUqn41bwUMkl3eeVHhApgzmPOuJaWoDRzHeZzMLJNLBiuFNo1+XnOqqChqpkeeCPc7YZ9kHrNKnuRkx/ex6Zngx8jUG3CXqgpthi1pjGeVLOdKDnTlc8kGBSXgi4+LykeLQg17l6AqaMrvYamdI1bh5pdq8iU3SxSzy/I8ph3ca/Cz9SbI4/xQzLjYEO+ZaA+nknF11/sussE7d5fA285vDaOZ2TQBPWUnSq5HDszXgW4Z9rzIt+fVJj+xZwz6j6F91poBm7XXDvhCl+ZEApbxx5QegHoQF2CjUaPnkUTsrPKBMO0Dlh7bFD+EXwN54ZXHSrK0AAAAaZmNUTAAAAEkAAAAYAAAAFwAAAAMAAAABAAEAFAAARsuOtwAAAZdmZEFUAAAASnjajZNLKERxFMZ/4zWU9yORBTHMRkLJxiNlZWGhlGxkpxCRlCzEUrJXNvLIwsprwcLaozx2CCmvxqsoeY3PdO81w8yYczudxz3f+Z/z/e+1AYP0Mk0fT4Qk4dzziZszukgMBVCh4kn6eZZ9Y4U2EoID6lTYJxtHB3vy3bjoDAbIUsm8FaUxzIfRIqCsa4s0r7iaF21VEGhl2KSbXK9TTrmgngyKlK/FQSwnOtNHxpUYwWbFkVx6tjGfc0apEhmpngMk0SwqvUqyBSmlSb3tFNLCgtgzoRtmQQRTCm8o9jt4LA2Mse+5LUtsDPCu2ygJQE0Oj+Kv0jdZox675pw+1HRyq3ftf/vMKu3weDGUa5A2hlgW7W6uafR38Ixepcu26i5+WLpjgiRzcm+J54oDyojSAOgLO5G95lA2gPSoW5dstuxsKF/utnj4votUAeb+L89X2ZLhP7DjvyjMy2+Wmn0Pcf7azw+gSrpm+MeiNeM/gEODXBr+kTQvOMBOJltW5JKmBAc4pXtW9Gr8K3/kC/6peAMvV5UTAAAAGmZjVEwAAABLAAAAGAAAABgAAAADAAAAAQABABQCAM3j/EEAAAGcZmRBVAAAAEx42o2TOyxkYRTHfyODyWQkNGI9spqdFY9o7EYhElrFyha2UmyrHpWCRCHRSBQrgiBRKNYgEq/EColCIbEoPDIKBYkNGuLt+s91Z7hr5t45X27O+c75/3O+87gefAywxAgpSxOGziKVqRJ6BV8wSacM8x2/G2FQUB9faGOGc9mXtBNwIoQEqrFsD1WM8sQeBckJDSL02DyNPLCZnOBjS5RvNl+fPBOsc8UBU3pD0E75pHdf2igV3IrywAYXZjsMjpmkS3V+fgF85cx8mDdOKaaaDNMqo1N5DOvMxwCF/NV1LGl/SqnnSIjQq8uv4RlE+JCQkM2son/UxzfiZUjO6XdgL3UcKvKPvP9DaSozOsaoBKilhV+scmMtz8dEqZd5JF26VT2KFRphnB+JS8tXeE46R/BzumlW/xx3q0OEn9KV0v2pbO4u92SZUzC0ua5SLljYKv6OtcSgNNuvBL9NK7qvJe4ZVpQhNraw7Gy3DEF15sSy982ldCQENMed+O1UX64zIbrz2/Hbtb5M5wo82tgi90KfAZqUdzp1Ss69AAAAGmZjVEwAAABNAAAAGQAAABcAAAACAAAAAQABABQBAEngQf0AAAGXZmRBVAAAAE542pWUzStEYRTGfz7GpJQINUghWSAxYytsULKxUZKFsqL8A2wslWJhIytkISwslCRfyUIzpJQQKSFFhHxfT7c708WdD+d2Ouc97/O87znnPd04IJFKdvjiHzKCwTldpMcGj5P6yeeZbHkBttllibPIpATe2cJNG3MiGvo+GCMz8j03PJBs+m5qGOBItGPyIpHGBOn8EelTZFk2BR+5TpRCHpWS90dsRSS/maahLGboMGu1Sbs2rqmwRer55Il1hpjn1qJescEhjUHIlEJPNNtIxbgsL55q+lnkVMcYjAcBSQyaJw2rBeEklQteKLCH6nStwR5pjgSPJsSg53fYbSY4+QeeRAOX2lkLvr5dXOpTqRWtp0p9ytL5PpFgQnfcOyWwyZsKRr0yQt8J0zSFKzFPgAXZHPM9WimX54o8cb2Cdsh6ZUedIfG/1i0aylnZO7PoGMSjs+et+X5VU2OQblHaLP9AzxZDYrXSVcs/0it5olPKNGcXIQoURaO4BAmEVtfSjGiUEul+aPVo/nsc5BsnLnO0qKGG/QAAABpmY1RMAAAATwAAABgAAAAYAAAAAwAAAAEAAQAUAgDNv13SAAABk2ZkQVQAAABQeNqNk80rhFEUxn8zhYh8Ng2REBM2FlNYCAv5DywolmLBVhb+AFHWNopSQhZkY6GGhXyEfJWUzxJlY/IV4vHOO68Xr3nn3E733HPPc+49zz3Xg5cgW7wTtwzwwTW9+OIFLAoQGQeM0UOFG+CMG4oYJMSTCZyiOBZgjRcyDMtDPo3MCHKnuv6VXgV0/fC0iYJTkZFEFSV/ASkcEf5181El2ePVuOA9S0paGd3ySCvYVB1NnFiAALva2WaDbBrINXxh9lXlWCSgVoB7WmxnFJJm2UGGuDAJ2Yw681jXcpb0GPRMKKL7e5nIvByX/1LarN3Vny4vI3KGHIIT6OdRoyhStF1C1Ol61wZ7VbJ8+KlWjWnK3snh31xzOuPrGbv0nNGWOWeadud7ZvHGiuZknsXaMB3U2NhykD6Th1LN4/F07o6aIlOzX4BJ9/CAwhZMO6xP5Shem90qnTLtY8rdAfXSZdM+UeE+N0CAB64sAE6tbQekqtQda3UrzYkNKJPuWasXoyFiytcHLXCn8hO/am9fWDftHAAAABpmY1RMAAAAUQAAABgAAAAXAAAAAwAAAAEAAQAUAABHAEvdAAABk2ZkQVQAAABSeNqNk0sohFEUx38zQ1iIPBOykIZJKQtRZGEvJStZ2chKpIgoa0rJwkLZecRCWXjNwkay0xQJJSKPYcorij7/mfnMGDPfmHO7nXPP9/+fc+6557MBlVzwRMJSh8E7k7gSJQzywZlIBjesMEDjf4R5QUuoZ0qFGYG1p6xxZFqQVtN20c0mn1pt1oQmEbYiPLW8iJJjRbAppsFQhK9Xnl128HHNOmMq0RGGQz4eculnPETIUBuypQ+VqUQnlHNXqGe2g4AKThRzlcwQJZcG0k3byQhHZkOufgCZbOjoVjYryWJCiMWww86MHF6qLAiFmoZ78iKdw6J4SI4CO+jU9Q2ao+Msyx0cklRq9D5djLLGo7y3tMRKPKdPRdIdvJnX9C8fsz8NsUXA0zVPx1STpJh2gc51pztO1WQL6VG0Puli6aVEJnefL72Av8kJEUoFWzftBw5ig+y/7HbtBdM+pezP/WIQ/L+OO0RIo+A/gpNXLk37LFBiXEKKHj9ct1c7Oz6hXNsTOn0GBiKGfAMTT3QRacc+9QAAABpmY1RMAAAAUwAAABkAAAAXAAAAAwAAAAEAAQAUAAB9dBhsAAABlmZkQVQAAABUeNqNkssrRVEUxn/eUa6QR0g3RZh7RIQBA0VGJCllIBNlwsBIKP8AJmYYYkYoGVAGFHklj0SEuAzUzev6nM65nXu7r7Vb56z9ne9bZ++1VhTQSC7zfBKxJfONh1OaiI1UUi/BGW49P1hlnBbiwkmGRO6ggFEOFf2va+1DWp9IM2acQzcbhqwrlCSdH1zk25BWleILZyjRhLLuk2hDeoVssalUD6wxSZW/JJZdUTZx2JBT43gn3Jj3O2eMNupIsygZ7Ag+Is8rclBLqhFl08OK0Yj/9UqMRYlnQYCLiiCHT6GZZW658IUH1B03NUFEOUr4S6U/XK5aXfkUwrJq41YjgXJN60O5ESVQpuvW0cAgi8r/pjpGBZJMSVKod7vGx+Nd78yRaVF8dYncqxOlQp9IYlaj88Ijl/6Xtlu/Mg4bhfWwFNlUb4uaZXTFo5JGYE4R1834meNgtGhb3ClfMONzigLXx1dSL7f+cqU5yw0vKVbt78z4Ul4QTpKgodzz7l7kaeEkJfID7+5LHhNY8geQFXgMIqA+bgAAABpmY1RMAAAAVQAAABkAAAAXAAAAAwAAAAEAAQAUAQCJpVtXAAABlWZkQVQAAABWeNqVlEsoRGEUx39D3s/YSQ02iKSwR0pNWchKFlasSNZKdpIFtiIbJTZSZiGRycJbSLFCeS0QeU15jb9r3Bncccf5+u55fOd/vu88ug6gmhaGmOIftMUrPsZxkRAeIE3uy7j19fHMDK2k20Ey5TogXkQn67xJu6ODiL8gDh5ZMrVUmjkVrP/vezaVS1GQnsiKQFWh74AGRtmhjCfTmsceHuYowcuu1rwe+4NGFHWMuCDLolGOr+XVqYsM3W/WNEYl9rFNjgnJUk4FCpJNHYNcm+BjYgMP7DOiVVs+P1KZdbPABS8qUBA1ci9TTYiso9hQ0Paf5kIeOCfJApDPqgCTVrF6dFBpSNGUUq5VQRsTmgsfByRbQXp1VCxey+23ml1pNlICfQlQNCcqgVPSudIc5tKwnrGmvr1ap9ikeF3+UXWHN9UeuWaKx4tPhwNwynHeL1+yH8oteMjrtUf98oEmwWEP+ZjdWb98pNY57SG53GiGPulQO9sOEqPEN03twqibDSTf+HF8kfdXz0x6B1MKeh6KQiN+AAAAGmZjVEwAAABXAAAAGAAAABcAAAAEAAAAAQABABQAAIPxLCQAAAGXZmRBVAAAAFh42o1STStEURh+7viYfJVSPga58pGFlViwouykyIZS1ha+/oBsfKysFIqF7GxklmQySsIkZCw0psFikhFDlAnj6bj3zr1j7p37ns553/uc93nvOc95JTRjGz4M4wY2bQlxjg/Mo84e4Q5hzOFH0E4whdp0hFcccC3HCDyIkfSNVRRaEY7xDocS56AHVyR5kGFOWGPCgO47E14iY2bpEppwiE+uAQ2rpGJBFmrhEc/hhj+ZNM6KIcNl14UE6vBhFCVGygzhJ1ZUrQiT6EcpZPRiARFBu6U4e8jW/+XLcBf9sdtY8oj6xdGYgPvwTGDQVJxl7m4aIRkPeENximQZW0z3Iz95Y4Jwt4iyqFs7RwcfdIMqxvn/mv+VFrnRSt9FCfQ6RTGNMvVCCSvgkaJwMSHAt1jBo0DD7LALCpLChpg6S59Lv2+nb3eZWEWfR+9On+5ii3uVOIJLszSH7kAS++fPrtkoUjpCJ+eOEofgVFUxJ9TjBfdKHOSstiY4UYFTDY2IBrQkNHCeaWhMvHVK+wXnpnsqgZYO7gAAABpmY1RMAAAAWQAAABgAAAAXAAAABAAAAAEAAQAUAABugh14AAABlWZkQVQAAABaeNqNk0srhGEUx3+DSBRFyRSNCEkkFJMVO0p8AKQsWMzCcuwsfAOSZGNlYeGyERulWFDDwqUphtxvk1sR04y/8c7FmNt5Ou85z3nO/7zPuTwmmljkkCFxkjSFFx+fTFCVHOCSN1pxCuRjlzEqEgGe2dPXRAcrfAj0hZ3UeIB1PGQaegbd3Ag0Hw/SI4f+sH0eDllGYrmbxFvU0MhB0FaIi3NGMfOi2h1xGwmqV8QrKsMsM/4SBJaDYQUJ+wMMMK3k29k0rLnYeNJ/8qmjmlpdEy60dzEYAPYpkpfeGNduVrm3VBwfDSFzJ48R6f+lSZ0uGzcyyMI1rxREcS7S+PjYJzvywCZzV3CXQxlW2eb8DXVT8j/SuA6skmUsqKShOrmVQ0F4lX4pmzv1uVQOG7SoLyc8aB2zreHxxOq5XTJdcieZuV2To0UyS3IpsbtZfdgw9HtVJAalBLVe5TNr6E5lYkoEaBOvGvqZBt2cCFCu6Tkz9FNxSXxABsV6oAF68L+LuICflxwCvIvTogO+AcMheSeEVUckAAAAGmZjVEwAAABbAAAAFwAAAA4AAAAEAAAAAQABABQAAPKb0H8AAAEcZmRBVAAAAFx42mNk0GQ4wHCdIROIiQJdDP8Y/jP8YpjEoEWM8isMnxlcGG4BtfxnuMDQwqCGX/lToCIGBkYGb4adDD+AWn4zlDMw4Va+H6iAA8pmZwhieAHUsoqBGZfy6UDpBCS+MMNFoEgZdsWMDDoMZxj+Mhgx3ISLSTHcBzpxFoMZMAAuMWwBYhSQCTTtMYMGkshcsMdh8BxDAYMEsoYGoOB7Bis4X5ChjiECqESBIRAYwG/Amh4xHGRYCFOQDRT4xxCLw8FWDK0Mxxn+ANXAQQDDWyA3kQFfkGxBFlBgeA6MMnEsSmUZNgIVX2PgQRXOBQoGwHn8DKpAZ+QyrABH33sGZXRTpgCFQR5WYdjA8AkpbN4B3Q4OGwDLSFpHN70W8wAAABpmY1RMAAAAXQAAABgAAAAWAAAABAAAAAEAAQAUAADXJWcDAAABi2ZkQVQAAABeeNqNk00oRGEUhp8RIVOSREOGTEPZyMJCdqxFWdiM2ElNWVpRFlNWCitZYMVOshoLMYUyESIU+UmK8TNs/F9vY2bMMNfMuX33nO/73vd0znvPtVDNErv0cEiKNswnBs+MUJUa4ZA7mjgWyWCTQSqTEa7x622hGS8vIn0yRf5/BB9vZIbjLNqUwGCVDHPChACdMfsCSWDQZwa3UMM6H9TGqFSiji4Zp45XdljQ+mXdyngRp9FkSILIs0UvRfGUAR3fUx/d59FPu0B2WiV3IEQ7Z1lyZEcgPSF9XCZl1+NhTYUbKj1qrdzqoMtUnFHdLogcY2Vc8URhAnAJs4IfYP194dZxS3SXi0PFuJnR4BgEcf7NNKaLBnkHczzG6BRkCFukoR+z6isHKVbzPtH2OZE+AX2TDbZ5T9SWS7k88umi+FOZ20UR7PI58vPJ4TblXQnHN+yZwdKiUYf6mQ7HR1TEK56I0KjlDcdnGnhbMoKTB83Lt51qlf9PyKRUUxmxgJbJX/cFGE150h8UTg0AAAAaZmNUTAAAAF8AAAAXAAAADQAAAAQAAAABAAEAFAAA47oblQAAAQpmZEFUAAAAYHjaY2TQZdjPcIEhg+EOA1FgCsN/IPzBMIFBnRjl9xleM7Qx/ANrOsfQREjTe4YzQFKKIYdhD8NPoJZ/DAsZhHArP8bwm4EdyuZg8GM4D9RyiIEZl/K5QOkEJD4j0Jb/DCXYFTMyGDCcYPjLYMRwEy4mBfTPI6Axpgx/GC4ybGG4hKolA2jaYwYNJJH5YI/D4DmGQgYJZA31QMH3DFZwvgBDHUMU0BZ5hkCGSQxvwJoeMRxlOAxTkAMU+MMQg8PBVsCgPs7wDhgocBAINP8/Qyze6NyCLKDA8ILhM6oroUCWYQ1Q8Q0GHlThXKBgAJzHz6AKdEYuwwpgEvnP8JFBjYEBAPpnUQ7C9pg6AAAAGmZjVEwAAABhAAAAGAAAAA4AAAAEAAAAAQABABQAAF+8XKoAAAEmZmRBVAAAAGJ42mNkMGXYxjCDoYnhNwORYAbDfyC8zBDHIEachocMzxk6GP6BtZ1haGRQI6ThA8NJICnNkMuwl+EnUNNfhrkMgvg0HAO6nhvK5mQIADruP8MBBmbcGuYBFVQj8ZkY9gNFinEpZ2QwYDgBVGQMNBkGpBnuA302Fxh+fxguMmxhuISuKR1o4mMGdSSRReAggMFzDAUMEqhaaoHC7xks4XxhhjqGMGAwyzMEMkxieAPW9ojhKMMhoC+hIBMo9IchBoezrRjaGI4Dw+8/gyFC2B9ox39g9OECU4GyW4GakYACwwuGz+iuBQNZhjVA5bcYeNAlcoHCAXAeP4Mq0DG5DCsYfgDFPzFoYJo0BShhA6RVGDYAFSDC6SNDJzCwwQAAa3RaNqC90Q4AAAAaZmNUTAAAAGMAAAAXAAAADAAAAAQAAAABAAEAFAAAWTOoHAAAAPBmZEFUAAAAZHjaY2SwYNjMMI2hheE3A1FgLsN/IDzPEMUgRozyxwxPGLoY/oE1nWaoZ1DBr/wjwzEgKcOQz7Cf4RdQy1+gfQK4lR8DupobyuZkCGC4DNSyj4EZl/I5QOlqJD4Tw0qgSD52xYwMegwngUoMGa7BxXgYXgH9M4/BlOEPw0WGLQyXULWkAk17xKCOJLIQ7HEYPMdQwCCOrKEWKPiewRzOF2aoYwgDBqw8QyDDJIY3YE0PGe4yHIQpyAIK/GOIxeFgK4Y2oJP/AtXAQSDDWyA3EWcITgHKbkUWUGB4zvAZ1ZVQIAMOrVsMPAAIpUl1+bIKBAAAABpmY1RMAAAAZQAAABkAAAAPAAAAAwAAAAEAAQAUAQAB2YJLAAABPGZkQVQAAABmeNqNkjtLA1EQhb+QJmKQIPhAgwRUtFRBhOiPMI2FxMpOCEmtYGmh3WJjp51io6CdIMHCRyCgYBpRiCA+SBAfiGg0OSy6u7jZmLnF7MyZc3fumfEBo2xjsECJum2Nsk6WSVrqpdxywxLfJvGEebr/I/h440g+TJJ9PkQrsUKoNinDJ40/3w3EyIm2h78WZVUlc47Yz6YySe+2YJBD+SHOrWwT9+R11bCaPGWHMzdxWrde0+dS8fdkSdH2lzQroMiIFTdLuQla6dLbDAomMc8laQI2acbUKu7RflSjPuZLNQNOIMajUlOeMhlCd83XOyzCHS+0VykPsyHCBUE3lBAwbkUherWBCdZ5V/6V/mo/XxYUle9hi2eHZk8s0mnPxbYgDwI7VHLAmLbgSloVpFNG07H2vAJfaGUwsD2/EwAAABpmY1RMAAAAZwAAABkAAAAXAAAAAwAAAAEAAQAUAAB+vzMrAAABjWZkQVQAAABoeNqNkkkoRVEYx3/PkKkQoWSel6QsrCxYoyTJzsJK7JRiYSE7vd7KDlmQLNgZFijJkChDKfJIyBNRyPzvut13Pa73vtPpG3/nfvc7xwVUMYmbAd4IWcb41FqniZRQkStOGDSwT9boIS8Y4OKRZelMOlnkVdgbQyT+D23yQoxpx9LAvrAFwv9DhlXSZfPDmVKkw7ktKGNVupQDKxqv//PqqHI+2GGG3d9gq049pcAWGTXH8b229J9pgVC3EjdUWH4SvTSSShb1ePAZoJdjloj2Q23GrJod2q+kXxfwrpoie6KWW4VaHMfkUbYvMJjDJQ+/u5ZkMCFg1hhXgLQrUWd5CRSqpXbGeVbcbf8Pv7iVqpQuZJp728zOqbHfi18iudCTSVfJisB9TcindcSGbsfhnbeouF86Qle4EdqbnhOSLR0nPRMKkK6zl0z7mj2nsrAfbbkYMe1D8v8aaCBSrT1v2l6i9NWgSDF3nJn2iXZuMCRKT3DL8nzaycGQEu1ty3syRv2nfAG5/3mGpcodXwAAABpmY1RMAAAAaQAAABkAAAANAAAAAwAAAAEAAQAUAACwoeAuAAABB2ZkQVQAAABqeNpjZGBgcGZYxdDF0M3wj4FosJLhPxCeZAhjECZOAxPDO4b7DBPB2v4zHGeoYVAkrOUXw0EgLcdQBKR/A7X9YZjKwIdf0zmGnwwcUDYXQyjDNaC2XUCj8IBFQCVlSHxmhjVAkWxcyhmB2JDhGJA2ZLgOF+VjeM1wj2EhgzFQ6wWGLQyXMDUmAaUeMaggiSyBBgcEnmMoYBBH11QBlHjLYArnCzPUAQNdAhgogQyTGd7ANR+E+xoI0sFhFYnD+VYMDQwrwJpUkSUCGN4DhWJwBtMkoGwzuqACw0uGzwxiWJTLgNPILnBwoYE8oEQAnCcAdIY1Qy7QST+A4pMg/gAAodxPKwH8AyIAAAAaZmNUTAAAAGsAAAASAAAADQAAAAMAAAABAAEAFAAA98Co6wAAAN1mZEFUAAAAbHjaY2RgYDBhmM6wiqGX4R8DHrCG4S/Df4ZjDGEMQriUMDF8YrjDMAWoDASPM1QzKGIqYmb4xbAPSMszFDEcZPgNVPibYSoDL7qy8wzfGNihbC6gpdeACncAbUABi4GCZShmrweKZCMEGIHYEOgSEHkdLirA8JLhLsMiBmOg4gsMmyCCSUDOIwYVJNOWQj0CgVBQAWS+ZTCFKxIGWqcLdKEcgz/DZITedKCyPwxRDARAAMN7oMIYQsoUGF4wfGYQxwxKZPCB4SfQDUcZbsB9KcugyRAAAM+jPZaw4UfAAAAAGmZjVEwAAABtAAAAAQAAAAEAAAAAAAAAAAABABQAANB+o2MAAAAPZmRBVAAAAG542mNkYAAAAAYAApt4PDkAAAAaZmNUTAAAAG8AAAABAAAAAQAAAAAAAAAAAAEAFAAAPehwigAAAA9mZEFUAAAAcHjaY2RgAAAABgACflEC2wAAABpmY1RMAAAAcQAAAAEAAAABAAAAAAAAAAAAAQAUAADR6ceaAAAAD2ZkQVQAAAByeNpjZGAAAAAGAAKSapxEAAAAGmZjVEwAAABzAAAAAQAAAAEAAAAAAAAAAAABABQAADx/FHMAAAAPZmRBVAAAAHR42mNkYAAAAAYAAn1XOaQAAAAaZmNUTAAAAHUAAAABAAAAAQAAAAAAAAAAAAEAFAAA0bVmCQAAAA9mZEFUAAAAdnjaY2RgAAAABgACkWynOwAAAABJRU5ErkJggg==) 50%/100% 100% no-repeat alpha}.fLNFyq_runningWhaleStill{display:none}}}" },
		"src/client/flow/pending-bubbles.module.css": { text: () => ".i71NNW_userRow{flex-direction:column;align-items:flex-end;gap:6px;display:flex}.i71NNW_actions{height:calc(28px + var(--dsh-content-font-delta,0px));align-items:center;gap:8px;display:flex}.i71NNW_timeStart{font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));color:var(--dsw-alias-label-tertiary);white-space:nowrap;padding-right:12px}.i71NNW_timeEnd{font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(24px + var(--dsh-content-font-delta,0px));color:inherit;white-space:nowrap}@media (hover:hover){[data-actions-reveal=hover] .i71NNW_actions,:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering]):has(~:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering])) .i71NNW_actions{opacity:0;transition:opacity 80ms}[data-actions-reveal=hover]:hover .i71NNW_actions,[data-actions-reveal=hover]:focus-within .i71NNW_actions,:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering]):has(~:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering])):hover .i71NNW_actions,:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering]):has(~:is([data-chat-flow-kind=user],[data-chat-flow-kind=steering])):focus-within .i71NNW_actions,[data-actions-reveal=hover] .i71NNW_actions:has([data-action-ongoing]){opacity:1}}.i71NNW_action{width:calc(28px + var(--dsh-content-font-delta,0px));height:calc(28px + var(--dsh-content-font-delta,0px));border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-tertiary);cursor:pointer;background:0 0;border:none;justify-content:center;align-items:center;padding:6px;display:inline-flex}.i71NNW_action svg{width:calc(15px + var(--dsh-content-font-delta,0px));height:calc(15px + var(--dsh-content-font-delta,0px))}.i71NNW_actions[data-clock=end] .i71NNW_action svg{width:calc(16px + var(--dsh-content-font-delta,0px));height:calc(16px + var(--dsh-content-font-delta,0px));flex:none}@media (hover:hover){.i71NNW_action:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}" },
		"src/client/rows/AutoRetryNodeView.module.css": { text: () => "[data-disclosure-row].CEIywa_retryRow{height:auto;min-height:calc(24px + var(--dsh-content-font-delta,0px));align-items:flex-start}[data-disclosure-row] .CEIywa_retryLeading{margin-top:4px}[data-disclosure-row] .CEIywa_retryTitle{font-size:var(--dsh-content-font-size-secondary,13px);white-space:normal;overflow-wrap:anywhere;flex:0 auto;min-width:0}.CEIywa_retrySeparator{background:var(--dsw-alias-label-caption);border-radius:1px;flex:none;align-self:center;width:2px;height:2px;margin:0 8px}.CEIywa_retryProgress{overflow-wrap:anywhere;min-width:0;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px))}.CEIywa_retryBesideGroups [data-disclosure-row] .CEIywa_retryTitle,.CEIywa_retryBesideGroups .CEIywa_retryProgress{font-size:var(--dsh-content-font-size,14px)}.CEIywa_retryDetails{padding-left:calc(22px + var(--dsh-content-font-delta,0px));color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(18px + var(--dsh-content-font-delta-secondary,0px));gap:2px;margin-top:2px;display:grid}.CEIywa_retryDetailLabel{color:var(--dsw-alias-label-secondary)}" },
		"src/client/rows/ContextBody.module.css": { text: () => "._3GVj2q_text{color:var(--dsw-alias-label-secondary);font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;margin:0}._3GVj2q_fields{border-top:.5px solid var(--dsw-alias-border-l2);flex-direction:column;gap:2px;margin:8px 0 0;padding-top:8px;display:flex}._3GVj2q_field{gap:8px;min-width:0;display:flex}._3GVj2q_fieldKey{min-width:96px;color:var(--dsw-alias-label-caption);flex:none}._3GVj2q_fieldValue{min-width:0;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;flex:auto;margin:0}._3GVj2q_files{flex-wrap:wrap;gap:4px 12px;margin:0 0 8px;padding:0;list-style:none;display:flex}._3GVj2q_file{align-items:baseline;gap:6px;min-width:0;display:flex}._3GVj2q_filePath{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}._3GVj2q_fileAction{color:var(--dsw-alias-label-caption)}._3GVj2q_catalogNotice{color:var(--dsw-alias-label-caption);margin:0 0 6px}._3GVj2q_entries{flex-direction:column;gap:4px;margin:0;padding:0;list-style:none;display:flex}._3GVj2q_entry{gap:8px;min-width:0;display:flex}._3GVj2q_entryName{color:var(--dsw-alias-label-secondary);flex:none}._3GVj2q_entryDescription{min-width:0;color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;flex:auto;overflow:hidden}._3GVj2q_sections{flex-direction:column;gap:8px;margin:0;display:flex}._3GVj2q_section{flex-direction:column;gap:2px;min-width:0;display:flex}._3GVj2q_sectionName{color:var(--dsw-alias-label-caption)}._3GVj2q_sectionText{color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere;margin:0}._3GVj2q_sectionNotice{color:var(--dsw-alias-label-caption);white-space:pre-wrap;overflow-wrap:anywhere;margin:0}._3GVj2q_relaySender{color:var(--dsw-alias-label-caption);overflow-wrap:anywhere;margin:0 0 6px}._3GVj2q_recalls{flex-direction:column;gap:2px;margin:0 0 8px;padding:0;list-style:none;display:flex}._3GVj2q_recall{gap:8px;min-width:0;display:flex}._3GVj2q_recallLabel{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}._3GVj2q_recallCounts{color:var(--dsw-alias-label-caption);flex:none}" },
		"src/client/rows/ContextInjectionRow.module.css": { text: () => ".tSKgEa_root{min-width:0}.tSKgEa_root[data-open]{padding-bottom:4px}.tSKgEa_chevron{color:var(--dsw-alias-label-secondary)}.tSKgEa_sep{background:var(--dsw-alias-label-caption);border-radius:1px;flex:none;width:2px;height:2px;margin:0 8px}.tSKgEa_source{min-width:0;color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));text-overflow:ellipsis;white-space:nowrap;flex:none;overflow:hidden}.tSKgEa_summary{min-width:0;color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));text-overflow:ellipsis;white-space:nowrap;flex:auto;overflow:hidden}.tSKgEa_body{box-sizing:border-box;width:calc(100% - 22px - var(--dsh-content-font-delta,0px));max-height:141px;margin:4px 0 0 calc(22px + var(--dsh-content-font-delta,0px));border-radius:var(--dsw-radius-md);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-tertiary);font:400 11px/16px var(--ds-font-family-code);border:none;padding:10px 16px 12px 12px;overflow:auto}.tSKgEa_toolChanges{white-space:nowrap}" },
		"src/client/rows/TurnTriggerNodeView.module.css": { text: () => ".rSIBGa_root{border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-turn-trigger-bg,var(--dsw-alias-markdown-code-block));min-width:0;transition:background-color .1s}@media (hover:hover){.rSIBGa_root:hover{background:var(--dsw-alias-turn-trigger-bg-hover,var(--dsw-alias-interactive-bg-hover))}}.rSIBGa_header{width:100%;color:var(--dsw-alias-label-tertiary);font:inherit;text-align:left;cursor:pointer;background:0 0;border:0;align-items:center;gap:10px;padding:12px 16px;transition:color .1s;display:flex}@media (hover:hover){.rSIBGa_header:hover{color:var(--dsw-alias-label-secondary)}}.rSIBGa_icon{color:inherit;flex:none;display:inline-flex}.rSIBGa_continuation{min-width:0;color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));overflow-wrap:anywhere;align-items:center;gap:6px;padding:2px 0;display:flex}.rSIBGa_title{overflow-wrap:anywhere;min-width:0;font-size:var(--dsh-content-font-size,14px);flex:1}.rSIBGa_time{color:inherit;font:var(--dsw-font-xxs-12);flex:none;margin-left:auto}.rSIBGa_chevron,.rSIBGa_openChevron{color:inherit;flex:none}.rSIBGa_openChevron{transform:rotate(180deg)}.rSIBGa_body{padding:0 16px 12px 40px}.rSIBGa_explanation{color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxs-12);margin:8px 0}.rSIBGa_content{white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;font:var(--dsw-font-xxs-12);overflow:auto}@media (prefers-reduced-motion:reduce){.rSIBGa_root,.rSIBGa_header{transition:none}}" },
		"src/client/settings-card.module.css": { text: () => ".nMcTHa_stack{flex-direction:column;gap:0;display:flex}.nMcTHa_saveError{color:var(--dsw-alias-state-error-primary);margin:0;font-size:12px;font-weight:400;line-height:1.5}.nMcTHa_row{align-items:center;gap:8px;padding:12px 0;display:flex}.nMcTHa_rowText{flex-direction:column;flex:1;gap:6px;min-width:0;padding-right:48px;display:flex}.nMcTHa_title{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:19.5px}.nMcTHa_desc{color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:400;line-height:18px}.nMcTHa_gated{color:var(--dsw-alias-label-dimmed)}.nMcTHa_selector{border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);height:36px;font:inherit;color:var(--dsw-alias-label-primary);cursor:pointer;border:none;align-items:center;gap:12px;padding:0 14px;font-size:13px;font-weight:500;line-height:19.5px;display:inline-flex}.nMcTHa_selector:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.nMcTHa_selector:disabled{cursor:default;opacity:.5}.nMcTHa_chevron{flex:none}.nMcTHa_section{min-width:0;padding:16px 0}.nMcTHa_section>:last-child{margin-bottom:-12px}.nMcTHa_rule{border-top:.5px solid var(--dsw-alias-border-l2);flex:none;margin:0}.nMcTHa_heading{color:var(--dsw-alias-label-primary);margin:0;font-size:13px;font-weight:600;line-height:1.5}.nMcTHa_heading.nMcTHa_gated{color:var(--dsw-alias-label-dimmed)}.nMcTHa_fieldSlot{min-width:0}.nMcTHa_hintRow{justify-content:space-between;align-items:center;gap:12px;min-width:0;margin:-6px 0 12px;display:flex}.nMcTHa_hintText{min-width:0;color:var(--dsw-alias-label-tertiary);flex:1;font-size:12px;font-weight:400;line-height:1.5}.nMcTHa_warnBadge{color:var(--dsw-alias-state-warn-primary);flex:none;align-items:center;gap:4px;font-size:12px;font-weight:400;line-height:1.5;display:inline-flex}.nMcTHa_fieldGated label,.nMcTHa_fieldGated .nMcTHa_hintText{color:var(--dsw-alias-label-dimmed)}.nMcTHa_fieldGated input{opacity:.5;cursor:default}" },
		"src/client/tool/toolviews/CordisDefineRow.module.css": { text: () => "._1onH8G_card{flex-direction:column;display:flex}._1onH8G_card ._1onH8G_title,._1onH8G_card ._1onH8G_chevron{color:var(--dsw-alias-state-business-primary)}._1onH8G_title{flex:none;font-size:14px;font-weight:500;line-height:24px}._1onH8G_row{gap:0}._1onH8G_separator{background:var(--dsw-alias-state-business-primary);border-radius:1px;flex:none;width:2px;height:2px;margin:0 8px}._1onH8G_name{text-overflow:ellipsis;white-space:nowrap;max-width:40%;color:var(--dsw-alias-label-secondary);flex:none;font-size:14px;line-height:24px;overflow:hidden}._1onH8G_purpose{text-overflow:ellipsis;white-space:nowrap;min-width:0;color:var(--dsw-alias-label-tertiary);flex:auto;margin-left:8px;font-size:13px;line-height:24px;overflow:hidden}._1onH8G_errorSummary{text-overflow:ellipsis;white-space:nowrap;min-width:0;color:var(--dsw-alias-state-error-primary);flex:auto;font-size:14px;line-height:24px;overflow:hidden}._1onH8G_requestError{text-overflow:ellipsis;white-space:nowrap;max-width:40%;color:var(--dsw-alias-state-error-primary);flex:none;margin-left:8px;font-size:12px;line-height:24px;overflow:hidden}._1onH8G_readout{flex:none;align-items:center;margin-left:8px;display:inline-flex}._1onH8G_panelHint{color:var(--dsw-alias-label-caption);margin:4px 0 2px 4px;font-size:11px;line-height:16px}._1onH8G_statusLabel{color:var(--dsw-alias-label-caption);font-size:12px;line-height:24px}._1onH8G_approvalPrompt{text-overflow:ellipsis;white-space:nowrap;max-width:40%;color:var(--dsw-alias-label-secondary);flex:none;margin-left:8px;font-size:12px;line-height:24px;overflow:hidden}._1onH8G_notice{text-overflow:ellipsis;white-space:nowrap;max-width:40%;color:var(--dsw-alias-label-caption);flex:none;margin-left:8px;font-size:12px;line-height:24px;overflow:hidden}._1onH8G_switch{height:22px;padding:0 8px;font-size:12px}._1onH8G_card[data-terminal] ._1onH8G_title,._1onH8G_card[data-terminal] ._1onH8G_name,._1onH8G_card[data-terminal] ._1onH8G_purpose,._1onH8G_card[data-terminal] ._1onH8G_statusLabel{color:var(--dsw-alias-label-caption)}._1onH8G_card[data-terminal] ._1onH8G_separator{background:var(--dsw-alias-label-caption)}._1onH8G_bodyWrap{flex-direction:column;display:flex}._1onH8G_sourceCard{flex-direction:column;margin:4px 0 4px 4px;display:flex}._1onH8G_sourceTabs{border-bottom:.5px solid var(--dsw-alias-border-l2);height:32px;display:flex}._1onH8G_sourceTab{color:var(--dsw-alias-label-tertiary);cursor:pointer;font:var(--dsw-font-xs-13);background:0 0;border:0;padding:0 10px;position:relative}@media (hover:hover){._1onH8G_sourceTab:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}._1onH8G_sourceTab:disabled{cursor:default;opacity:.4}._1onH8G_sourceTabActive{color:var(--dsw-alias-state-business-primary)}._1onH8G_sourceTabActive:after{background:var(--dsw-alias-state-business-primary);content:\"\";border-radius:1px 1px 0 0;height:2px;position:absolute;bottom:0;left:10px;right:10px}._1onH8G_sourceTab:focus-visible{outline:1px solid var(--dsw-alias-state-business-primary);outline-offset:-1px}._1onH8G_sourcePanel{max-height:260px;overflow:auto}._1onH8G_sourceCode{margin:0}._1onH8G_codeSection{flex-direction:column;max-height:260px;margin:4px 0 4px 4px;display:flex;overflow:auto}._1onH8G_sectionLabel{color:var(--dsw-alias-label-caption);text-transform:uppercase;letter-spacing:.04em;flex:none;padding:2px 0;font-size:11px;font-weight:500;line-height:16px}._1onH8G_output{border:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-markdown-code-block);white-space:pre-wrap;overflow-wrap:anywhere;font:var(--dsw-font-markdown-code-block-small);color:var(--dsw-alias-label-secondary);border-radius:8px;margin:0;padding:8px 10px}._1onH8G_output[data-error]{color:var(--dsw-alias-state-error-primary)}._1onH8G_visuallyHidden{clip:rect(0 0 0 0);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}" },
		"src/client/tool/toolviews/PresentRow.module.css": { text: () => ".CORXCa_summary{min-width:0;color:inherit;align-items:center;gap:8px;margin-left:8px;font-size:12px;display:flex}.CORXCa_summary>:first-child{flex-shrink:0}.CORXCa_paths{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.CORXCa_output{border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;padding:12px;font-size:12px}" },
		"src/client/tool/toolviews/SkillRow.module.css": { text: () => ".qxAAmq_card{flex-direction:column;display:flex}.qxAAmq_separator{background:var(--dsw-alias-label-caption);border-radius:1px;flex:none;width:2px;height:2px;margin:0 8px}.qxAAmq_summary{text-overflow:ellipsis;white-space:nowrap;min-width:0;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));flex:auto;overflow:hidden}.qxAAmq_errorSummary{color:var(--dsw-alias-state-error-primary)}.qxAAmq_stoppedSummary{color:var(--dsw-alias-state-warn-label)}.qxAAmq_bodyWrap{flex-direction:column;display:flex}.qxAAmq_instructionsCard{border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-markdown-code-block);flex-direction:column;max-height:260px;margin:4px 0 4px 4px;display:flex;overflow:hidden}.qxAAmq_instructionsHeader{border-bottom:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-markdown-code-block-banner);color:var(--dsw-alias-label-caption);text-transform:uppercase;letter-spacing:.04em;flex:none;padding:8px 12px;font-size:11px;font-weight:500;line-height:16px}.qxAAmq_instructions{white-space:pre-wrap;overflow-wrap:anywhere;min-height:0;font:var(--dsw-font-markdown-code-block-small);color:var(--dsw-alias-label-secondary);margin:0;padding:10px 12px 12px;overflow:auto}.qxAAmq_instructions[data-error]{color:var(--dsw-alias-state-error-primary)}.qxAAmq_instructions::-webkit-scrollbar-thumb{border-radius:var(--dsw-radius-sm);background-clip:padding-box;border:2px solid #0000}.qxAAmq_instructions::-webkit-scrollbar-track{margin:6px 0}.qxAAmq_visuallyHidden{clip:rect(0 0 0 0);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}" }
	} })
});

//# sourceMappingURL=client.js.map