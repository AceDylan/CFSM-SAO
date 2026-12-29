import { useSyncExternalStore } from "react";
import { getPageUpdateNotice, subscribePageUpdate } from "@/services/pageUpdate";

/** 有新版、但一直等不到空闲（或自动刷新过一次还是旧的）时的小条。其他提示在时让开，它们更要紧。 */
export function PageUpdatePrompt() {
  const notice = useSyncExternalStore(subscribePageUpdate, getPageUpdateNotice, getPageUpdateNotice);
  if (!notice) return null;
  return (
    <section className="realtime-session-prompt is-compact is-update" role="status">
      <small>{notice === "spent" ? "监控页面有新版本" : "监控页面有新版本，空闲时会自动刷新"}</small>
      <button type="button" className="control-button realtime-session-prompt-button is-primary" onClick={() => window.location.reload()}>
        刷新
      </button>
    </section>
  );
}
