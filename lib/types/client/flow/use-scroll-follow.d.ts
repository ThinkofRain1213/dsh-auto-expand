/** 滚动位置、调用方给出的下限与视口高度；原始测量使用物理下限。 */
export interface ViewportMetrics {
    readonly top: number;
    readonly floor: number;
    readonly height: number;
}
/**
 * 读取一个滚动容器，不测量其子元素。
 * @param element - 滚动元素。
 * @returns 当前位置与范围。
 */
export declare function scrollMetrics(element: HTMLElement): ViewportMetrics;
/** 一个滚动容器的跟随意图；原生动画进度不算读者移动。 */
export declare class ScrollFollow {
    private following;
    private readonly threshold;
    private static readonly owners;
    private target;
    private sampledTop;
    /**
     * @param following - 初始跟随意图。
     * @param threshold - 距底部可接受的距离（像素）。
     */
    constructor(following: boolean, threshold: number);
    /**
     * 找到已挂载的控制器，用于阅读位置补偿。
     * @param element - 可选的跟随所有者所在的滚动容器。
     * @returns 其控制器（若已绑定）。
     */
    static forElement(element: HTMLElement): ScrollFollow | undefined;
    /**
     * 与同一滚动容器的阅读位置补偿共享此控制器。
     * @param element - 被拥有的滚动容器。
     * @returns 卸载或关闭时解除关联。
     */
    bind(element: HTMLElement): () => void;
    /**
     * 独立于当前偏移量暴露跟随意图。
     * @returns 内容增长时是否应跟随底部。
     */
    get active(): boolean;
    /**
     * 在接受读者输入前暴露未完成的原生运动。
     * @returns 原生跟随动画是否有未完成的目标。
     */
    get animating(): boolean;
    /**
     * 使用此滚动容器自己的容差判定到达底部。
     * @param metrics - 当前滚动几何。
     * @returns 位置是否在跟随阈值内。
     */
    nearBottom(metrics: ViewportMetrics): boolean;
    /**
     * 提交调用方拥有的跟随决策，不移动滚动容器。
     * @param active - 外部提交的跟随意图。
     */
    setFollowing(active: boolean): void;
    /** 将下一次可见布局采纳为新的阅读位置。 */
    reset(): void;
    /**
     * 在原生动画期间保留意图的同时采纳已交付的滚动。
     * @param metrics - 当前几何。
     * @param movedByReader - 调用方归因；省略时比较上次采样位置。
     * @returns 更新后的跟随意图。
     */
    sample(metrics: ViewportMetrics, movedByReader?: boolean): boolean;
    /**
     * 结算原生滚动；偏离目标的停止会释放跟随意图。
     * @param metrics - scrollend 时实际交付的几何。
     * @returns 完成或中断原生运动后的跟随意图。
     */
    settle(metrics: ViewportMetrics): boolean;
    /**
     * 立即定位并采纳结果跟随意图。
     * @param element - 滚动元素。
     * @param metrics - 定位前的几何。
     * @param top - 请求的偏移量，被钳制到已测量范围。
     * @returns 定位后的几何。
     */
    jump(element: HTMLElement, metrics: ViewportMetrics, top: number): ViewportMetrics;
    /**
     * 跟随已测量的底部，对平滑请求尊重减少动效偏好。
     * 平滑请求保留未完成目标；立即跟随更新会在内容改变底部时重定目标。
     * 容差内的定位在无未完成动画时立即执行。
     * @param element - 滚动元素。
     * @param metrics - 当前几何。
     * @param behavior - 内容增长的动画方式，或已在动画时立即定位。
     * @returns 当前几何；平滑请求在原生滚动交付前保留起始位置。
     */
    toBottom(element: HTMLElement, metrics: ViewportMetrics, behavior: 'instant' | 'smooth'): ViewportMetrics;
    /**
     * 在读者手势前取消原生运动；只有后续实际移动才改变跟随意图。
     * @param element - 滚动元素。
     * @param metrics - 中断时的位置。
     */
    interrupt(element: HTMLElement, metrics: ViewportMetrics): void;
}
/**
 * 保留一个独立的跟随控制器，滚动采样不触发 React 更新。
 * @param initial - 初始跟随意图。
 * @param threshold - 距底部可接受的距离（像素）。
 * @returns 由调用方的滚动与尺寸处理器共享的稳定控制器。
 */
export declare function useScrollFollow(initial: boolean, threshold: number): ScrollFollow;
