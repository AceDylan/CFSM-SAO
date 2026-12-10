import type { ThemeSettings } from "@/types/cfsm";

/**
 * 主题设置的本地存储。
 *
 * 调整先落本机；登录站长后，通过站点写入接口同步实际编辑的项。已确认的键才从
 * 本机移除，未发布或发生冲突的改动保留。读取优先级：本机覆盖 > 站点预设 > 主题默认。
 */

const STORAGE_KEY = "cfsm-luminaplus:theme-settings";

type Listener = () => void;

const listeners = new Set<Listener>();
// 只在「用户改了设置」时通知（保存），重置、别的标签页回流都不算 —— 登录站长的自动同步只跟这个走，
// 否则同步成功后清本机那一下又会触发下一轮同步。
type EditListener = (before: Record<string, unknown>, after: Record<string, unknown>) => void;
const editListeners = new Set<EditListener>();
let cache: Record<string, unknown> | null = null;

function readStorage(): Record<string, unknown> {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cache = {};
      return cache;
    }
    const parsed: unknown = JSON.parse(raw);
    cache =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
  } catch {
    cache = {};
  }
  return cache;
}

/** 本地覆盖项；未被覆盖的键交给后端 theme_options / 主题默认值。 */
export function getLocalThemeSettings(): Record<string, unknown> {
  return readStorage();
}

export function saveLocalThemeSettings(
  settings: ThemeSettings & Record<string, unknown>,
): void {
  const before = readStorage();
  persistLocalSettings(settings);
  for (const listener of editListeners) listener(before, readStorage());
}

/** 同步完成只清本次已确认的键，不触发下一轮发布。 */
export function persistLocalSettings(settings: Record<string, unknown>): void {
  cache = { ...settings };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch (error) {
    // 隐私模式/配额用尽时写入会失败，本次会话内的设置仍然生效。
    console.warn("[LuminaPlus] 主题设置无法写入本地存储", error);
  }
  emit();
}

export function resetLocalThemeSettings(): void {
  cache = {};
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 同上，删除失败不影响内存中的重置结果。
  }
  emit();
}

export function subscribeLocalThemeSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 用户改了本机设置（见 editListeners）。 */
export function subscribeLocalThemeSettingsEdits(listener: EditListener): () => void {
  editListeners.add(listener);
  return () => {
    editListeners.delete(listener);
  };
}

function emit() {
  for (const listener of listeners) listener();
}

// 另一个标签页改了设置时同步过来，避免多标签页之间状态打架。
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    cache = null;
    emit();
  });
}
