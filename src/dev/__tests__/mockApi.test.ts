// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { isServerOnline, toNodeInfo } from "@/services/cfsm/mappers";
import { ServersResponseSchema } from "@/types/cfsm";
import { countNodeStatuses } from "@/utils/nodeStatus";

const originalFetch = window.fetch;
const originalUrl = window.location.href;

afterEach(() => {
  window.fetch = originalFetch;
  history.replaceState(null, "", originalUrl);
  localStorage.clear();
});

async function getServers(query: string) {
  history.replaceState(null, "", "/?mock=1" + query);
  vi.resetModules();
  const { installDevMockApi } = await import("../mockApi");
  installDevMockApi();
  const response = await window.fetch("/api/servers");
  expect(response.status).toBe(200);
  return ServersResponseSchema.parse(await response.json());
}

describe("开发样例节点数", () => {
  it.each(["", "&nodes=", "&nodes=-1", "&nodes=1.5", "&nodes=abc", "&nodes=Infinity", "&nodes=%20"])(
    "缺少或无效的参数 %s 返回基础列表",
    async (query) => {
      expect((await getServers(query)).servers).toHaveLength(32);
    },
  );

  it("nodes=0 返回空集群、全零统计和 404 节点详情", async () => {
    const { servers, stats } = await getServers("&nodes=0");
    expect(servers).toEqual([]);
    expect(stats).toEqual({
      total: 0, online: 0, offline: 0,
      globalSpeedIn: 0, globalSpeedOut: 0, globalNetRx: 0, globalNetTx: 0,
    });
    expect((await window.fetch("/api/server?id=x")).status).toBe(404);
  });

  it("nodes=100 区分故障离线和待机", async () => {
    const { servers } = await getServers("&nodes=100");
    expect(servers).toHaveLength(100);
    const nodes = servers.map((server) => ({
      online: isServerOnline(server),
      standby: toNodeInfo(server).standby,
    }));
    expect(countNodeStatuses(nodes)).toEqual({ online: 94, offline: 5, standby: 1, unknown: 0 });
  });
});
