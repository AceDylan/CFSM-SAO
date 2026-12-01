// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DomainRecord } from "@/types/cfsm";

const mocks = vi.hoisted(() => ({ domains: [] as DomainRecord[] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ data: { logged_in: true, username: "Admin", uuid: "" } }) }));
vi.mock("@/services/api", () => ({ getDomains: async () => mocks.domains }));

const { DomainWatchCard } = await import("@/components/node/DomainWatchCard");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

let container: HTMLDivElement;
let root: Root;

async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <DomainWatchCard />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await vi.waitFor(() => expect(container.querySelector(".domain-watch-row")).not.toBeNull());
  });
}

const rowNames = () => [...container.querySelectorAll(".domain-watch-row .domain-watch-name")].map((node) => node.textContent);

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("DomainWatchCard", () => {
  it("surfaces a troubled domain that the backend listed 4th", async () => {
    mocks.domains = [
      { name: "a.example", expire_date: inDays(80) },
      { name: "b.example", expire_date: inDays(120) },
      { name: "c.example", expire_date: inDays(200) },
      { name: "d.example", expire_date: inDays(300), last_error: "RDAP: HTTP 503" },
    ];
    await render();
    expect(rowNames()).toEqual(["d.example", "a.example", "b.example"]);
    expect(container.querySelector(".domain-watch-flag")?.textContent).toBe("查询失败");
    // 放大的仍是到期日最近的那个。
    expect(container.querySelector(".domain-watch-nearest")?.textContent).toBe("最近到期 a.example");
  });

  it("opens the reason on tap instead of relying on a hover title", async () => {
    mocks.domains = [
      { name: "a.example", expire_date: inDays(80) },
      { name: "d.example", expire_date: inDays(300), last_error: "RDAP: HTTP 503" },
    ];
    await render();
    const button = container.querySelector<HTMLButtonElement>(".domain-watch-row-button")!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".domain-watch-detail")).toBeNull();

    await act(async () => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const detail = container.querySelector(`#${CSS.escape(button.getAttribute("aria-controls")!)}`);
    expect(detail?.textContent).toContain("RDAP: HTTP 503");

    await act(async () => button.click());
    expect(container.querySelector(".domain-watch-detail")).toBeNull();
  });

  it("says how many hidden domains still need a look, and expands to show them", async () => {
    mocks.domains = [
      { name: "e1.example", expire_date: inDays(-3) },
      { name: "e2.example", expire_date: inDays(-2) },
      { name: "w1.example", expire_date: inDays(5) },
      { name: "u1.example", expire_date: "" },
      { name: "ok.example", expire_date: inDays(200) },
    ];
    await render();
    const more = container.querySelector<HTMLButtonElement>(".domain-watch-more")!;
    expect(more.textContent).toBe("另有 2 个，其中 1 个需留意 · 展开");

    await act(async () => more.click());
    expect(rowNames()).toEqual(["e1.example", "e2.example", "w1.example", "u1.example", "ok.example"]);
    expect(container.querySelector(".domain-watch-more")?.textContent).toBe("收起");
  });
});
