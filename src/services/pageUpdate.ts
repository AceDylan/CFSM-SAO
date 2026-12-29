import { useEffect } from "react";
import { autoReload, buildOf, pageActivity } from "@/services/autoReload";
import { getSiteThemeSyncStatus } from "@/hooks/useSiteThemeOptions";

/**
 * 主题发布后自动换新版（规则见 autoReload.ts）。版本直接看站点首页引用的产物地址，不新增接口：
 * 每 5 分钟、切回来（含 Hub 切回本框）、网络恢复时各问一次。
 */
const CHECK_EVERY_MS = 5 * 60_000;
const TRIED_KEY = "cfsm-sao:reloaded";
const RESUME_KEY = "cfsm-sao:resume";
const RESUME_MS = 60_000;

export type PageUpdateNotice = "waiting" | "spent" | null;

// 趁按需加载的分包还没往 <head> 里加东西，先记下这一页的版本。
const running = typeof document === "undefined" ? "" : buildOf(document.head.innerHTML);

let notice: PageUpdateNotice = null;
let hostAway = false;
let updater: ReturnType<typeof autoReload> | null = null;
let markShown: () => void = () => {};
const listeners = new Set<() => void>();
const holds = new Set<symbol>();

export const getPageUpdateNotice = () => notice;
export function subscribePageUpdate(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function setNotice(next: PageUpdateNotice) {
  notice = next;
  listeners.forEach((listener) => listener());
}

/** `active` 期间不自动刷新：表单里有还没存下的改动。 */
export function useReloadHold(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const hold = Symbol();
    holds.add(hold);
    return () => void holds.delete(hold);
  }, [active]);
}

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

async function servingBuild(): Promise<string | null> {
  try {
    const response = await fetch("/", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    return response.ok ? buildOf(await response.text()) || null : null;
  } catch {
    return null;
  }
}

// 右下角的提示都等着人处理（同步失败、实时连接到点断开）；后一种用户选了不重连，刷新会替他重连。
const WAITING_UI = '[role="dialog"], .ping-line-menu, .realtime-session-prompt:not(.is-success, .is-update)';

function busy(unsaved: boolean): boolean {
  const { phase } = getSiteThemeSyncStatus();
  return holds.size > 0 || phase === "pending" || phase === "saving" || unsaved || document.querySelector(WAITING_UI) !== null;
}

/** Hub 切走 / 切回本框：框被藏起来时它自己察觉不到。 */
export function setPageAway(away: boolean) {
  hostAway = away;
  if (away) return;
  markShown();
  void updater?.check();
}

/** Hub 要刷新、问本框空不空闲。 */
export const isPageIdle = () => updater?.idle() ?? false;

/** Hub 要刷新了，本框会跟着重开：记下停在哪一页。 */
export function keepPlace() {
  try {
    session()?.setItem(RESUME_KEY, JSON.stringify({ hash: window.location.hash, at: Date.now() }));
  } catch {
    // 记不下来就从首页开始
  }
}

/** 接回刚才那一页；地址里自己写了要去哪儿就不管。 */
export function resumePlace() {
  try {
    const kept = JSON.parse(session()?.getItem(RESUME_KEY) ?? "null") as { hash?: unknown; at?: unknown } | null;
    session()?.removeItem(RESUME_KEY);
    if (!kept || typeof kept.hash !== "string" || !/^#\/[a-z?]/.test(kept.hash)) return;
    if (!(Date.now() - Number(kept.at) < RESUME_MS) || !/^(#\/?)?$/.test(window.location.hash)) return;
    window.location.replace(kept.hash);
  } catch {
    // 同上
  }
}

export function startPageUpdate() {
  if (updater || !running) return;
  const activity = pageActivity(() => document.hidden || hostAway);
  markShown = activity.shown;
  // 设置页的字段自动保存，由 useReloadHold 和同步状态管着，字留在框里不算没保存；有的字段离开时才存，光标还在就等。
  const kept = (el: Element) => el.closest(".theme-manage") !== null && el !== document.activeElement;
  updater = autoReload({
    running,
    serving: servingBuild,
    moment: activity.moment,
    busy: () => busy(activity.unsaved(kept)),
    reload: () => window.location.reload(),
    onWaiting: (spent) => setNotice(spent ? "spent" : "waiting"),
    onGone: () => setNotice(null),
    storage: session(),
    key: TRIED_KEY,
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !hostAway) setPageAway(false);
  });
  window.addEventListener("online", () => void updater?.check(true));
  window.setInterval(() => void updater?.check(), CHECK_EVERY_MS);
}

