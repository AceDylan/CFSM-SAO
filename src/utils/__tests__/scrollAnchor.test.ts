// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anchorScroll, anchorScrollTop, parseChartFocus } from "@/utils/scrollAnchor";

describe("parseChartFocus", () => {
  it("accepts only the three resource cards", () => {
    expect(parseChartFocus("disk")).toBe("disk");
    expect(parseChartFocus("cpu")).toBe("cpu");
    expect(parseChartFocus("ram")).toBe("ram");
    expect(parseChartFocus("swap")).toBeNull();
    expect(parseChartFocus(null)).toBeNull();
  });
});

describe("anchorScrollTop", () => {
  it("puts the card in the upper third, below the sticky nav", () => {
    // 卡片在文档 1200px 处、高 300，视口 900，导航 56：留白 = (844 - 300) / 3 ≈ 181 → 封顶 96。
    expect(anchorScrollTop({ top: 1200, height: 300 }, 0, 900, 56)).toBe(1200 - 56 - 96);
    expect(anchorScrollTop({ top: 200, height: 300 }, 1000, 900, 0)).toBe(1200 - 96);
  });

  it("keeps a tall card flush with a small gap, and never scrolls above the top", () => {
    expect(anchorScrollTop({ top: 500, height: 2000 }, 0, 800, 0)).toBe(500 - 12);
    expect(anchorScrollTop({ top: 20, height: 100 }, 0, 800, 0)).toBe(0);
  });
});

describe("anchorScroll", () => {
  let observers: Array<{ callback: () => void; disconnected: boolean }>;
  let cardTop: number;
  let scrollY: number;
  const scrollTo = vi.fn((options: ScrollToOptions) => {
    scrollY = options.top ?? scrollY;
  });

  beforeEach(() => {
    vi.useFakeTimers();
    observers = [];
    cardTop = 1500;
    scrollY = 0;
    scrollTo.mockClear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        entry = { callback: () => {}, disconnected: false };
        constructor(callback: () => void) {
          this.entry.callback = callback;
          observers.push(this.entry);
        }
        observe() {}
        disconnect() {
          this.entry.disconnected = true;
        }
      },
    );
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const card = () => {
    const element = document.createElement("div");
    document.body.append(element);
    // 文档坐标固定在 cardTop，视口坐标随滚动变。
    element.getBoundingClientRect = () => ({ top: cardTop - scrollY, height: 300 }) as DOMRect;
    return element;
  };

  it("scrolls to the card and follows it while the page above keeps growing", () => {
    const element = card();
    anchorScroll(element, { holdMs: 2000 });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    const first = scrollY;

    // 图表量完尺寸，上面撑高了 240px：再对齐一次，卡片仍停在原处。
    cardTop += 240;
    observers[0]!.callback();
    expect(scrollY).toBe(first + 240);
  });

  it("lets go as soon as the user scrolls or taps, and after the hold window", () => {
    const element = card();
    anchorScroll(element, { holdMs: 2000 });
    window.dispatchEvent(new Event("touchstart"));
    cardTop += 400;
    observers[0]!.callback();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(observers[0]!.disconnected).toBe(true);

    const other = card();
    anchorScroll(other, { holdMs: 2000 });
    vi.advanceTimersByTime(2000);
    expect(observers[1]!.disconnected).toBe(true);
  });

  it("accounts for the sticky nav when it is shown", () => {
    const element = card();
    anchorScroll(element, { topInset: () => 56 });
    expect(scrollY).toBe(anchorScrollTop({ top: 1500, height: 300 }, 0, window.innerHeight, 56));
  });
});
