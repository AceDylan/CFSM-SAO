// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { faultNodes, focusFleetNode, hasInlineAssetEntry } from "../fleetDrilldown";

describe("fleet actions", () => {
  it("counts only actual outages, never standby, healthy or unreported nodes", () => {
    const fleet = [{ online: true }, { online: false }, { online: false, standby: true }, { online: null }];
    expect(faultNodes(fleet)).toEqual([fleet[1]]);
  });
  it.each([["large","article"], ["compact","article"], ["mini","article"], ["list","a"]])("focuses the real %s link when shown", (_, tag) => {
    const open = vi.fn();
    const card = document.createElement(tag);
    card.id = "node-card-a";
    const link = tag === "a" ? card : card.appendChild(document.createElement("a"));
    link.setAttribute("href","#/server/a");
    card.scrollIntoView = vi.fn();
    document.body.appendChild(card);
    focusFleetNode("a", open);
    expect(document.activeElement).toBe(link); expect(card.scrollIntoView).toHaveBeenCalled(); expect(open).not.toHaveBeenCalled();
    card.remove();
  });
  it("missing, filtered or unmounted cards open exactly the selected detail", () => {
    const open = vi.fn(); focusFleetNode("node:x", open);
    expect(open).toHaveBeenCalledWith("node:x");
  });
  it("treats a replaced asset slot as absent, but not the Hub's separate inline entry", () => {
    expect(hasInlineAssetEntry(false, ["nodes", "cpu"])).toBe(false);
    expect(hasInlineAssetEntry(false, ["nodes", "asset"])).toBe(true);
    expect(hasInlineAssetEntry(true, ["nodes"])).toBe(true);
  });
});
