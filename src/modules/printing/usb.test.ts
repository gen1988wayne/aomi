import { describe, expect, it } from "vitest";
import { classifyUsbError, sendToPrinter, usbProblem } from "./usb";

/** A pretend USB printer that records what happens and can fail on purpose. */
function fakePrinter(opts: { failTimes?: number; error?: Error } = {}) {
  const log: string[] = [];
  let busy = false;
  let fails = opts.failTimes ?? 0;
  const iface = { interfaceNumber: 0, claimed: false, alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: [{ direction: "out", type: "bulk", endpointNumber: 1 }] }] };
  const config = { configurationValue: 1, interfaces: [iface] };
  const d = {
    opened: false,
    configurations: [config],
    configuration: config as typeof config | null,
    async open() { d.opened = true; log.push("open"); },
    async close() { d.opened = false; log.push("close"); },
    async selectConfiguration() {},
    async claimInterface() {
      if (fails > 0) { fails--; throw opts.error ?? new Error("Unable to claim interface."); }
      iface.claimed = true; log.push("claim");
    },
    async releaseInterface() { iface.claimed = false; log.push("release"); },
    async selectAlternateInterface() {},
    async transferOut(_ep: number, data: Uint8Array) {
      if (busy) throw new Error("overlap");
      busy = true;
      await new Promise((r) => setTimeout(r, 5));
      busy = false;
      log.push(`send:${data[0]}`);
      return { status: "ok" };
    },
  };
  return { device: d as unknown as USBDevice, log };
}

describe("USB printing", () => {
  it("runs jobs one after another, letting go of the printer after each", async () => {
    const { device, log } = fakePrinter();
    await Promise.all([sendToPrinter(device, new Uint8Array([1])), sendToPrinter(device, new Uint8Array([2]))]);
    expect(log).toEqual(["open", "claim", "send:1", "release", "close", "open", "claim", "send:2", "release", "close"]);
  });

  it("retries once with a fresh connection", async () => {
    const { device, log } = fakePrinter({ failTimes: 1, error: new Error("The device was disconnected.") });
    await sendToPrinter(device, new Uint8Array([7]));
    expect(log.filter((x) => x === "send:7")).toHaveLength(1);
  });

  it("reports a printer held by another tab as busy", async () => {
    const { device } = fakePrinter({ failTimes: 2 });
    await expect(sendToPrinter(device, new Uint8Array([1]))).rejects.toThrow();
    expect(usbProblem()).toBe("busy");
    // and the queue keeps working afterwards
    const ok = fakePrinter();
    await sendToPrinter(ok.device, new Uint8Array([3]));
    expect(ok.log).toContain("send:3");
  });

  it("classifies errors", () => {
    expect(classifyUsbError(new Error("noPrinter"))).toBe("noPrinter");
    expect(classifyUsbError(Object.assign(new Error("x"), { name: "SecurityError" }))).toBe("busy");
    expect(classifyUsbError(new Error("transfer"))).toBe("noAnswer");
  });
});
