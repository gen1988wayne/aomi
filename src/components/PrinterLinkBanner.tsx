"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

/**
 * Shown on the cashier and kitchen screens when the USB printer is set up but
 * Chrome lost it (unplugged, tablet slept, Chrome restarted). One tap opens
 * Chrome's list with only this printer in it.
 */
export function PrinterLinkBanner({ link, name, dark = false }: { link: { linked: boolean | null; reconnect: () => Promise<void> }; name: string; dark?: boolean }) {
  const t = useTranslations("printerLink");
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">("idle");
  if (link.linked !== false && state !== "done") return null;
  if (state === "done" && link.linked) {
    return (
      <p role="status" className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] px-3 py-2 text-sm font-bold text-ok" data-testid="printer-ready">
        ✓ {t("ready", { name })}
      </p>
    );
  }
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl p-3 ${dark ? "bg-[#3a2a1f] text-[#f3eee9]" : "bg-[color-mix(in_srgb,var(--warn)_18%,transparent)]"}`}
      data-testid="printer-banner"
    >
      <span className="text-2xl" aria-hidden>
        🖨
      </span>
      <div className="min-w-0 grow basis-56">
        <b className="block">{t("title")}</b>
        <span className={`text-[13px] ${dark ? "text-[#cfc6bd]" : "text-muted"}`}>{state === "failed" ? t("failed") : t("hint", { name })}</span>
      </div>
      <button
        className="btn min-h-11 px-4"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          try {
            await link.reconnect();
            setState("done");
            setTimeout(() => setState("idle"), 4000);
          } catch {
            // Closed the list without choosing, or the printer isn't plugged in.
            setState("failed");
          }
        }}
        data-testid="printer-connect"
      >
        {t("connect")}
      </button>
    </div>
  );
}
