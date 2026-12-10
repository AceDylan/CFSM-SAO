// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { Home } from "../Home";

vi.mock("../ThemeManage", async () => {
  const { Link } = await import("react-router-dom");
  return { ThemeManage: () => <Link to="/">返回首页</Link> };
});
vi.mock("@/components/node/NodeGrid", () => ({ NodeGrid: () => <div>dashboard fixture</div> }));
vi.mock("@/components/shell/FloatingControls", () => ({ FloatingControls: () => null }));
vi.mock("@/components/shell/SiteFooter", () => ({ SiteFooter: () => null }));
vi.mock("@/hooks/useThemeSettings", () => ({ useThemeSettings: () => ({ isReady: true }) }));
vi.mock("@/hooks/useNode", () => ({ useNodeStoreStatus: () => ({ hydrated: true }) }));

describe("settings entry and return", () => {
  it.each([
    ["/?mock=1&view=theme-manage&tab=cost#/?keep=1", "cost"],
    ["/?mock=1#/?view=theme-manage&tab=card&keep=1", "card"],
  ])("returns from %s without losing outer options or re-opening the editor", async (url, tab) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.history.replaceState(null, "", url);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<HashRouter><Home /></HashRouter>);
      });
      await act(async () => { await vi.dynamicImportSettled(); });
      expect(window.location.search).toBe("?mock=1");
      expect(window.location.hash).toContain("view=theme-manage");
      expect(window.location.hash).toContain(`tab=${tab}`);
      expect(window.location.hash).toContain("keep=1");
      expect(window.location.hash).not.toContain("mock=1");
      expect(host.querySelector("a")?.textContent).toBe("返回首页");
      await act(async () => host.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
      expect(host.textContent).toContain("dashboard fixture");
      expect(window.location.hash).toBe("#/");
      expect(window.location.search).toBe("?mock=1");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
      window.history.replaceState(null, "", "/");
    }
  });
});
