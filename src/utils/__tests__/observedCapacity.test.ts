import { it, expect } from "vitest";
import { observedCapacity } from "../observedCapacity";
it("does not dilute an active server with an offline or unknown server's capacity", () => {
  const active = { online: true, ramUsed: 75, ramTotal: 100, diskUsed: 0, diskTotal: 200 };
  const unknown = { ...active, online: null, ramTotal: 900 };
  expect(observedCapacity([unknown, active, { ...unknown, online: false }]))
    .toEqual({ totalRamUsed: 75, totalRamTotal: 100, totalDiskUsed: 0, totalDiskTotal: 200 });
  expect(observedCapacity([unknown])).toEqual({ totalRamUsed: 0, totalRamTotal: 0, totalDiskUsed: 0, totalDiskTotal: 0 });
});
