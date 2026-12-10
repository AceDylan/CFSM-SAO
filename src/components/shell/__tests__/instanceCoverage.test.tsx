// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { Instance } from "@/pages/Instance";

const mocks = vi.hoisted(() => ({ partial: true }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ data: null }) }));
vi.mock("@/hooks/useThemeSettings", () => ({ useThemeSettings: () => ({ isReady: true, showPingChart: false }) }));
vi.mock("@/hooks/useNode", () => ({
  useRealtimeFocus: () => {}, useNodeMeta: () => undefined,
  useNodeStoreStatus: () => ({ hydrated: true, partial: mocks.partial, nodeInfoError: false, retryState: "idle" }),
}));
vi.mock("@/components/instance/LoadChart", () => ({ LoadChart: () => null }));
vi.mock("@/components/instance/PingChart", () => ({ PingChart: () => null }));
const render = () => renderToStaticMarkup(<MemoryRouter initialEntries={["/instance/missing"]}>
  <Routes><Route path="/instance/:uuid" element={<Instance />} /></Routes></MemoryRouter>);
it("only concludes a deep-linked instance is missing after a complete snapshot", () => {
  mocks.partial = true;
  expect(render()).toContain("暂时无法判断它是否存在");
  expect(render()).not.toContain("实例不存在");
  mocks.partial = false;
  expect(render()).toContain("实例不存在");
});
