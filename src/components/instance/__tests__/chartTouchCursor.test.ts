// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type uPlot from "uplot";
import { buildChartTooltipHooks } from "../chartShared";

// jsdom lacks a native TouchList. Supply only the fields consumed by the actual uPlot hooks.
function touchEvent(type: string, x: number, y: number, fingers = 1) {
  const points = Array.from({ length: fingers }, (_, identifier) => ({
    clientX: x + identifier, clientY: y, identifier,
  }));
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    touches: { value: type === "touchend" || type === "touchcancel" ? [] : points },
    changedTouches: { value: points },
  });
  return event;
}

function fakePlot(setCursor: (position: { left: number; top: number }) => void) {
  const over = document.createElement("div");
  over.getBoundingClientRect = () =>
    ({ left: 40, top: 100, width: 300, height: 200 }) as DOMRect;
  const root = document.createElement("div");
  root.append(over);
  document.body.append(root);
  return { over, root, setCursor } as unknown as uPlot;
}

function hooks() {
  return buildChartTooltipHooks({
    dataRef: { current: [[]] as unknown as uPlot.AlignedData },
    rangeHours: 1,
    estimatedWidth: 196,
    setTooltip: () => undefined,
    buildRows: () => [],
  });
}

describe("触屏拖动辅助线", () => {
  function setup() {
    const setCursor = vi.fn();
    const u = fakePlot(setCursor);
    const chartHooks = hooks();
    chartHooks.onInit(u);
    const touch = (type: string, x: number, y: number, fingers = 1) => {
      const event = touchEvent(type, x, y, fingers);
      u.over.dispatchEvent(event);
      return event;
    };
    return { setCursor, touch, destroy: () => chartHooks.onDestroy(u) };
  }

  it("点按（含轻微手抖）抬手后保留所选读数，不阻止原生点击", () => {
    const { touch, setCursor } = setup();
    touch("touchstart", 100, 180);
    expect(touch("touchmove", 103, 178).defaultPrevented).toBe(false);
    expect(setCursor).not.toHaveBeenCalled();
    expect(touch("touchend", 103, 178).defaultPrevented).toBe(false);
    expect(setCursor).toHaveBeenCalledExactlyOnceWith({ left: 63, top: 78 });
  });

  it("只拦横拖；即使划出画布，也夹在边界", () => {
    const { touch, setCursor } = setup();
    touch("touchstart", 100, 180);
    expect(touch("touchmove", 260, 150).defaultPrevented).toBe(true);
    expect(setCursor).toHaveBeenLastCalledWith({ left: 220, top: 50 });
    expect(touch("touchmove", -50, 900).defaultPrevented).toBe(true);
    expect(setCursor).toHaveBeenLastCalledWith({ left: 0, top: 200 });
    touch("touchend", -50, 900);
    expect(setCursor).toHaveBeenCalledTimes(2);
  });

  it("纵滑一旦判定就交给原生滚页；斜向尾部不抢回，下一次点按仍然有效", () => {
    const { touch, setCursor } = setup();
    touch("touchstart", 100, 180);
    for (const [x, y] of [[100, 179], [103, 120], [290, 125]]) {
      expect(touch("touchmove", x, y).defaultPrevented).toBe(false);
    }
    touch("touchend", 290, 125);
    expect(setCursor).not.toHaveBeenCalled();
    touch("touchstart", 100, 180);
    touch("touchend", 100, 180);
    expect(setCursor).toHaveBeenCalledExactlyOnceWith({ left: 60, top: 80 });
  });

  it("双指缩放、取消手势、销毁后都不触发选点", () => {
    const { touch, setCursor, destroy } = setup();
    touch("touchstart", 100, 180);
    touch("touchstart", 100, 180, 2);
    expect(touch("touchmove", 270, 190, 2).defaultPrevented).toBe(false);
    expect(touch("touchmove", 260, 180).defaultPrevented).toBe(false);
    touch("touchend", 260, 180);
    touch("touchstart", 100, 180);
    touch("touchcancel", 100, 180);
    touch("touchend", 100, 180);
    touch("touchstart", 100, 180);
    destroy();
    touch("touchmove", 260, 180);
    touch("touchend", 100, 180);
    expect(setCursor).not.toHaveBeenCalled();
  });
});
