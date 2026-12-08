import { describe, expect, it } from "vitest";
import { newlyReady, queueBoard, type QueueOrder } from "./queue";

const now = Date.parse("2026-12-01T10:00:00Z");
const o = (orderNo: string, status: QueueOrder["status"], minsAgo: number, tableId: string | null = null): QueueOrder => ({
  orderNo,
  status,
  tableId,
  statusChangedAt: new Date(now - minsAgo * 60_000).toISOString(),
});

describe("queue board", () => {
  const orders = [o("C003", "new", 1), o("C001", "preparing", 9), o("Q002", "preparing", 5, "t1"), o("C002", "ready", 2), o("C000", "ready", 45), o("Q001", "ready", 1, "t1"), o("C004", "served", 1)];
  it("preparing oldest first, ready newest first, old ready and served left out", () => {
    expect(queueBoard(orders, "all", now)).toEqual({ preparing: ["C001", "Q002", "C003"], ready: ["Q001", "C002"] });
  });
  it("counter mode leaves out table orders", () => {
    expect(queueBoard(orders, "counter", now)).toEqual({ preparing: ["C001", "C003"], ready: ["C002"] });
  });
  it("finds numbers that just became ready", () => {
    expect(newlyReady(["C001"], ["C002", "C001"])).toEqual(["C002"]);
  });
});
