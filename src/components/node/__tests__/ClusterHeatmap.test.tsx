import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ClusterHeatmap } from "@/components/node/ClusterHeatmap";
import type { HomeNodeSummary } from "@/services/wsStore";

function createMockNode(overrides: Partial<HomeNodeSummary> = {}): HomeNodeSummary {
  return {
    uuid: "test-node-1",
    group: "生产",
    region: "HK",
    hidden: false,
    weight: 0,
    online: true,
    standby: false,
    bandwidthSampleAt: 0,
    trafficUp: 100,
    trafficDown: 200,
    netUp: 1024,
    netDown: 2048,
    cpuPct: 15,
    ramUsed: 1024,
    ramTotal: 4096,
    diskUsed: 2048,
    diskTotal: 8192,
    tcpConn: 10,
    udpConn: 5,
    ...overrides,
  };
}

describe("ClusterHeatmap Component", () => {
  it("renders correctly with online, high load and offline nodes", () => {
    const nodes: HomeNodeSummary[] = [
      createMockNode({ uuid: "node-1", online: true, netDown: 100 * 1024 }),
      createMockNode({ uuid: "node-2", online: true, netDown: 8 * 1024 * 1024 }),
      createMockNode({ uuid: "node-3", online: false }),
    ];
    const nameMap = new Map([
      ["node-1", "Normal Node"],
      ["node-2", "High Load Node"],
      ["node-3", "Offline Node"],
    ]);

    const html = renderToStaticMarkup(
      <ClusterHeatmap
        nodes={nodes}
        nameByUuid={nameMap}
        onlinePct={67}
        onlineNodes={2}
        offlineNodes={1}
        totalNodes={3}
      />,
    );

    // 检查总数与标签
    expect(html).toContain("67%");
    expect(html).toContain("在线率");
    expect(html).toContain("在线 2 台");
    expect(html).toContain("总计 3 台");
    expect(html).toContain("高吞吐");
    expect(html).toContain("1 台");

    // 检查渲染出的方格类名（包括铺满整行的空机位槽）
    expect(html).toContain("is-low-load");
    expect(html).toContain("is-high-load");
    expect(html).toContain("is-offline");
    expect(html).toContain("is-empty-slot");
    expect(html).toContain("机架 100 槽");
  });

  it("shows a powered-off standby node as a neutral standby cell, not an outage", () => {
    const nodes: HomeNodeSummary[] = [
      createMockNode({ uuid: "node-1", online: true }),
      createMockNode({ uuid: "laptop", online: false, standby: true }),
    ];
    const html = renderToStaticMarkup(
      <ClusterHeatmap
        nodes={nodes}
        nameByUuid={new Map([["laptop", "Spare Laptop"]])}
        onlinePct={100}
        onlineNodes={1}
        offlineNodes={0}
        standbyNodes={1}
        totalNodes={2}
      />,
    );

    expect(html).toContain("is-standby");
    expect(html).toContain("Spare Laptop: 待机");
    expect(html).not.toContain("mao-heatmap-cell is-offline");
    expect(html).toMatch(/待机<\/span><span class="mao-progress-tag-val">1 台/);
  });

  it("四种状态各有图例文字和形状，待确认不写成未知", () => {
    const html = renderToStaticMarkup(
      <ClusterHeatmap
        nodes={[
          createMockNode({ uuid: "on" }),
          createMockNode({ uuid: "down", online: false }),
          createMockNode({ uuid: "off", online: false, standby: true }),
          createMockNode({ uuid: "wait", online: null }),
        ]}
        nameByUuid={new Map([["wait", "Pending Node"]])}
        onlinePct={50}
        onlineNodes={1}
        offlineNodes={1}
        standbyNodes={1}
        totalNodes={4}
      />,
    );
    for (const [status, text] of [["online", "在线 1 台"], ["offline", "离线 1 台"], ["standby", "待机 1 台"], ["unknown", "待确认 1 台"]]) {
      expect(html).toContain(`data-status="${status}" aria-hidden="true"></span><span>${text}</span>`);
    }
    expect(html).toContain("Pending Node: 待确认");
    expect(html).toContain('role="group" aria-label="服务器集群机架热力矩阵"');
  });

  it("空集群的在线率是「—」，百台时正好一百格且不留空槽", () => {
    const empty = renderToStaticMarkup(
      <ClusterHeatmap nodes={[]} onlinePct={0} onlineNodes={0} offlineNodes={0} totalNodes={0} />,
    );
    expect(empty).toContain('<span class="mao-progress-big-num">—</span>');
    expect(empty).not.toContain("NaN");

    const nodes = Array.from({ length: 100 }, (_, i) => createMockNode({ uuid: `n-${i}`, online: i >= 5 }));
    const full = renderToStaticMarkup(
      <ClusterHeatmap nodes={nodes} onlinePct={95} onlineNodes={95} offlineNodes={5} totalNodes={100} />,
    );
    expect(full.match(/<button[^>]*mao-heatmap-cell/g)).toHaveLength(100);
    expect(full.match(/mao-heatmap-cell is-offline/g)).toHaveLength(5);
    expect(full).not.toContain("is-empty-slot");
  });

  it("renders with EVA Unit-01 palette when colorTheme is eva", () => {
    const nodes: HomeNodeSummary[] = [
      createMockNode({ uuid: "node-1", online: true, netDown: 50 * 1024 }),
    ];
    const html = renderToStaticMarkup(
      <ClusterHeatmap
        nodes={nodes}
        onlinePct={100}
        onlineNodes={1}
        offlineNodes={0}
        totalNodes={1}
        colorTheme="eva"
      />,
    );

    expect(html).toContain('data-palette="eva"');
    expect(html).toContain("空闲");
    expect(html).toContain("高吞吐");
    expect(html).toContain("初号机紫");
  });

  it("fills empty slots with simulated data when mockFill is true", () => {
    const nodes = [createMockNode({ uuid: "n-1", online: true })];

    const htmlNormal = renderToStaticMarkup(
      <ClusterHeatmap
        nodes={nodes}
        onlinePct={100}
        onlineNodes={1}
        offlineNodes={0}
        totalNodes={1}
        mockFill={false}
      />,
    );
    expect(htmlNormal).toContain("is-empty-slot");
    expect(htmlNormal).not.toContain("is-mock-cell");
    expect(htmlNormal).toContain("机架 100 槽");

    const htmlMock = renderToStaticMarkup(
      <ClusterHeatmap
        nodes={nodes}
        onlinePct={100}
        onlineNodes={1}
        offlineNodes={0}
        totalNodes={1}
        mockFill={true}
      />,
    );
    expect(htmlMock).not.toContain("is-empty-slot");
    expect(htmlMock).toContain("is-mock-cell");
    expect(htmlMock).toContain("机架模拟槽位 #");
    expect(htmlMock).toContain("机架 100 槽");
  });
});
