interface Sample { online: boolean | null; ramUsed: number; ramTotal: number; diskUsed: number; diskTotal: number }

/** Use matching numerator/denominator populations: an unobserved disk is not an empty disk. */
export function observedCapacity(nodes: Sample[]) {
  let totalRamUsed = 0, totalRamTotal = 0, totalDiskUsed = 0, totalDiskTotal = 0;
  for (const node of nodes) {
    if (node.online !== true) continue;
    if (node.ramTotal > 0 && Number.isFinite(node.ramUsed)) {
      totalRamTotal += node.ramTotal;
      totalRamUsed += node.ramUsed;
    }
    if (node.diskTotal > 0 && Number.isFinite(node.diskUsed)) {
      totalDiskTotal += node.diskTotal;
      totalDiskUsed += node.diskUsed;
    }
  }
  return { totalRamUsed, totalRamTotal, totalDiskUsed, totalDiskTotal };
}
