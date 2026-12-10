import { useMemo } from "react";
import { FleetNodeLink as Link } from "@/hooks/useFleetNavigation";
import { ChevronRight } from "lucide-react";
import { findResourcePeaks, type ResourceSample } from "@/utils/resourcePeaks";

/**
 * 资源水位：平均值和总量会盖住单台快满的机器，所以每项只看最高的那一台。
 * 每行都能点：直达那台节点详情里对应的图表卡片（`?focus=cpu|ram|disk`）。
 */
export function ResourcePeaks({
  nodes,
  nameByUuid,
}: {
  nodes: ResourceSample[];
  nameByUuid: Map<string, string>;
}) {
  const peaks = useMemo(() => findResourcePeaks(nodes), [nodes]);

  return (
    <div className="mao-progress-section">
      <div className="mao-progress-section-header">
        <span className="mao-progress-unit-label">资源水位</span>
        <span className="mao-progress-tag-label">每项最高的一台</span>
      </div>
      {peaks.length === 0 ? (
        <span className="mao-progress-tag-label">暂无在线节点读数</span>
      ) : (
        <div className="resource-peaks-rows">
          {peaks.map((peak) => {
            const name = nameByUuid.get(peak.uuid) ?? peak.uuid;
            return (
              <Link
                key={peak.key}
                to={`/server/${encodeURIComponent(peak.uuid)}?focus=${peak.key}`}
                className="resource-peak"
                data-level={peak.level}
                aria-label={`${peak.label}最高：${name}，${peak.pct.toFixed(1)}%，查看这台的${peak.label}图表`}
              >
                <span>{peak.label}</span>
                <span className="resource-peak-bar" aria-hidden="true">
                  <span className="resource-peak-fill" style={{ width: `${peak.pct}%` }} />
                </span>
                <span className="resource-peak-name" title={name}>{name}</span>
                <span className="resource-peak-pct">{peak.pct.toFixed(1)}%</span>
                <ChevronRight size={12} className="resource-peak-go" aria-hidden />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
