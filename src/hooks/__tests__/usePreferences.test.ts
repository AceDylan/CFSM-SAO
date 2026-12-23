// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.appearance;
  document.documentElement.removeAttribute("style");
  document.body.removeAttribute("style");
  document.querySelector('meta[name="theme-color"]')?.remove();
});

describe("系统浅色时的外观初始化", () => {
  it("首次访问使用深色，不创建个人偏好或默认值", async () => {
    await import("../usePreferences");
    expect(document.documentElement.dataset.appearance).toBe("dark");
    expect(localStorage.getItem("appearance")).toBeNull();
    expect(localStorage.getItem("appearance_default")).toBeNull();
  });

  it.each([["system", "light"], ["light", "light"], ["dark", "dark"]])(
    "保留已存 %s 并解析为 %s",
    async (appearance, expected) => {
      localStorage.setItem("appearance", JSON.stringify(appearance));
      localStorage.setItem("appearance_default", JSON.stringify(expected === "light" ? "dark" : "light"));
      await import("../usePreferences");
      expect(document.documentElement.dataset.appearance).toBe(expected);
      expect(localStorage.getItem("appearance")).toBe(JSON.stringify(appearance));
    },
  );

  it("只有站点默认值时沿用它，不写成个人偏好", async () => {
    localStorage.setItem("appearance_default", '"light"');
    await import("../usePreferences");
    expect(document.documentElement.dataset.appearance).toBe("light");
    expect(localStorage.getItem("appearance")).toBeNull();
  });

  it("存储不可用时仍能初始化为深色", async () => {
    vi.stubGlobal("localStorage", { getItem() { throw new Error("storage unavailable"); } });
    await import("../usePreferences");
    expect(document.documentElement.dataset.appearance).toBe("dark");
  });
});
