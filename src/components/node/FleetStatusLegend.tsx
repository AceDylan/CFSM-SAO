import { NODE_STATUS_LABELS, type NodeStatus, type NodeStatusCounts } from "@/utils/nodeStatus";

const LEGEND_ORDER: readonly NodeStatus[] = ["online", "offline", "standby", "unknown"];

/** 在线条与方格矩阵共用的状态图例：形状色块 + 文字。在线、离线恒显示，待机、待确认有才显示。 */
export function FleetStatusLegend(counts: NodeStatusCounts) {
  return (
    <ul className="fleet-legend" aria-label="节点状态图例">
      {LEGEND_ORDER.filter((status) => status === "online" || status === "offline" || counts[status] > 0).map(
        (status) => (
          <li key={status} className="fleet-legend-item">
            <span className="fleet-mark" data-status={status} aria-hidden="true" />
            <span>{`${NODE_STATUS_LABELS[status]} ${counts[status]} 台`}</span>
          </li>
        ),
      )}
    </ul>
  );
}
