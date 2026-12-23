import { describe, expect, it } from "vitest";
import { getExpireTextColor } from "../expireStatus";

const now = new Date(2026, 0, 1, 12).getTime();

describe("getExpireTextColor", () => {
  it.each([
    ["2025-12-31", "hsl(6.0 84.0% 53.0%)"],
    ["2026-01-01", "hsl(6.0 84.0% 53.0%)"],
    ["2026-01-06", "hsl(25.1 81.1% 52.3%)"],
    ["2026-01-08", "hsl(32.0 80.0% 52.0%)"],
    ["2026-01-24", "hsl(44.5 77.2% 52.0%)"],
    ["2026-01-31", "hsl(50.0 76.0% 52.0%)"],
    ["2026-02-15", "hsl(59.4 75.0% 51.6%)"],
    ["2026-06-30", "hsl(144.0 66.0% 48.0%)"],
  ])("到期日 %s 的文字按主题混合热度色，默认保留原色", (iso, heat) => {
    expect(getExpireTextColor(iso, now)).toBe(
      `color-mix(in srgb, ${heat} var(--expire-text-mix, 100%), var(--text-primary))`,
    );
  });

  it("长期有效使用成功文字色，深色下回退到原状态色", () => {
    expect(getExpireTextColor("2226-01-01", now)).toBe("var(--status-success-text, var(--status-success))");
  });

  it("没有到期日时仍使用占位文字色", () => {
    expect(getExpireTextColor(null, now)).toBe("var(--text-tertiary)");
  });
});
