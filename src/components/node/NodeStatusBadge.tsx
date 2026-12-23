import { CircleCheck, CircleHelp, PowerOff, TriangleAlert, type LucideIcon } from "lucide-react";
import { NODE_STATUS_LABELS, type NodeStatus } from "@/utils/nodeStatus";

/** 状态图标，全站同一套：形状本身就能区分，不只靠颜色。 */
export const NODE_STATUS_ICONS: Record<NodeStatus, LucideIcon> = {
  online: CircleCheck,
  offline: TriangleAlert,
  standby: PowerOff,
  unknown: CircleHelp,
};

/** 只标出需要区分的状态；在灰色卡片上也能直接读出故障、计划待机或未同步。详情页标题旁连「在线」也标（showOnline）。 */
export function NodeStatusBadge({ status, showOnline = false }: { status: NodeStatus; showOnline?: boolean }) {
  if (status === "online" && !showOnline) return null;
  const Icon = NODE_STATUS_ICONS[status];
  return (
    <span className="node-state-badge" data-status={status}>
      <Icon size={12} strokeWidth={2.2} aria-hidden="true" />
      {NODE_STATUS_LABELS[status]}
    </span>
  );
}
