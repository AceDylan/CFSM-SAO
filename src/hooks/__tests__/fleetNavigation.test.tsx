// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useLocation, useParams } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FleetBackLink, FleetNodeLink, useFleetListControl, useOpenFleetNode, useRestoreFleetPosition, useSwitchFleetNode } from "../useFleetNavigation";

function List() {
  const { pathname } = useLocation();
  const [filter, setFilter] = useFleetListControl("example", "all");
  const open = useOpenFleetNode();
  useRestoreFleetPosition(true);
  return <div>
    <b>{pathname}:{filter}</b>
    <button id="filter" onClick={() => setFilter("sorted")}>change</button>
    <FleetNodeLink id="node" to="/server/A">go</FleetNodeLink>
    <button id="matrix" onClick={() => open("node:x")}>matrix fallback</button>
  </div>;
}
function Detail() {
  const next = useSwitchFleetNode();
  const { uuid } = useParams();
  return <div>{uuid}
    <button id="next" onClick={() => next("B")}>switch</button>
    <FleetBackLink id="back">back</FleetBackLink>
  </div>;
}
async function app(path: string, key: string) {
  const router = createMemoryRouter([
    { path: "/", element: <List /> },
    { path: "/assets", element: <List /> },
    { path: "/server/:uuid", element: <Detail /> },
  ], { initialEntries: [{ pathname: path, key }] });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(<RouterProvider router={router} />); });
  const click = (id: string) => act(async () => { el.querySelector<HTMLElement>(id)!.click(); });
  const dispose = async () => { await act(async () => { root.unmount(); }); router.dispose(); el.remove(); };
  return { router, click, el, dispose };
}

const hub = vi.hoisted(() => ({ embed: false }));
vi.mock("@/services/hubEmbed", () => ({ isHubEmbed: () => hub.embed }));
afterEach(() => { hub.embed = false; vi.restoreAllMocks(); });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
describe("fleet drill-down history", () => {
  it.each([["/", "#matrix"], ["/assets", "#node"]])("retains source %s, filter and scroll after switching detail", async (path, action) => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(438);
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { router, click, el, dispose } = await app(path, "start-" + path);
    await click("#filter"); await click(action);
    expect(router.state.location.pathname).toBe(action === "#matrix" ? "/server/node%3Ax" : "/server/A");
    await click("#next"); await click("#back");
    expect(router.state.location.pathname).toBe(path);
    expect(el.querySelector("b")?.textContent).toBe(path + ":sorted");
    expect(scroll).toHaveBeenCalledWith({ top: 438, behavior: "instant" });
    await dispose();
  });
  it("inside the Hub frame, back replaces the detail instead of popping the shared history", async () => {
    hub.embed = true;
    vi.spyOn(window, "scrollY", "get").mockReturnValue(512);
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { router, click, el, dispose } = await app("/assets", "hub-list");
    const go = vi.spyOn(router, "navigate");
    for (let round = 0; round < 2; round++) {
      await click(round ? "#node" : "#filter");
      if (!round) await click("#node");
      await click("#next"); await click("#back");
      expect(router.state.historyAction).toBe("REPLACE");
      expect(el.querySelector("b")?.textContent).toBe("/assets:sorted");
      expect(scroll).toHaveBeenLastCalledWith({ top: 512, behavior: "instant" });
    }
    expect(go.mock.calls.some(([to]) => typeof to === "number")).toBe(false);
    await dispose();
  });
  it("also restores when using the browser Back action", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { router, click, el, dispose } = await app("/", "browser-back");
    await click("#filter"); await click("#node");
    await act(async () => { await router.navigate(-1); });
    expect(el.querySelector("b")?.textContent).toBe("/:sorted");
    await dispose();
  });
  it("direct links have a real link to Home rather than popping unknown history", async () => {
    const { router, click, el, dispose } = await app("/server/A", "external");
    expect(el.querySelector("#back")?.getAttribute("href")).toBe("/");
    await click("#next"); await click("#back");
    expect(router.state.location.pathname).toBe("/");
    expect(el.querySelector("b")?.textContent).toBe("/:all");
    await dispose();
  });
});
