import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Globe } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { getDomains } from "@/services/api";
import {
  DOMAIN_RUNWAY_SEGMENTS,
  domainPillLabel,
  domainRunway,
  formatDomainDays,
  hasDomainIssues,
  orderDomainRows,
  toDomainRows,
  type DomainRow,
} from "@/utils/domainWatch";

const MAX_ROWS = 3;
// 后端每小时才刷新一批，首页不用追。
const DOMAIN_STALE_MS = 10 * 60 * 1000;

const CHECKED_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function DomainDetail({ row, id }: { row: DomainRow; id: string }) {
  const checked = row.last_checked && row.last_checked > 0 ? CHECKED_FORMATTER.format(row.last_checked) : null;
  const facts: Array<[string, string]> = [
    ["到期日", row.expire_date || "未知"],
    ["注册商", row.registrar || "—"],
    ...(row.status ? ([["注册局状态", row.status]] as Array<[string, string]>) : []),
    ...(row.note ? ([["备注", row.note]] as Array<[string, string]>) : []),
    ["最近查询", checked ?? "还没查过"],
  ];
  return (
    <div id={id} className="domain-watch-detail">
      {row.issues.length > 0 ? (
        <ul className="domain-watch-reasons">
          {row.issues.map((issue) => (
            <li key={issue.kind} data-kind={issue.kind}>
              {issue.detail}
            </li>
          ))}
        </ul>
      ) : (
        <p className="domain-watch-reasons is-ok">状态正常{row.days != null ? `，${row.days} 天后到期` : ""}。</p>
      )}
      <dl className="domain-watch-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function DomainListRow({ row, open, onToggle }: { row: DomainRow; open: boolean; onToggle: () => void }) {
  const detailId = useId();
  const issue = row.issues[0];
  const meta = issue ? row.note || row.registrar : row.registrar;
  return (
    <li className="domain-watch-row" data-level={row.level} data-issue={issue?.kind} data-open={open ? "true" : undefined}>
      {/* 触屏没有 hover：整行是按钮，点开在下面展开原因，不靠 title 提示。 */}
      <button
        type="button"
        className="domain-watch-row-button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
      >
        <span className="domain-watch-row-main">
          <span className="domain-watch-name" title={row.name}>{row.name}</span>
          {issue ? (
            <span className="domain-watch-flag">{issue.label}</span>
          ) : (
            row.note && <span className="domain-watch-note">{row.note}</span>
          )}
        </span>
        <span className="domain-watch-row-sub">
          <span className="domain-watch-meta">{meta || "—"}</span>
          <span className="domain-watch-date">{row.expire_date || "到期日未知"}</span>
          <ChevronDown size={12} className="domain-watch-chevron" aria-hidden />
        </span>
      </button>
      {open && <DomainDetail row={row} id={detailId} />}
    </li>
  );
}

/**
 * 域名到期卡片：最近到期的那个放大，下面先列需要留意的（已过期 / 临期 / 注册局状态异常 / 查询失败 /
 * 到期日未知），再按到期日列其余的。点一行展开具体原因；完整列表和增删改在后台「域名」标签。
 */
export function DomainWatchCard() {
  const { data: me } = useAuth();
  const loggedIn = Boolean(me?.logged_in);
  const query = useQuery({
    queryKey: ["domains"],
    queryFn: ({ signal }) => getDomains({ signal }),
    enabled: loggedIn,
    staleTime: DOMAIN_STALE_MS,
    retry: 1,
  });
  const rows = useMemo(() => (query.data ? toDomainRows(query.data, new Date()) : []), [query.data]);
  const ordered = useMemo(() => orderDomainRows(rows), [rows]);
  const [openName, setOpenName] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  // 放大的始终是到期日最近的那个（含已过期），和列表的「异常优先」顺序无关。
  const nearest = rows.reduce<DomainRow | undefined>(
    (best, row) => (row.days !== null && (best?.days == null || row.days < best.days) ? row : best),
    undefined,
  );
  const nearestDays = nearest?.days != null ? formatDomainDays(nearest.days) : null;
  const runway = nearest?.days != null ? domainRunway(nearest.days) : null;
  const pill = rows.length > 0 ? domainPillLabel(rows) : null;
  const shown = showAll ? ordered : ordered.slice(0, MAX_ROWS);
  const hidden = ordered.slice(shown.length);
  const hiddenIssues = hidden.filter(hasDomainIssues).length;

  const placeholder = !me
    ? "正在读取…"
    : !loggedIn
      ? "登录后可见"
      : query.isError
        ? "域名数据暂时无法读取，稍后自动重试"
        : query.isPending
          ? "正在读取…"
          : "还没有监控的域名，可在后台「域名」标签添加";

  return (
    <div className="mao-progress-container domain-watch">
      <div className="mao-progress-head">
        <div className="mao-progress-title-wrap">
          <h3 className="mao-progress-title">
            <Globe size={17} className="text-(--text-primary)" />
            <span>域名监控</span>
          </h3>
          <p className="mao-progress-subtitle">注册到期与续费提醒</p>
        </div>
        {pill && (
          <span className={`mao-status-pill ${pill.healthy ? "is-healthy" : "is-warning"}`}>
            <span className="mao-status-dot" />
            {pill.label}
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="domain-watch-empty">{placeholder}</div>
      ) : (
        <>
          <div className="mao-progress-section">
            <div className="mao-progress-section-header">
              <div className="flex items-baseline gap-1.5">
                <span className="mao-progress-big-num">{nearestDays?.value ?? "--"}</span>
                <span className="mao-progress-unit-label">{nearestDays?.unit ?? "到期日未知"}</span>
              </div>
              <div className="mao-progress-tag-box">
                <span className="mao-progress-tag-label">监控域名</span>
                <span className="mao-progress-tag-val">{rows.length} 个</span>
              </div>
            </div>
            {nearest && runway && (
              <>
                <div className="mao-node-blocks" role="presentation">
                  {Array.from({ length: DOMAIN_RUNWAY_SEGMENTS }, (_, i) => (
                    <span
                      key={i}
                      className={`mao-node-block ${
                        i >= runway.lit ? "is-unknown" : nearest.level === "ok" ? "is-online" : "is-offline"
                      }`}
                    />
                  ))}
                </div>
                <div className="mao-progress-section-footer">
                  <span className="domain-watch-nearest" title={nearest.name}>最近到期 {nearest.name}</span>
                  <span>{runway.label}</span>
                </div>
              </>
            )}
          </div>
          <ul className="domain-watch-list">
            {shown.map((row) => (
              <DomainListRow
                key={row.name}
                row={row}
                open={openName === row.name}
                onToggle={() => setOpenName((current) => (current === row.name ? null : row.name))}
              />
            ))}
            {(hidden.length > 0 || showAll) && ordered.length > MAX_ROWS && (
              <li className="domain-watch-more-item">
                <button
                  type="button"
                  className="domain-watch-more"
                  data-attention={hiddenIssues > 0 ? "true" : undefined}
                  aria-expanded={showAll}
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll
                    ? "收起"
                    : hiddenIssues > 0
                      ? `另有 ${hidden.length} 个，其中 ${hiddenIssues} 个需留意 · 展开`
                      : `另有 ${hidden.length} 个到期更晚 · 展开`}
                </button>
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}
