import { describe, expect, it } from "vitest";
import { markStandbyBuckets, shouldRenderHomepagePingBars } from "@/hooks/useNodeCardModel";

describe("homepage ping bar visibility", () => {
  it("keeps simulated ping bars visible without a real task binding", () => {
    expect(shouldRenderHomepagePingBars(false, true)).toBe(true);
    expect(shouldRenderHomepagePingBars(false, false)).toBe(false);
    expect(shouldRenderHomepagePingBars(true, false)).toBe(true);
  });
});

describe("markStandbyBuckets", () => {
  const bucket = (index: number, offline = false) => ({
    index,
    value: null,
    loss: null,
    total: 0,
    lost: 0,
    startAt: null,
    endAt: null,
    offline,
  });

  it("marks only the powered-off part of a standby node's history", () => {
    const marked = markStandbyBuckets([bucket(0), bucket(1, true)], true);
    expect(marked.map((item) => item.standby)).toEqual([undefined, true]);
  });

  it("leaves regular nodes (and standby nodes that never went down) untouched", () => {
    const outage = [bucket(0), bucket(1, true)];
    expect(markStandbyBuckets(outage, false)).toBe(outage);
    const healthy = [bucket(0)];
    expect(markStandbyBuckets(healthy, true)).toBe(healthy);
  });
});
