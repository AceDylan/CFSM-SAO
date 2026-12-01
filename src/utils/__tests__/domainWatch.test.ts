import { describe, expect, it } from "vitest";
import {
  daysUntilExpiry,
  domainPillLabel,
  domainRunway,
  formatDomainDays,
  hasDomainIssues,
  orderDomainRows,
  toDomainRows,
} from "../domainWatch";

const now = new Date(2026, 10, 6, 23, 30);
const rowsOf = (...dates: Array<string | null>) =>
  toDomainRows(dates.map((expire_date, i) => ({ name: `d${i}.com`, expire_date })), now);

describe("daysUntilExpiry", () => {
  it("counts whole local days regardless of the time of day", () => {
    expect(daysUntilExpiry("2026-11-06", now)).toBe(0);
    expect(daysUntilExpiry("2026-11-07", now)).toBe(1);
    expect(daysUntilExpiry("2026-11-05", now)).toBe(-1);
    expect(daysUntilExpiry("2027-07-10", now)).toBe(246);
  });

  it("treats a missing or malformed date as unknown", () => {
    expect(daysUntilExpiry("", now)).toBeNull();
    expect(daysUntilExpiry(null, now)).toBeNull();
    expect(daysUntilExpiry("July 2027", now)).toBeNull();
  });
});

describe("toDomainRows", () => {
  it("warns from the backend's first reminder at 30 days", () => {
    expect(rowsOf("2026-12-06", "2026-12-07", "2026-11-01", "").map((row) => row.level)).toEqual([
      "warning",
      "ok",
      "expired",
      "unknown",
    ]);
  });
});

describe("domainPillLabel", () => {
  it("reports the most urgent state", () => {
    expect(domainPillLabel(rowsOf("2027-07-10"))).toEqual({ label: "状态健康", healthy: true });
    expect(domainPillLabel(rowsOf("2027-07-10", ""))).toEqual({ label: "查询异常 (1)", healthy: false });
    expect(domainPillLabel(rowsOf("2026-11-10", ""))).toEqual({ label: "临期 (1)", healthy: false });
    expect(domainPillLabel(rowsOf("2026-11-01", "2026-11-10"))).toEqual({ label: "已过期 (1)", healthy: false });
  });

  it("counts a failed lookup even when the stored date is fine", () => {
    const rows = toDomainRows([{ name: "a.us", expire_date: "2027-07-10", last_error: "timeout" }], now);
    expect(domainPillLabel(rows)).toEqual({ label: "查询异常 (1)", healthy: false });
  });

  it("flags a registry hold ahead of lookup trouble", () => {
    const rows = toDomainRows(
      [
        { name: "a.example", expire_date: "2027-07-10", status: "redemption period" },
        { name: "b.example", expire_date: "" },
      ],
      now,
    );
    expect(domainPillLabel(rows)).toEqual({ label: "状态异常 (1)", healthy: false });
  });
});

describe("domain issues", () => {
  it("explains every reason a domain needs a look, most urgent first", () => {
    const [expired, soon, failed, unknown, held, fine] = toDomainRows(
      [
        { name: "old.example", expire_date: "2026-11-01" },
        { name: "soon.example", expire_date: "2026-11-20" },
        { name: "flaky.example", expire_date: "2027-07-10", last_error: "RDAP: HTTP 503" },
        { name: "blank.example", expire_date: "" },
        { name: "held.example", expire_date: "2027-07-10", status: "client transfer prohibited, server hold" },
        { name: "fine.example", expire_date: "2027-07-10", status: "client transfer prohibited" },
      ],
      now,
    );
    expect(expired!.issues.map((issue) => issue.label)).toEqual(["已过期 5 天"]);
    expect(expired!.issues[0]!.detail).toContain("2026-11-01");
    expect(soon!.issues.map((issue) => issue.label)).toEqual(["14 天后到期"]);
    expect(failed!.issues.map((issue) => issue.kind)).toEqual(["lookup"]);
    expect(failed!.issues[0]!.detail).toContain("RDAP: HTTP 503");
    expect(unknown!.issues.map((issue) => issue.kind)).toEqual(["unknown"]);
    expect(held!.issues.map((issue) => issue.kind)).toEqual(["status"]);
    expect(held!.issues[0]!.detail).toContain("server hold");
    // 正常的转移锁不算问题。
    expect(fine!.issues).toEqual([]);
    expect(hasDomainIssues(fine!)).toBe(false);
  });

  it("lists both a failed lookup and the missing date when nothing was ever found", () => {
    const [row] = toDomainRows([{ name: "new.example", expire_date: null, last_error: "WHOIS: no expiration" }], now);
    expect(row!.issues.map((issue) => issue.kind)).toEqual(["lookup", "unknown"]);
  });
});

describe("orderDomainRows", () => {
  it("lifts a troubled domain from the 4th place (cut off by the top-3 list) to the top", () => {
    // 后端按到期日排：查询失败的那个到期日最远，原本排第 4，首页只列 3 个就看不到。
    const rows = toDomainRows(
      [
        { name: "a.example", expire_date: "2027-01-10" },
        { name: "b.example", expire_date: "2027-03-10" },
        { name: "c.example", expire_date: "2027-05-10" },
        { name: "d.example", expire_date: "2027-09-10", last_error: "timeout" },
      ],
      now,
    );
    expect(orderDomainRows(rows).slice(0, 3).map((row) => row.name)).toEqual(["d.example", "a.example", "b.example"]);
  });

  it("orders problems by urgency, then the rest by date, unknown dates last", () => {
    const rows = toDomainRows(
      [
        { name: "later.example", expire_date: "2027-09-10" },
        { name: "nodate.example", expire_date: "" },
        { name: "soon.example", expire_date: "2026-11-20" },
        { name: "sooner.example", expire_date: "2026-11-10" },
        { name: "gone.example", expire_date: "2026-10-01" },
        { name: "failed.example", expire_date: "2027-02-01", last_error: "x" },
        { name: "next.example", expire_date: "2027-01-10" },
      ],
      now,
    );
    expect(orderDomainRows(rows).map((row) => row.name)).toEqual([
      "gone.example",
      "sooner.example",
      "soon.example",
      "failed.example",
      "nodate.example",
      "next.example",
      "later.example",
    ]);
    // 不改动入参（卡片放大的「最近到期」仍按原顺序找）。
    expect(rows[0]!.name).toBe("later.example");
  });
});

describe("formatDomainDays", () => {
  it("words past, today and future", () => {
    expect(formatDomainDays(-3)).toEqual({ value: "3", unit: "天前已过期" });
    expect(formatDomainDays(0)).toEqual({ value: "0", unit: "今天到期" });
    expect(formatDomainDays(246)).toEqual({ value: "246", unit: "天后到期" });
  });
});

describe("domainRunway", () => {
  it("lights a segment per month, capped at a year", () => {
    expect(domainRunway(246)).toEqual({ lit: 8, label: "约 8 个月" });
    expect(domainRunway(800)).toMatchObject({ lit: 12 });
  });

  it("keeps one segment until the day it expires", () => {
    expect(domainRunway(3)).toEqual({ lit: 1, label: "不足 1 个月" });
    expect(domainRunway(0)).toEqual({ lit: 0, label: "今天" });
    expect(domainRunway(-2)).toEqual({ lit: 0, label: "已过期" });
  });
});
