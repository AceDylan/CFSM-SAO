import { useMemo, useSyncExternalStore } from "react";
import { pickPaletteSettings } from "@/hooks/useMetricColors";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { useLocalThemeSettings } from "@/hooks/useThemeSettings";
import { getPublic, saveThemeOptions } from "@/services/api";
import { getJwtToken, getPrimaryApiBase } from "@/services/cfsm/config";
import {
  setPingLineOverrides,
  getAllPingLineOverrides,
} from "@/services/pingLineOverrideStore";
import { queryClient } from "@/services/queryClient";
import {
  getLocalThemeSettings,
  persistLocalSettings,
  subscribeLocalThemeSettingsEdits,
} from "@/services/themeSettingsStore";
import type { Me, PublicConfig, ThemeSettings } from "@/types/cfsm";
import {
  EMPTY_PING_LINE_OVERRIDES_BY_NODE,
  mergePingLineOverridesByNode,
  type PingLineOverridesByNode,
} from "@/utils/pingLineOverrides";
import {
  normalizeThemeSettings,
  withPreferredAppearance,
  type Appearance,
} from "@/utils/themeSettings";

export interface SiteThemeOptionsSources {
  /** 后端当前的 theme_options（站点预设）。 */
  siteSettings: Record<string, unknown> | undefined;
  /** 后台「默认外观」，主题设置里没写默认外观时垫底。 */
  preferredAppearance: Appearance | undefined;
  /** 本机覆盖（localStorage）。 */
  localSettings: Record<string, unknown>;
  /** 设置页还没保存的表单草稿；取色器没有。 */
  draftSettings?: ThemeSettings;
  /** 显式合并哪几台节点的线路；普通编辑与 JSON 导出传空。 */
  localLineOverrides: PingLineOverridesByNode;
}

/**
 * 解析站点默认 + 本设备覆盖（含逐色覆盖）。日常发布仅取实际编辑过的键，
 * 按最新站点配置合并；节点线路预览不会随复制配置或其它主题改动一起发布。
 */
export function buildSiteThemeOptions({
  siteSettings,
  preferredAppearance,
  localSettings,
  draftSettings,
  localLineOverrides,
}: SiteThemeOptionsSources): Record<string, unknown> {
  const normalized = normalizeThemeSettings(
    withPreferredAppearance(preferredAppearance, {
      ...(siteSettings ?? {}),
      ...localSettings,
      ...draftSettings,
    }) as ThemeSettings & Record<string, unknown>,
  );
  return {
    ...normalized,
    // 本机换过的行压过站点已存的那份（见 mergePingLineOverridesByNode）。
    homepagePingLineOverrides: mergePingLineOverridesByNode(
      normalized.homepageMultiPingTaskIds,
      normalized.homepagePingLineOverrides,
      localLineOverrides,
    ),
    ...pickPaletteSettings(siteSettings, localSettings),
  };
}

/** 当前设备的站点快照（未登录时「复制配置 JSON」导出的就是它）。 */
export function useSiteThemeOptions(draftSettings?: ThemeSettings) {
  const { data: config } = usePublicConfig();
  const localSettings = useLocalThemeSettings();

  const snapshot = useMemo(
    () =>
      buildSiteThemeOptions({
        siteSettings: config?.theme_settings,
        preferredAppearance: config?.preferredAppearance,
        localSettings,
        draftSettings,
        localLineOverrides: EMPTY_PING_LINE_OVERRIDES_BY_NODE,
      }),
    [
      config?.preferredAppearance,
      config?.theme_settings,
      draftSettings,
      localSettings,
    ],
  );

  return { snapshot };
}

/* ------------------------------------------------------------------ *
 * 登录站长：改动自动同步到后端
 * ------------------------------------------------------------------ */

/**
 * 最后一次改动之后等多久再发。拖取色器每一帧都在改，连打字也是一下一次；后端每次保存都写一次 D1，
 * 等人停手再发一次就够了。
 */
export const SITE_THEME_SYNC_DEBOUNCE_MS = 1_000;

const SYNC_PENDING_STORAGE_KEY = "cfsm-luminaplus:site-sync-pending";
export type SiteThemeSyncPhase = "idle" | "pending" | "saving" | "synced" | "error";
export interface SiteThemeSyncStatus {
  phase: SiteThemeSyncPhase;
  error: unknown;
}
const IDLE_STATUS: SiteThemeSyncStatus = { phase: "idle", error: null };
let syncStatus = IDLE_STATUS;
const syncStatusListeners = new Set<() => void>();
let syncTimer: ReturnType<typeof setTimeout> | undefined;
let syncRunning = false;
let rerun = false;
type Dict = Record<string, unknown>;
type Edit = {
  key: string;
  site?: string;
  node?: string;
  undo?: boolean;
  base?: unknown;
  value?: unknown;
  local?: unknown;
  // 节点逐行覆盖还依赖通用线路的顺序。
  lines?: unknown;
  id: string;
};
const pending = new Map<string, Edit>();
// One undo per node for this page session, checked against the published value before writing.
const lastNodeWrites = new Map<string, Edit>();
const guards = new Map<string, { edit: Edit; until: number }>();
const slot = (e: Edit) => JSON.stringify([e.key, e.node]);
const configNow = () => queryClient.getQueryData<PublicConfig>(["public"]);
const snapshot = (config: PublicConfig, localSettings: Dict = {}) => buildSiteThemeOptions({
  siteSettings: config.theme_settings, preferredAppearance: config.preferredAppearance,
  localSettings, localLineOverrides: EMPTY_PING_LINE_OVERRIDES_BY_NODE,
});
const allowed = new Set([...Object.keys(normalizeThemeSettings({})), "metricColors", "darkDepth"]);
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Dict, right = b as Dict;
  return Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(k => Object.hasOwn(right, k) && same(left[k], right[k]));
}
function valueAt(values: Dict, edit: Edit) {
  if (!edit.node) return values[edit.key];
  const nodes = (values[edit.key] ?? {}) as Dict;
  return Object.hasOwn(nodes, edit.node) ? nodes[edit.node] : undefined;
}
function applyValue(values: Dict, edit: Edit) {
  let target = values;
  const key = edit.node ?? edit.key;
  if (edit.node) {
    target = { ...(values[edit.key] as Dict | undefined) };
    values[edit.key] = target;
  }
  if (edit.value === undefined) delete target[key];
  else target[key] = edit.value;
}
function setSyncStatus(next: SiteThemeSyncStatus) {
  syncStatus = next;
  for (const listener of syncStatusListeners) listener();
}
// Journal carries intent and its original base through refresh. Merge by entry ID so that clearing
// an acknowledged entry does not delete a newer draft written from another tab.
function readJournal(): Edit[] {
  try {
    const data = JSON.parse(window.localStorage.getItem(SYNC_PENDING_STORAGE_KEY) || "null");
    if (!Array.isArray(data)) return []; // old timestamp marker has no reliable edit baseline
    return data.filter((e): e is Edit => e && typeof e.id === "string" && allowed.has(e.key) &&
      (e.node == null || (e.key === "homepagePingLineOverrides" && typeof e.node === "string" && !!e.node && e.node !== "__proto__")));
  } catch { return []; }
}
function updateJournal(add: Edit[], remove: Edit[] = []) {
  try {
    const kept = readJournal().filter(e => !remove.some(old => old.id === e.id));
    for (const e of add) if (!kept.some(old => old.id === e.id)) kept.push(e);
    if (kept.length) window.localStorage.setItem(SYNC_PENDING_STORAGE_KEY, JSON.stringify(kept));
    else window.localStorage.removeItem(SYNC_PENDING_STORAGE_KEY);
  } catch { /* In-memory edits still work. */ }
}
function token() { return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`; }
function stage(edit: Edit) {
  edit.site = getPrimaryApiBase();
  const key = slot(edit);
  const old = pending.get(key);
  if (old) { edit.base = old.base; edit.lines = old.lines; }
  pending.set(key, edit);
  updateJournal([edit], old ? [old] : []);
}
export function canSyncSiteTheme(): boolean {
  return !!getJwtToken() && queryClient.getQueryData<Me>(["me"])?.logged_in !== false;
}
export function useCanSyncSiteTheme(): boolean {
  const me = useSyncExternalStore(
    listener => queryClient.getQueryCache().subscribe(listener),
    () => queryClient.getQueryData<Me>(["me"]),
  );
  return Boolean(getJwtToken()) && me?.logged_in !== false;
}
function scheduleSync(ms: number) {
  if (syncTimer !== undefined) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncTimer = undefined; void runSync(); }, ms);
}
function queue(ms: number) {
  if (!syncRunning) setSyncStatus({ phase: "pending", error: null });
  scheduleSync(ms);
}
function handleLocalEdit(before: Dict, after: Dict) {
  const config = configNow();
  if (!config || !canSyncSiteTheme()) return;
  const base = snapshot(config), desired = snapshot(config, after);
  let changed = false;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!allowed.has(key) || same(before[key], after[key])) continue;
    stage({ key, base: base[key], value: desired[key], local: after[key], id: token() });
    changed = true;
  }
  if (changed) queue(SITE_THEME_SYNC_DEBOUNCE_MS);
}
/** Preview choices never enter the publish queue through edits to other fields/nodes. */
export function publishNodePingLines(node: string, inherit = false): void {
  const config = configNow();
  if (!node || node === "__proto__" || !config || !canSyncSiteTheme()) return;
  const site = snapshot(config);
  const key = "homepagePingLineOverrides";
  const preview = getAllPingLineOverrides()[node];
  const lines = site.homepageMultiPingTaskIds as number[];
  const merged = mergePingLineOverridesByNode(lines, site[key] as PingLineOverridesByNode, preview ? { [node]: preview } : {});
  stage({ key, node, base: valueAt(site, { key, node, id: "" }), value: inherit ? undefined : merged[node],
    local: preview, lines, id: token() });
  queue(0);
}
export function canUndoNodePingPublish(node: string): boolean {
  const last = lastNodeWrites.get(node);
  const config = configNow();
  if (!last || !config || !canSyncSiteTheme() || pending.has(slot(last))) return false;
  const site = snapshot(config);
  return same(valueAt(site, last), last.value) && same(site.homepageMultiPingTaskIds, last.lines);
}
export function undoNodePingPublish(node: string) {
  if (!canUndoNodePingPublish(node)) return;
  const last = lastNodeWrites.get(node)!;
  stage({ ...last, base: last.value, value: last.base, undo: true, id: token(), local: undefined });
  queue(0);
}
type Conflict = { edit: Edit; remote: unknown; lines: unknown };
function shortValue(value: unknown) {
  if (value == null) return "未设置";
  if (typeof value === "boolean") return value ? "开启" : "关闭";
  if (typeof value === "object") return `含 ${Object.keys(value).length} 项`;
  const text = String(value);
  return text.length > 40 ? text.slice(0, 40) + "…" : text;
}
export class SiteThemeConflict extends Error {
  constructor(public readonly items: Conflict[]) {
    super(`同一项已被修改，未覆盖站点，本机草稿已保留：${items.map(({ edit, remote }) =>
      `${edit.node ? "节点默认线路" : edit.key}（本站：${shortValue(remote)}，本机：${shortValue(edit.value)}）`).join("；")}`);
  }
  get changedLineLayout() {
    return this.items.some(({ edit, lines }) => edit.node && !same(lines, edit.lines));
  }
}
function clearLocal(edits: Edit[]) {
  const local = { ...getLocalThemeSettings() };
  let changed = false;
  for (const e of edits) {
    if (e.node) {
      if (same(getAllPingLineOverrides()[e.node], e.local)) setPingLineOverrides(e.node, {});
    } else if (Object.hasOwn(local, e.key) && same(local[e.key], e.local)) {
      delete local[e.key]; changed = true;
    }
  }
  if (changed) persistLocalSettings(local);
}
function forget(edits: Edit[]) {
  for (const e of edits) if (pending.get(slot(e))?.id === e.id) pending.delete(slot(e));
  updateJournal([], edits);
}
/** Rebase only on the version the user reviewed. A further edit on the server is another conflict. */
export function resolveSiteThemeConflict(keepMine: boolean) {
  if (!(syncStatus.error instanceof SiteThemeConflict) || (keepMine && syncStatus.error.changedLineLayout)) return;
  for (const { edit, remote, lines } of syncStatus.error.items) {
    if (pending.get(slot(edit))?.id !== edit.id) continue;
    forget([edit]);
    if (keepMine) {
      guards.delete(slot(edit));
      stage({ ...edit, base: remote, lines: edit.node ? lines : undefined, id: token() });
    } else clearLocal([edit]);
  }
  if (pending.size) queue(0);
  else setSyncStatus(IDLE_STATUS);
}
async function runSync() {
  if (syncRunning) { rerun = true; return; }
  if (!pending.size) return;
  if (!canSyncSiteTheme()) {
    setSyncStatus({ phase: "error", error: new Error("请重新登录后重试，改动已留在本机。") });
    return;
  }
  syncRunning = true;
  setSyncStatus({ phase: "saving", error: null });
  const execute = async () => {
    const edits = [...pending.values()];
    if (!edits.length) return;
    const fresh = await getPublic({ fresh: true });
    // A pending request can be discarded or superseded while reading/before acquiring the lock.
    if (edits.some(e => pending.get(slot(e))?.id !== e.id)) {
      rerun = pending.size > 0;
      if (!rerun) setSyncStatus(IDLE_STATUS);
      return;
    }
    const remote = snapshot(fresh);
    const next: Dict = { ...fresh.theme_settings };
    const conflicts: Conflict[] = [];
    const writes: Edit[] = [];
    for (const e of edits) {
      const current = valueAt(remote, e);
      const linesChanged = e.node && !same(e.lines, remote.homepageMultiPingTaskIds);
      if (linesChanged || (!same(current, e.base) && !same(current, e.value))) {
        conflicts.push({ edit: e, remote: current, lines: remote.homepageMultiPingTaskIds });
      } else if (!same(current, e.value)) {
        applyValue(next, e); writes.push(e);
      }
    }
    if (conflicts.length) {
      queryClient.setQueryData(["public"], fresh);
      throw new SiteThemeConflict(conflicts);
    }
    // A CF worker can return a stale snapshot even on a network GET. Never knowingly revert a
    // change this client has just had acknowledged. There is no server-side CAS in this API.
    for (const [key, guard] of guards) {
      if (guard.until <= Date.now()) { guards.delete(key); continue; }
      if (same(valueAt(remote, guard.edit), guard.edit.base) && !same(guard.edit.base, guard.edit.value)) {
        throw new Error("站点返回的配置与刚确认的版本不同，未覆盖。请稍后重试。");
      }
    }
    const saved = writes.length ? (await saveThemeOptions(next)).theme_options : fresh.theme_settings;
    const acknowledged = { ...fresh, theme_settings: saved };
    const effective = snapshot(acknowledged);
    queryClient.setQueryData(["public"], acknowledged);
    if (writes.some(e => !same(valueAt(effective, e), e.value))) {
      throw new Error("站点返回的值与本次改动不一致，已保留本机草稿。");
    }
    for (const e of writes) {
      guards.set(slot(e), { edit: e, until: Date.now() + 150_000 });
      if (e.node) {
        if (e.undo) lastNodeWrites.delete(e.node);
        else lastNodeWrites.set(e.node, e);
      }
    }
    const done = edits.filter(e => pending.get(slot(e))?.id === e.id);
    for (const e of edits) {
      const later = pending.get(slot(e));
      if (later && later.id !== e.id) {
        const rebased = { ...later, base: e.value };
        pending.set(slot(e), rebased);
        updateJournal([rebased], [later]);
      }
    }
    forget(done);
    clearLocal(done);
    setSyncStatus({ phase: pending.size ? "pending" : "synced", error: null });
  };
  try {
    // Coordinate same-origin tabs when Web Locks are available. Cross-device atomicity would
    // require support in the backend itself, not a client lock.
    if (globalThis.navigator?.locks) await navigator.locks.request("cfsm-site-theme-publish", execute);
    else await execute();
  } catch (error) {
    setSyncStatus({ phase: "error", error });
  } finally {
    syncRunning = false;
    if (rerun) { rerun = false; if (syncTimer === undefined) scheduleSync(0); }
  }
}
export function startSiteThemeAutoSync(): () => void {
  const stop = subscribeLocalThemeSettingsEdits(handleLocalEdit);
  // Only resume records with an original baseline. Legacy markers and older local-only settings
  // remain local; a new unrelated edit must never publish all of them.
  if (getJwtToken()) {
    for (const e of readJournal()) {
      if (e.site === getPrimaryApiBase() && !pending.has(slot(e))) pending.set(slot(e), e);
    }
    if (pending.size) queue(SITE_THEME_SYNC_DEBOUNCE_MS);
  }
  return () => { stop(); if (syncTimer !== undefined) clearTimeout(syncTimer); syncTimer = undefined; };
}

/**
 * 登录站长这台设备上有没有「没同步上去的本机改动」—— 设置页据此决定给不给「改用后端配置」。
 *
 * 正在同步（等防抖、请求在路上、表单还没到自动保存）时不算：那时本机本来就有改动，按钮会在每次编辑时
 * 闪出来又消失。剩下的就是同步失败留在本机的，和自动同步上线前存在本机、还没随编辑发出去的旧设置。
 */
export function hasUnsyncedLocalChanges({
  hasLocalChanges,
  phase,
  waiting,
}: {
  hasLocalChanges: boolean;
  phase: SiteThemeSyncPhase;
  /** 设置页表单改了、还没存进本机。 */
  waiting: boolean;
}): boolean {
  if (!hasLocalChanges || waiting) return false;
  return phase !== "pending" && phase !== "saving";
}

/** 失败后手动重试（登录态失效重新登录回来、完成人机验证之后）。 */
export function retrySiteThemeSync(): void {
  if (!getJwtToken()) return;
  if (pending.size) queue(0);
}

/**
 * 「改用后端配置」：本机改动整份丢掉，还没发出去的那次也不发了。已经在路上的请求拦不回来。
 */
export function cancelSiteThemeSync(): void {
  if (syncTimer !== undefined) clearTimeout(syncTimer);
  syncTimer = undefined;
  forget([...pending.values()]);
  if (!syncRunning) setSyncStatus(IDLE_STATUS);
}

export function getSiteThemeSyncStatus(): SiteThemeSyncStatus {
  return syncStatus;
}

export function subscribeSiteThemeSyncStatus(listener: () => void): () => void {
  syncStatusListeners.add(listener);
  return () => {
    syncStatusListeners.delete(listener);
  };
}

export function useSiteThemeSyncStatus(): SiteThemeSyncStatus {
  return useSyncExternalStore(
    subscribeSiteThemeSyncStatus,
    getSiteThemeSyncStatus,
    getSiteThemeSyncStatus,
  );
}

/** 测试用：回到初始状态。 */
export function resetSiteThemeSyncForTest(): void {
  if (syncTimer !== undefined) clearTimeout(syncTimer);
  syncTimer = undefined;
  syncRunning = false;
  rerun = false;
  guards.clear();
  lastNodeWrites.clear();
  syncStatus = IDLE_STATUS;
  forget([...pending.values()]);
}
