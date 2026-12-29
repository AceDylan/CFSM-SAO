// 主题发布新版后，开着的页面自己换到新版，不用人点刷新。规则和 HaloWebUI、Hub、笔记、网关同一套：
//  - 不打扰：页面没人看着，或 30 秒没人动，或刚切回来还没动手；
//  - 不丢东西：设置没存完、弹窗开着、填了一半的字，都先等；等了一分钟还等不到，提示一次；
//  - 刷新前再问一次站点：答得上来、而且确实是另一个版本才刷；
//  - 同一个版本每个标签页只自动刷一次（记在 sessionStorage），刷完还是旧的就只提示，绝不循环。
export const IDLE_MS = 30_000;
export const HIDDEN_IDLE_MS = 5_000;
export const RETURN_MS = 15_000;
export const NOTICE_MS = 60_000;
const TICK_MS = 5_000;
const CHECK_GAP_MS = 15_000;
const TRIED_MAX = 10;

export interface Moment {
  now: number;
  hidden: boolean;
  lastInput: number;
  shownAt: number;
}

export function isQuiet({ now, hidden, lastInput, shownAt }: Moment): boolean {
  if (hidden) return now - lastInput >= HIDDEN_IDLE_MS;
  if (now - Math.max(lastInput, shownAt) >= IDLE_MS) return true;
  return lastInput < shownAt && now - shownAt < RETURN_MS;
}

/** 页面属于哪个版本：HTML 里入口脚本和样式的地址（带产物哈希）。开发环境没有，回空串。 */
export function buildOf(html: string): string {
  const refs = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]!);
  return [...new Set(refs)].sort().join(" ");
}

/** 谁在用这一页：最近一次操作的时间，和还留着字的输入框。 */
export function pageActivity(isHidden: () => boolean) {
  const edited = new Set<Element>();
  let lastInput = 0;
  let shownAt = Date.now();
  const onInput = (event: Event) => {
    if (!event.isTrusted) return;
    lastInput = Date.now();
    const el = event.target;
    // 取色、勾选当场生效，不算「填了一半」。
    if (event.type === "input" && el instanceof Element && !el.matches('input:is([type="checkbox"], [type="radio"], [type="color"], [type="range"])')) edited.add(el);
  };
  for (const type of ["pointerdown", "pointermove", "keydown", "wheel", "touchmove", "input"]) {
    window.addEventListener(type, onInput, { capture: true, passive: true });
  }
  return {
    shown: () => {
      shownAt = Date.now();
    },
    moment: (): Moment => ({ now: Date.now(), hidden: isHidden(), lastInput, shownAt }),
    /** kept(el)：刷新后还在、或别处管着的那些，不算没保存。 */
    unsaved(kept: (el: Element) => boolean): boolean {
      for (const el of [...edited]) {
        if (!el.isConnected || !("value" in el) || !String(el.value).trim()) edited.delete(el);
        else if (!kept(el)) return true;
      }
      return false;
    },
  };
}

export interface AutoReloadOptions {
  running: string;
  /** 站点现在是哪个版本；答不上来回 null。 */
  serving: () => Promise<string | null>;
  moment: () => Moment;
  busy: () => boolean;
  reload: () => void;
  /** 等不到空闲（false），或那一次自动刷新已经用掉（true）。 */
  onWaiting: (spent: boolean) => void;
  /** 新版又退回去了。 */
  onGone: () => void;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  key: string;
}

export function autoReload(options: AutoReloadOptions) {
  const { running, serving, moment, busy, storage, key } = options;
  let pending = "";
  let since = 0;
  let lastCheck = -Infinity;
  let working = false;
  let left = false;
  let told: boolean | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const tried = (): string[] => {
    try {
      const list: unknown = JSON.parse(storage?.getItem(key) ?? "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  const remember = (build: string): boolean => {
    try {
      storage?.setItem(key, JSON.stringify([...tried(), build].slice(-TRIED_MAX)));
      return tried().includes(build);
    } catch {
      return false;
    }
  };
  const tell = (spent: boolean) => {
    if (told === spent) return;
    told = spent;
    options.onWaiting(spent);
  };
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const settle = (build: string | null) => {
    if (build === null) return;
    if (build === running) {
      if (pending) options.onGone();
      pending = "";
      told = null;
      stop();
      return;
    }
    if (build !== pending) {
      pending = build;
      since = moment().now;
      told = null;
    }
    timer ??= setInterval(() => void attempt(), TICK_MS);
  };
  const free = () => !busy() && isQuiet(moment());

  async function attempt(): Promise<void> {
    if (!pending || working || left) return;
    if (tried().includes(pending)) {
      stop();
      tell(true);
      return;
    }
    if (!free()) {
      const { hidden, now } = moment();
      if (!hidden && now - since >= NOTICE_MS) tell(false);
      return;
    }
    working = true;
    try {
      const build = await serving();
      settle(build);
      if (build === null || !pending || tried().includes(pending) || !free()) return;
      stop();
      if (!remember(pending)) {
        tell(true);
        return;
      }
      left = true;
      options.reload();
    } finally {
      working = false;
    }
  }

  return {
    async check(force = false): Promise<void> {
      const { now } = moment();
      if (left || (!force && now - lastCheck < CHECK_GAP_MS)) return attempt();
      lastCheck = now;
      const build = await serving();
      if (build === null) lastCheck = -Infinity;
      settle(build);
      return attempt();
    },
    idle: free,
  };
}
