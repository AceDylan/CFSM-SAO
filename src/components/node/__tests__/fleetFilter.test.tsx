// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { NodeGrid } from "../NodeGrid";

const fleet = vi.hoisted(() => [
  { uuid: "running", group: "主组", region: "HK", online: true },
  { uuid: "fault", group: "备用", region: "US", online: false },
  { uuid: "standby", group: "主组", region: "HK", online: false, standby: true },
  { uuid: "private", group: "备用", region: "US", online: false, hidden: true },
].map(n => ({ trafficUp: 0, trafficDown: 0, netUp: 0, netDown: 0, ...n })));
vi.mock("@/hooks/useNode", () => ({
  useAllNodeMeta: () => fleet, useNodeOnlineSummaries: () => fleet, useHomeNodeSummaries: () => fleet,
  useNodeStoreStatus: () => ({ hydrated: true, failureStreak: 0 }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ data: { logged_in: false } }) }));
vi.mock("@/hooks/usePublicConfig", () => ({ usePublicConfig: () => ({ data: {} }) }));
vi.mock("@/hooks/useThemeSettings", () => ({ useThemeSettings: () => ({
  isReady: true, showHomeOverview: true, showGroupTabs: true, homeGroupOrder: [], clusterOverviewMode: "classic",
  overviewCards: ["nodes", "cpu", "ram", "disk", "uptime", "process"], showCostSummary: true,
  showCostSummaryFloatingButton: true, showPriceForGuests: true,
}) }));
vi.mock("@/hooks/usePriceVisibility", () => ({ usePriceVisibility: () => ({ isPriceVisible: false }) }));
vi.mock("@/hooks/useViewMode", () => ({ useViewMode: () => ({ mode: "list" }) }));
vi.mock("@/hooks/useVisibleNodes", () => ({ useHiddenNodeUuids: () => new Set<string>() }));
vi.mock("@/hooks/useHomeSort", () => ({ useHomeSort: () => ({ field: "weight", direction: "asc" }) }));
vi.mock("@/hooks/useHomeNodeOrder", () => ({ useHomeNodeOrder: ({ nodes }: {nodes: unknown[]}) => nodes }));
vi.mock("@/hooks/usePingOverview", () => ({ useHomepagePingOverview: () => {} }));
vi.mock("@/services/wsStore", () => ({ getNodeMetricsSnapshot: () => null }));
vi.mock("@/services/assetsPageLoader", () => ({ preloadAssetsPage: () => {} }));
vi.mock("@/components/node/OverviewTrafficChart", () => ({ OverviewTrafficChart: () => null }));
vi.mock("@/components/node/OverviewStatCard", () => ({ OverviewStatCard: () => null, AssetEntry: () => null }));
vi.mock("@/components/node/DraggableCostBall", () => ({ DraggableCostBall: () => <b id="floating">资产入口</b> }));
vi.mock("@/components/node/NodeListView", () => ({ NodeListView: ({ uuids }: {uuids: string[]}) => <output>{uuids.join(",")}</output> }));
vi.mock("@/components/ui/DiaTextReveal", () => ({ DiaTextReveal: () => null }));

it("shows global real outages on demand, excludes private/standby, keeps prior group and exposes the fallback asset entry", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => window.setTimeout(() => fn(0), 0));
  vi.stubGlobal("cancelAnimationFrame", window.clearTimeout);
  const el = document.body.appendChild(document.createElement("div"));
  const root = createRoot(el);
  const query = new QueryClient({ defaultOptions: {queries: { retry: false }} });
  try {
    await act(async () => { root.render(<MemoryRouter><QueryClientProvider client={query}><NodeGrid /></QueryClientProvider></MemoryRouter>); });
    await act(async () => { await new Promise(r => setTimeout(r, 1)); });
    const click = async (b: HTMLElement | null) => { expect(b).toBeTruthy(); await act(async () => { b!.click(); }); };
    expect(el.querySelector("#floating")).not.toBeNull();
    await click(el.querySelector('[title="主组"]'));
    expect(el.querySelector("output")?.textContent).toBe("running,standby");
    const region = el.querySelector<HTMLElement>("#fleet-node-list")!;
    region.scrollIntoView = vi.fn();
    await click(el.querySelector('[aria-label="查看 1 台故障离线节点"]'));
    expect(document.activeElement).toBe(region);
    expect(el.querySelector("output")?.textContent).toBe("fault");
    await click([...el.querySelectorAll("button")].find(b => b.textContent === "退出故障筛选")!);
    expect(el.querySelector("output")?.textContent).toBe("running,standby");
  } finally {
    await act(async () => root.unmount()); query.clear(); el.remove(); vi.unstubAllGlobals();
  }
});
