// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { NODE_STATUS_LABELS, type NodeStatus } from "@/utils/nodeStatus";
import { CompactNodeCard } from "../CompactNodeCard";
import { MiniNodeCard } from "../MiniNodeCard";
import { NodeListView } from "../NodeListView";

const fixture = vi.hoisted(() => ({ status: "online" as NodeStatus }));
vi.mock("@/hooks/useThemeSettings", () => ({
  useThemeSettings: () => ({ isReady: false }),
}));
vi.mock("@/hooks/useNodeCardModel", () => ({
  useNodeCardModel: () => ({
    node: { uuid: "fixture", name: "测试节点", os: "linux", region: "", cpuPct: 1, ramPct: 2,
      diskPct: 3, load1: 0, load5: 0, load15: 0, ramUsed: 0, ramTotal: 0, diskUsed: 0,
      diskTotal: 0, trafficUp: 0, trafficDown: 0 },
    status: fixture.status, isOffline: ["offline", "standby"].includes(fixture.status),
    isStandby: fixture.status === "standby", osName: "Linux", loadFraction: 0,
    upRate: { value: "0", unit: "bps" }, downRate: { value: "0", unit: "bps" },
    ping: {}, pingBuckets: [], footerTags: [], compactFooterTags: [], homepagePingLines: [],
    expire: { value: "—", unit: "" }, uptime: { value: "—", unit: "" },
    traffic: { fraction: 0, detail: "0 B", typeLabel: "", remainingLabel: "" }, trafficTrend: { up: [], down: [] },
  }),
}));

for (const [name, Card] of [["小卡", CompactNodeCard], ["迷你卡", MiniNodeCard]] as const) {
  describe(name, () => {
    it.each(["offline", "standby", "unknown", "online"] as const)("在卡头准确显示状态 %s", (status) => {
      fixture.status = status;
      const host = document.createElement("div");
      host.innerHTML = renderToStaticMarkup(<MemoryRouter><Card uuid="fixture" /></MemoryRouter>);
      const badge = host.querySelector("header .node-state-badge");
      if (status === "online") expect(badge).toBeNull();
      else {
        expect(badge?.textContent).toBe(NODE_STATUS_LABELS[status]);
        expect(badge?.getAttribute("data-status")).toBe(status);
        expect(badge?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
      }
    });
  });
}

describe("列表行", () => {
  it.each(["offline", "standby", "unknown", "online"] as const)("在节点名旁显示状态 %s", (status) => {
    fixture.status = status;
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<MemoryRouter><NodeListView uuids={["fixture"]} /></MemoryRouter>);
    const badge = host.querySelector(".node-list-node-head .node-state-badge");
    expect(badge?.textContent).toBe(status === "online" ? undefined : NODE_STATUS_LABELS[status]);
  });
});
