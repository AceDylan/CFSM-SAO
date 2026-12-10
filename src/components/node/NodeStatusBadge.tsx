import { NODE_STATUS_LABELS, type NodeStatus } from "@/utils/nodeStatus";

/** 只标出需要区分的状态；在灰色卡片上也能直接读出故障、计划待机或未同步。 */
export function NodeStatusBadge({ status }: { status: NodeStatus }) {
  if (status === "online") return null;
  return <span className="node-state-badge">{NODE_STATUS_LABELS[status]}</span>;
}
