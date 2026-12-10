import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { isHubEmbed } from "@/services/hubEmbed";

type ListPath = "/" | "/assets";
type Origin = { path: ListPath; search: string; entryKey: string; steps: number };
type SavedEntry = { controls: Record<string, unknown>; y?: number };
// A back-stack entry, not a site-wide preference. Fresh visits must not inherit another list.
const entries = new Map<string, SavedEntry>();
function entry(key: string): SavedEntry {
  const saved = entries.get(key);
  if (saved) return saved;
  if (entries.size >= 50) entries.delete(entries.keys().next().value!);
  const next: SavedEntry = { controls: {} };
  entries.set(key, next);
  return next;
}

function listPath(path: string): path is ListPath { return path === "/" || path === "/assets"; }
function readOrigin(state: unknown): Origin | null {
  const value = (state as { fleetOrigin?: Partial<Origin> } | null)?.fleetOrigin;
  return value && listPath(value.path ?? "") && typeof value.search === "string" &&
    (value.search === "" || value.search.startsWith("?")) && typeof value.entryKey === "string" &&
    Number.isSafeInteger(value.steps) && value.steps! > 0 ? value as Origin : null;
}

/** 列表这一条的记录名；从详情页「返回」新开的一条沿用原来那条的记录（见 FleetBackLink）。 */
function useEntryKey(): string {
  const { key, state } = useLocation();
  const restored = (state as { fleetEntry?: unknown } | null)?.fleetEntry;
  return typeof restored === "string" ? restored : key;
}

export function useFleetListControl<T>(name: string, initial: T) {
  const key = useEntryKey();
  const [value, setValue] = useState<T>(() =>
    Object.hasOwn(entries.get(key)?.controls ?? {}, name) ? entries.get(key)!.controls[name] as T : initial,
  );
  useEffect(() => { entry(key).controls[name] = value; }, [key, name, value]);
  return [value, setValue] as const;
}

export function useRestoreFleetPosition(ready: boolean) {
  const key = useEntryKey();
  const restored = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || restored.current === key) return;
    const y = entries.get(key)?.y;
    if (y == null) return;
    restored.current = key;
    window.scrollTo({ top: y, behavior: "instant" });
  }, [key, ready]);
}

function useOrigin() {
  const { pathname, search } = useLocation();
  const key = useEntryKey();
  return listPath(pathname) ? { path: pathname, entryKey: key, search, steps: 1 } : null;
}
const recordPosition = (origin: Origin | null) => {
  if (origin) entry(origin.entryKey).y = window.scrollY;
};
type LinkProps = ComponentProps<typeof Link>;
const plainClick = (event: React.MouseEvent<HTMLAnchorElement>) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** Normal link semantics (including new tabs); history state only travels on an internal click. */
export function FleetNodeLink({ onClick, ...props }: LinkProps) {
  const origin = useOrigin();
  return <Link {...props} state={{ fleetOrigin: origin }} onClick={(event) => {
    onClick?.(event);
    if (!event.defaultPrevented && plainClick(event)) recordPosition(origin);
  }} />;
}

export function useOpenFleetNode() {
  const origin = useOrigin();
  const navigate = useNavigate();
  return (uuid: string) => {
    recordPosition(origin);
    void navigate(`/server/${encodeURIComponent(uuid)}`, { state: { fleetOrigin: origin } });
  };
}

export function useSwitchFleetNode() {
  const { state } = useLocation();
  const navigate = useNavigate();
  return (uuid: string) => {
    const origin = readOrigin(state);
    void navigate(`/server/${encodeURIComponent(uuid)}`, {
      state: origin ? { fleetOrigin: { ...origin, steps: origin.steps + 1 } } : null,
    });
  };
}

export function FleetBackLink({ children, ...props }: Omit<LinkProps, "to">) {
  const { state } = useLocation();
  const navigate = useNavigate();
  const origin = readOrigin(state);
  return <Link {...props} to={origin ? { pathname: origin.path, search: origin.search } : "/"}
    state={origin ? { fleetEntry: origin.entryKey } : null}
    replace onClick={(event) => {
      // 嵌在 Hub 里时浏览历史是和 Hub 共用的：详情开着切走再回来，Hub 已在上面记了新的一条，
      // 往回退会把整个 Hub 退到别的页。所以框里只换掉详情这一条，筛选和滚动位置靠 fleetEntry 带回去。
      if (isHubEmbed()) return;
      // Only pop an app-recorded entry; never send an externally opened detail offsite.
      if (origin && entries.has(origin.entryKey) && plainClick(event)) {
        event.preventDefault();
        void navigate(-origin.steps);
      }
    }}>{children}</Link>;
}
