// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/wsStore", () => ({ setRealtimeHostPaused: vi.fn() }));
vi.mock("@/hooks/usePreferences", () => ({ applyEmbeddedAppearance: vi.fn() }));

const { HUB_ORIGIN, handleHubMessage } = await import("@/services/hubEmbed");
const { answerDesign, designPage } = await import("@/services/hubDesign");

const TOKEN = `sk-${"a1".repeat(20)}`;
const at = (selector: string) => {
  document.elementFromPoint = () => document.querySelector(selector);
  return answerDesign({ source: "hub", type: "design", id: 1, x: 5, y: 5 })!.chain;
};

describe("hub design questions", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <section id="nodes" class="card a b c"><div class="head"><h2>节点  列表</h2></div>
        <div class="row"><button class="btn" title="刷新"><svg><path></path></svg></button><input value="${TOKEN}" /><p>普通正文</p>
          <button class="key">${TOKEN}</button></div></section>`;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    window.location.hash = "";
  });

  it("names the control an icon belongs to, then everything around it", () => {
    const chain = at("path");
    expect(chain.map((level) => level.tag)).toEqual(["button", "div", "section", "body"]);
    expect(chain[0]).toMatchObject({ cls: ["btn"], name: "刷新", x: 0, w: 0 });
    expect(chain[2]).toMatchObject({ id: "nodes", cls: ["card", "a", "b"], name: "节点 列表" });
  });

  it("never carries an input's value, body text or anything shaped like a key", () => {
    for (const selector of ["input", "p", ".key"]) {
      const text = JSON.stringify(at(selector));
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain("普通正文");
    }
  });

  it("reads the page from the hash route, without its query or ids", () => {
    window.location.hash = "#/server/0f8e2b1c-5d4a-4e3b-9c7d-112233445566?tab=1";
    expect(designPage()).toBe("/server/:id");
  });

  it("answers the Hub only, and only a usable question", () => {
    document.elementFromPoint = () => document.querySelector("p");
    const post = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
    const ask = (data: object, origin = HUB_ORIGIN) =>
      handleHubMessage({ source: window.parent, origin, data: { source: "hub", type: "design", id: 4, x: 1, y: 1, ...data } } as MessageEvent);
    ask({}, "https://evil.example");
    ask({ id: "4" });
    ask({ x: "1" });
    ask({ y: Number.NaN });
    expect(post).not.toHaveBeenCalled();
    ask({});
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ source: "cfsm", type: "design", id: 4, page: "/" }), HUB_ORIGIN);
  });
});
