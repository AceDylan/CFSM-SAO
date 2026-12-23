// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClusterHeatmap } from "../ClusterHeatmap";
import { REDUCED_MOTION_QUERY } from "@/utils/mediaQuery";
import type { HomeNodeSummary } from "@/services/wsStore";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const node: HomeNodeSummary = {
  uuid: "fixture", group: "", region: "", hidden: false, weight: 0, online: true, standby: false,
  trafficUp: 0, trafficDown: 0, netUp: 0, netDown: 0, bandwidthSampleAt: 0, cpuPct: 0,
  ramUsed: 0, ramTotal: 0, diskUsed: 0, diskTotal: 0, tcpConn: 0, udpConn: 0,
};

let root: Root;
let container: HTMLDivElement;
let preference: EventTarget & { matches: boolean };

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  preference = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", (query: string) =>
    query === REDUCED_MOTION_QUERY ? preference : { matches: query === "(hover: none)" });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function mount(openNodeDetail?: (uuid: string) => void) {
  act(() => root.render(<ClusterHeatmap nodes={[node]} onlinePct={100}
    onlineNodes={1} offlineNodes={0} totalNodes={1} openNodeDetail={openNodeDetail} bootAnimation />));
}
function firstTap() {
  const target = container.querySelector<HTMLButtonElement>("button.mao-heatmap-cell")!;
  act(() => {
    target.dispatchEvent(new Event("touchstart", { bubbles: true }));
    // Real pointer clicks have a non-zero count; HTMLElement.click() instead mimics keyboard activation.
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  });
}

describe("矩阵开场遵循设备动态效果偏好", () => {
  it("减少动效首帧不等待，第一次轻触即可读出对应机器", () => {
    preference.matches = true;
    mount();
    expect(container.querySelector(".mao-heatmap-wrap.is-booting")).toBeNull();
    firstTap();
    expect(container.querySelector(".mao-heatmap-tooltip")?.textContent).toContain("fixture");
  });
  it.each([
    ["is-unknown", { online: null }, "状态待确认，不代表节点离线。"],
    ["is-standby", { online: false, standby: true }, "可关机节点，当前已关机待机，不算故障。"],
    ["is-offline", { online: false }, "此服务器已失联，请及时排查处理。"],
  ] as const)("悬浮卡按状态说明 %s，不把待确认说成失联", (className, state, text) => {
    preference.matches = true;
    act(() => root.render(<ClusterHeatmap nodes={[{ ...node, ...state }]} onlinePct={0}
      onlineNodes={0} offlineNodes={0} totalNodes={1} bootAnimation />));
    firstTap();
    const hint = container.querySelector(".mao-tooltip-offline-hint");
    expect(hint?.textContent).toBe(text);
    expect(hint?.classList.contains(className)).toBe(true);
  });
  it("无悬停的设备仍可用键盘一次激活定位，不强制触屏的二次点击", () => {
    preference.matches = true;
    const open = vi.fn();
    mount(open);
    act(() => container.querySelector<HTMLButtonElement>("button.mao-heatmap-cell")!.click());
    expect(open).toHaveBeenCalledWith("fixture");
    expect(container.querySelector(".mao-heatmap-tooltip")).toBeNull();
  });
  it("正常模式保留开场，中途开启减少动效会立刻恢复交互", () => {
    mount();
    expect(container.querySelector(".mao-heatmap-wrap.is-booting")).not.toBeNull();
    firstTap();
    expect(container.querySelector(".mao-heatmap-tooltip")).toBeNull();
    act(() => {
      preference.matches = true;
      preference.dispatchEvent(new Event("change"));
    });
    expect(container.querySelector(".mao-heatmap-wrap.is-booting")).toBeNull();
    firstTap();
    expect(container.querySelector(".mao-heatmap-tooltip")?.textContent).toContain("fixture");
  });
});
