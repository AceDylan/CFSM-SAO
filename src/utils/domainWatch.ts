import type { DomainRecord } from "@/types/cfsm";

/** 与后端首个到期提醒里程碑（30 天）一致。 */
export const DOMAIN_WARNING_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type DomainLevel = "expired" | "warning" | "ok" | "unknown";

/**
 * 需要人看一眼的原因，按严重程度排：已过期 > 临期 > 注册局状态异常 > 查询失败 > 到期日未知。
 * label 是行内的短标签，detail 是点开后看的完整说明（触屏没有 hover，原因必须能点开看到）。
 */
export type DomainIssueKind = "expired" | "warning" | "status" | "lookup" | "unknown";

export interface DomainIssue {
  kind: DomainIssueKind;
  label: string;
  detail: string;
}

export interface DomainRow extends DomainRecord {
  days: number | null;
  level: DomainLevel;
  /** 空数组 = 一切正常。 */
  issues: DomainIssue[];
}

const ISSUE_RANK: Record<DomainIssueKind, number> = {
  expired: 0,
  warning: 1,
  status: 2,
  lookup: 3,
  unknown: 4,
};
const HEALTHY_RANK = 5;

/** 注册局把域名挂起 / 进赎回期 / 待删除：到期日再远也要看（"client transfer prohibited" 这类是正常锁）。 */
const TROUBLE_STATUS = /redemption\s*period|pending\s*delete|(?:server|client)\s*hold/i;

/** 距到期还有几天，按浏览器本地日期算（和后台「域名」标签同一口径）；日期无效返回 null。 */
export function daysUntilExpiry(expireDate: string | null | undefined, now: Date): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expireDate ?? "");
  if (!match) return null;
  const expire = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((expire - today) / DAY_MS);
}

function levelOf(days: number | null): DomainLevel {
  if (days === null) return "unknown";
  if (days < 0) return "expired";
  return days <= DOMAIN_WARNING_DAYS ? "warning" : "ok";
}

function domainIssues(domain: DomainRecord, days: number | null): DomainIssue[] {
  const issues: DomainIssue[] = [];
  const date = domain.expire_date?.trim() ?? "";
  const error = domain.last_error?.trim() ?? "";
  const status = domain.status?.trim() ?? "";
  if (days !== null && days < 0) {
    issues.push({
      kind: "expired",
      label: `已过期 ${-days} 天`,
      detail: `已于 ${date} 到期（${-days} 天前），请尽快续费，或确认是否放弃这个域名。`,
    });
  } else if (days !== null && days <= DOMAIN_WARNING_DAYS) {
    issues.push({
      kind: "warning",
      label: days === 0 ? "今天到期" : `${days} 天后到期`,
      detail: `将于 ${date} 到期，${days === 0 ? "就是今天" : `还剩 ${days} 天`}（${DOMAIN_WARNING_DAYS} 天内算临期），记得续费。`,
    });
  }
  if (status && TROUBLE_STATUS.test(status)) {
    issues.push({ kind: "status", label: "注册局状态异常", detail: `注册局状态：${status}。域名可能已被暂停解析或进入删除流程。` });
  }
  if (error) {
    issues.push({
      kind: "lookup",
      label: "查询失败",
      detail: `最近一次到期查询失败：${error}。${date ? `到期日沿用上次结果（${date}）。` : ""}`,
    });
  }
  if (days === null) {
    issues.push({
      kind: "unknown",
      label: "到期日未知",
      detail: error
        ? "还没查到过到期日。可在后台「域名」标签手动填写，或稍后重新查询。"
        : "没有到期日（注册局没返回，或填写格式不对）。可在后台「域名」标签手动填写。",
    });
  }
  return issues;
}

export function toDomainRows(domains: DomainRecord[], now: Date): DomainRow[] {
  return domains.map((domain) => {
    const days = daysUntilExpiry(domain.expire_date, now);
    return { ...domain, days, level: levelOf(days), issues: domainIssues(domain, days) };
  });
}

const rankOf = (row: DomainRow) => (row.issues.length > 0 ? ISSUE_RANK[row.issues[0]!.kind] : HEALTHY_RANK);

/**
 * 首页的显示顺序：有问题的排最前（同类里越急越前），其余按到期日由近到远，到期日未知的垫底。
 * 后端只按到期日排，查询失败、到期日未知的会落在后面，被「只列前几个」截掉。
 */
export function orderDomainRows(rows: DomainRow[]): DomainRow[] {
  return [...rows].sort((a, b) => {
    const rank = rankOf(a) - rankOf(b);
    if (rank !== 0) return rank;
    if (a.days !== b.days) {
      if (a.days === null) return 1;
      if (b.days === null) return -1;
      return a.days - b.days;
    }
    return a.name.localeCompare(b.name);
  });
}

export const hasDomainIssues = (row: DomainRow) => row.issues.length > 0;

/** 卡片右上角的状态：过期优先于临期，临期优先于注册局状态异常，再到查询失败 / 到期日未知。 */
export function domainPillLabel(rows: DomainRow[]): { label: string; healthy: boolean } {
  const count = (test: (row: DomainRow) => boolean) => rows.filter(test).length;
  const expired = count((row) => row.level === "expired");
  if (expired > 0) return { label: `已过期 (${expired})`, healthy: false };
  const warning = count((row) => row.level === "warning");
  if (warning > 0) return { label: `临期 (${warning})`, healthy: false };
  const held = count((row) => row.issues.some((issue) => issue.kind === "status"));
  if (held > 0) return { label: `状态异常 (${held})`, healthy: false };
  const troubled = count((row) => row.issues.some((issue) => issue.kind === "lookup" || issue.kind === "unknown"));
  if (troubled > 0) return { label: `查询异常 (${troubled})`, healthy: false };
  return { label: "状态健康", healthy: true };
}

/** 余量条一格一个月、满格一年：一年后到期的域名看起来都是满的，临近才开始掉格。 */
export const DOMAIN_RUNWAY_SEGMENTS = 12;
const DAYS_PER_MONTH = 30.44;

export function domainRunway(days: number): { lit: number; label: string } {
  if (days <= 0) return { lit: 0, label: days === 0 ? "今天" : "已过期" };
  const months = Math.round(days / DAYS_PER_MONTH);
  return {
    lit: Math.min(DOMAIN_RUNWAY_SEGMENTS, Math.max(1, months)),
    label: days < DAYS_PER_MONTH ? "不足 1 个月" : `约 ${months} 个月`,
  };
}

export function formatDomainDays(days: number): { value: string; unit: string } {
  if (days < 0) return { value: String(-days), unit: "天前已过期" };
  if (days === 0) return { value: "0", unit: "今天到期" };
  return { value: String(days), unit: "天后到期" };
}
