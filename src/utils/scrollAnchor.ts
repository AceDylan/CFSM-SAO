/** 资源水位直达详情页的哪张卡片（`#/server/:id?focus=disk`）。 */
export type ChartFocus = "cpu" | "ram" | "disk";

export function parseChartFocus(value: string | null | undefined): ChartFocus | null {
  return value === "cpu" || value === "ram" || value === "disk" ? value : null;
}

export interface ScrollAnchorOptions {
  /** 跟住多久（毫秒）：期间布局变化（骨架换成真图、图表撑开）就重新对齐。 */
  holdMs?: number;
  win?: Window;
  /** 顶部被遮住的高度（独立打开时的吸顶导航条；内嵌在 Hub 里没有）。 */
  topInset?: () => number;
}

const RELEASE_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** 把卡片放到视口上部三分之一处（放不下就贴着顶部留 12px）。 */
export function anchorScrollTop(rect: { top: number; height: number }, scrollY: number, viewport: number, inset: number): number {
  const room = viewport - inset;
  const gap = Math.max(12, Math.min(96, (room - rect.height) / 3));
  return Math.max(0, Math.round(rect.top + scrollY - inset - gap));
}

/**
 * 滚到 element 并在 holdMs 内跟住它：数据加载完以后的渲染（图表量尺寸、上面的面板变高）会把它挤走，
 * 每次布局变化都重新对齐。用户自己一动（滚轮 / 触摸 / 点击 / 按键）立刻放手，不跟人抢。
 * 用 window.scrollTo 而不是 scrollIntoView：内嵌在 Hub 里时只滚本框，不带着外层页面一起滚。
 * 返回放手函数。
 */
export function anchorScroll(element: Element, { holdMs = 2500, win = window, topInset = () => 0 }: ScrollAnchorOptions = {}): () => void {
  let released = false;
  let observer: ResizeObserver | null = null;

  const align = () => {
    if (released || !element.isConnected) return;
    const top = anchorScrollTop(element.getBoundingClientRect(), win.scrollY, win.innerHeight, topInset());
    if (Math.abs(win.scrollY - top) > 1) win.scrollTo({ top, behavior: "auto" });
  };

  const release = () => {
    if (released) return;
    released = true;
    observer?.disconnect();
    win.clearTimeout(timer);
    for (const type of RELEASE_EVENTS) win.removeEventListener(type, release, true);
  };

  for (const type of RELEASE_EVENTS) win.addEventListener(type, release, { capture: true, passive: true });
  const ResizeObserverImpl = (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  if (ResizeObserverImpl) {
    observer = new ResizeObserverImpl(() => align());
    observer.observe(win.document.body);
    observer.observe(element);
  }
  const timer = win.setTimeout(release, holdMs);
  align();
  return release;
}
