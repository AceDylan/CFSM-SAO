// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PingLineSwitcher } from "../PingLineSwitcher";
import { getPingLineOverrides, clearPingLineOverrides } from "@/services/pingLineOverrideStore";

const ui = vi.hoisted(() => ({ owner: true, publish: vi.fn(), site: {} as Record<string, unknown> }));
vi.mock("@/hooks/useSiteThemeOptions", () => ({
  useCanSyncSiteTheme: () => ui.owner,
  publishNodePingLines: ui.publish,
  canUndoNodePingPublish: () => false,
}));
vi.mock("@/hooks/useThemeSettings", () => ({
  useThemeSettings: () => ({ homepageMultiPingTaskIds: [1, 2, 3], homepagePingLineOverrides: ui.site }),
}));
vi.mock("@/hooks/usePingOverview", () => ({
  useAvailablePingTaskIds: () => [1, 2, 3, 4],
  useNodePingLineOverrides: (id: string) => getPingLineOverrides(id),
  useNodeMultiPingTaskIds: () => [1, 2, 3],
}));
vi.mock("@/hooks/usePublicConfig", () => ({ useCarrierNames: () => ({ ct: "A", cu: "B", cm: "C", bd: "D" }) }));

let root: Root;
let host: HTMLElement;
function button(label: string) {
  return Array.from(document.body.querySelectorAll("button")).find(b => b.textContent === label);
}
function open() { act(() => host.querySelector("button")!.click()); }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  ui.owner = true; ui.site = {}; ui.publish.mockClear(); clearPingLineOverrides();
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  act(() => root.render(<PingLineSwitcher uuid="test-node" slot={0} taskName="A" />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); clearPingLineOverrides(); vi.unstubAllGlobals(); });

describe("节点线路的本机预览与站点范围", () => {
  it("选线、撤销预览都不发布；明确点击本站默认才发布", () => {
    open();
    expect(document.body.textContent).toContain("仅在本机预览");
    act(() => button("D")!.click());
    expect(ui.publish).not.toHaveBeenCalled();
    expect(getPingLineOverrides("test-node")).toEqual({ "0": 4 });
    open();
    act(() => button("取消本机预览")!.click());
    expect(getPingLineOverrides("test-node")).toEqual({});
    open(); act(() => button("D")!.click()); open();
    act(() => button("设为此节点的本站默认")!.click());
    expect(ui.publish).toHaveBeenCalledExactlyOnceWith("test-node");
  });
  it("站长可撤下已发布的节点专属线路，访客不显示发布入口", () => {
    ui.site = { "test-node": { "0": 4 } };
    open(); act(() => button("本站此节点改回通用线路")!.click());
    expect(ui.publish).toHaveBeenCalledExactlyOnceWith("test-node", true);
    ui.owner = false; open();
    expect(button("本站此节点改回通用线路")).toBeUndefined();
    expect(button("设为此节点的本站默认")).toBeUndefined();
  });
});
