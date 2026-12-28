import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const homeCss = readFileSync(new URL("../home.css", import.meta.url), "utf8");
const surfaceCss = readFileSync(new URL("../surface.css", import.meta.url), "utf8");
const homeSource = readFileSync(new URL("../../pages/Home.tsx", import.meta.url), "utf8");
const controlsSource = readFileSync(
  new URL("../../components/shell/FloatingControls.tsx", import.meta.url),
  "utf8",
);
const miniSource = readFileSync(
  new URL("../../components/node/MiniNodeCard.tsx", import.meta.url),
  "utf8",
);
const nodeGridSource = readFileSync(
  new URL("../../components/node/NodeGrid.tsx", import.meta.url),
  "utf8",
);
const appShellSource = readFileSync(
  new URL("../../components/shell/AppShell.tsx", import.meta.url),
  "utf8",
);
const routerSource = readFileSync(new URL("../../router.tsx", import.meta.url), "utf8");

describe("home responsive layout contracts", () => {
  it("uses an explicit expanded state through tablet widths without :has()", () => {
    expect(homeCss).not.toContain(":has(");
    expect(homeCss).toMatch(/@media \(max-width: 1023px\)[\s\S]*\.home-dashboard\.is-controls-expanded \.home-brand/);
    expect(homeSource).toContain("onExpandedChange={setControlsExpanded}");
  });

  it("keeps both horizontal edges inside viewport safe areas", () => {
    expect(surfaceCss).toContain("env(safe-area-inset-left, 0px)");
    expect(surfaceCss).toContain("env(safe-area-inset-right, 0px)");
    expect(surfaceCss).toMatch(/padding-left:\s*max\(var\(--app-gutter\)/);
    expect(surfaceCss).toMatch(/padding-right:\s*max\(var\(--app-gutter\)/);
  });

  it("enforces the mini card width floor before adding another fixed column", () => {
    expect(homeCss).toContain("minmax(var(--mini-card-min-width, 260px), 1fr)");
    for (const breakpoint of [1440, 1150, 860, 580]) {
      expect(homeCss).toContain(`@media (max-width: ${breakpoint}px)`);
    }
  });

  it("styles the floating prompt and the line menu that position themselves over the page", () => {
    expect(surfaceCss).toMatch(/\.realtime-session-prompt,\s*\.ping-line-menu \{\s*position: fixed;/);
    for (const name of ["prompt-icon", "prompt-actions", "prompt-button"]) {
      expect(surfaceCss).toContain(`.realtime-session-${name}`);
    }
    for (const name of ["item", "label", "hint", "divider", "note"]) {
      expect(surfaceCss).toContain(`.ping-line-menu-${name}`);
    }
  });

  it("resets child panels on collapse and keeps home-only routing out of controls", () => {
    expect(controlsSource).toContain("if (nextCollapsed) setColorsOpen(false)");
    expect(controlsSource).not.toContain("useLocation");
    expect(controlsSource).not.toContain("useSearchParams");
    expect(controlsSource).not.toContain("usePublicConfig");
  });

  it("keeps mini cards observer-free and URL-encodes their detail route", () => {
    expect(miniSource).not.toMatch(
      /from\s+["']\.\/(?:MetricBar|LatencyBars|QualityBars|CanvasStrip)["']/,
    );
    expect(miniSource).not.toContain("<canvas");
    expect(miniSource).toContain("encodeURIComponent(node.uuid)");
  });

  it("does not render zero-value overview cards before the node store is hydrated", () => {
    expect(nodeGridSource).toContain("hydrated: storeHydrated");
    expect(nodeGridSource).toContain("!themeSettings.isReady || !storeHydrated");
    expect(nodeGridSource.indexOf("!themeSettings.isReady || !storeHydrated")).toBeLessThan(
      nodeGridSource.indexOf("const homeHeader"),
    );
    const loadingBranch = nodeGridSource.slice(
      nodeGridSource.indexOf("!themeSettings.isReady || !storeHydrated"),
      nodeGridSource.indexOf("const homeHeader"),
    );
    expect(loadingBranch).not.toContain("<HomeBrand");
    expect(loadingBranch).not.toContain("<Spinner");
    expect(homeSource).toContain("const homeReady = themeSettings.isReady && storeHydrated");
    expect(homeSource).toContain("{homeReady && <FloatingControls");
  });

  it("keeps access and initial home hydration behind one shell-owned spinner", () => {
    expect(appShellSource).toContain("useNodeStoreStatus(canHydrateHome)");
    expect(appShellSource).toContain("isCheckingAccess || isCheckingHomeData");
    expect(appShellSource).toContain("isCheckingShell ?");
    expect(routerSource).toContain('import { Home } from "@/pages/Home"');
    expect(routerSource).not.toMatch(/const Home\s*=\s*lazy/);
    expect(routerSource).toContain("element: <Home />");
  });

  it("stills every looping repaint-heavy animation on touch, narrow and reduced-motion screens", () => {
    const calm = "@media (prefers-reduced-motion: reduce), (max-width: 767px), (hover: none) and (pointer: coarse)";
    const blocks = homeCss.split(calm).slice(1).map((rest) => rest.slice(0, rest.indexOf("\n}\n")));
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    const calmCss = blocks.join("\n");
    // 星核：刻度环、虚线环、光弧、轨道点全部静止，扫描扇面不画。
    for (const part of [".hub-core__ticks", ".hub-core__dash", ".hub-core__arcs", ".hub-core__orbit"]) {
      expect(calmCss).toContain(part);
    }
    expect(calmCss).toMatch(/\.hub-core__sweep \{\s*display: none;/);
    // 卡片里的循环：极光文字、带宽圆点光晕、续费红点、矩阵离线方块。
    for (const part of [".aurora-text-layer-only", ".is-bandwidth-badge .mao-status-dot", ".renewal-reminder-dot", ".mao-heatmap-cell.is-offline"]) {
      expect(calmCss).toContain(part);
    }
  });

  it("lays the Hub overview out by available width, with a two-column band for foldables", () => {
    expect(homeCss).toMatch(/@media \(min-width: 600px\) and \(max-width: 899px\) \{\s*\.mao-dashboard-hero\.is-deck \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    expect(homeCss).toMatch(/@media \(max-width: 599px\) \{\s*\.mao-dashboard-hero\.is-deck \{\s*grid-template-columns: minmax\(0, 1fr\);/);
    expect(homeCss).not.toContain("@media (max-width: 720px) {\n  .mao-dashboard-hero.is-deck");
    expect(homeCss).toMatch(/\.node-grid-auto \{\s*--node-grid-min: 272px;/);
    expect(nodeGridSource).toContain("var(--node-grid-min, ${minColumnWidth}px)");
  });

  it("嵌入 Hub 时星核不占掉首屏，资产页工具行窄屏可以换行", () => {
    const all = readFileSync(new URL("../home.css", import.meta.url), "utf8");
    const width = all.match(/\n\.hub-core \{[\s\S]*?width: clamp\((\d+)px, [\d.]+vw, (\d+)px\)/);
    expect(Number(width?.[1])).toBeLessThanOrEqual(128);
    expect(Number(width?.[2])).toBeLessThanOrEqual(168);
    const assets = readFileSync(new URL("../cost-summary.css", import.meta.url), "utf8");
    expect(assets).toMatch(/\n\.assets-section-head \{[^}]*flex-wrap: wrap;/);
  });
});
