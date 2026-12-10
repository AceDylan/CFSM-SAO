import { nodeStatusOf, type NodeStatusSource } from "./nodeStatus";

/** A fleet-wide alert should not silently inherit the group/region filter underneath. */
export const faultNodes = <T extends NodeStatusSource>(visible: T[]) =>
  visible.filter((node) => nodeStatusOf(node) === "offline");

export function hasInlineAssetEntry(deck: boolean, slots: readonly string[]) {
  return deck || slots.includes("asset");
}

/** Keep the current filters. If that card isn't in this render, open the exact detail instead. */
export function focusFleetNode(uuid: string, openDetail: (uuid: string) => void) {
  const card = document.getElementById(`node-card-${uuid}`);
  const link = card?.matches("a[href]") ? card : card?.querySelector<HTMLElement>("a[href]");
  if (!card || !link) { openDetail(uuid); return; }
  link.focus({ preventScroll: true });
  card.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
  card.classList.add("is-highlight-target");
  window.setTimeout(() => card.classList.remove("is-highlight-target"), 2000);
}
