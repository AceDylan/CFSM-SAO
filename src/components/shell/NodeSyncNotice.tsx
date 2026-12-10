import { retryNodeSync, type StoreStatusSnapshot } from "@/services/wsStore";

export function NodeSyncNotice({ status, missing = false, unknown = 0 }: {
  status: StoreStatusSnapshot;
  missing?: boolean;
  unknown?: number;
}) {
  const { partial, nodeInfoError, hydrated, retryState, realtimeSessionExpired } = status;
  const busy = retryState === "loading";
  if (!partial && !nodeInfoError && !unknown) return null;
  const title = partial ? "仅部分站点已同步"
    : nodeInfoError ? "节点列表暂时无法同步" : "部分节点状态待确认";
  const detail = realtimeSessionExpired ? "实时连接已暂停，可通过页面上的「继续接收」恢复。"
    : busy ? "正在重新同步节点列表。"
    : retryState === "waiting" ? "稍后会自动重试，也可以立即重试。"
    : retryState === "exhausted" ? "自动重试已停止。网络恢复后可手动重试。"
    : partial ? missing ? "目标实例可能在未响应的站点，暂时无法判断它是否存在。" : "当前总数仅覆盖已知节点；未响应站点的数据可能缺失或过期。"
    : unknown ? `有 ${unknown} 台尚无可确认的最新状态；未上报或观测连接中断，不等同于节点故障。`
    : hydrated ? "正在显示上次同步的节点列表。" : "暂时没有可确认的节点数据。";
  return (
    <div className="node-sync-notice">
      <div role="status"><strong>{title}</strong><p>{detail}</p></div>
      {!realtimeSessionExpired && <button type="button" className="instance-toggle-button" disabled={busy}
        onClick={() => void retryNodeSync()}>{busy ? "同步中" : "立即重试"}</button>}
    </div>
  );
}
