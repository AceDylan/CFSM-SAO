// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FleetStatusLegend } from "../FleetStatusLegend";

function items(counts: Parameters<typeof FleetStatusLegend>[0]) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<FleetStatusLegend {...counts} />);
  return [...host.querySelectorAll("li")].map((item) => ({
    text: item.textContent,
    mark: item.querySelector(".fleet-mark")?.getAttribute("data-status"),
    hidden: item.querySelector(".fleet-mark")?.getAttribute("aria-hidden"),
  }));
}

describe("FleetStatusLegend", () => {
  it("四种状态都带形状色块和文字", () => {
    expect(items({ online: 94, offline: 5, standby: 1, unknown: 2 })).toEqual([
      { text: "在线 94 台", mark: "online", hidden: "true" },
      { text: "离线 5 台", mark: "offline", hidden: "true" },
      { text: "待机 1 台", mark: "standby", hidden: "true" },
      { text: "待确认 2 台", mark: "unknown", hidden: "true" },
    ]);
  });

  it("在线、离线恒显示，待机、待确认为 0 时不占位置", () => {
    expect(items({ online: 0, offline: 0, standby: 0, unknown: 0 }).map((item) => item.text)).toEqual(["在线 0 台", "离线 0 台"]);
  });
});
