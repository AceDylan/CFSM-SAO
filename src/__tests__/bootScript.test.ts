import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!script) throw new Error("未找到首屏内联脚本");
const runScript = new Function("window", "document", "localStorage", "sessionStorage", "fetch", script);

const origin = "https://monitor.example";

function storage(entries: Record<string, string>, blocked = false) {
  return {
    getItem(key: string) {
      if (blocked) throw new Error("storage unavailable");
      return entries[key] ?? null;
    },
    setItem: vi.fn(),
  };
}

function boot(path: string, options: {
  embedded?: boolean;
  local?: Record<string, string>;
  sessionTheme?: string;
  blockLocal?: boolean;
  blockSession?: boolean;
} = {}) {
  const local = storage(options.local ?? {}, options.blockLocal);
  const session = storage({ "cfsm-sao:hub-theme": options.sessionTheme ?? "" }, options.blockSession);
  const root = { dataset: {} as DOMStringMap, style: {} as CSSStyleDeclaration };
  const doc = {
    documentElement: root,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({}),
    head: { appendChild: vi.fn() },
  };
  const win = {
    location: new URL(path, origin),
    matchMedia: () => ({ matches: false }),
    get parent(): object { return options.embedded ? {} : this; },
    __EARLY_DATA__: undefined as {
      config: Promise<unknown>;
      servers: { base: string; promise: Promise<unknown> }[];
    } | undefined,
  };
  const fetch = vi.fn(async (url: string) => ({ ok: true, json: async () => ({ url }) }));
  runScript(win, doc, local, session, fetch);
  return { root, local, session, fetch, early: win.__EARLY_DATA__ };
}

describe("首屏外观", () => {
  it("Hub 参数优先于会话和独立偏好，浅色首帧不回写任何存储", () => {
    const { root, local, session } = boot("/?hub_theme=light#/", {
      embedded: true, sessionTheme: "dark", local: { appearance: '"dark"' },
    });
    expect(root.dataset).toMatchObject({ appearance: "light", embed: "hub", boot: "home" });
    expect(root.style.backgroundColor).toBe("#f5f7fc");
    expect(local.setItem).not.toHaveBeenCalled();
    expect(session.setItem).not.toHaveBeenCalled();
  });

  it.each(["/", "/?hub_theme=system"])("内嵌 %s 没有有效参数时沿用会话", (path) => {
    const { root } = boot(path, { embedded: true, sessionTheme: "dark", local: { appearance: '"light"' } });
    expect(root.dataset.appearance).toBe("dark");
  });

  it("独立打开忽略 Hub 参数和会话", () => {
    const { root } = boot("/?hub_theme=light", { sessionTheme: "light", local: { appearance: '"dark"' } });
    expect(root.dataset.embed).toBeUndefined();
    expect(root.dataset.appearance).toBe("dark");
  });

  it("非法 Hub 主题回退到个人偏好", () => {
    const { root } = boot("/?hub_theme=invalid", {
      embedded: true, sessionTheme: "system", local: { appearance: '"dark"', appearance_default: '"light"' },
    });
    expect(root.dataset.appearance).toBe("dark");
  });

  it("个人偏好为 system 时仍跟随系统", () => {
    const { root } = boot("/", { local: { appearance: '"system"', appearance_default: '"dark"' } });
    expect(root.dataset.appearance).toBe("light");
  });

  it("会话不可用时仍可读站点默认值", () => {
    const { root } = boot("/", { embedded: true, blockSession: true, local: { appearance_default: '"light"' } });
    expect(root.dataset.appearance).toBe("light");
  });

  it("存储不可用时仍能选择骨架和默认底色，并尊重内嵌参数", () => {
    const blocked = { blockLocal: true, blockSession: true };
    expect(boot("/", blocked).root.dataset).toMatchObject({ appearance: "dark", boot: "home" });
    expect(boot("/", { ...blocked, embedded: true }).root.dataset.appearance).toBe("dark");
    const { root } = boot("/?hub_theme=light", { ...blocked, embedded: true });
    expect(root.dataset).toMatchObject({ appearance: "light", embed: "hub", boot: "home" });
  });
});

it.each([
  ["/", "home"], ["/#/", "home"], ["/#/?group=hk", "home"],
  ["/#/server/x", "plain"], ["/?view=theme-manage#/", "plain"], ["/#/?view=theme-manage", "plain"],
])("首屏路由 %s 选择 %s 骨架", (path, expected) => {
  expect(boot(path).root.dataset.boot).toBe(expected);
});

it("首屏同步发起两项预取，保留 __EARLY_DATA__ 的数据结构", async () => {
  const { fetch, early } = boot("/?hub_theme=light", { embedded: true });
  const config = origin + "/api/config";
  const servers = origin + "/api/servers";
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([config, servers]);
  expect(early?.config).toBeInstanceOf(Promise);
  await expect(early?.config).resolves.toEqual({ url: config });
  expect(early?.servers).toHaveLength(1);
  expect(early?.servers[0].base).toBe(origin);
  await expect(early?.servers[0].promise).resolves.toEqual({ base: origin, data: { url: servers } });
});
