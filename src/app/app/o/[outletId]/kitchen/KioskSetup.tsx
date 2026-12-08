"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addKiosk, removeKiosk, type ScreenResult } from "./actions";

export type KioskCard = { id: string; name: string; link: string; svg: string; lastSeenAt: string | null };

/** Kitchen tab → Self-order kiosks: a counter tablet where customers order themselves and pay at the counter. */
export function KioskSetup({ outletId, kiosks, canEdit, now }: { outletId: string; kiosks: KioskCard[]; canEdit: boolean; now: string }) {
  const t = useTranslations("kitchen.kiosk");
  const f = useFormatter();
  const router = useRouter();
  const [name, setName] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const run = (p: () => Promise<ScreenResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await p();
      setMsg(r.ok ? { text: ok } : { text: t("failed"), bad: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return (
    <section className="card flex flex-col gap-3" data-testid="kiosk-setup">
      <h2 className="text-lg font-bold">🖥 {t("title")}</h2>
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-sm">
        <li>{t("how1")}</li>
        <li>{t("how2")}</li>
        <li>{t("how3")}</li>
      </ol>
      {kiosks.map((k) => (
        <div key={k.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-3" data-testid="kiosk-row">
          <div className="w-[120px] rounded-xl bg-white p-1.5 leading-none [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={t("qr", { name: k.name })} dangerouslySetInnerHTML={{ __html: k.svg }} />
          <div className="flex min-w-0 grow flex-col gap-2">
            <b>🖥 {k.name}</b>
            <span className="text-[13px] text-muted">{k.lastSeenAt ? t("lastSeen", { when: f.relativeTime(new Date(k.lastSeenAt), new Date(now)) }) : t("notSeen")}</span>
            <div className="flex flex-wrap gap-2">
              <a className="btn btn-sec min-h-9 px-3 py-1 text-sm" href={k.link} target="_blank" rel="noreferrer" data-testid="kiosk-open">
                {t("open")}
              </a>
              <button
                className="btn btn-sec min-h-9 px-3 py-1 text-sm"
                onClick={async () => {
                  await navigator.clipboard?.writeText(k.link).catch(() => {});
                  setCopied(k.id);
                }}
              >
                {copied === k.id ? t("copied") : t("copy")}
              </button>
              {canEdit ? (
                confirm === k.id ? (
                  <button className="btn min-h-9 bg-bad px-3 py-1 text-sm text-white" disabled={pending} onClick={() => run(() => removeKiosk(outletId, k.id), t("removed"), () => setConfirm(null))}>
                    {t("removeConfirm")}
                  </button>
                ) : (
                  <button className="px-2 text-sm font-bold text-bad" onClick={() => setConfirm(k.id)}>
                    {t("remove")}
                  </button>
                )
              ) : null}
            </div>
          </div>
        </div>
      ))}
      {canEdit ? (
        <form
          className="flex flex-wrap gap-2 rounded-xl bg-soft p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) run(() => addKiosk(outletId, name), t("added"), () => setName(""));
          }}
        >
          <input className="inp min-w-0 grow" maxLength={40} value={name} placeholder={t("namePh")} aria-label={t("name")} onChange={(e) => setName(e.target.value)} data-testid="kiosk-name-input" />
          <button className="btn" disabled={pending || !name.trim()}>
            + {t("add")}
          </button>
        </form>
      ) : null}
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
    </section>
  );
}
