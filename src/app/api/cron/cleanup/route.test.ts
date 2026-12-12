import { afterEach, describe, expect, it, vi } from "vitest";

const deleteOld = vi.fn(async () => 3);
vi.mock("@/modules/pickup/cleanup", () => ({ deleteOldPickupReceipts: deleteOld }));
const { GET } = await import("./route");

const call = (auth?: string) => GET(new Request("https://x/api/cron/cleanup", { headers: auth ? { authorization: auth } : {} }));

describe("daily cleanup endpoint", () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
    deleteOld.mockClear();
  });

  it("refuses everyone when no secret is set", async () => {
    expect((await call("Bearer undefined")).status).toBe(401);
    expect(deleteOld).not.toHaveBeenCalled();
  });

  it("refuses a missing or wrong secret", async () => {
    process.env.CRON_SECRET = "s".repeat(40);
    expect((await call()).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    expect(deleteOld).not.toHaveBeenCalled();
  });

  it("runs with Vercel's secret", async () => {
    process.env.CRON_SECRET = "s".repeat(40);
    const r = await call(`Bearer ${"s".repeat(40)}`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ receiptsDeleted: 3 });
  });
});
