/**
 * 节点状态的唯一判定：星核、总览（集群卡、节点卡片 / 列表、计数）、故障提示（文案、颜色、排序）都走这里。
 *
 * 三态：
 * - online：在线；
 * - offline：故障离线，该在线却不在线，要告警；
 * - standby：待机，允许关机的节点（后台关了离线通知，比如家里那台电脑）此刻关着，不算故障，用中性色。
 * 另有 unknown：还没收到数据，三项都不计。
 *
 * 「允许关机」来自 `offline_notify_disabled`，后端只发给登录会话（Hub 内嵌一定是登录态）。访客拿不到时
 * `standby` 是 undefined，离线一律按故障离线算：看不出是不是有意关机，宁可照常报，也不把真故障藏成待机。
 */
export type NodeStatus = "online" | "offline" | "standby" | "unknown";

export interface NodeStatusSource {
  online: boolean | null | undefined;
  standby?: boolean;
}

export function resolveNodeStatus(online: boolean | null | undefined, standby?: boolean): NodeStatus {
  if (online === true) return "online";
  if (online === false) return standby === true ? "standby" : "offline";
  return "unknown";
}

export const nodeStatusOf = (node: NodeStatusSource): NodeStatus => resolveNodeStatus(node.online, node.standby);

export const NODE_STATUS_LABELS: Record<NodeStatus, string> = {
  online: "在线",
  offline: "离线",
  standby: "待机",
  unknown: "状态未知",
};

export interface NodeStatusCounts {
  online: number;
  /** 故障离线：星核、状态胶囊、问候语据此告警。 */
  offline: number;
  /** 待机：不算故障，不计入离线数。 */
  standby: number;
  unknown: number;
}

export function countNodeStatuses(nodes: Iterable<NodeStatusSource>): NodeStatusCounts {
  const counts: NodeStatusCounts = { online: 0, offline: 0, standby: 0, unknown: 0 };
  for (const node of nodes) counts[nodeStatusOf(node)] += 1;
  return counts;
}

/** 排序分段：在线 / 未知在前，故障离线其次（比待机更值得看见），待机最后。 */
export function nodeStatusSinkRank(status: NodeStatus): 0 | 1 | 2 {
  if (status === "offline") return 1;
  if (status === "standby") return 2;
  return 0;
}

/** 星核中间那行小字。 */
export function coreStatusLabel(total: number, counts: NodeStatusCounts): string {
  if (total === 0) return "SYNCING";
  if (counts.offline > 0) return `${counts.offline} OFFLINE`;
  if (counts.unknown > 0) return `${counts.unknown} UNKNOWN`;
  if (counts.standby > 0) return `${counts.standby} STANDBY`;
  return "ALL ONLINE";
}
