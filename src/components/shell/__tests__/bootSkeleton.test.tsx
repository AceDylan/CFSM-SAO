import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HomeSkeleton } from "../HomeSkeleton";

const html = readFileSync(new URL("../../../../index.html", import.meta.url), "utf8");
const bootStyle = html.match(/<style id="boot-style">([\s\S]*?)<\/style>/)?.[1] ?? "";
const collapse = (markup: string) => markup.replace(/>\s+</g, "><").trim();

describe("首屏骨架", () => {
  it("index.html 里的静态标记与 React 骨架完全一致", () => {
    const block = html.match(/<!-- home-skeleton:start[^>]*-->([\s\S]*?)<!-- home-skeleton:end -->/)?.[1];
    expect(block).toBeTruthy();
    expect(collapse(block!)).toBe(collapse(renderToStaticMarkup(<HomeSkeleton />)));
  });

  it("不冒充真实星核和总览，免得 Hub 光圈落到骨架上", () => {
    const markup = renderToStaticMarkup(<HomeSkeleton />);
    expect(markup).not.toContain("data-hub-core");
    expect(markup).not.toMatch(/class="[^"]*(?:hub-core|mao-dashboard-hero)/);
  });

  it("骨架对读屏隐藏，加载过久的提示不隐藏、也不进 React 骨架", () => {
    const host = html.slice(html.indexOf('<div class="boot-shell">'), html.indexOf('<script type="module"'));
    expect(host).toMatch(/<div class="boot-bar" aria-hidden="true">/);
    expect(host).toMatch(/<div class="sk-home" aria-hidden="true">/);
    expect(host).toMatch(/home-skeleton:end -->[\s\S]*<p class="boot-slow" role="status">加载时间较长，请检查网络后刷新页面<\/p>/);
    expect(renderToStaticMarkup(<HomeSkeleton />)).not.toContain("boot-slow");
  });

  it("样式在内联脚本之后，减少动效与触屏下关呼吸，但 12 秒提示照常出现", () => {
    expect(html.indexOf('<style id="boot-style">')).toBeGreaterThan(html.indexOf("dataset.appearance = resolved"));
    expect(bootStyle).toMatch(/\.boot-slow \{[^}]*visibility: hidden;[^}]*animation: boot-slow 0s linear 12s forwards;/);
    const calm = bootStyle.split("@media (prefers-reduced-motion: reduce), (max-width: 767px), (hover: none) and (pointer: coarse) {")[1];
    expect(calm).toMatch(/\.sk-home \{\s*animation: none;/);
    expect(calm).not.toContain("boot-slow");
  });

  it("非首页只留顶栏，内嵌时不画顶栏", () => {
    expect(bootStyle).toMatch(/:root\[data-boot="plain"\] \.boot-shell \.sk-home \{\s*display: none;/);
    expect(bootStyle).toMatch(/:root\[data-embed="hub"\] \.boot-bar \{\s*display: none;/);
  });

  it("后端会按 </head> 和 <title> 改写这份 HTML，内联内容里不能再出现", () => {
    expect(html.match(/<\/head>/g)).toHaveLength(1);
    expect(html.match(/<title>/g)).toHaveLength(1);
  });
});
