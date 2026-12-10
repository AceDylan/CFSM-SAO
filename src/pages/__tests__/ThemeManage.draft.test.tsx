// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLocalThemeSettings, resetLocalThemeSettings, saveLocalThemeSettings } from "@/services/themeSettingsStore";
import { ThemeManage } from "../ThemeManage";

const fixture = vi.hoisted(() => ({
  config: { preferredAppearance: "light", theme_settings: {} as Record<string, unknown> },
  nodes: [],
  carriers: {},
}));
vi.mock("@/hooks/usePublicConfig", () => ({
  usePublicConfig: () => ({ data: fixture.config }),
  useCarrierNames: () => fixture.carriers,
}));
vi.mock("@/hooks/useNode", () => ({ useHomeNodeSummaries: () => fixture.nodes }));
vi.mock("@/components/node/OverviewStatCard", () => ({ OverviewStatCard: () => null }));
vi.mock("@/components/node/LatencyBars", () => ({ LatencyBars: () => null }));
vi.mock("@/components/node/QualityBars", () => ({ QualityBars: () => null }));
// Settings can query node metadata and rates; never request either in this UI fixture.
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: undefined, isLoading: false }),
}));

let root: Root;
let host: HTMLDivElement;

function button(label: string) {
  const item = Array.from(host.querySelectorAll("button")).find(b => b.textContent === label);
  if (!item) throw new Error(`Missing button: ${label}`);
  return item;
}
function tab(label: string) {
  const item = Array.from(host.querySelectorAll<HTMLButtonElement>("button.theme-tab"))
    .find(b => b.querySelector(".theme-tab-label")?.textContent === label);
  if (!item) throw new Error(`Missing tab: ${label}`);
  return item;
}
function overviewToggle() {
  const item = Array.from(host.querySelectorAll("label"))
    .find(l => l.textContent?.startsWith("监控总览"))?.querySelector("input");
  if (!item) throw new Error("Missing overview toggle");
  return item;
}
function setText(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
async function mount(tabId = "home") {
  await act(async () => root.render(<MemoryRouter initialEntries={[`/?view=theme-manage&tab=${tabId}`]}><ThemeManage /></MemoryRouter>));
}
async function saveTick() {
  await act(async () => { await vi.advanceTimersByTimeAsync(650); });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  fixture.config.theme_settings = {};
  resetLocalThemeSettings();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  resetLocalThemeSettings();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("theme editor autosave through the UI", () => {
  it("shows inherited light appearance and persists only the unrelated toggle", async () => {
    await mount();
    expect(button("浅色").getAttribute("aria-pressed")).toBe("true");
    await act(async () => overviewToggle().click());
    await saveTick();
    expect(getLocalThemeSettings()).toEqual({ showHomeOverview: false });
  });

  it("reads existing local overrides without turning them into global defaults", async () => {
    saveLocalThemeSettings({ defaultAppearance: "system" });
    await mount();
    expect(button("跟随系统").getAttribute("aria-pressed")).toBe("true");
    await saveTick();
    expect(getLocalThemeSettings()).toEqual({ defaultAppearance: "system" });
  });

  it("keeps an invalid rate URL draft but saves another panel, then accepts the correction", async () => {
    await mount("cost");
    const rateField = () => host.querySelector<HTMLInputElement>("input[aria-invalid]")!;
    await act(async () => setText(rateField(), "not a URL"));
    expect(rateField().getAttribute("aria-invalid")).toBe("true");
    await act(async () => tab("首页").click());
    await act(async () => overviewToggle().click());
    await saveTick();
    expect(getLocalThemeSettings()).toEqual({ showHomeOverview: false });
    await act(async () => button("资产 → 汇率接口").click());
    expect(rateField().value).toBe("not a URL");
    expect(document.activeElement).toBe(rateField());
    await act(async () => setText(rateField(), "https://example.invalid/rates"));
    await saveTick();
    expect(getLocalThemeSettings()).toEqual({ showHomeOverview: false, costRateApiUrl: "https://example.invalid/rates" });
  });

  it("flushes only valid edits when leaving before the autosave delay", async () => {
    await mount("cost");
    await act(async () => setText(host.querySelector<HTMLInputElement>("input[aria-invalid]")!, "partial:"));
    await act(async () => tab("首页").click());
    await act(async () => overviewToggle().click());
    await act(async () => root.render(null));
    expect(getLocalThemeSettings()).toEqual({ showHomeOverview: false });
  });

  it("separates an incomplete multi-line draft from valid edits and saves the mode when completed", async () => {
    fixture.config.theme_settings = { enableHomepageMultiPing: false, homepageMultiPingTaskIds: [] };
    await mount("card");
    await act(async () => button("多线模式").click());
    await act(async () => tab("首页").click());
    await act(async () => overviewToggle().click());
    await saveTick();
    expect(getLocalThemeSettings()).toEqual({ showHomeOverview: false });
    await act(async () => button("服务器 → 至少选择一条展示线路").click());
    expect(document.activeElement).toBe(button("+ 添加展示线路"));
    await act(async () => button("+ 添加展示线路").click());
    await saveTick();
    expect(getLocalThemeSettings()).toEqual({ showHomeOverview: false, enableHomepageMultiPing: true, homepageMultiPingTaskIds: [1] });
  });
});
