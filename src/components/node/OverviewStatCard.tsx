import React from "react";
import {
  Activity,
  CircleDollarSign,
  Cpu,
  Database,
  HardDrive,
  Layers,
  Network,
  Server,
  Terminal,
  Timer,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { StatMetricIcon } from "../ui/StatMetricIcon";
import { formatBytes } from "@/utils/format";
import type { OverviewCardId } from "@/types/cfsm";
import { RenewalReminder } from "./RenewalReminder";
import type { RenewalReminderSource } from "@/utils/renewalReminder";
import { getRenewalReminders } from "@/utils/renewalReminder";

export interface OverviewData {
  totalNodes?: number;
  onlineNodes?: number;
  unknownNodes?: number;
  sourceIncomplete?: boolean;
  bandwidthSampleAt?: number;
  /** 故障离线（不含待机），口径见 utils/nodeStatus。 */
  offlineNodes?: number;
  /** 待机：允许关机的节点关着，不算离线、不拉低在线率。 */
  standbyNodes?: number;
  trafficUp?: number;
  trafficDown?: number;
  netUp?: number;
  netDown?: number;
  avgCpu?: number;
  totalRamUsed?: number;
  totalRamTotal?: number;
  ramPct?: number;
  totalDiskUsed?: number;
  totalDiskTotal?: number;
  diskPct?: number;
  totalTcpConn?: number;
  totalUdpConn?: number;
  totalSwapUsed?: number;
  totalSwapTotal?: number;
  swapPct?: number;
  totalProcesses?: number;
  totalCores?: number;
  recentRebootNode?: { name: string; seconds: number } | null;
}

export interface OverviewStatCardProps {
  cardId: OverviewCardId;
  overview?: OverviewData | null;
  todayTrafficTotal?: number | null;
  todayTrafficLoading?: boolean;
  showAssetCard?: boolean;
  isPriceVisible?: boolean;
  costSummary?: { remainingCny: number; totalOriginalPriceCny?: number } | null;
  costLoading?: boolean;
  showTrafficDetailButton?: boolean;
  showDetailButton?: boolean;
  renewalNodes?: RenewalReminderSource[];
  onWarmTraffic?: () => void;
  className?: string;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: (e: React.DragEvent<HTMLDivElement>) => void;
  onClick?: () => void;
}

export const OVERVIEW_CARD_TITLES: Record<OverviewCardId, string> = {
  connections: "活跃连接",
  cpu: "平均 CPU",
  ram: "内存用量",
  disk: "硬盘用量",
  uptime: "最近重启",
  asset: "资产总值",
  nodes: "节点在线",
  bandwidth: "实时带宽",
  swap: "虚拟内存",
  process: "活跃进程",
  cores: "计算核心",
};

const CARD_ICONS: Record<OverviewCardId, LucideIcon> = {
  connections: Network,
  cpu: Cpu,
  ram: Layers,
  disk: HardDrive,
  uptime: Timer,
  asset: CircleDollarSign,
  nodes: Server,
  bandwidth: Activity,
  swap: Database,
  process: Terminal,
  cores: Cpu,
};

function formatRebootAgo(seconds: number): { value: string; unit: string; fullText: string } {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return { value: "—", unit: "", fullText: "—" };
  }
  if (seconds < 60) {
    return { value: "刚刚", unit: "", fullText: "刚刚" };
  }
  const days = Math.floor(seconds / 86400);
  if (days >= 1) {
    return { value: String(days), unit: "天前", fullText: `${days}天前` };
  }
  const hours = Math.floor(seconds / 3600);
  if (hours >= 1) {
    return { value: String(hours), unit: "小时前", fullText: `${hours}小时前` };
  }
  const minutes = Math.max(1, Math.floor(seconds / 60));
  return { value: String(minutes), unit: "分钟前", fullText: `${minutes}分钟前` };
}

/** 资产统计页入口：有临期设备时变色，悬停弹续费提醒。 */
export function AssetEntry({
  nodes,
  onOpenChange,
}: {
  nodes: RenewalReminderSource[];
  onOpenChange?: (open: boolean) => void;
}) {
  const renewalCount = getRenewalReminders(nodes, Date.now(), { requireOnlineForExpired: true }).length;
  return (
    <RenewalReminder nodes={nodes} onOpenChange={onOpenChange}>
      <Link
        to="/assets"
        className="overview-card-action mao-stat-action"
        aria-label="打开资产统计页"
        title={renewalCount > 0 ? `${renewalCount} 台设备即将到期` : "资产统计"}
      >
        <CircleDollarSign size={14} className={renewalCount > 0 ? "text-(--status-warning)" : ""} />
      </Link>
    </RenewalReminder>
  );
}

export const OverviewStatCard: React.FC<OverviewStatCardProps> = ({
  cardId,
  overview,
  showAssetCard = true,
  isPriceVisible = true,
  costSummary,
  costLoading = false,
  showDetailButton = false,
  renewalNodes,
  className = "",
  draggable,
  onDragStart,
  onDragEnd,
  onClick,
}) => {
  const [renewalPopoverOpen, setRenewalPopoverOpen] = React.useState(false);

  const totalTcpConn = overview?.totalTcpConn ?? 0;
  const totalUdpConn = overview?.totalUdpConn ?? 0;
  const totalConnections = totalTcpConn + totalUdpConn;
  const avgCpu = overview?.avgCpu ?? 0;
  const onlineNodes = overview?.onlineNodes ?? 0;
  const offlineNodes = overview?.offlineNodes ?? 0;
  const standbyNodes = overview?.standbyNodes ?? 0;
  const totalNodes = overview?.totalNodes ?? 0;
  const expectedOnline = totalNodes - standbyNodes - (overview?.unknownNodes ?? 0);
  const onlinePct = expectedOnline > 0 ? (onlineNodes / expectedOnline) * 100 : null;
  const totalRamUsed = overview?.totalRamUsed ?? 0;
  const totalRamTotal = overview?.totalRamTotal ?? 0;
  const [ramUsedValue, ramUsedUnit] = formatBytes(totalRamUsed).split(" ");
  const ramPct = totalRamTotal > 0 ? (totalRamUsed / totalRamTotal) * 100 : null;
  const totalDiskUsed = overview?.totalDiskUsed ?? 0;
  const totalDiskTotal = overview?.totalDiskTotal ?? 0;
  const [diskUsedValue, diskUsedUnit] = formatBytes(totalDiskUsed).split(" ");
  const diskPct = totalDiskTotal > 0 ? (totalDiskUsed / totalDiskTotal) * 100 : null;
  const totalSwapUsed = overview?.totalSwapUsed ?? 0;
  const totalSwapTotal = overview?.totalSwapTotal ?? 0;
  const [swapUsedValue, swapUsedUnit] = formatBytes(totalSwapUsed).split(" ");
  const swapPct = overview?.swapPct ?? (totalSwapTotal > 0 ? totalSwapUsed / totalSwapTotal * 100 : 0);
  const netUp = overview?.netUp ?? 0, netDown = overview?.netDown ?? 0;
  const [bandwidthTotalValue, bandwidthTotalUnit] = formatBytes(netUp + netDown).split(" ");
  const totalProcesses = overview?.totalProcesses ?? 0;
  const totalCores = overview?.totalCores ?? 0;

  const renderAssetValue = () => {
    if (!isPriceVisible) return "保密";
    if (!costSummary) return costLoading ? "计算中" : "—";
    const totalOriginal = costSummary.totalOriginalPriceCny ?? 0;
    if (totalOriginal > 0 || costSummary.remainingCny > 0) {
      return (
        <>
          ¥{Math.round(costSummary.remainingCny)}
          {totalOriginal > 0 && (
            <span className="mao-stat-unit text-[13px] font-normal text-(--text-tertiary)">
              {" "}/ ¥{Math.round(totalOriginal)}
            </span>
          )}
        </>
      );
    }
    return `¥${Math.round(costSummary.remainingCny)}`;
  };

  const cardProps = {
    className: `mao-stat-card ${className}`,
    draggable,
    onDragStart,
    onDragEnd,
    onClick,
  };

  const liveCards: readonly OverviewCardId[] = ["connections", "cpu", "ram", "disk", "bandwidth", "swap", "process"];
  const partialCoverage = Boolean(overview?.sourceIncomplete) || (overview?.unknownNodes ?? 0) > 0;
  if (liveCards.includes(cardId) && (onlineNodes === 0 ||
    (cardId === "ram" && totalRamTotal <= 0) || (cardId === "disk" && totalDiskTotal <= 0) ||
    (cardId === "bandwidth" && overview?.bandwidthSampleAt === 0))) {
    return <div data-metric={cardId} data-state="empty" {...cardProps}>
      <div className="mao-stat-head">
        <div className="mao-stat-title-wrap">
          <StatMetricIcon metric={cardId} icon={CARD_ICONS[cardId]} />
          <span className="mao-stat-label">{OVERVIEW_CARD_TITLES[cardId]}</span>
        </div>
      </div>
      <div className="mao-stat-value">—</div>
      <div className="mao-stat-footer"><span className="mao-stat-caption">暂无已确认读数</span></div>
    </div>;
  }
  const observedScope = partialCoverage ? " · 仅已确认节点" : "";

  switch (cardId) {
    case "connections":
      return (
        <div key="connections" data-metric="connections" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="connections" icon={CARD_ICONS.connections} />
              <span className="mao-stat-label">活跃连接{observedScope}</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {totalConnections.toLocaleString()} <span className="mao-stat-unit">Conn</span>
          </div>
          <div className="mao-stat-footer">
            <span
              className="mao-stat-caption"
              title={`TCP 连接: ${totalTcpConn.toLocaleString()} · UDP 连接: ${totalUdpConn.toLocaleString()}`}
            >
              TCP {totalTcpConn.toLocaleString()} · UDP {totalUdpConn.toLocaleString()}
            </span>
          </div>
        </div>
      );

    case "cpu":
      return (
        <div key="cpu" data-metric="cpu" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="cpu" icon={CARD_ICONS.cpu} />
              <span className="mao-stat-label">平均 CPU{observedScope}</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {onlineNodes > 0 ? <>{avgCpu.toFixed(1)} <span className="mao-stat-unit">%</span></> : "—"}
          </div>
          <div className="mao-stat-footer">
            <span className="mao-stat-caption">
              {onlineNodes > 0 ? `${onlineNodes} 台在线服务器` : "暂无在线服务器"}
            </span>
          </div>
        </div>
      );

    case "ram":
      return (
        <div key="ram" data-metric="ram" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="ram" icon={CARD_ICONS.ram} />
              <span className="mao-stat-label">内存用量{observedScope}</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {ramUsedValue} <span className="mao-stat-unit">{ramUsedUnit}</span>
          </div>
          <div className="mao-stat-footer">
            <span
              className="mao-stat-caption"
              title={`已用: ${formatBytes(totalRamUsed)} / 总量: ${formatBytes(totalRamTotal)}`}
            >
              共 {formatBytes(totalRamTotal)} · {ramPct === null ? "—" : `${ramPct.toFixed(1)}%`}
            </span>
          </div>
        </div>
      );

    case "disk":
      return (
        <div key="disk" data-metric="disk" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="disk" icon={CARD_ICONS.disk} />
              <span className="mao-stat-label">硬盘用量{observedScope}</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {diskUsedValue} <span className="mao-stat-unit">{diskUsedUnit}</span>
          </div>
          <div className="mao-stat-footer">
            <span
              className="mao-stat-caption"
              title={`已用: ${formatBytes(totalDiskUsed)} / 总量: ${formatBytes(totalDiskTotal)}`}
            >
              共 {formatBytes(totalDiskTotal)} · {diskPct === null ? "—" : `${diskPct.toFixed(1)}%`}
            </span>
          </div>
        </div>
      );

    case "uptime": {
      const recentReboot = overview?.recentRebootNode
        ? {
            name: overview.recentRebootNode.name,
            ...formatRebootAgo(overview.recentRebootNode.seconds),
          }
        : null;
      return (
        <div key="uptime" data-metric="uptime" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="uptime" icon={CARD_ICONS.uptime} />
              <span className="mao-stat-label">最近重启</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {recentReboot ? (
              <>
                {recentReboot.value}{" "}
                {recentReboot.unit && (
                  <span className="mao-stat-unit">{recentReboot.unit}</span>
                )}
              </>
            ) : (
              "—"
            )}
          </div>
          <div className="mao-stat-footer">
            <span
              className="mao-stat-caption truncate"
              title={
                recentReboot
                  ? `最近重启设备: ${recentReboot.name} · ${recentReboot.fullText}`
                  : "暂无在线设备"
              }
            >
              {recentReboot ? recentReboot.name : "暂无在线设备"}
            </span>
          </div>
        </div>
      );
    }

    case "asset":
      if (!showAssetCard) return null;
      return (
        <div
          key="asset"
          className={`mao-stat-card${renewalPopoverOpen ? " is-popover-open" : ""} ${className}`}
          data-metric="asset"
          draggable={draggable}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onClick={onClick}
        >
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="asset" icon={CARD_ICONS.asset} />
              <span className="mao-stat-label">资产总值</span>
            </div>
            {showDetailButton && (
              <AssetEntry nodes={renewalNodes || []} onOpenChange={setRenewalPopoverOpen} />
            )}
          </div>
          <div className="mao-stat-value">
            {renderAssetValue()}
          </div>
          <div className="mao-stat-footer">
            <span className="mao-stat-caption">
              {!isPriceVisible ? "仅管理员可见" : "实时汇率折算"}
            </span>
          </div>
        </div>
      );

    case "nodes":
      return (
        <div key="nodes" data-metric="nodes" data-state={offlineNodes > 0 ? "alert" : undefined} {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="nodes" icon={CARD_ICONS.nodes} />
              <span className="mao-stat-label">节点在线</span>
            </div>
            {offlineNodes > 0 && (
              <span className="mao-stat-alert" role="img" aria-label={`${offlineNodes} 台离线`}>
                <TriangleAlert size={14} strokeWidth={2.2} aria-hidden="true" />
              </span>
            )}
          </div>
          <div className="mao-stat-value">
            {onlinePct === null ? "—" : <>{onlinePct.toFixed(1)} <span className="mao-stat-unit">%</span></>}
          </div>
          <div className="mao-stat-footer">
            <span
              className="mao-stat-caption"
              title={`在线: ${onlineNodes} · 离线: ${offlineNodes}${standbyNodes > 0 ? ` · 待机: ${standbyNodes}（不计入在线率）` : ""} · 总计: ${totalNodes}`}
            >
              {onlineNodes} 在线 · {offlineNodes} 离线{standbyNodes > 0 ? ` · ${standbyNodes} 待机` : ""} (共 {totalNodes} 台)
            </span>
          </div>
        </div>
      );

    case "bandwidth":
      return (
        <div key="bandwidth" data-metric="bandwidth" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="bandwidth" icon={CARD_ICONS.bandwidth} />
              <span className="mao-stat-label">实时带宽{observedScope}</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {bandwidthTotalValue} <span className="mao-stat-unit">{bandwidthTotalUnit}/s</span>
          </div>
          <div className="mao-stat-footer">
            <span
              className="mao-stat-caption"
              title={`实时上行: ${formatBytes(netUp)}/s · 实时下行: ${formatBytes(netDown)}/s`}
            >
              ↑ {formatBytes(netUp)}/s · ↓ {formatBytes(netDown)}/s
            </span>
          </div>
        </div>
      );

    case "swap":
      return (
        <div key="swap" data-metric="swap" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="swap" icon={CARD_ICONS.swap} />
              <span className="mao-stat-label">虚拟内存{observedScope}</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {totalSwapTotal > 0 ? (
              <>
                {swapUsedValue} <span className="mao-stat-unit">{swapUsedUnit}</span>
              </>
            ) : (
              <span className="mao-stat-unit text-[16px]">未配置</span>
            )}
          </div>
          <div className="mao-stat-footer">
            <span
              className="mao-stat-caption"
              title={totalSwapTotal > 0 ? `已用: ${formatBytes(totalSwapUsed)} / 总量: ${formatBytes(totalSwapTotal)}` : "已确认在线节点未分配 Swap"}
            >
              {totalSwapTotal > 0 ? `共 ${formatBytes(totalSwapTotal)} · ${swapPct.toFixed(1)}%` : "Swap 未激活"}
            </span>
          </div>
        </div>
      );

    case "process":
      return (
        <div key="process" data-metric="process" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="process" icon={CARD_ICONS.process} />
              <span className="mao-stat-label">活跃进程{observedScope}</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {totalProcesses.toLocaleString()} <span className="mao-stat-unit">Proc</span>
          </div>
          <div className="mao-stat-footer">
            <span className="mao-stat-caption">
              已确认在线节点的进程总和
            </span>
          </div>
        </div>
      );

    case "cores":
      return (
        <div key="cores" data-metric="cores" {...cardProps}>
          <div className="mao-stat-head">
            <div className="mao-stat-title-wrap">
              <StatMetricIcon metric="cores" icon={CARD_ICONS.cores} />
              <span className="mao-stat-label">计算核心</span>
            </div>
          </div>
          <div className="mao-stat-value">
            {totalCores} <span className="mao-stat-unit">Cores</span>
          </div>
          <div className="mao-stat-footer">
            <span className="mao-stat-caption">
              集群物理与虚拟核心总规模
            </span>
          </div>
        </div>
      );

    default:
      return null;
  }
};
