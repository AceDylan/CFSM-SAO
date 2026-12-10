// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CfsmServerSchema, EMPTY_CARRIER_PING } from "@/types/cfsm";

/**
 * 实时连接的暂停与恢复：页面进后台（后端文档要求隐藏时断开）与站长设的连接时限
 * （`frontend_ws_timeout_minutes`）。两者都直接关系到站长的额度 —— 有前端 WebSocket 连着，
 * 后端就让全站探针 2 秒一报 —— 所以用假时钟把「什么时候断、什么时候才重连」钉住。
 * 同一套假时钟也钉着快照同步的失败退避与多站部分失败（文件末尾「快照同步」）。
 */

interface FakeConnection {
  ids: string[];
  closed: boolean;
  setAvailable(value: boolean): void;
  close(): void;
  updateIds(ids: string[]): void;
  /** 模拟后端推来一批样本。 */
  push(samples: Array<{ serverId: string; ts: number; data: Record<string, unknown> }>): void;
}

const mocks = vi.hoisted(() => ({
  connections: [] as FakeConnection[],
  getServersSnapshot: vi.fn(),
  /** false 时新建的连接一直停在握手中，不回报可用。 */
  autoOpen: true,
}));

vi.mock("@/services/cfsm/wsClient", () => ({
  createWsConnection: (
    _base: string,
    ids: string[],
    handlers: {
      onAvailabilityChange(available: boolean): void;
      onBatch(samples: Array<{ serverId: string; ts: number; data: Record<string, unknown> }>): void;
    },
  ) => {
    const connection: FakeConnection = {
      ids: [...ids],
      closed: false,
      setAvailable: handlers.onAvailabilityChange,
      close() {
        connection.closed = true;
      },
      updateIds(next) {
        connection.ids = [...next];
      },
      push(samples) {
        // 真的 wsClient 关掉后会摘回调，这里同样不让已关的连接再往里送。
        if (!connection.closed) handlers.onBatch(samples);
      },
    };
    mocks.connections.push(connection);
    if (mocks.autoOpen) {
      queueMicrotask(() => {
        if (!connection.closed) handlers.onAvailabilityChange(true);
      });
    }
    return connection;
  },
}));

vi.mock("@/services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api")>();
  return {
    ...actual,
    getServersSnapshot: (...args: unknown[]) => mocks.getServersSnapshot(...args),
  };
});

let hidden = false;
Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });

function setHidden(next: boolean) {
  hidden = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

function snapshot(ids: string[] = ["node-a"], base = "https://backend.example") {
  return {
    servers: ids.map((id) => CfsmServerSchema.parse({ id, name: id, last_updated: Date.now() })),
    baseByServerId: new Map(ids.map((id) => [id, base] as const)),
    sysConfig: {},
    regionStats: {},
    stats: {},
    partial: false,
    failedBases: [] as string[],
  };
}

// store 有模块级状态，每条用例重新求值一份。
async function loadStore() {
  vi.resetModules();
  return import("@/services/wsStore");
}

const syncCount = () => mocks.getServersSnapshot.mock.calls.length;
const nodeIds = (store: Awaited<ReturnType<typeof loadStore>>) =>
  store.getAllNodeMetaSnapshot().map((node) => node.uuid);

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  mocks.autoOpen = true;
  mocks.connections.length = 0;
  mocks.getServersSnapshot.mockReset();
  mocks.getServersSnapshot.mockImplementation(async () => snapshot());
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("页面进后台", () => {
  it("disconnects after the grace period, stops polling, and resyncs once on return", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connections).toHaveLength(1);
    expect(store.getStoreStatusSnapshot().realtimeConnected).toBe(true);

    setHidden(true);
    await vi.advanceTimersByTimeAsync(store.HIDDEN_REALTIME_PAUSE_DELAY_MS - 1);
    expect(mocks.connections[0]!.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.connections[0]!.closed).toBe(true);
    expect(store.getStoreStatusSnapshot().realtimeConnected).toBe(false);

    // 后台期间既不重连也不轮询（WS 断了本来会退回 5 秒轮询）。
    const syncsBeforeReturn = syncCount();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(syncCount()).toBe(syncsBeforeReturn);
    expect(mocks.connections).toHaveLength(1);

    // 切回前台：重建连接，并补一次快照。
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(syncCount()).toBe(syncsBeforeReturn + 1);
    expect(mocks.connections).toHaveLength(2);
    expect(mocks.connections[1]!.closed).toBe(false);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("reconnects on return without waiting for the snapshot", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);

    setHidden(true);
    await vi.advanceTimersByTimeAsync(store.HIDDEN_REALTIME_PAUSE_DELAY_MS);
    expect(mocks.connections[0]!.closed).toBe(true);

    // 冷的 /api/servers 要好几秒（线上实测 2~8 秒），而探针要等订阅到了才从 60 秒一报提速：
    // 连接排在快照后面，切回来就一直是旧数据。
    let resolveSnapshot!: (value: ReturnType<typeof snapshot>) => void;
    mocks.getServersSnapshot.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSnapshot = resolve;
        }),
    );
    setHidden(false);
    expect(mocks.connections).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getStoreStatusSnapshot().realtimeConnected).toBe(true);

    // 快照回来多了一台节点：在同一条连接上改订阅，不再重连。
    resolveSnapshot(snapshot(["node-a", "node-b"]));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connections).toHaveLength(2);
    expect(mocks.connections[1]!.ids).toEqual(["node-a", "node-b"]);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("ignores the snapshot's stale rate while the new connection is still handshaking", async () => {
    const serverAt = (netInSpeed: number, lastUpdated: number) => ({
      ...snapshot(),
      servers: [
        CfsmServerSchema.parse({
          id: "node-a",
          name: "node-a",
          last_updated: lastUpdated,
          net_in_speed: netInSpeed,
        }),
      ],
    });
    mocks.getServersSnapshot.mockImplementation(async () => serverAt(100, Date.now()));
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getNodeMetricsSnapshot("node-a")?.netDown).toBe(100);

    setHidden(true);
    await vi.advanceTimersByTimeAsync(2 * 60_000);

    // 切回前台时连接还没握上手，快照先回来：它的速率是 30 秒前的，不能当现在显示。
    mocks.autoOpen = false;
    mocks.getServersSnapshot.mockImplementation(async () => serverAt(9_999, Date.now() - 30_000));
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getNodeMetricsSnapshot("node-a")?.netDown).toBe(100);

    // 官方规范：禁止定时轮询，握手期不会自动发起多余轮询打后端 D1，维持原值
    await vi.advanceTimersByTimeAsync(5_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.netDown).toBe(100);

    release();
    await vi.advanceTimersByTimeAsync(1);
  });

  it("leaves the connection alone for a quick tab switch inside the grace period", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    const syncs = syncCount();

    setHidden(true);
    await vi.advanceTimersByTimeAsync(10_000);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(store.HIDDEN_REALTIME_PAUSE_DELAY_MS);

    expect(mocks.connections).toHaveLength(1);
    expect(mocks.connections[0]!.closed).toBe(false);
    expect(syncCount()).toBe(syncs);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe("内嵌时 Hub 切到别的标签", () => {
  const live = (store: Awaited<ReturnType<typeof loadStore>>) =>
    mocks.connections.filter((connection) => !connection.closed).length === 1 &&
    store.getStoreStatusSnapshot().realtimeConnected;
  const openCount = () => mocks.connections.filter((connection) => !connection.closed).length;

  it("disconnects after the short grace, stays quiet, and survives a visibility change until the Hub returns", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connections).toHaveLength(1);

    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(store.HOST_LEAVE_GRACE_MS - 1);
    expect(mocks.connections[0]!.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.connections[0]!.closed).toBe(true);
    expect(store.getStoreStatusSnapshot().realtimeConnected).toBe(false);

    const syncsWhilePaused = syncCount();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(syncCount()).toBe(syncsWhilePaused);

    // 整个页面隐藏再回来，不能绕过 Hub 的暂停。
    setHidden(true);
    await vi.advanceTimersByTimeAsync(store.HIDDEN_REALTIME_PAUSE_DELAY_MS);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connections).toHaveLength(1);

    store.setRealtimeHostPaused(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connections).toHaveLength(2);
    expect(mocks.connections[1]!.closed).toBe(false);
    expect(syncCount()).toBe(syncsWhilePaused + 1);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("keeps one live connection through rapid round trips, with no resync and data still flowing", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    const syncs = syncCount();

    // 热切换：150~250ms 一次，来回十趟。
    for (let i = 0; i < 10; i += 1) {
      store.setRealtimeHostPaused(true);
      await vi.advanceTimersByTimeAsync(200);
      store.setRealtimeHostPaused(false);
      await vi.advanceTimersByTimeAsync(200);
    }
    await vi.advanceTimersByTimeAsync(store.HOST_LEAVE_GRACE_MS * 2);

    expect(mocks.connections).toHaveLength(1);
    expect(live(store)).toBe(true);
    expect(syncCount()).toBe(syncs);

    // 回来后推送照常落到数据上。
    mocks.connections[0]!.push([{ serverId: "node-a", ts: Date.now() + 1_000, data: { cpu: 42 } }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.cpuPct).toBe(42);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("ends stopped whenever the last message is leave, however the burst was ordered or duplicated", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);

    store.setRealtimeHostPaused(false);
    store.setRealtimeHostPaused(true);
    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(50);
    store.setRealtimeHostPaused(false);
    store.setRealtimeHostPaused(false);
    store.setRealtimeHostPaused(true);
    // 重复的 leave 不会把断开往后推。
    await vi.advanceTimersByTimeAsync(store.HOST_LEAVE_GRACE_MS - 100);
    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(100);

    expect(openCount()).toBe(0);
    expect(store.getStoreStatusSnapshot().realtimeConnected).toBe(false);
    const syncs = syncCount();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(openCount()).toBe(0);
    expect(syncCount()).toBe(syncs);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("ends live after a real disconnect with exactly one new connection and one resync", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);

    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(store.HOST_LEAVE_GRACE_MS);
    expect(openCount()).toBe(0);
    const syncs = syncCount();

    // 回来后又快速切走、切回。
    store.setRealtimeHostPaused(false);
    store.setRealtimeHostPaused(false);
    await vi.advanceTimersByTimeAsync(150);
    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(150);
    store.setRealtimeHostPaused(false);
    await vi.advanceTimersByTimeAsync(store.HOST_LEAVE_GRACE_MS * 2);

    expect(mocks.connections).toHaveLength(2);
    expect(live(store)).toBe(true);
    expect(syncCount()).toBe(syncs + 1);
    mocks.connections[1]!.push([{ serverId: "node-a", ts: Date.now() + 1_000, data: { cpu: 7 } }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.cpuPct).toBe(7);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("drops frames queued before the disconnect instead of replaying them later", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);

    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(store.HOST_LEAVE_GRACE_MS - 10);
    mocks.connections[0]!.push([{ serverId: "node-a", ts: Date.now() + 5_000, data: { cpu: 99 } }]);
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.cpuPct).not.toBe(99);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("does not flag nodes offline while away, then trusts the resync on return", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(true);

    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    // 没有推送，最后上报时间早就过了 5 分钟：但这是没人在看，不是节点掉了。
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(true);

    // 回来：补同步还没回来时也不报离线。
    let resolveSnapshot!: (value: ReturnType<typeof snapshot>) => void;
    mocks.getServersSnapshot.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSnapshot = resolve;
        }),
    );
    store.setRealtimeHostPaused(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(true);

    // 补同步说它真的停了：以快照为准。
    const stale = snapshot();
    stale.servers = [CfsmServerSchema.parse({ id: "node-a", name: "node-a", last_updated: Date.now() - 9 * 60_000 })];
    resolveSnapshot(stale);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(false);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("goes back to normal offline detection if the resync never lands", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);

    store.setRealtimeHostPaused(true);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    mocks.getServersSnapshot.mockImplementation(() => Promise.reject(new Error("offline")));
    store.setRealtimeHostPaused(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(false);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("opens no connection when the Hub leaves before the store starts, until it enters", async () => {
    const store = await loadStore();
    store.setRealtimeHostPaused(true);
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    // 首屏快照照取（页面要有东西可画），但不建连接。
    expect(syncCount()).toBe(1);
    expect(mocks.connections).toHaveLength(0);

    store.setRealtimeHostPaused(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(live(store)).toBe(true);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe("实时连接时限（frontend_ws_timeout_minutes）", () => {
  it("disconnects at the limit and stays paused, even across a tab switch, until the user continues", async () => {
    const store = await loadStore();
    store.setRealtimeSessionLimitMinutes(1);
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connections).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.connections[0]!.closed).toBe(true);
    expect(store.getStoreStatusSnapshot().realtimeSessionExpired).toBe(true);

    // 到时限后：不轮询、不重连，切到后台再切回来也不会静默重连。
    const syncs = syncCount();
    setHidden(true);
    await vi.advanceTimersByTimeAsync(store.HIDDEN_REALTIME_PAUSE_DELAY_MS + 1_000);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(mocks.connections).toHaveLength(1);
    expect(syncCount()).toBe(syncs);

    // 用户点「继续」：补一次快照、重连，并重新计时。
    store.resumeRealtimeSession();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getStoreStatusSnapshot().realtimeSessionExpired).toBe(false);
    expect(syncCount()).toBe(syncs + 1);
    expect(mocks.connections).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.connections[1]!.closed).toBe(true);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("keeps the paused sample across a route that releases every subscriber", async () => {
    const store = await loadStore();
    store.setRealtimeSessionLimitMinutes(1);
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(60_000);
    const stamp = store.getStoreStatusSnapshot().pausedSampleAt;
    expect(stamp).toBeGreaterThan(0);
    release();
    await vi.advanceTimersByTimeAsync(2);
    const releaseAgain = store.retainStore();
    await vi.advanceTimersByTimeAsync(65_000);
    await store.retryNodeSync();
    expect(syncCount()).toBe(1);
    expect(mocks.connections).toHaveLength(1);
    expect(store.getStoreStatusSnapshot()).toMatchObject({ realtimeSessionExpired: true, pausedSampleAt: stamp, hydrated: true });
    store.resumeRealtimeSession();
    await vi.advanceTimersByTimeAsync(0);
    expect(syncCount()).toBe(2);
    expect(mocks.connections).toHaveLength(2);
    releaseAgain();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("does nothing when the site sets no limit", async () => {
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(mocks.connections[0]!.closed).toBe(false);
    expect(store.getStoreStatusSnapshot().realtimeSessionExpired).toBe(false);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe("详情页只订阅正在看的这一台", () => {
  it("narrows the subscription on the same socket and restores everyone on leave", async () => {
    mocks.getServersSnapshot.mockImplementation(async () => snapshot(["node-a", "node-b"]));
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connections[0]!.ids).toEqual(["node-a", "node-b"]);

    const leave = store.focusRealtimeNode("node-b");
    expect(mocks.connections[0]!.ids).toEqual(["node-b"]);
    // 60 秒一次的全量同步不会把别的节点加回来。
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.connections[0]!.ids).toEqual(["node-b"]);

    leave();
    expect(mocks.connections[0]!.ids).toEqual(["node-a", "node-b"]);
    // 全程同一条连接：没有重连，连接时限的计时也不会被进出详情页重置。
    expect(mocks.connections).toHaveLength(1);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("refreshes the whole site on the way back only when the snapshot has gone stale", async () => {
    mocks.getServersSnapshot.mockImplementation(async () => snapshot(["node-a", "node-b"]));
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    const syncs = syncCount();

    // 看一眼就回来：不补。
    store.focusRealtimeNode("node-b")();
    await vi.advanceTimersByTimeAsync(0);
    expect(syncCount()).toBe(syncs);

    // 在详情页待了几分钟：别的节点这期间没有推送，回首页补一次全站快照。
    const leave = store.focusRealtimeNode("node-b");
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(syncCount()).toBe(syncs + 1);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe("快照同步", () => {
  it("stops retrying after three retries, then an explicit action can recover", async () => {
    mocks.getServersSnapshot.mockRejectedValue(new Error("synthetic unreachable"));
    const store = await loadStore();
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getStoreStatusSnapshot().retryState).toBe("waiting");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(syncCount()).toBe(4);
    expect(store.getStoreStatusSnapshot().retryState).toBe("exhausted");
    mocks.getServersSnapshot.mockResolvedValue(snapshot());
    await Promise.all([store.retryNodeSync(), store.retryNodeSync()]);
    expect(syncCount()).toBe(5);
    expect(store.getStoreStatusSnapshot()).toMatchObject({ hydrated: true, retryState: "idle" });
    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("keeps a newer probe's state and patch base after a delayed older offline snapshot", async () => {
    const stamp = Date.now();
    const first = snapshot();
    mocks.getServersSnapshot.mockResolvedValueOnce(first);
    const store = await loadStore(), release = store.retainStore();
    await vi.advanceTimersByTimeAsync(1000);
    const conn = mocks.connections[0];
    conn.push([{ serverId: "node-a", ts: Date.now(), data: { cpu: 76, net_in_speed: 42, is_online: true } }]);
    await vi.advanceTimersByTimeAsync(2000);
    mocks.getServersSnapshot.mockResolvedValue({ ...first, servers: [CfsmServerSchema.parse({ id: "node-a",
      name: "renamed", is_online: false, last_updated: stamp, cpu: 8, net_in_speed: 8 })] });
    await store.retryNodeSync();
    expect(store.getNodeMetricsSnapshot("node-a")).toMatchObject({ online: true, cpuPct: 76, netDown: 42 });
    expect(store.getNodeMetaSnapshot("node-a")?.name).toBe("renamed");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(true);
    conn.push([{ serverId: "node-a", ts: Date.now(), data: { processes: 9 } }]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(store.getNodeMetricsSnapshot("node-a")).toMatchObject({ online: true, cpuPct: 76, netDown: 42, process: 9 });
    release(); await vi.advanceTimersByTimeAsync(0);
  });

  it("marks only the unreachable site's nodes unknown until actual data arrives", async () => {
    const a = snapshot(["node-a"], "https://a.example"), b = snapshot(["node-b"], "https://b.example");
    mocks.getServersSnapshot.mockResolvedValue({ ...a, servers: [...a.servers, ...b.servers],
      baseByServerId: new Map([...a.baseByServerId, ...b.baseByServerId]) });
    const store = await loadStore(), release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    const conn = mocks.connections.find((c) => c.ids.includes("node-a"))!;
    for (const each of mocks.connections) each.setAvailable(true);
    conn.setAvailable(false);
    // 宽限期内先保持原样，连不回来才改成待确认。
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBeNull();
    expect(store.getNodeMetricsSnapshot("node-a")?.lastKnownOnline).toBe(true);
    expect(store.getNodeMetricsSnapshot("node-b")?.online).toBe(true);
    conn.setAvailable(true);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    conn.push([{ serverId: "node-a", ts: Date.now(), data: { cpu: 20, net_in_speed: 0, net_out_speed: 0 } }]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(true);
    expect(store.getHomeNodeSummariesSnapshot().find(n => n.uuid === "node-a")?.bandwidthSampleAt).toBeGreaterThan(0);
    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("a brief socket drop that reconnects never flips nodes to unknown", async () => {
    mocks.getServersSnapshot.mockResolvedValue(snapshot(["node-a"]));
    const store = await loadStore(), release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    const conn = mocks.connections[0];
    conn.setAvailable(true);
    await vi.advanceTimersByTimeAsync(60_000);
    const seen: unknown[] = [];
    const stop = store.subscribeToNodeMetrics("node-a", () => seen.push(store.getNodeMetricsSnapshot("node-a")?.online));
    conn.setAvailable(false);
    await vi.advanceTimersByTimeAsync(3_000);
    conn.setAvailable(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(store.getNodeMetricsSnapshot("node-a")?.online).toBe(true);
    expect(seen).not.toContain(null);
    stop();
    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("backs off once per failed sync, even when a poll tick joined it", async () => {
    const startedAt = Date.now();
    const callTimes: number[] = [];
    mocks.getServersSnapshot.mockImplementation(() => {
      callTimes.push(Date.now() - startedAt);
      // 冷的 /api/servers 拖到 8 秒超时才失败：比 5 秒一拍的轮询长，途中那一拍会接上同一个请求。
      return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 8_000));
    });
    const store = await loadStore();
    const release = store.retainStore();

    await vi.advanceTimersByTimeAsync(19_000);
    // 第 8 秒失败 → 指数退避 2 秒（到第 10 秒）重试。
    expect(callTimes).toEqual([0, 10_000]);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("keeps a site's nodes, socket and ping buffer when only that site misses a sync", async () => {
    const siteA = "https://a.example";
    const siteB = "https://b.example";
    const bothSites = () => {
      const a = snapshot(["node-a"], siteA);
      const b = snapshot(["node-b"], siteB);
      return {
        ...a,
        servers: [...a.servers, ...b.servers],
        baseByServerId: new Map([...a.baseByServerId, ...b.baseByServerId]),
      };
    };
    mocks.getServersSnapshot.mockImplementation(async () => bothSites());
    const store = await loadStore();
    const pingLive = await import("@/services/pingLiveStore");
    const release = store.retainStore();
    await vi.advanceTimersByTimeAsync(0);
    expect(nodeIds(store)).toEqual(["node-a", "node-b"]);
    expect(mocks.connections).toHaveLength(2);
    pingLive.recordPingSample("node-b", Date.now(), { ...EMPTY_CARRIER_PING, ct: 42 });

    // B 站这一轮超时：快照里只剩 A 站的节点。通过 visibilitychange 恢复可见触发快照同步
    mocks.getServersSnapshot.mockImplementation(async () => ({
      ...snapshot(["node-a"], siteA),
      partial: true,
      failedBases: [siteB],
    }));
    const syncs = syncCount();
    setHidden(true);
    await vi.advanceTimersByTimeAsync(store.HIDDEN_REALTIME_PAUSE_DELAY_MS + 100);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(syncCount()).toBe(syncs + 1);
    expect(nodeIds(store)).toEqual(["node-a", "node-b"]);
    expect(mocks.connections.slice(-2).map((connection) => connection.closed)).toEqual([false, false]);
    expect(pingLive.getPingHistorySnapshot("node-b")).toHaveLength(1);
    expect(store.getStoreStatusSnapshot().partial).toBe(true);

    // B 站恢复响应、节点确实删了：这一次才去掉。
    mocks.getServersSnapshot.mockImplementation(async () => snapshot(["node-a"], siteA));
    setHidden(true);
    await vi.advanceTimersByTimeAsync(store.HIDDEN_REALTIME_PAUSE_DELAY_MS + 100);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(nodeIds(store)).toEqual(["node-a"]);
    expect(mocks.connections.slice(-2).map((connection) => connection.closed)).toEqual([false, true]);

    release();
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe("resolveRealtimeSessionLimitMs", () => {
  it("treats 0, negatives, fractions and junk as no limit", async () => {
    const { resolveRealtimeSessionLimitMs } = await loadStore();
    for (const value of [0, -5, 1.5, "abc", null, undefined]) {
      expect(resolveRealtimeSessionLimitMs(value)).toBe(0);
    }
  });

  it("converts minutes and caps at the backend's 1440", async () => {
    const { resolveRealtimeSessionLimitMs } = await loadStore();
    expect(resolveRealtimeSessionLimitMs(20)).toBe(20 * 60_000);
    expect(resolveRealtimeSessionLimitMs("30")).toBe(30 * 60_000);
    expect(resolveRealtimeSessionLimitMs(5000)).toBe(1440 * 60_000);
  });
});
