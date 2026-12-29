import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { autoReload, buildOf, IDLE_MS, isQuiet, NOTICE_MS, type AutoReloadOptions } from "@/services/autoReload";

const page = (js: string) =>
  `<script type="module" crossorigin src="/_theme/a/${js}/assets/index-${js}.js"></script><link rel="stylesheet" href="/_theme/a/${js}/assets/index.css">`;

function setup(over: Partial<AutoReloadOptions> = {}) {
  const state = { build: "old" as string | null, busy: false, lastInput: 0 };
  const kept = new Map<string, string>();
  const reload = vi.fn();
  const onWaiting = vi.fn();
  const onGone = vi.fn();
  const updater = autoReload({
    running: "old",
    serving: async () => state.build,
    moment: () => ({ now: Date.now(), hidden: false, lastInput: state.lastInput, shownAt: 0 }),
    busy: () => state.busy,
    reload,
    onWaiting,
    onGone,
    storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) },
    key: "k",
    ...over,
  });
  return { state, reload, onWaiting, onGone, updater };
}

describe("auto reload", () => {
  beforeEach(() => vi.useFakeTimers({ now: 10_000_000 }));
  afterEach(() => vi.useRealTimers());

  it("reads the build from the page's hashed assets", () => {
    expect(buildOf(page("aaa"))).toBe("/_theme/a/aaa/assets/index-aaa.js /_theme/a/aaa/assets/index.css");
    expect(buildOf("<title>Just a moment…</title>")).toBe("");
  });

  it("only goes at a quiet moment", () => {
    const at = (over: object) => isQuiet({ now: 100_000, hidden: false, lastInput: 0, shownAt: 0, ...over });
    expect(at({})).toBe(true);
    expect(at({ lastInput: 90_000 })).toBe(false);
    expect(at({ hidden: true, lastInput: 90_000 })).toBe(true);
    expect(at({ lastInput: 50_000, shownAt: 95_000 })).toBe(true);
    expect(at({ lastInput: 97_000, shownAt: 95_000 })).toBe(false);
  });

  it("leaves the page alone while the build is the same or the site does not answer", async () => {
    const { state, updater, reload, onWaiting } = setup();
    await updater.check(true);
    state.build = null;
    await updater.check(true);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(reload).not.toHaveBeenCalled();
    expect(onWaiting).not.toHaveBeenCalled();
  });

  it("reloads an idle page once", async () => {
    const { state, updater, reload } = setup();
    state.build = "new";
    await updater.check(true);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("waits for unsaved settings, says so once, then goes", async () => {
    const { state, updater, reload, onWaiting } = setup();
    Object.assign(state, { build: "new", busy: true });
    await updater.check(true);
    await vi.advanceTimersByTimeAsync(NOTICE_MS * 2);
    expect(reload).not.toHaveBeenCalled();
    expect(onWaiting.mock.calls).toEqual([[false]]);
    Object.assign(state, { busy: false, lastInput: Date.now() });
    await vi.advanceTimersByTimeAsync(IDLE_MS + 5_000);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("never loops: a build already tried, or one it cannot remember, is only announced", async () => {
    for (const storage of [{ getItem: () => '["new"]', setItem: () => {} }, null]) {
      const { state, updater, reload, onWaiting } = setup({ storage });
      state.build = "new";
      await updater.check(true);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reload).not.toHaveBeenCalled();
      expect(onWaiting.mock.calls).toEqual([[true]]);
    }
  });

  it("forgets a build that was rolled back", async () => {
    const { state, updater, reload, onGone } = setup();
    Object.assign(state, { build: "new", busy: true });
    await updater.check(true);
    state.build = "old";
    await updater.check(true);
    state.busy = false;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(onGone).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });
});
