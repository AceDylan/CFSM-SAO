import { describe, expect, it } from "vitest";
import {
  coreStatusLabel,
  countNodeStatuses,
  nodeStatusSinkRank,
  resolveNodeStatus,
} from "@/utils/nodeStatus";

describe("resolveNodeStatus", () => {
  it("tells online, real outages and powered-off standby nodes apart", () => {
    expect(resolveNodeStatus(true, false)).toBe("online");
    expect(resolveNodeStatus(true, true)).toBe("online");
    expect(resolveNodeStatus(false, false)).toBe("offline");
    expect(resolveNodeStatus(false, true)).toBe("standby");
    expect(resolveNodeStatus(null, true)).toBe("unknown");
    expect(resolveNodeStatus(undefined)).toBe("unknown");
  });

  it("treats a visitor's view (no standby flag) as a real outage rather than hiding it", () => {
    expect(resolveNodeStatus(false, undefined)).toBe("offline");
  });
});

describe("countNodeStatuses", () => {
  const fleet = [
    { online: true },
    { online: true },
    { online: false, standby: true }, // 家里那台电脑关着
  ];

  it("counts a powered-off standby node as standby, not offline", () => {
    const counts = countNodeStatuses(fleet);
    expect(counts).toEqual({ online: 2, offline: 0, standby: 1, unknown: 0 });
    expect(coreStatusLabel(fleet.length, counts)).toBe("1 STANDBY");
  });

  it("still alerts when a regular node is down, even with a standby node off", () => {
    const counts = countNodeStatuses([{ online: true }, { online: false }, { online: false, standby: true }]);
    expect(counts).toEqual({ online: 1, offline: 1, standby: 1, unknown: 0 });
    expect(coreStatusLabel(3, counts)).toBe("1 OFFLINE");
  });

  it("counts a standby node that is on as online", () => {
    const counts = countNodeStatuses([{ online: true }, { online: true, standby: true }]);
    expect(counts).toEqual({ online: 2, offline: 0, standby: 0, unknown: 0 });
    expect(coreStatusLabel(2, counts)).toBe("ALL ONLINE");
  });

  it("keeps nodes without data out of every alarm", () => {
    const counts = countNodeStatuses([{ online: true }, { online: null }]);
    expect(counts).toEqual({ online: 1, offline: 0, standby: 0, unknown: 1 });
    expect(coreStatusLabel(2, counts)).toBe("1 UNKNOWN");
    expect(coreStatusLabel(1, countNodeStatuses([{ online: null }]))).toBe("1 UNKNOWN");
    expect(coreStatusLabel(0, { online: 0, offline: 0, standby: 0, unknown: 0 })).toBe("SYNCING");
  });
});

describe("nodeStatusSinkRank", () => {
  it("sinks outages below live nodes and standby nodes below outages", () => {
    expect(nodeStatusSinkRank("online")).toBe(0);
    expect(nodeStatusSinkRank("unknown")).toBe(0);
    expect(nodeStatusSinkRank("offline")).toBe(1);
    expect(nodeStatusSinkRank("standby")).toBe(2);
  });
});
