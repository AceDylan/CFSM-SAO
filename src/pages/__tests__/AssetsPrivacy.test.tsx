// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Assets } from "@/pages/Assets";
import { usePriceVisibility } from "@/hooks/usePriceVisibility";

const fixture = vi.hoisted(() => ({
  mobile: false, owner: true, guests: false, entry: true, authPending: false,
  rates: vi.fn(async () => ({ rates: { USD: 1, CNY: 7 }, time: Date.now() })),
}));
const nodes = [
  { uuid: "a", name: "节点 A", region: "", weight: 1, expired_at: "", price: 0, currency: "CNY", billing_cycle: "month" },
  { uuid: "b", name: "节点 B", region: "", weight: 2, expired_at: new Date(Date.now() + 2 * 86400000).toISOString(), price: 456.78, currency: "CNY", billing_cycle: "month" },
];
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ data: fixture.authPending ? undefined : { logged_in: fixture.owner }, isPending: fixture.authPending }),
}));
vi.mock("@/hooks/useThemeSettings", () => ({
  useThemeSettings: () => ({
    isReady: true, showCostSummary: fixture.entry, showCostSummaryFloatingButton: false,
    showPriceForGuests: fixture.guests, costIgnoredNodes: [], costRateApiUrl: "https://rates.invalid",
    costPremiums: { b: { amount: 98.76, acquiredAt: "2020-01-01" } },
  }),
}));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: () => fixture.mobile }));
vi.mock("@/hooks/useVisibleNodes", () => ({ useVisibleNodes: () => nodes }));
vi.mock("@/utils/cost", async (original) => ({
  ...await original<typeof import("@/utils/cost")>(), getExchangeRates: fixture.rates,
}));

// Use the same session store as the real home shortcut, then enter through a route, not props.
function Home() {
  const { isPriceVisible, setPriceVisible } = usePriceVisibility();
  return <>
    <button onClick={() => setPriceVisible(false)}>首页隐藏</button>
    <Link to="/assets">资产入口</Link>
    <span>{isPriceVisible ? "首页可见" : "首页保密"}</span>
  </>;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLElement;
let root: Root;
let client: QueryClient;
function render(path = "/") {
  return act(() => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/assets" element={<Assets />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ));
}
async function click(label: string) {
  const target = [...container.querySelectorAll<HTMLElement>("button, a")].find(el => el.textContent === label);
  expect(target, label).toBeTruthy();
  await act(() => target!.click());
}
function expectMasked() {
  expect(container.textContent).toContain("金额已临时隐藏");
  expect(container.textContent).toContain("即将到期");
  expect(container.innerHTML).not.toMatch(/¥|456\.78|98\.76|data-counted|免费|溢价|汇率/);
  expect([...container.querySelectorAll('a[href*="/server/"]')].map(el => el.textContent)).toEqual(["节点 A", "节点 B"]);
}

beforeEach(() => {
  Object.assign(fixture, { mobile: false, owner: true, guests: false, entry: true, authPending: false });
  fixture.rates.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  client.clear();
});

describe("asset session privacy", () => {
  it.each([false, true])("inherits the home mask, supports expiry, and reveals only on request (mobile=%s)", async mobile => {
    fixture.mobile = mobile;
    await render();
    await click("首页隐藏");
    await click("资产入口");
    expectMasked();
    expect(fixture.rates).not.toHaveBeenCalled();
    const expiry = container.querySelector<HTMLButtonElement>(mobile ? '.assets-mobile-tools button:nth-child(2)' : 'th:last-child button');
    expect(expiry?.textContent).toBe("到期");
    await act(() => expiry!.click());
    expect(container.querySelector('a[href*="/server/"]')?.textContent).toBe("节点 B");

    await click("在此标签页显示金额");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("456.78");
    expect(container.textContent).toContain("98.76");
    expect(container.textContent).toContain("汇率");
    await click("价格");
    await click("在此标签页隐藏金额");
    expectMasked(); // Neither the prior financial ordering nor the cached query may leak.
    await click("返回");
    expect(container.textContent).toContain("首页保密");
    await click("资产入口");
    expectMasked();
  });

  it("retains the visiting policy even after an owner changes the session setting", async () => {
    await render();
    await click("首页隐藏");
    await click("资产入口");
    await click("在此标签页显示金额");
    fixture.owner = false;
    await render();
    expect(container.textContent).toContain("首页保密"); // owner's reveal cannot admit a private guest
    fixture.guests = true;
    await render();
    await click("资产入口");
    expect(container.textContent).toContain("剩余价值");
    expect(container.querySelector(".assets-privacy-toggle")).toBeNull();
    fixture.entry = false;
    await render();
    expect(container.querySelector(".assets-page")).toBeNull();
  });

  it("waits for the owner on a direct private-price route without disclosing anything", async () => {
    fixture.authPending = true;
    await render("/assets");
    expect(container.querySelector(".assets-page")).toBeNull();
    expect(container.textContent).not.toMatch(/首页|¥/);
    fixture.authPending = false;
    await render();
    expect(container.querySelector(".assets-page")).not.toBeNull();
  });
});
