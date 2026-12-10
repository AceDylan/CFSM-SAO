import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { NodeGrid } from "@/components/node/NodeGrid";
import { FloatingControls } from "@/components/shell/FloatingControls";
import { Spinner } from "@/components/ui/Spinner";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { safeLazy } from "@/utils/safeLazy";

const ThemeManage = safeLazy(() =>
  import("@/pages/ThemeManage").then((module) => ({ default: module.ThemeManage })),
);

function HomeDashboard() {
  const [controlsExpanded, setControlsExpanded] = useState(false);
  const themeSettings = useThemeSettings();
  const { hydrated: storeHydrated } = useNodeStoreStatus();
  const homeReady = themeSettings.isReady && storeHydrated;

  useEffect(() => {
    document.body.classList.toggle("is-nav-controls-expanded", controlsExpanded);
    return () => {
      document.body.classList.remove("is-nav-controls-expanded");
    };
  }, [controlsExpanded]);

  return (
    <div
      className={`home-dashboard relative${controlsExpanded ? " is-controls-expanded" : ""}`}
    >
      {homeReady && <FloatingControls onExpandedChange={setControlsExpanded} />}
      <NodeGrid />
      <SiteFooter />
    </div>
  );
}

export function Home() {
  const [searchParams, setSearchParams] = useSearchParams();
  const windowView = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("view") : null;
  const isThemeManageView = searchParams.get("view") === "theme-manage" || windowView === "theme-manage";

  // Migrate the two legacy outer routing keys once. Leave embed/mock and other
  // outer query parameters in place, and don't copy those into the hash.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") !== "theme-manage") return;
    const next = new URLSearchParams(searchParams);
    next.set("view", "theme-manage");
    const tab = url.searchParams.get("tab");
    if (tab && !next.has("tab")) next.set("tab", tab);
    url.searchParams.delete("view");
    url.searchParams.delete("tab");
    window.history.replaceState(window.history.state, "", url);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // The management backend is a separate route; this is the theme editor.
  if (isThemeManageView) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-[60vh] items-center justify-center">
            <Spinner size={24} />
          </div>
        }
      >
        <ThemeManage />
      </Suspense>
    );
  }

  return <HomeDashboard />;
}
