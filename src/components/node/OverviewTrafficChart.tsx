import { useCallback, useEffect, useRef, useState } from "react";
import { formatByteRate, formatByteRateLabel } from "@/utils/format";
import { usePreferences } from "@/hooks/usePreferences";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import type { MatrixColorTheme } from "@/utils/themeSettings";

interface SingleTrafficPoint {
  time: number;
  rate: number;
}

interface HoverInfo {
  index: number;
  time: number;
  rate: number;
  x: number;
}

const MAX_HISTORY_POINTS = 16;

/** 坐标样式：浅色字号大一号、颜色加深，左边距随最长刻度（500 KB/s）放宽；绘制与指针换算共用。 */
const AXIS_STYLE = {
  dark: { paddingLeft: 50, font: 9, text: "rgba(140, 140, 140, 0.75)", grid: "rgba(140, 140, 140, 0.14)" },
  light: { paddingLeft: 56, font: 10, text: "#52627A", grid: "rgba(82, 98, 122, 0.18)" },
};

export function appendTrafficPoint(history: SingleTrafficPoint[], point: SingleTrafficPoint) {
  const last = history.at(-1);
  if (last && point.time < last.time) return;
  if (last?.time === point.time) history[history.length - 1] = point;
  else history.push(point);
  if (history.length > MAX_HISTORY_POINTS) history.shift();
}

export function trafficTimeRatio(points: SingleTrafficPoint[], index: number): number {
  if (points.length < 2) return 0;
  const span = points[points.length - 1].time - points[0].time;
  return span > 0 ? (points[index].time - points[0].time) / span : 0;
}

/** Do not imply measurements during a prolonged interruption. */
export function trafficSegments(points: SingleTrafficPoint[]) {
  const segments: number[][] = [];
  points.forEach((point, index) => {
    if (!index || point.time - points[index - 1].time > 60_000) segments.push([]);
    segments[segments.length - 1].push(index);
  });
  return segments;
}

function formatPointTime(timeMs: number): string {
  const d = new Date(timeMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

// 动态整值标尺刻度对齐算法：确保 Y 轴在动态缩放时数值始终整洁优雅（如 400 MB/s、200 MB/s、0）
function getNiceRateCeiling(value: number): number {
  const KIB = 1024;
  const MIB = 1024 * 1024;
  const GIB = 1024 * 1024 * 1024;

  if (value <= 0) return 100 * KIB;
  if (value <= 50 * KIB) return 50 * KIB;
  if (value <= 100 * KIB) return 100 * KIB;
  if (value <= 200 * KIB) return 200 * KIB;
  if (value <= 500 * KIB) return 500 * KIB;
  if (value <= 1 * MIB) return 1 * MIB;
  if (value <= 2 * MIB) return 2 * MIB;
  if (value <= 5 * MIB) return 5 * MIB;
  if (value <= 10 * MIB) return 10 * MIB;
  if (value <= 20 * MIB) return 20 * MIB;
  if (value <= 50 * MIB) return 50 * MIB;
  if (value <= 100 * MIB) return 100 * MIB;
  if (value <= 200 * MIB) return 200 * MIB;
  if (value <= 300 * MIB) return 300 * MIB;
  if (value <= 400 * MIB) return 400 * MIB;
  if (value <= 500 * MIB) return 500 * MIB;
  if (value <= 800 * MIB) return 800 * MIB;
  if (value <= 1 * GIB) return 1 * GIB;
  if (value <= 2 * GIB) return 2 * GIB;
  if (value <= 5 * GIB) return 5 * GIB;
  return Math.ceil(value / GIB) * GIB;
}

export interface TrafficChartDirectionStyle {
  color: string;
  gradientTop: string;
  gradientBottom: string;
  haloRgba: string;
}

export interface TrafficChartPalette {
  up: TrafficChartDirectionStyle;
  down: TrafficChartDirectionStyle;
}

export function getTrafficChartThemeStyles(
  theme: MatrixColorTheme = "default",
  isDark = true,
): TrafficChartPalette {
  switch (theme) {
    case "eva":
      return {
        // 上行：EVA 初号机紫 (Unit-01 Purple)
        up: isDark
          ? {
              color: "#8b5cf6",
              gradientTop: "rgba(139, 92, 246, 0.26)",
              gradientBottom: "rgba(139, 92, 246, 0.01)",
              haloRgba: "rgba(139, 92, 246, 0.35)",
            }
          : {
              color: "#7c3aed",
              gradientTop: "rgba(124, 58, 237, 0.22)",
              gradientBottom: "rgba(124, 58, 237, 0.01)",
              haloRgba: "rgba(124, 58, 237, 0.25)",
            },
        // 下行：EVA 初号机荧光能量绿 (Neon Energy Green)
        down: isDark
          ? {
              color: "#00ff66",
              gradientTop: "rgba(0, 255, 102, 0.22)",
              gradientBottom: "rgba(0, 255, 102, 0.01)",
              haloRgba: "rgba(0, 255, 102, 0.30)",
            }
          : {
              color: "#059669",
              gradientTop: "rgba(5, 150, 105, 0.22)",
              gradientBottom: "rgba(5, 150, 105, 0.01)",
              haloRgba: "rgba(5, 150, 105, 0.25)",
            },
      };

    case "divergence":
      return {
        // 上行：电离白炽金 (Incandescent Ionization Gold)
        up: isDark
          ? {
              color: "#facc15",
              gradientTop: "rgba(250, 204, 21, 0.24)",
              gradientBottom: "rgba(250, 204, 21, 0.01)",
              haloRgba: "rgba(250, 204, 21, 0.32)",
            }
          : {
              color: "#d97706",
              gradientTop: "rgba(217, 119, 6, 0.22)",
              gradientBottom: "rgba(217, 119, 6, 0.01)",
              haloRgba: "rgba(217, 119, 6, 0.25)",
            },
        // 下行：辉光管氖气放电暖橙 (Nixie Tube Neon Orange)
        down: isDark
          ? {
              color: "#ff7700",
              gradientTop: "rgba(255, 119, 0, 0.26)",
              gradientBottom: "rgba(255, 119, 0, 0.01)",
              haloRgba: "rgba(255, 119, 0, 0.35)",
            }
          : {
              color: "#ea580c",
              gradientTop: "rgba(234, 88, 12, 0.22)",
              gradientBottom: "rgba(234, 88, 12, 0.01)",
              haloRgba: "rgba(234, 88, 12, 0.25)",
            },
      };

    case "default":
    default:
      // 经典标准：保持现状，常规监控蓝 (Up) / 绿 (Down)
      return {
        up: {
          color: "#3b82f6",
          gradientTop: "rgba(59, 130, 246, 0.22)",
          gradientBottom: "rgba(59, 130, 246, 0.01)",
          haloRgba: "rgba(59, 130, 246, 0.25)",
        },
        down: {
          color: "#2f9e65",
          gradientTop: "rgba(47, 158, 101, 0.22)",
          gradientBottom: "rgba(47, 158, 101, 0.01)",
          haloRgba: "rgba(47, 158, 101, 0.25)",
        },
      };
  }
}

function SingleTrafficCard({
  title,
  direction,
  rate,
  color,
  gradientTop,
  gradientBottom,
  haloRgba,
  isDark = true,
  sampleAt,
}: {
  title: string;
  direction: "up" | "down";
  rate: number;
  sampleAt: number;
  color: string;
  gradientTop: string;
  gradientBottom: string;
  haloRgba: string;
  isDark?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<SingleTrafficPoint[]>([]);
  const hoverIndexRef = useRef<number | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);

  hoverIndexRef.current = hoverInfo?.index ?? null;

  // 只记录真实样本；首批指标到达前的占位 0 不入曲线，也不伪造开屏历史。
  useEffect(() => {
    if (sampleAt > 0) appendTrafficPoint(historyRef.current, { time: sampleAt, rate });
    else historyRef.current = [];
    setHoverInfo(null);
  }, [sampleAt, rate]);

  // Canvas 绘制曲线与波形函数
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;

    if (width === 0 || height === 0) {
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    // 每次重置变换矩阵，保证 X 与 Y 等比缩放，彻底杜绝拉伸畸变与模糊
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const points = historyRef.current;

    // 动态计算当前区间的最高速率并对齐整值刻度
    let peakRate = 0;
    for (const p of points) {
      if (p.rate > peakRate) peakRate = p.rate;
    }
    const maxVal = getNiceRateCeiling(peakRate);

    const axis = isDark ? AXIS_STYLE.dark : AXIS_STYLE.light;
    const { paddingLeft } = axis;
    const paddingBottom = 18;
    const paddingTop = 6;
    const paddingRight = 14;
    const plotWidth = width - paddingLeft - paddingRight;
    const plotHeight = height - paddingTop - paddingBottom;

    // 绘制背景参考网格线
    ctx.strokeStyle = axis.grid;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);

    ctx.font = `${axis.font}px Inter, system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = axis.text;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    const gridSteps = 2;
    for (let i = 0; i <= gridSteps; i++) {
      const y = paddingTop + (plotHeight / gridSteps) * i;
      const val = maxVal * (1 - i / gridSteps);

      ctx.beginPath();
      ctx.moveTo(paddingLeft, y);
      ctx.lineTo(width - paddingRight, y);
      ctx.stroke();

      ctx.fillText(formatByteRateLabel(val), paddingLeft - 5, y);
    }

    ctx.setLineDash([]);

    if (points.length === 0) return;

    // 绘制 X 轴时间刻度（首尾两个时间点）
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const timeSteps = plotWidth < 200 ? 1 : 2;
    const startTime = points[0].time;
    const endTime = points[points.length - 1].time;
    const timeSpan = Math.max(1000, endTime - startTime);

    for (let i = 0; i <= timeSteps; i++) {
      const x = paddingLeft + (plotWidth / timeSteps) * i;
      const t = new Date(startTime + (timeSpan / timeSteps) * i);
      const timeStr = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}:${String(t.getSeconds()).padStart(2, "0")}`;
      // 窄图放不下首尾两个时刻时只留最新的一个，免得叠字。
      if (i === 0 && plotWidth < ctx.measureText(timeStr).width * 2 + 6) continue;
      if (i === 0) {
        ctx.textAlign = "left";
      } else if (i === timeSteps) {
        ctx.textAlign = "right";
      } else {
        ctx.textAlign = "center";
      }
      ctx.fillText(timeStr, x, height - paddingBottom + 4);
    }

    if (points.length > 1) {
      const effectiveDark = isDark ?? (typeof document !== "undefined" && document.documentElement.dataset.appearance === "dark");
      const hoverIdx = hoverIndexRef.current;

      // 绘制悬浮垂直高亮轴
      if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length) {
        const hoverX = paddingLeft + trafficTimeRatio(points, hoverIdx) * plotWidth;
        const barWidth = 18;

        ctx.fillStyle = effectiveDark ? "rgba(255, 255, 255, 0.06)" : haloRgba;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(hoverX - barWidth / 2, paddingTop - 2, barWidth, plotHeight + 4, 5);
        } else {
          ctx.rect(hoverX - barWidth / 2, paddingTop - 2, barWidth, plotHeight + 4);
        }
        ctx.fill();

        ctx.strokeStyle = effectiveDark ? "rgba(255, 255, 255, 0.28)" : color;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverX, paddingTop);
        ctx.lineTo(hoverX, paddingTop + plotHeight);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 区域渐变填充
      const gradient = ctx.createLinearGradient(0, paddingTop, 0, paddingTop + plotHeight);
      gradient.addColorStop(0, gradientTop);
      gradient.addColorStop(1, gradientBottom);

      for (const segment of trafficSegments(points)) {
        if (segment.length < 2) continue;
        ctx.beginPath();
        for (const [i, idx] of segment.entries()) {
          const x = paddingLeft + trafficTimeRatio(points, idx) * plotWidth;
          const y = paddingTop + plotHeight * (1 - points[idx].rate / maxVal);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.lineTo(paddingLeft + trafficTimeRatio(points, segment[segment.length - 1]) * plotWidth, paddingTop + plotHeight);
        ctx.lineTo(paddingLeft + trafficTimeRatio(points, segment[0]) * plotWidth, paddingTop + plotHeight);
        ctx.closePath();
        ctx.fillStyle = gradient;
        ctx.fill();
      }

      // 数据圆圈节点（内部线条色，外圈纯白）
      points.forEach((p, idx) => {
        const x = paddingLeft + trafficTimeRatio(points, idx) * plotWidth;
        const y = paddingTop + plotHeight - (p.rate / maxVal) * plotHeight;
        const isHovered = hoverIdx === idx;

        if (isHovered) {
          ctx.beginPath();
          ctx.arc(x, y, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = haloRgba;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(x, y, isHovered ? 3.3 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = isHovered ? 2 : 1.5;
        ctx.stroke();
      });
    }
  }, [color, gradientBottom, gradientTop, haloRgba, isDark]);

  // 当依赖更新时立即重绘
  useEffect(() => {
    const animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, [draw, sampleAt, rate]);

  // 监听容器与视口尺寸变化，自适应重绘，杜绝任何桌面端与移动端切换时的拉伸形变
  useEffect(() => {
    const target = wrapRef.current || canvasRef.current;
    if (!target) return;

    let resizeRafId: number | null = null;
    const handleResize = () => {
      setHoverInfo(null);
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        draw();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        handleResize();
      });
      ro.observe(target);
    }

    window.addEventListener("resize", handleResize, { passive: true });

    return () => {
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      if (ro) ro.disconnect();
      window.removeEventListener("resize", handleResize);
    };
  }, [draw]);

  // 处理鼠标悬浮与触屏滑动
  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const { paddingLeft } = isDark ? AXIS_STYLE.dark : AXIS_STYLE.light;
    const paddingRight = 14;
    const plotWidth = rect.width - paddingLeft - paddingRight;

    if (plotWidth <= 0) return;

    const history = historyRef.current;
    const points = history.length > 1 ? history : [];
    if (points.length <= 1) return;

    const x = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, (x - paddingLeft) / plotWidth));
    const idx = points.reduce((nearest, _, i) => Math.abs(trafficTimeRatio(points, i) - ratio) <
      Math.abs(trafficTimeRatio(points, nearest) - ratio) ? i : nearest, 0);
    const point = points[idx];
    if (!point) return;

    const pointX = paddingLeft + trafficTimeRatio(points, idx) * plotWidth;
    setHoverInfo({
      index: idx,
      time: point.time,
      rate: point.rate,
      x: pointX,
    });
  };

  const handlePointerLeave = () => {
    setHoverInfo(null);
  };

  return (
    <div className="mao-realtime-chart-card">
      <div className="mao-realtime-chart-head">
        <div className="mao-realtime-chart-title">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {direction === "up" ? (
              <>
                <path d="m18 11-6-6-6 6" />
                <path d="M12 5v14" />
              </>
            ) : (
              <>
                <path d="m6 13 6 6 6-6" />
                <path d="M12 5v14" />
              </>
            )}
          </svg>
          <span>{title}</span>
        </div>
        <span className="mao-realtime-chart-rates" style={{ color }}>
          {direction === "up" ? "↑" : "↓"} {sampleAt > 0 ? formatByteRateLabel(rate) : "—"}
        </span>
      </div>
      <div
        ref={wrapRef}
        className="mao-realtime-chart-canvas-wrap"
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerLeave}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} className="mao-realtime-chart-canvas" />
        {sampleAt <= 0 && <span className="mao-chart-waiting">等待采样</span>}
        {hoverInfo && (
          <div
            className="mao-chart-tooltip"
            style={{
              left: `clamp(60px, ${hoverInfo.x}px, calc(100% - 60px))`,
            }}
          >
            <div className="mao-chart-tooltip-header">
              <span className="mao-chart-tooltip-time">{formatPointTime(hoverInfo.time)}</span>
            </div>
            <div className="mao-chart-tooltip-row">
              <span className="mao-chart-tooltip-label">
                <i style={{ background: color }} />
                {direction === "up" ? "上传" : "下载"}
              </span>
              <span className="mao-chart-tooltip-val" style={{ color }}>
                {formatByteRateLabel(hoverInfo.rate)}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function OverviewTrafficChart({
  netUp,
  netDown,
  colorTheme: propColorTheme,
  sampleAt,
}: {
  netUp: number;
  netDown: number;
  colorTheme?: MatrixColorTheme;
  sampleAt: number;
}) {
  const { resolvedAppearance } = usePreferences();
  const themeSettings = useThemeSettings();
  const isDark = resolvedAppearance === "dark";
  const activeTheme = propColorTheme ?? themeSettings.matrixColorTheme ?? "default";
  const styles = getTrafficChartThemeStyles(activeTheme, isDark);
  const totalRate = formatByteRate(netUp + netDown);
  return (
    <div className="mao-progress-section mao-network-section">
      <div className="mao-progress-section-header">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="mao-progress-big-num">
            {sampleAt > 0 ? totalRate.value : "—"}
          </span>
          <span className="mao-progress-unit-label">
            {sampleAt > 0 ? totalRate.unit : ""} 实时总带宽
          </span>
        </div>
      </div>

      <div className="mao-realtime-charts-grid">
        <SingleTrafficCard
          title="上行网络"
          direction="up"
          rate={netUp}
          sampleAt={sampleAt}
          color={styles.up.color}
          gradientTop={styles.up.gradientTop}
          gradientBottom={styles.up.gradientBottom}
          haloRgba={styles.up.haloRgba}
          isDark={isDark}
        />
        <SingleTrafficCard
          title="下行网络"
          direction="down"
          rate={netDown}
          sampleAt={sampleAt}
          color={styles.down.color}
          gradientTop={styles.down.gradientTop}
          gradientBottom={styles.down.gradientBottom}
          haloRgba={styles.down.haloRgba}
          isDark={isDark}
        />
      </div>
    </div>
  );
}
