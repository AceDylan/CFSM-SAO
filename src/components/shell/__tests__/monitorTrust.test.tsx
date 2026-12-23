// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StoreStatusSnapshot } from "@/services/wsStore";
import { NodeSyncNotice } from "../NodeSyncNotice";
import { RealtimeSessionPrompt } from "../RealtimeSessionPrompt";
import { OverviewStatCard } from "@/components/node/OverviewStatCard";

const mocks = vi.hoisted(() => ({
  resume: vi.fn(), retry: vi.fn(), status: null as StoreStatusSnapshot | null,
}));
vi.mock("@/services/wsStore", () => ({
  setRealtimeSessionLimitMinutes: () => {}, subscribeStoreStatus: () => () => {},
  getStoreStatusSnapshot: () => mocks.status, resumeRealtimeSession: mocks.resume, retryNodeSync: mocks.retry,
}));
vi.mock("@/hooks/usePublicConfig", () => ({ usePublicConfig: () => ({ data: { frontendWsTimeoutMinutes: 1 } }) }));
(globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: ReturnType<typeof createRoot>;
const status: StoreStatusSnapshot = { failureStreak: 0, hydrated: true, nodeInfoError: false,
  partial: false, realtimeConnected: true, retryState: "idle", pausedSampleAt: 0, realtimeSessionExpired: false };
const render = (ui: ReactNode) => act(() => root.render(<MemoryRouter>{ui}</MemoryRouter>));
beforeEach(() => {
  mocks.resume.mockClear(); mocks.retry.mockClear(); mocks.status = { ...status };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

it("can collapse a paused session and still see and explicitly resume the confirmed sample", () => {
  mocks.status = { ...status, realtimeSessionExpired: true, pausedSampleAt: 1800000000000 };
  render(<RealtimeSessionPrompt />);
  act(() => container.querySelector("button")!.click());
  expect(container.textContent).toContain("实时已暂停");
  expect(container.textContent).toContain(new Date(1800000000000).toLocaleString());
  expect(mocks.resume).not.toHaveBeenCalled();
  act(() => container.querySelector("button")!.click());
  expect(mocks.resume).toHaveBeenCalledOnce();
});

it("distinguishes a missing partial-site node and exhausted retry; both have a recovery action", () => {
  render(<NodeSyncNotice status={{ ...status, partial: true }} missing />);
  expect(container.textContent).toContain("暂时无法判断它是否存在");
  expect(container.textContent).not.toContain("实例不存在");
  render(<NodeSyncNotice status={{ ...status, hydrated: false, nodeInfoError: true, retryState: "exhausted" }} />);
  expect(container.textContent).toContain("自动重试已停止");
  act(() => container.querySelector("button")!.click());
  expect(mocks.retry).toHaveBeenCalledOnce();
});

it("never renders demonstration percentages on a real empty overview", () => {
  render(<>{(["ram", "disk", "nodes"] as const).map(cardId => <OverviewStatCard key={cardId}
    cardId={cardId} overview={{ onlineNodes: 0, totalNodes: 0, totalRamTotal: 0, totalDiskTotal: 0 }} />)}</>);
  expect(container.textContent).not.toMatch(/59\.2|32\.3|83\.3/);
  for (const card of container.querySelectorAll(".mao-stat-card")) {
    expect(card.textContent).toContain("—");
    expect(card.querySelector(".mao-stat-icon-hud svg")).not.toBeNull();
  }
  expect(container.querySelector('[data-metric="ram"]')?.getAttribute("data-state")).toBe("empty");
});

it("marks the node card with an icon only while something is really offline", () => {
  const card = (offlineNodes: number) => <OverviewStatCard cardId="nodes"
    overview={{ totalNodes: 3, onlineNodes: 3 - offlineNodes - 1, offlineNodes, standbyNodes: 1 }} />;
  render(card(0));
  expect(container.querySelector('[data-state="alert"], .mao-stat-alert')).toBeNull();
  render(card(1));
  expect(container.querySelector('[data-state="alert"] .mao-stat-alert')?.getAttribute("aria-label")).toBe("1 台离线");
});

it("distinguishes all unknowns from an observed zero and labels incomplete coverage", () => {
  const cardIds = ["ram", "disk", "connections", "process", "bandwidth", "swap"] as const;
  const cards = (onlineNodes: number) => <>{cardIds.map(cardId => <OverviewStatCard key={cardId} cardId={cardId}
    overview={{ totalNodes: 2, onlineNodes, unknownNodes: 2 - onlineNodes,
      bandwidthSampleAt: onlineNodes ? 123 : 0, totalDiskTotal: 100, totalRamTotal: 100 }} />)}</>;
  render(cards(0));
  expect([...container.querySelectorAll(".mao-stat-value")].map(c => c.textContent)).toEqual(cardIds.map(() => "—"));
  render(cards(1));
  expect(container.querySelector('[data-metric="connections"] .mao-stat-value')?.textContent).toContain("0 ");
  expect(container.querySelector('[data-metric="ram"] .mao-stat-caption')?.textContent).toContain("0.0%");
  expect(container.querySelector('[data-metric="bandwidth"] .mao-stat-value')?.textContent).not.toContain("—");
  expect(container.querySelector('[data-metric="bandwidth"] .mao-stat-label')?.textContent).toContain("仅已确认节点");
});
