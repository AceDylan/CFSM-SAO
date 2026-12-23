// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_STATUS_LABELS } from "@/utils/nodeStatus";
import { InstanceDetails } from "../InstanceDetails";

const nodes = [
  { uuid: "on", name: "Alpha", online: true, standby: false },
  { uuid: "down", name: "Bravo", online: false, standby: false },
  { uuid: "off", name: "Charlie", online: false, standby: true },
  { uuid: "wait", name: "Delta", online: null, standby: false },
] as const;
const byUuid = (uuid: string) => nodes.find((node) => node.uuid === uuid)!;

vi.mock("@/hooks/useNode", () => ({
  useNodeMeta: (uuid: string) => ({ ...byUuid(uuid), cpu_name: "", cpu_cores: 0, traffic_limit: 0, traffic_limit_type: "sum" }),
  useNodeMetrics: (uuid: string) => ({
    online: byUuid(uuid).online, lastKnownOnline: null, uptime: 0, updatedAt: 0, load1: 0, load5: 0, load15: 0,
    ramUsed: 0, ramTotal: 0, swapUsed: 0, swapTotal: 0, diskUsed: 0, diskTotal: 0, netUp: 0, netDown: 0,
    trafficUp: 0, trafficDown: 0, trafficUpMonthly: 0, trafficDownMonthly: 0,
  }),
  useAllNodeMeta: () => nodes,
  useHomeNodeSummaries: () => nodes,
}));
vi.mock("@/hooks/useFleetNavigation", () => ({ useSwitchFleetNode: () => () => {} }));
vi.mock("@/hooks/useThemeSettings", () => ({ useThemeSettings: () => ({ hiddenNodes: [] }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ data: { logged_in: true } }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe("节点详情的状态提示", () => {
  it.each([
    ["on", "online", null],
    ["down", "offline", "节点当前离线"],
    ["off", "standby", "不算故障"],
    ["wait", "unknown", "状态待确认，不代表节点离线。"],
  ] as const)("%s：标题旁有图标加文字，非在线另有说明", (uuid, status, note) => {
    act(() => root.render(<InstanceDetails uuid={uuid} />));
    const badge = container.querySelector(`.instance-panel-title-row .node-state-badge[data-status="${status}"]`);
    expect(badge?.textContent).toBe(NODE_STATUS_LABELS[status]);
    expect(badge?.querySelector("svg")).not.toBeNull();
    const stateNote = container.querySelector(".instance-state-note");
    if (note) {
      expect(stateNote?.getAttribute("data-status")).toBe(status);
      expect(stateNote?.textContent).toContain(note);
      expect(stateNote?.querySelector("svg")).not.toBeNull();
    } else expect(stateNote).toBeNull();
  });

  it("切换器里非在线节点有可见文字，且每个状态只读一遍", () => {
    act(() => root.render(<InstanceDetails uuid="on" />));
    act(() => container.querySelector<HTMLButtonElement>(".instance-switcher-trigger")!.click());
    const options = [...container.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual(["Alpha，在线", "Bravo离线", "Charlie待机", "Delta待确认"]);
    expect(options.map((option) => option.querySelector(".instance-switcher-status")?.textContent)).toEqual([undefined, "离线", "待机", "待确认"]);
  });
});
