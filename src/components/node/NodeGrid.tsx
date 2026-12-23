import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Check,
  Orbit,
  Pencil,
  Server,
  Sparkles,
  X,
} from "lucide-react";
import { useFleetListControl, useOpenFleetNode, useRestoreFleetPosition } from "@/hooks/useFleetNavigation";
import { faultNodes, hasInlineAssetEntry } from "@/utils/fleetDrilldown";
import { Flag } from "@/components/ui/Flag";
import { AssetEntry, OverviewStatCard } from "./OverviewStatCard";
import { DomainWatchCard } from "./DomainWatchCard";
import { ResourcePeaks } from "./ResourcePeaks";
import { observedCapacity } from "@/utils/observedCapacity";
import { NodeSyncNotice } from "@/components/shell/NodeSyncNotice";
import { HubCore } from "@/components/shell/HubCore";
import { DraggableCostBall } from "@/components/node/DraggableCostBall";
import { ClusterHeatmap } from "./ClusterHeatmap";
import { FleetStatusLegend } from "./FleetStatusLegend";
import { NODE_STATUS_ICONS } from "./NodeStatusBadge";
import { useAuth } from "@/hooks/useAuth";
import { isHubEmbed } from "@/services/hubEmbed";
import { getLocalThemeSettings, saveLocalThemeSettings } from "@/services/themeSettingsStore";
import {
  useAllNodeMeta,
  useHomeNodeSummaries,
  useNodeOnlineSummaries,
  useNodeStoreStatus,
} from "@/hooks/useNode";
import { useHomepagePingOverview } from "@/hooks/usePingOverview";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useViewMode } from "@/hooks/useViewMode";
import { usePriceVisibility } from "@/hooks/usePriceVisibility";
import { getNodeMetricsSnapshot, type HomeNodeSummary } from "@/services/wsStore";
import { calculateCostSummary, getExchangeRates, readCachedExchangeRates } from "@/utils/cost";
import { useHiddenNodeUuids } from "@/hooks/useVisibleNodes";
import {
  getHomeGroupLabel,
  getHomeGroupOptions,
  getHomeRegionOptions,
  HOME_ALL_GROUP,
  HOME_ALL_REGION,
  sortHomeGroupOptions,
  type HomeRegionOption,
} from "@/utils/homeNodes";
import { getDisplayRegionCode } from "@/utils/geo";
import { useHomeSort } from "@/hooks/useHomeSort";
import { useHomeNodeOrder } from "@/hooks/useHomeNodeOrder";
import { useHourlyClock } from "@/hooks/useClock";
import { preloadAssetsPage } from "@/services/assetsPageLoader";
import { HomeSortControl } from "./HomeSortControl";
import {
  getOverviewRating,
} from "@/utils/overviewRating";
import { CompactNodeCard } from "./CompactNodeCard";
import { MiniNodeCard } from "./MiniNodeCard";
import { NodeCard } from "./NodeCard";
import { OverviewTrafficChart } from "./OverviewTrafficChart";
import { NodeListView } from "./NodeListView";
import {
  normalizeOverviewCards,
  type NodeViewMode,
  type ClusterOverviewMode,
  type MatrixColorTheme,
  type MatrixBootEffect,
} from "@/utils/themeSettings";
import type { OverviewCardId } from "@/types/cfsm";
import { getRenewalReminders, type RenewalReminderSource } from "@/utils/renewalReminder";
import { DiaTextReveal } from "@/components/ui/DiaTextReveal";
import { NODE_STATUS_LABELS, nodeStatusOf, type NodeStatusCounts } from "@/utils/nodeStatus";

// 卡片视图网格密度；列表档由独立组件布局。
const GRID_LAYOUT: Record<NodeViewMode, { className: string; minColumnWidth: number }> = {
  large: { className: "grid gap-4 xl:gap-5", minColumnWidth: 360 },
  compact: { className: "grid gap-3 xl:gap-4", minColumnWidth: 340 },
  mini: { className: "grid gap-3 xl:gap-3.5", minColumnWidth: 260 },
  // 占位以满足 Record 穷尽。
  list: { className: "", minColumnWidth: 0 },
};

type MiniGridStyle = CSSProperties & { "--mini-card-min-width": string };

// 标准 UUID 不含逗号，可安全拼成稳定签名。
const UUID_KEY_SEPARATOR = ",";

// 在线条的排列顺序：在线 → 待机 → 待确认 → 故障离线。
const FLEET_BAR_ORDER = ["online", "standby", "unknown", "offline"] as const;

type IdleCapableWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

interface HomeOverview {
  totalNodes: number;
  onlineNodes: number;
  unknownNodes: number;
  sourceIncomplete: boolean;
  bandwidthSampleAt: number;
  /** 故障离线（不含待机）；三态口径见 utils/nodeStatus。 */
  offlineNodes: number;
  /** 待机：允许关机的节点关着，不算故障、不拉低在线率。 */
  standbyNodes: number;
  trafficUp: number;
  trafficDown: number;
  netUp: number;
  netDown: number;
  avgCpu: number;
  totalRamUsed: number;
  totalRamTotal: number;
  ramPct: number;
  totalDiskUsed: number;
  totalDiskTotal: number;
  diskPct: number;
  totalTcpConn: number;
  totalUdpConn: number;
  maxUptimeSeconds: number;
  recentRebootNode: { name: string; seconds: number } | null;
  totalSwapUsed: number;
  totalSwapTotal: number;
  swapPct: number;
  totalProcesses: number;
  totalCores: number;
}

function HomeBrand({ siteName }: { siteName: string }) {
  return (
    <header className="home-brand sr-only" aria-label="站点名称">
      <h1 className="home-brand-title" title={siteName}>
        {siteName}
      </h1>
    </header>
  );
}

function getTimeGreetingInfo(
  totalNodes: number,
  onlineNodes: number,
  offlineNodes: number,
  renewalCount: number,
  standbyNodes = 0,
  unknownNodes = 0,
  sourceIncomplete = false,
): { greeting: string; subtitle: string } {
  const hour = new Date().getHours();
  let greeting = "早上好";
  if (hour >= 0 && hour < 5) greeting = "夜深了";
  else if (hour >= 5 && hour < 11) greeting = "早上好";
  else if (hour >= 11 && hour < 13) greeting = "中午好";
  else if (hour >= 13 && hour < 18) greeting = "下午好";
  else greeting = "晚上好";

  // 1. 存在离线异常时，精准贴合实际情况告警提示
  if (totalNodes > 0 && offlineNodes > 0) {
    if (offlineNodes === totalNodes && !sourceIncomplete) {
      return {
        greeting,
        subtitle: "您的服务器已全部离线，请及时排查网络与连接状态。",
      };
    }
    return {
      greeting,
      subtitle: `检测到 ${offlineNodes} 台服务器处于离线状态，请及时排查处理。`,
    };
  }

  if (sourceIncomplete || unknownNodes > 0) {
    return { greeting, subtitle: "部分监控数据尚未确认，以下为当前可见的节点。" };
  }

  // 2. 暂未连接服务器
  if (totalNodes === 0) {
    return {
      greeting,
      subtitle: "暂未检测到在线服务器，等待节点客户端数据上报。",
    };
  }

  // 待机节点是有意关着的：照常报健康，顺带说一句，免得被当成漏报。
  const standbyNote = standbyNodes > 0 ? `另有 ${standbyNodes} 台可关机节点处于待机。` : "";

  // 3. 临期提醒（无离线节点但有临近到期节点）
  if (renewalCount > 0) {
    return {
      greeting,
      subtitle: `当前有 ${renewalCount} 台服务器临近到期，请留意续费维护。`,
    };
  }

  if (standbyNote) {
    return {
      greeting,
      subtitle: onlineNodes > 0 ? `在线服务器运行平稳，${standbyNote}` : `可关机节点均已关机待机，没有需要处理的故障。`,
    };
  }

  // 4. 全员在线健康：按时段给出贴切且长度均衡的生产/工作问候
  if (hour >= 0 && hour < 5) {
    return {
      greeting,
      subtitle: "夜间全站服务器运行平稳，各项指标持续实时监控中。",
    };
  }
  if (hour >= 5 && hour < 11) {
    return {
      greeting,
      subtitle: "全站服务器运行健康，系统资源与网络指标持续监控中。",
    };
  }
  if (hour >= 11 && hour < 13) {
    return {
      greeting,
      subtitle: "当前所有服务器运行平稳，系统负载与核心指标持续采集中。",
    };
  }
  if (hour >= 13 && hour < 18) {
    return {
      greeting,
      subtitle: "所有服务器运行稳定，系统负载与网络吞吐持续监控中。",
    };
  }
  return {
    greeting,
    subtitle: "全站服务器运行良好，网络状态与系统负载数据持续采集中。",
  };
}

function HomeOverviewCards({
  overview,
  costSummary,
  costLoading,
  showOverviewRatings,
  showBandwidthRating,
  bandwidthRatingLabels,
  showDetailButton,
  showAssetCard,
  renewalNodes,
  dense,
  username,
  loggedIn,
  onShowFaults,
  visibleNodes,
  nameByUuid,
  clusterOverviewMode = "classic",
  matrixColorTheme = "default",
  matrixMockFill = false,
  matrixBootAnimation = true,
  matrixBootEffect = "laser-scan",
  matrixCustomPattern = null,
  overviewCards,
  overviewCardOrder,
}: {
  overview: HomeOverview;
  costSummary: { remainingCny: number; totalOriginalPriceCny?: number } | null;
  costLoading: boolean;
  dense: boolean;
  showOverviewRatings: boolean;
  showBandwidthRating: boolean;
  bandwidthRatingLabels: string;
  showDetailButton: boolean;
  showAssetCard: boolean;
  renewalNodes: RenewalReminderSource[];
  username: string;
  loggedIn: boolean;
  onShowFaults: () => void;
  visibleNodes: HomeNodeSummary[];
  nameByUuid: Map<string, string>;
  clusterOverviewMode?: ClusterOverviewMode;
  matrixColorTheme?: MatrixColorTheme;
  matrixMockFill?: boolean;
  matrixBootAnimation?: boolean;
  matrixBootEffect?: MatrixBootEffect;
  matrixCustomPattern?: number[] | null;
  overviewCards?: OverviewCardId[];
  overviewCardOrder?: OverviewCardId[];
}) {
  const queryClient = useQueryClient();
  const deck = isHubEmbed();
  const openNodeDetail = useOpenFleetNode();
  const StatusPill = overview.offlineNodes > 0 ? "button" : "span";
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState("");
  const handleStartEdit = () => {
    if (!loggedIn) return;
    setTempName(username === "Admin" ? "" : username);
    setIsEditingName(true);
  };

  const handleSaveName = () => {
    const finalName = tempName.trim().slice(0, 40);
    if (finalName) {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem("cfsm_admin_username", finalName);
      }
      saveLocalThemeSettings({ ...getLocalThemeSettings(), adminNickname: finalName });
      queryClient.invalidateQueries({ queryKey: ["me"] });
    }
    setIsEditingName(false);
  };

  // 在线率只看「该在线」的节点：待机节点有意关着，不拉低在线率。
  const expectedOnline = overview.totalNodes - overview.standbyNodes - overview.unknownNodes;
  const onlinePct = expectedOnline > 0 ? (overview.onlineNodes / expectedOnline) * 100 : 0;
  const { isPriceVisible } = usePriceVisibility();

  const bandwidthRating =
    showOverviewRatings && showBandwidthRating && overview.bandwidthSampleAt > 0
      ? getOverviewRating({
        kind: "bandwidth",
        value: overview.netUp + overview.netDown,
        customLabels: bandwidthRatingLabels,
      })
      : null;

  const isAllHealthy = overview.offlineNodes === 0 && overview.unknownNodes === 0 && !overview.sourceIncomplete && overview.totalNodes > 0;
  const StatusPillIcon = NODE_STATUS_ICONS[isAllHealthy ? "online" : overview.offlineNodes > 0 ? "offline" : "unknown"];
  const fleetCounts: NodeStatusCounts = {
    online: overview.onlineNodes,
    offline: overview.offlineNodes,
    standby: overview.standbyNodes,
    unknown: overview.unknownNodes,
  };
  const renewalReminders = getRenewalReminders(renewalNodes, Date.now(), {
    requireOnlineForExpired: true,
  });
  const renewalCount = renewalReminders.length;
  const greetingInfo = getTimeGreetingInfo(
    overview.totalNodes,
    overview.onlineNodes,
    overview.offlineNodes,
    renewalCount,
    overview.standbyNodes,
    overview.unknownNodes,
    overview.sourceIncomplete,
  );

  const activeCardIds = useMemo(() => {
    return normalizeOverviewCards(overviewCards ?? overviewCardOrder);
  }, [overviewCards, overviewCardOrder]);

  const renderCard = (cardId: OverviewCardId) => {
    return (
      <OverviewStatCard
        key={cardId}
        cardId={cardId}
        overview={overview}
        showAssetCard={showAssetCard}
        isPriceVisible={isPriceVisible}
        costSummary={costSummary}
        costLoading={costLoading}
        showDetailButton={showDetailButton}
        renewalNodes={renewalNodes}
      />
    );
  };

  return (
    <section
      className={`mao-dashboard-hero home-overview${dense ? " is-dense" : ""}${deck ? " is-deck" : ""}`}
      aria-label="首页总览"
      data-palette={matrixColorTheme || "default"}
    >
      {/* Hub 内嵌：域名 · 星核 · 集群三栏（星核的接力落点也在这里）；独立打开：问候语 + 指标小卡片 */}
      {deck ? (
        <>
          <DomainWatchCard />
          <HubCore />
        </>
      ) : (
        <div className="mao-hero-main">
          <div className="mao-hero-header">
            <div className="mao-badge">
              <Sparkles size={12} className="text-(--text-primary)" />
              <span>监控总览</span>
            </div>
            <h1 className="mao-hero-greeting flex items-center gap-1.5 flex-wrap">
              <span>{greetingInfo.greeting}，</span>
              {isEditingName ? (
                <span className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    autoFocus
                    maxLength={40}
                    value={tempName}
                    onChange={(e) => setTempName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveName();
                      if (e.key === "Escape") setIsEditingName(false);
                    }}
                    placeholder="输入昵称 (如 jerry)"
                    className="px-2 py-0.5 text-base rounded bg-(--input-bg,rgba(0,0,0,0.3)) border border-(--accent) text-(--text-primary) focus:outline-none w-36"
                  />
                  <button
                    type="button"
                    onClick={handleSaveName}
                    className="p-1 rounded bg-(--accent) text-white font-medium hover:opacity-90 transition-opacity"
                    title="保存"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingName(false)}
                    className="p-1 rounded bg-white/10 text-(--text-muted) hover:text-(--text-primary) transition-colors"
                    title="取消"
                  >
                    <X size={14} />
                  </button>
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 group ${loggedIn ? "cursor-pointer" : ""}`}
                  onClick={loggedIn ? handleStartEdit : undefined}
                  title={loggedIn ? "点击快速修改管理员昵称" : undefined}
                >
                  <DiaTextReveal text={username || "Guest"} />
                  {loggedIn && (
                    <Pencil
                      size={13}
                      className="text-(--text-muted) opacity-0 group-hover:opacity-80 hover:text-(--accent) transition-all"
                    />
                  )}
                </span>
              )}
            </h1>
            <p className="mao-hero-subtitle">
              {greetingInfo.subtitle}
            </p>
          </div>

          {/* 6 宫格指标卡片 */}
          <div className="mao-stat-grid">
            {activeCardIds.map((cardId) => renderCard(cardId))}
          </div>
        </div>
      )}

      {/* 右侧集群状态区域 */}
      <div className="mao-hero-side">
        <div
          className="mao-progress-container"
          data-palette={matrixColorTheme || "default"}
        >
          <div className="mao-progress-head">
            <div className="mao-progress-title-wrap">
              <h3 className="mao-progress-title">
                <Activity size={17} className="text-(--text-primary)" />
                <span>集群状态</span>
              </h3>
              <p className="mao-progress-subtitle">
                {clusterOverviewMode !== "classic"
                  ? "全节点实时负载与机架全景"
                  : deck
                    ? "资源水位与实时网络吞吐"
                    : "服务器在线率与实时网络吞吐"}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">

              <StatusPill
                {...(overview.offlineNodes > 0 ? {
                  type: "button" as const, onClick: onShowFaults,
                  "aria-label": `查看 ${overview.offlineNodes} 台故障离线节点`,
                  "aria-controls": "fleet-node-list",
                } : {})}
                className={`mao-status-pill ${isAllHealthy ? "is-healthy" : "is-warning"}`}>
                <StatusPillIcon size={12} strokeWidth={2.4} aria-hidden="true" />
                {isAllHealthy
                  ? overview.standbyNodes > 0 ? `状态健康 · 待机 ${overview.standbyNodes}` : "状态健康"
                  : overview.offlineNodes > 0 ? `存在离线 (${overview.offlineNodes})` : overview.sourceIncomplete || overview.unknownNodes > 0 ? "数据待确认" : "未连接"}
                {overview.offlineNodes > 0 && <span aria-hidden="true">›</span>}
              </StatusPill>
              {bandwidthRating && (
                <span
                  className="overview-card-rating is-bandwidth-badge"
                  data-rating-level={bandwidthRating.level}
                  title={`全站实时带宽评级: ${bandwidthRating.label}`}
                >
                  <span className="mao-status-dot" />
                  {bandwidthRating.label}
                </span>
              )}
              {deck && showDetailButton && <AssetEntry nodes={renewalNodes} />}
            </div>
          </div>

          {/* 根据集群状态展示设置，分别呈现「经典布局」或「独立全屏版面」 */}
          {clusterOverviewMode === "classic" ? (
            <>
              {/* 进度模块 1：内嵌时在线情况星核已经写了，这里看哪台最吃紧；独立打开仍是在线率 */}
              {deck ? (
                <ResourcePeaks nodes={visibleNodes} nameByUuid={nameByUuid} />
              ) : (
                <div className="mao-progress-section">
                  <div className="mao-progress-section-header">
                    <div className="flex items-baseline gap-1.5">
                      <span className="mao-progress-big-num">{expectedOnline > 0 ? `${onlinePct.toFixed(0)}%` : "—"}</span>
                      <span className="mao-progress-unit-label">在线率</span>
                    </div>
                    <div className="flex items-center gap-3">
                      {overview.standbyNodes > 0 && (
                        <div className="mao-progress-tag-box">
                          <span className="mao-progress-tag-label">待机</span>
                          <span className="mao-progress-tag-val">{overview.standbyNodes} 台</span>
                        </div>
                      )}
                      <div className="mao-progress-tag-box">
                        <span className="mao-progress-tag-label">离线服务器</span>
                        <span className="mao-progress-tag-val">{overview.offlineNodes} 台</span>
                      </div>
                    </div>
                  </div>
                  {/* 节点展示：达到 51 台时切换为纯无缝一体化进度条，少于 51 台时呈现经典胶囊块 */}
                  {overview.totalNodes >= 51 ? (
                    <div
                      className="mao-seamless-progress is-fleet"
                      role="progressbar"
                      aria-label="服务器在线率"
                      aria-valuenow={Math.round(onlinePct)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuetext={FLEET_BAR_ORDER.map((status) => `${NODE_STATUS_LABELS[status]} ${fleetCounts[status]} 台`).join("，")}
                      title={`在线: ${overview.onlineNodes} 台 (${onlinePct.toFixed(1)}%) · 离线: ${overview.offlineNodes} 台${overview.standbyNodes > 0 ? ` · 待机: ${overview.standbyNodes} 台` : ""}${overview.unknownNodes > 0 ? ` · 待确认: ${overview.unknownNodes} 台` : ""}`}
                    >
                      {FLEET_BAR_ORDER.filter((status) => fleetCounts[status] > 0).map((status) => (
                        <div
                          key={status}
                          className={`mao-seamless-segment is-${status}`}
                          style={{ width: `${(fleetCounts[status] / overview.totalNodes) * 100}%` }}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="mao-node-blocks is-fleet" role="presentation">
                      {overview.totalNodes > 0 ? (
                        Array.from({ length: overview.totalNodes }, (_, i) => {
                          // 在线 → 待机 → 未知 → 故障离线，同 nodeStatus 的三态。
                          const status =
                            i < overview.onlineNodes
                              ? "online"
                              : i < overview.onlineNodes + overview.standbyNodes
                                ? "standby"
                                : i >= overview.totalNodes - overview.offlineNodes
                                  ? "offline"
                                  : "unknown";
                          return (
                            <span
                              key={i}
                              className={`mao-node-block is-${status}`}
                              title={`服务器 ${i + 1}: ${NODE_STATUS_LABELS[status]}`}
                            />
                          );
                        })
                      ) : (
                        <span className="mao-node-block is-unknown" />
                      )}
                    </div>
                  )}
                  <div className="mao-progress-section-footer is-fleet">
                    <FleetStatusLegend {...fleetCounts} />
                    <span>总计 {overview.totalNodes} 台</span>
                  </div>
                </div>
              )}

              {/* 进度模块 2：实时动态网络曲线图 */}
              <OverviewTrafficChart
                netUp={overview.netUp}
                netDown={overview.netDown}
                sampleAt={overview.bandwidthSampleAt}
              />
            </>
          ) : (
            /* 矩阵布局：整屏呈现服务器机架方格热力矩阵 */
            <div className="mao-cluster-body-wrap">
              <div className="mao-cluster-pane">
                <ClusterHeatmap
                  openNodeDetail={openNodeDetail}
                  nodes={visibleNodes}
                  nameByUuid={nameByUuid}
                  onlinePct={onlinePct}
                  onlineNodes={overview.onlineNodes}
                  offlineNodes={overview.offlineNodes}
                  standbyNodes={overview.standbyNodes}
                  totalNodes={overview.totalNodes}
                  colorTheme={matrixColorTheme}
                  mockFill={matrixMockFill}
                  bootAnimation={matrixBootAnimation}
                  bootEffect={matrixBootEffect}
                  customPattern={matrixCustomPattern}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function GroupTabs({
  groups,
  selectedGroup,
  onSelectGroup,
}: {
  groups: string[];
  selectedGroup: string;
  onSelectGroup: (group: string) => void;
}) {
  return (
    <div className="home-group-tabs" role="group" aria-label="服务器分组">
      <button
        type="button"
        aria-pressed={selectedGroup === HOME_ALL_GROUP}
        data-active={selectedGroup === HOME_ALL_GROUP ? "true" : "false"}
        onClick={() => onSelectGroup(HOME_ALL_GROUP)}
      >
        全部
      </button>
      {groups.map((group) => (
        <button
          key={group}
          type="button"
          aria-pressed={selectedGroup === group}
          data-active={selectedGroup === group ? "true" : "false"}
          onClick={() => onSelectGroup(group)}
          title={group}
        >
          {group}
        </button>
      ))}
    </div>
  );
}

// 地区筛选栏: GPU 合成器硬件加速 (0% 主线程占用/零开屏卡顿) + 极速手势拖拽 + 物理惯性滑行 + 点选定格/再次点击即时恢复
const RegionTabs = memo(function RegionTabs({
  regions,
  selectedRegion,
  onSelectRegion,
}: {
  regions: HomeRegionOption[];
  selectedRegion: string;
  onSelectRegion: (region: string) => void;
}) {
  const barRef = useRef<HTMLElement>(null);
  const capsuleRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const singleSetRef = useRef<HTMLDivElement>(null);

  const [isOverflowing, setIsOverflowing] = useState(() => {
    if (typeof window !== "undefined") {
      if (window.innerWidth < 640) return regions.length > 4;
      return regions.length >= 6;
    }
    return regions.length >= 6;
  });

  const [isAnimated, setIsAnimated] = useState(true);

  const marqueeDuration = Math.max(16, regions.length * 3.2);

  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartTrackXRef = useRef(0);
  const currentTrackXRef = useRef(0);
  const hasMovedRef = useRef(false);
  const pointerHistoryRef = useRef<Array<{ x: number; time: number }>>([]);
  const inertiaRafRef = useRef<number | null>(null);

  const hasSelected = selectedRegion !== HOME_ALL_REGION;

  const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

  // 1. 视口溢出检测
  useIsomorphicLayoutEffect(() => {
    const bar = barRef.current;
    const singleSet = singleSetRef.current;
    if (!bar || !singleSet) return;

    const updateDimensions = () => {
      const availableWidth = Math.min(bar.clientWidth, 540);
      const setWidth = singleSet.offsetWidth;
      const overflow = setWidth > availableWidth + 2;
      setIsOverflowing(overflow);
    };

    updateDimensions();

    const observer = new ResizeObserver(() => {
      updateDimensions();
    });

    observer.observe(bar);
    observer.observe(singleSet);

    return () => {
      observer.disconnect();
    };
  }, [regions]);

  // 清理惯性定时器
  useEffect(() => {
    return () => {
      if (inertiaRafRef.current) cancelAnimationFrame(inertiaRafRef.current);
    };
  }, []);

  // 循环映射算法：将任意正负物理坐标无缝折叠回 [-singleWidth, 0]，杜绝任何拖拽与滑行露白
  const getWrappedX = (rawX: number, singleWidth: number) => {
    if (singleWidth <= 0) return 0;
    let norm = rawX % singleWidth;
    if (norm > 0) norm -= singleWidth;
    return norm; // 恒定位于 [-singleWidth, 0]，正好对应首尾相连的两组连续镜像
  };

  // 恢复 CSS 硬件加速巡航（将当前物理位移精确映射为 animationDelay）
  const resumeMarqueeAtCurrentX = (trackX: number) => {
    const track = trackRef.current;
    const singleSet = singleSetRef.current;
    if (!track || !singleSet) return;

    const singleWidth = singleSet.offsetWidth || track.scrollWidth / 3;
    if (singleWidth <= 0) return;

    const normX = getWrappedX(trackX, singleWidth);
    let progress = (-normX) / singleWidth; // 0 到 1 之间的进度
    if (progress >= 1 || progress <= 0) progress = 0;
    const delay = -(progress * marqueeDuration);

    track.style.animationDelay = `${delay}s`;
    track.classList.add("is-animated");
    // 强制触发重排，让浏览器在当前帧立即解析并装载 CSS 动画
    void track.offsetWidth;
    // 动画已在当前帧就绪接管，此时安全清除 inline transform，杜绝 1 帧归零空白闪烁
    track.style.transform = "";
    setIsAnimated(true);
  };

  // 2. 手势拖拽与鼠标拖拽（绝不使用 setPointerCapture 拦截子元素，保证按钮点击 100% 触发）
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isOverflowing) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;

    // 停止正在进行的惯性滑行
    if (inertiaRafRef.current) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }

    const track = trackRef.current;
    if (!track) return;

    const singleWidth = singleSetRef.current?.offsetWidth || track.scrollWidth / 3;

    // 精准截获当前动画运行到的亚像素物理坐标，并立即折叠至标准无缝区间
    const style = window.getComputedStyle(track);
    const matrix = new DOMMatrix(style.transform);
    const currentX = getWrappedX(matrix.m41, singleWidth);

    track.style.transform = `translate3d(${currentX}px, 0, 0)`;
    track.classList.remove("is-animated");
    void track.offsetWidth;
    setIsAnimated(false);

    isDraggingRef.current = true;
    hasMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartTrackXRef.current = currentX;
    currentTrackXRef.current = currentX;
    pointerHistoryRef.current = [{ x: e.clientX, time: performance.now() }];

    const onPointerMoveWindow = (moveEvent: PointerEvent) => {
      if (!isDraggingRef.current || !trackRef.current) return;
      const deltaX = moveEvent.clientX - dragStartXRef.current;
      if (Math.abs(deltaX) > 4) {
        hasMovedRef.current = true;
      }

      const now = performance.now();
      const history = pointerHistoryRef.current;
      history.push({ x: moveEvent.clientX, time: now });
      if (history.length > 6) history.shift();

      const singleW = singleSetRef.current?.offsetWidth || trackRef.current.scrollWidth / 3;
      const rawX = dragStartTrackXRef.current + deltaX;
      const nextX = getWrappedX(rawX, singleW);
      currentTrackXRef.current = nextX;
      trackRef.current.style.transform = `translate3d(${nextX}px, 0, 0)`;
    };

    const onPointerUpWindow = () => {
      window.removeEventListener("pointermove", onPointerMoveWindow);
      window.removeEventListener("pointerup", onPointerUpWindow);
      window.removeEventListener("pointercancel", onPointerUpWindow);

      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;

      // 快速滑动惯性计算 (Inertia Fling)
      const now = performance.now();
      const history = pointerHistoryRef.current.filter((p) => now - p.time < 90);
      let velocity = 0;
      if (history.length >= 2) {
        const first = history[0];
        const last = history[history.length - 1];
        const dt = (last.time - first.time) / 1000;
        if (dt > 0.008) {
          velocity = (last.x - first.x) / dt; // px/s
        }
      }

      velocity = Math.max(-2000, Math.min(2000, velocity));

      // 若有明显甩动力度，启动阻尼惯性滑行
      if (Math.abs(velocity) > 80) {
        let currentPos = currentTrackXRef.current;
        let lastFrameTime = performance.now();

        const inertiaStep = (frameNow: number) => {
          const dt = Math.min((frameNow - lastFrameTime) / 1000, 0.033);
          lastFrameTime = frameNow;

          currentPos += velocity * dt;
          const singleW = singleSetRef.current?.offsetWidth || (trackRef.current ? trackRef.current.scrollWidth / 3 : 0);
          const wrappedPos = getWrappedX(currentPos, singleW);
          currentTrackXRef.current = wrappedPos;
          if (trackRef.current) {
            trackRef.current.style.transform = `translate3d(${wrappedPos}px, 0, 0)`;
          }

          velocity *= Math.pow(0.92, dt * 60);

          if (Math.abs(velocity) > 12) {
            inertiaRafRef.current = requestAnimationFrame(inertiaStep);
          } else {
            inertiaRafRef.current = null;
            // 惯性平息后：若未选中则无缝恢复 CSS 合成器巡航，若已选中则停泊在当前位置
            if (!hasSelected) {
              resumeMarqueeAtCurrentX(wrappedPos);
            }
          }
        };

        inertiaRafRef.current = requestAnimationFrame(inertiaStep);
      } else {
        // 未甩动：若未选中则恢复 CSS 巡航
        if (!hasSelected) {
          resumeMarqueeAtCurrentX(currentTrackXRef.current);
        }
      }

      // 50ms 后释放 hasMoved 状态，防止误触刚刚拖拽松手时的点击
      setTimeout(() => {
        hasMovedRef.current = false;
      }, 50);
    };

    window.addEventListener("pointermove", onPointerMoveWindow);
    window.addEventListener("pointerup", onPointerUpWindow);
    window.addEventListener("pointercancel", onPointerUpWindow);
  };

  // 3. 标签点击（防拖拽误触 + 点击选中定格 / 再次点击立即恢复流动）
  const handleChipClick = (code: string) => {
    if (hasMovedRef.current) return;

    const active = selectedRegion === code;
    const nextCode = active ? HOME_ALL_REGION : code;
    onSelectRegion(nextCode);

    // 如果从选中状态切换为取消选中（恢复全部节点），且当前未在动画中，立即恢复 CSS 漫游
    if (active && !isAnimated) {
      resumeMarqueeAtCurrentX(currentTrackXRef.current);
    }
  };

  const renderChip = (code: string, count: number, suffix: string, isClone = false) => {
    const active = selectedRegion === code;
    return (
      <button
        key={`${code}-${suffix}`}
        type="button"
        className="home-region-chip"
        data-active={active ? "true" : "false"}
        aria-pressed={active}
        tabIndex={isClone ? -1 : 0}
        aria-hidden={isClone ? "true" : undefined}
        onClick={() => handleChipClick(code)}
        onDragStart={(e) => e.preventDefault()}
        title={code}
      >
        <Flag region={code} size={14} />
        <span className="home-region-chip-code">{code}</span>
        <span className="home-region-chip-count">{count}</span>
      </button>
    );
  };

  const trackStyle: CSSProperties = {
    ...(isOverflowing ? ({ "--marquee-duration": `${marqueeDuration}s` } as CSSProperties) : {}),
    animationPlayState: hasSelected ? "paused" : "running",
  };

  return (
    <section ref={barRef} className="home-region-bar" aria-label="地区筛选">
      <div
        ref={capsuleRef}
        className="home-region-capsule"
        data-looping={isOverflowing ? "true" : "false"}
        onPointerDown={onPointerDown}
      >
        <div
          ref={trackRef}
          className={`home-region-track ${isOverflowing && isAnimated ? "is-animated" : ""}`}
          style={trackStyle}
          role="group"
        >
          <div className="home-region-set" ref={singleSetRef}>
            {regions.map(({ code, count }) => renderChip(code, count, "a"))}
          </div>
          {isOverflowing && (
            <>
              <div className="home-region-set" aria-hidden="true">
                {regions.map(({ code, count }) => renderChip(code, count, "b", true))}
              </div>
              <div className="home-region-set" aria-hidden="true">
                {regions.map(({ code, count }) => renderChip(code, count, "c", true))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
});

export function NodeGrid() {
  const now = useHourlyClock();
  const nodes = useHomeNodeSummaries();
  const nodeOnlineSummaries = useNodeOnlineSummaries();
  const allMeta = useAllNodeMeta();
  const storeStatus = useNodeStoreStatus();
  const { hydrated: storeHydrated, nodeInfoError, partial } = storeStatus;
  const { data: me } = useAuth();
  const { data: publicConfig } = usePublicConfig();
  const siteName = publicConfig?.sitename?.trim() || "节点概览";
  const themeSettings = useThemeSettings();
  const { mode } = useViewMode();
  const sort = useHomeSort();
  // enableHomeSort 控制访客能否改排序;关闭时无视 session 覆盖、直接用管理员默认序(默认仍是 weight)。
  const sortEnabled = themeSettings.isReady && themeSettings.enableHomeSort;
  const sortField = sortEnabled ? sort.field : themeSettings.homeSortField;
  const sortDirection = sortEnabled ? sort.direction : themeSettings.homeSortDirection;
  const [selectedGroup, setSelectedGroup] = useFleetListControl("group", HOME_ALL_GROUP);
  const [selectedRegion, setSelectedRegion] = useFleetListControl("region", HOME_ALL_REGION);
  const [faultsOnly, setFaultsOnly] = useFleetListControl("faults", false);
  const listRef = useRef<HTMLElement>(null);
  useHomepagePingOverview(mode);

  const showFaultList = () => {
    setFaultsOnly(true);
    listRef.current?.focus({ preventScroll: true });
    listRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
  };

  // 首帧优先让问候语昵称流光与方格热力矩阵独占主线程渲染，下一帧再挂载数十张服务器卡片，消除开屏掉帧
  const [cardsReady, setCardsReady] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setCardsReady(true);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useRestoreFleetPosition(cardsReady && themeSettings.isReady && storeHydrated);

  // 摘要不含名称，先从完整 meta 解析主题隐藏列表，再统一过滤各类数据。
  const hiddenUuids = useHiddenNodeUuids();
  const visibleNodes = useMemo(
    () =>
      nodes.filter(
        (node) => (me?.logged_in === true || !node.hidden) && !hiddenUuids.has(node.uuid),
      ),
    [me?.logged_in, nodes, hiddenUuids],
  );
  // 资产统计与卡片使用同一可见性规则，避免泄露隐藏节点信息。
  const visibleMeta = useMemo(
    () =>
      allMeta.filter(
        (node) => (me?.logged_in === true || !node.hidden) && !hiddenUuids.has(node.uuid),
      ),
    [allMeta, me?.logged_in, hiddenUuids],
  );
  const renewalNodes = useMemo<RenewalReminderSource[]>(() => {
    const onlineByUuid = new Map(
      nodeOnlineSummaries.map((node) => [node.uuid, node.online]),
    );
    return visibleMeta.map((node) => ({
      ...node,
      online: onlineByUuid.get(node.uuid) ?? null,
    }));
  }, [nodeOnlineSummaries, visibleMeta]);
  // 「名称」排序需要展示名(摘要无 name),从 meta 注入。
  const nameByUuid = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of visibleMeta) map.set(node.uuid, node.name?.trim() || node.uuid);
    return map;
  }, [visibleMeta]);
  const overview = useMemo<HomeOverview>(() => {
    let onlineNodes = 0;
    let offlineNodes = 0;
    let standbyNodes = 0;
    let unknownNodes = 0;
    let bandwidthSampleAt = 0;
    let trafficUp = 0;
    let trafficDown = 0;
    let netUp = 0;
    let netDown = 0;
    let totalCpu = 0;
    const { totalRamUsed, totalRamTotal, totalDiskUsed, totalDiskTotal } = observedCapacity(visibleNodes);
    let totalTcpConn = 0;
    let totalUdpConn = 0;
    let totalSwapUsed = 0;
    let totalSwapTotal = 0;
    let totalProcesses = 0;

    for (const node of visibleNodes) {
      const metrics = getNodeMetricsSnapshot(node.uuid);
      const status = nodeStatusOf(node);
      if (status === "online") {
        onlineNodes += 1;
        bandwidthSampleAt = Math.max(bandwidthSampleAt, node.bandwidthSampleAt ?? 0);
        totalCpu += node.cpuPct || 0;
        totalTcpConn += node.tcpConn || 0;
        totalUdpConn += node.udpConn || 0;
        if (metrics) {
          totalSwapUsed += metrics.swapUsed || 0;
          totalSwapTotal += metrics.swapTotal || 0;
          totalProcesses += metrics.process || 0;
        }
      } else if (status === "offline") {
        offlineNodes += 1;
      } else if (status === "standby") {
        standbyNodes += 1;
      } else unknownNodes += 1;
      trafficUp += node.trafficUp;
      trafficDown += node.trafficDown;
      netUp += node.netUp;
      netDown += node.netDown;
    }

    let totalCores = 0;
    for (const meta of visibleMeta) {
      totalCores += meta.cpu_cores || 0;
    }

    const avgCpu = onlineNodes > 0 ? totalCpu / onlineNodes : 0;
    const ramPct = totalRamTotal > 0 ? (totalRamUsed / totalRamTotal) * 100 : 0;
    const swapPct = totalSwapTotal > 0 ? (totalSwapUsed / totalSwapTotal) * 100 : 0;
    const diskPct = totalDiskTotal > 0 ? (totalDiskUsed / totalDiskTotal) * 100 : 0;

    let maxUptimeSeconds = 0;
    let minUptimeSeconds = Number.POSITIVE_INFINITY;
    let recentRebootNode: { name: string; seconds: number } | null = null;

    for (const meta of visibleMeta) {
      const metrics = getNodeMetricsSnapshot(meta.uuid);
      if (metrics && metrics.online === true && Number.isFinite(metrics.uptime) && metrics.uptime > 0) {
        if (metrics.uptime > maxUptimeSeconds) {
          maxUptimeSeconds = metrics.uptime;
        }
        if (metrics.uptime < minUptimeSeconds) {
          minUptimeSeconds = metrics.uptime;
          recentRebootNode = {
            name: meta.name?.trim() || meta.uuid,
            seconds: metrics.uptime,
          };
        }
      }
    }

    return {
      totalNodes: visibleNodes.length,
      unknownNodes, sourceIncomplete: partial || nodeInfoError, bandwidthSampleAt,
      onlineNodes,
      offlineNodes,
      standbyNodes,
      trafficUp,
      trafficDown,
      netUp,
      netDown,
      avgCpu,
      totalRamUsed,
      totalRamTotal,
      ramPct,
      totalDiskUsed,
      totalDiskTotal,
      diskPct,
      totalTcpConn,
      totalUdpConn,
      maxUptimeSeconds,
      recentRebootNode,
      totalSwapUsed,
      totalSwapTotal,
      swapPct,
      totalProcesses,
      totalCores,
    };
  }, [visibleNodes, visibleMeta, partial, nodeInfoError]);
  const showHomeOverview = themeSettings.isReady && themeSettings.showHomeOverview;
  const hasNodes = visibleMeta.length > 0;
  const loggedIn = Boolean(me?.logged_in);
  const { isPriceVisible } = usePriceVisibility();
  const canAccessAssets = loggedIn || themeSettings.showPriceForGuests;
  // 资产总值卡片默认保持开启（展示与访客保密统一由 showPriceForGuests 控制）
  const showAssetCard = showHomeOverview && hasNodes;
  const showCostDetailButton =
    showAssetCard && themeSettings.isReady && themeSettings.showCostSummary && canAccessAssets &&
    hasInlineAssetEntry(isHubEmbed(), normalizeOverviewCards(themeSettings.overviewCards));
  const showCostFloatingButton =
    themeSettings.isReady &&
    themeSettings.showCostSummaryFloatingButton &&
    hasNodes &&
    canAccessAssets &&
    !showCostDetailButton;

  useEffect(() => {
    if (!showCostDetailButton && !showCostFloatingButton) return;

    const idleWindow = window as IdleCapableWindow;
    if (idleWindow.requestIdleCallback) {
      const handle = idleWindow.requestIdleCallback(preloadAssetsPage, { timeout: 6_000 });
      return () => idleWindow.cancelIdleCallback?.(handle);
    }

    // Safari 等无 requestIdleCallback 的浏览器，在首页稳定后再低优先级预取。
    const handle = window.setTimeout(preloadAssetsPage, 6_000);
    return () => window.clearTimeout(handle);
  }, [showCostDetailButton, showCostFloatingButton]);

  // 资产入口存在时预热汇率，供概览、价格排序和资产页复用。
  const costNeeded = showAssetCard || showCostFloatingButton;
  const rateQuery = useQuery({
    queryKey: ["cost-rates", themeSettings.costRateApiUrl],
    queryFn: ({ signal }) => getExchangeRates(themeSettings.costRateApiUrl, { signal }),
    initialData: () => readCachedExchangeRates(themeSettings.costRateApiUrl, true) ?? undefined,
    staleTime: 60 * 60 * 1000,
    // 「价格」排序也要汇率换算月化价,即便没显示资产卡也得拉一次;但空列表无需拉。
    // 价格不可见时结果用不上，不向第三方汇率接口发请求。
    enabled: isPriceVisible && (costNeeded || sortField === "price") && hasNodes,
    retry: 1,
  });
  const costSummary = useMemo(
    () =>
      rateQuery.data
        ? calculateCostSummary(
          visibleMeta,
          themeSettings.costIgnoredNodes,
          rateQuery.data.rates,
          themeSettings.costPremiums,
          now,
        )
        : null,
    [now, visibleMeta, themeSettings.costIgnoredNodes, themeSettings.costPremiums, rateQuery.data],
  );
  // 「价格」排序键:月化价格(CNY);免费/忽略/汇率缺失的节点 null,排到默认序之后。
  const priceByUuid = useMemo(() => {
    const map = new Map<string, number | null>();
    if (costSummary) {
      for (const detail of costSummary.details) {
        map.set(detail.uuid, detail.counted ? detail.monthlyCny : null);
      }
    }
    return map;
  }, [costSummary]);
  const costLoading = costNeeded && rateQuery.isLoading;
  const groupOptions = useMemo(
    () =>
      sortHomeGroupOptions(
        getHomeGroupOptions(visibleNodes),
        themeSettings.isReady ? themeSettings.homeGroupOrder : [],
      ),
    [visibleNodes, themeSettings.homeGroupOrder, themeSettings.isReady],
  );
  const groupFilteredNodes = useMemo(
    () =>
      selectedGroup === HOME_ALL_GROUP
        ? visibleNodes
        : visibleNodes.filter((node) => getHomeGroupLabel(node.group) === selectedGroup),
    [visibleNodes, selectedGroup],
  );
  // 地区选项在分组筛选之后统计,让国旗计数反映当前分组内的分布。
  const regionOptions = useMemo(
    () => getHomeRegionOptions(groupFilteredNodes),
    [groupFilteredNodes],
  );
  const filteredNodes = useMemo(
    () =>
      faultsOnly ? faultNodes(visibleNodes) : selectedRegion === HOME_ALL_REGION
        ? groupFilteredNodes
        : groupFilteredNodes.filter((node) => getDisplayRegionCode(node.region) === selectedRegion),
    [faultsOnly, visibleNodes, groupFilteredNodes, selectedRegion],
  );
  // 排序在分组筛选之后。离线永远沉底(写死,见 homeSort);实时网速走防抖(键平滑+滞回+5s 重排)。
  const orderedNodes = useHomeNodeOrder({
    nodes: filteredNodes,
    field: sortField,
    direction: sortDirection,
    nameByUuid,
    priceByUuid,
  });

  useEffect(() => {
    if (storeHydrated && selectedGroup !== HOME_ALL_GROUP && !groupOptions.includes(selectedGroup)) {
      setSelectedGroup(HOME_ALL_GROUP);
    }
  }, [storeHydrated, groupOptions, selectedGroup, setSelectedGroup]);

  // 选中的地区在当前分组里不存在了(切换分组/节点变化)就回到全部。
  useEffect(() => {
    if (
      storeHydrated && selectedRegion !== HOME_ALL_REGION &&
      !regionOptions.some((option) => option.code === selectedRegion)
    ) {
      setSelectedRegion(HOME_ALL_REGION);
    }
  }, [storeHydrated, regionOptions, selectedRegion, setSelectedRegion]);

  // 地区栏被配置关闭(热更新)时,清掉可能残留的地区筛选,否则会留下一个不可见的过滤条件。
  useEffect(() => {
    if (themeSettings.isReady && !themeSettings.showRegionBar && selectedRegion !== HOME_ALL_REGION) {
      setSelectedRegion(HOME_ALL_REGION);
    }
  }, [themeSettings.isReady, themeSettings.showRegionBar, selectedRegion, setSelectedRegion]);

  useEffect(() => {
    if (themeSettings.isReady && !themeSettings.showGroupTabs && selectedGroup !== HOME_ALL_GROUP) {
      setSelectedGroup(HOME_ALL_GROUP);
    }
  }, [themeSettings.isReady, themeSettings.showGroupTabs, selectedGroup, setSelectedGroup]);

  // 卡片列表只随 UUID 集合/顺序变化；卡片内部各自订阅实时数据。
  const uuidsKey = useMemo(
    () => orderedNodes.map((node) => node.uuid).join(UUID_KEY_SEPARATOR),
    [orderedNodes],
  );
  const orderedUuids = useMemo(
    () => (uuidsKey ? uuidsKey.split(UUID_KEY_SEPARATOR) : []),
    [uuidsKey],
  );
  // 列表档由下方 NodeListView 渲染,这里不必构造卡片元素。
  const cards = useMemo(
    () =>
      mode === "list"
        ? null
        : orderedUuids.map((uuid) => (
          <div key={uuid} className="min-w-0">
            {mode === "mini" ? (
              <MiniNodeCard uuid={uuid} />
            ) : mode === "compact" ? (
              <CompactNodeCard uuid={uuid} />
            ) : (
              <NodeCard uuid={uuid} />
            )}
          </div>
        )),
    [orderedUuids, mode],
  );
  const showGroupTabs =
    themeSettings.isReady && themeSettings.showGroupTabs && groupOptions.length > 1;
  const showHomeSort = sortEnabled && visibleNodes.length > 1;
  // 地区栏:只有一个地区时筛选无意义,>1 才显示。
  const showRegionBar =
    themeSettings.isReady && themeSettings.showRegionBar && regionOptions.length > 1;
  // 分组标签栏与卡片网格共用列定义，让标签栏左缘对齐首卡。
  const isMini = mode === "mini";
  const isList = mode === "list";
  const { className: gridClassName, minColumnWidth } = GRID_LAYOUT[mode];
  const gridWrapClassName = isMini ? `${gridClassName} node-grid-mini` : `${gridClassName} node-grid-auto`;
  // 列宽下限走 CSS 变量：600–899（折叠屏内屏 / 小平板）由 home.css 调低，保证排得下两列。
  const gridStyle = isList
    ? undefined
    : isMini
      ? ({ "--mini-card-min-width": `${minColumnWidth}px` } as MiniGridStyle)
      : { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, var(--node-grid-min, ${minColumnWidth}px)), 1fr))` };
  const gridElement = (
    <div className={gridWrapClassName} style={gridStyle}>
      {cardsReady ? cards : null}
    </div>
  );
  // 迷你与列表档的控件栏借用小卡列宽，避免跟随密集内容列而被压窄。
  const borrowControlsGrid = isMini || isList;
  const controlsWrapClassName = borrowControlsGrid
    ? "grid gap-3 home-controls-bar mb-4"
    : `${gridWrapClassName} home-controls-bar mb-4`;
  const controlsStyle = borrowControlsGrid
    ? {
      gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${GRID_LAYOUT.compact.minColumnWidth}px), 1fr))`,
    }
    : gridStyle;

  if (!themeSettings.isReady || !storeHydrated) {
    if (!nodeInfoError) return null;
    return (
      <div className="flex h-[40vh] items-center justify-center">
        <NodeSyncNotice status={storeStatus} />
      </div>
    );
  }

  // 资产页悬浮入口 + 首页概览卡在「空节点」与正常两个分支里完全一致，提取一次复用。
  const homeHeader = (
    <>
      {showCostFloatingButton && <DraggableCostBall />}
      <HomeBrand siteName={siteName} />
      <NodeSyncNotice status={storeStatus} unknown={overview.unknownNodes} />
      {!showHomeOverview && isHubEmbed() && <HubCore />}
      {showHomeOverview && (
        <HomeOverviewCards
          overview={overview}
          dense={mode === "mini" || mode === "list"}
          showDetailButton={showCostDetailButton}
          showAssetCard={showAssetCard}
          renewalNodes={renewalNodes}
          costSummary={costSummary}
          costLoading={costLoading}
          showOverviewRatings={themeSettings.showOverviewRatings}
          showBandwidthRating={themeSettings.showBandwidthRating}
          bandwidthRatingLabels={themeSettings.bandwidthRatingLabels}
          username={
            me?.logged_in
              ? (themeSettings.adminNickname?.trim() || me?.username || "Admin")
              : "Guest"
          }
          loggedIn={Boolean(me?.logged_in)}
          onShowFaults={showFaultList}
          visibleNodes={visibleNodes}
          nameByUuid={nameByUuid}
          clusterOverviewMode={themeSettings.clusterOverviewMode}
          matrixColorTheme={themeSettings.matrixColorTheme}
          matrixMockFill={themeSettings.matrixMockFill}
          matrixBootAnimation={themeSettings.matrixBootAnimation}
          matrixBootEffect={themeSettings.matrixBootEffect}
          matrixCustomPattern={themeSettings.matrixCustomPattern}
          overviewCards={themeSettings.overviewCards}
          overviewCardOrder={themeSettings.overviewCardOrder}
        />
      )}
    </>
  );

  if (visibleNodes.length === 0) {
    return (
      <>
        {homeHeader}
        <div className="fleet-empty flex h-[40vh] flex-col items-center justify-center gap-2 text-(--text-tertiary)">
          <Orbit className="fleet-empty-icon" size={36} strokeWidth={1.4} aria-hidden="true" />
          <span className="text-[15px]">{partial ? "已响应的站点暂无可见节点" : "尚未连接到任何节点"}</span>
          <span className="text-[12px]">{partial ? "其他站点仍待确认" : "等待后端推送或前往管理后台添加"}</span>
        </div>
      </>
    );
  }

  return (
    <>
      {homeHeader}
      <section
        ref={listRef} id="fleet-node-list" tabIndex={-1} style={{ scrollMarginTop: "4rem" }}
        className="mao-cluster-card"
        aria-label="服务器集群与监控列表"
        data-palette={themeSettings.matrixColorTheme || "default"}
      >
        {showHomeOverview && (
          <div className="mao-section-header">
            <div className="mao-section-top-row">
              <div className="mao-badge">
                <Server size={12} className="text-(--text-primary)" />
                <span>服务器集群</span>
              </div>
              {showHomeSort && (
                <div className="mao-section-header-actions">
                  <HomeSortControl state={sort} />
                </div>
              )}
            </div>
            <div className="mao-section-title-wrap">
              <h2 className="mao-section-title">服务器矩阵与实时监控</h2>
              <p className="mao-section-sub">
                实时监控服务器负载、资源占用、网络吞吐与在线状态。
              </p>
            </div>
          </div>
        )}
        {faultsOnly && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-(--text-secondary)">
            <span role="status">{filteredNodes.length ? `故障离线：${filteredNodes.length} 台（不含待机）` : "当前没有故障离线节点"}</span>
            <button type="button" className="theme-manage-button" onClick={() => {
              setFaultsOnly(false);
              listRef.current?.focus({ preventScroll: true });
            }}>退出故障筛选</button>
          </div>
        )}
        {!faultsOnly && ((!showHomeOverview && showHomeSort) || showGroupTabs) && (
          <div className={controlsWrapClassName} style={controlsStyle}>
            {showGroupTabs && (
              <GroupTabs
                groups={groupOptions}
                selectedGroup={selectedGroup}
                onSelectGroup={setSelectedGroup}
              />
            )}
            {!showHomeOverview && showHomeSort && <HomeSortControl state={sort} />}
          </div>
        )}
        {!faultsOnly && showRegionBar && (
          <RegionTabs
            regions={regionOptions}
            selectedRegion={selectedRegion}
            onSelectRegion={setSelectedRegion}
          />
        )}
        {isList ? (
          cardsReady ? <NodeListView uuids={orderedUuids} /> : null
        ) : (
          gridElement
        )}
      </section>
    </>
  );
}
