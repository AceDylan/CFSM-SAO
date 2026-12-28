import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = stripComments(read("../tokens.css"));
const starcore = stripComments(read("../starcore-light.css"));
const LIGHT = ':where(:root:not([data-appearance="dark"]))';

function block(selector: string) {
  const start = tokens.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  const body = tokens.slice(tokens.indexOf("{", start) + 1, tokens.indexOf("}", start));
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const));
}

const shared = block(':root,\n:root[data-appearance="light"]');
const light = block('\n:root:not([data-appearance="dark"])');
const dark = block(':root[data-appearance="dark"]');

describe("Starcore Light v2", () => {
  it("十个共享令牌与跨项目约定一致，且只在浅色下定义", () => {
    expect(Object.fromEntries([...light].filter(([name]) => name.startsWith("--sc-")))).toEqual({
      "--sc-bg": "#F5F6F9",
      "--sc-surface": "#FFFFFF",
      "--sc-text": "#131D33",
      "--sc-muted": "#525E76",
      "--sc-border": "#DFE4ED",
      "--sc-accent": "#1F3F8F",
      "--sc-focus": "#1F3F8F",
      "--sc-gold": "#B8924F",
      "--sc-radius-card": "16px",
      "--sc-radius-control": "10px",
    });
    for (const map of [shared, dark]) expect([...map.keys()].filter((name) => name.startsWith("--sc-"))).toEqual([]);
  });

  it("共用块里引用 --sc-* 的令牌，深色块都有重新定义", () => {
    const linked = [...shared].filter(([, value]) => value.includes("var(--sc-")).map(([name]) => name);
    expect(linked.length).toBeGreaterThan(8);
    expect(linked.filter((name) => !dark.has(name))).toEqual([]);
  });

  it("首屏底色在 index.html、usePreferences 与令牌里是同一个值", () => {
    const bg = light.get("--sc-bg")!.toLowerCase();
    expect(read("../../../index.html").toLowerCase()).toContain(`isdark ? "#09090b" : "${bg}"`);
    expect(read("../../hooks/usePreferences.ts").toLowerCase()).toContain(bg);
  });

  it("仅浅色混入正文色加深到期文字", () => {
    expect(light.get("--expire-text-mix")).toBe("40%");
    for (const map of [shared, dark]) expect(map.has("--expire-text-mix")).toBe(false);
  });

  it.each([
    [".renewal-reminder-count", "--status-warning-text"],
    ['.renewal-reminder-status[data-tone="warning"]', "--status-warning-text"],
    ['.renewal-reminder-status[data-tone="critical"]', "--status-error-text"],
    ['.renewal-reminder-status[data-tone="success"]', "--status-success-text"],
  ])("续费提醒 %s 使用浅色状态文字色", (selector, token) => {
    const rule = starcore.split("}").find((part) => part.includes(`${LIGHT} ${selector}`));
    expect(rule).toContain(`color: var(${token})`);
  });

  it("浅色样式最后导入", () => {
    const imports = [...read("../index.css").matchAll(/@import "([^"]+)"/g)].map((m) => m[1]);
    expect(imports.at(-1)).toBe("./starcore-light.css");
  });

  it("每个选择器都限定在浅色，且不抬高优先级", () => {
    const selectors: string[] = [];
    // 逐个取「{」之前的内容；@media / @container 自身跳过，里面的规则照查。
    for (const match of starcore.matchAll(/([^{}]+)\{/g)) {
      const prelude = match[1].trim();
      if (prelude.startsWith("@")) {
        expect(prelude).toMatch(/^@(media|container) /);
        continue;
      }
      // 逗号可能在 :is() 里，只按换行后的逗号拆。
      selectors.push(...prelude.split(/,\s*\n\s*/).map((selector) => selector.trim()));
    }
    expect(selectors.length).toBeGreaterThan(100);
    expect(selectors.filter((selector) => !selector.startsWith(`${LIGHT} `))).toEqual([]);
  });

  it("不新增循环动画、毛玻璃和 !important", () => {
    expect(starcore).not.toMatch(/infinite|!important|backdrop-filter|drop-shadow/);
  });

  it("浅色蓝宝石星核盘面上的状态副标使用高对比浅色，不落回深蓝", () => {
    const rule = starcore.split("}").find((part) => part.includes(`${LIGHT} .hub-core__read span`));
    expect(rule).toContain("color: #dbe7ff");
  });
});
