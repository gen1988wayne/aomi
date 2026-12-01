"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { QueueShow } from "@/modules/queue/queue";
import { addQueueDisplay, removeQueueDisplay, setQueueShow, type ScreenResult } from "./actions";

export type QueueCard = { id: string; name: string; show: QueueShow; link: string; svg: string; lastSeenAt: string | null };

/** Kitchen tab → Queue display: pair a TV/tablet that shows numbers preparing and ready. */
export function QueueSetup({ outletId, displays, canEdit, now }: { outletId: string; displays: QueueCard[]; canEdit: boolean; now: string }) {
  const t = useTranslations("kitchen.queue");
  const f = useFormatter();
  const router = useRouter();
  const [name, setName] = useState("");
  const [show, setShow] = useState<QueueShow>("counter");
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
  const modeButtons = (value: QueueShow, onPick: (v: QueueShow) => void) => (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("showLabel")}>
      {(["counter", "all"] as const).map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={!canEdit || pending}
          onClick={() => onPick(v)}
          className={`min-h-9 rounded-full border px-3 text-sm font-bold ${value === v ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
        >
          {t(`show.${v}`)}
        </button>
      ))}
    </div>
  );

  return (
    <section className="card flex flex-col gap-3" data-testid="queue-setup">
      <h2 className="text-lg font-bold">📺 {t("title")}</h2>
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      {displays.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-3" data-testid="queue-display">
          <div className="w-[120px] rounded-xl bg-white p-1.5 leading-none [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={t("qr", { name: d.name })} dangerouslySetInnerHTML={{ __html: d.svg }} />
          <div className="flex min-w-0 grow flex-col gap-2">
            <b>📺 {d.name}</b>
            <span className="text-[13px] text-muted">{d.lastSeenAt ? t("lastSeen", { when: f.relativeTime(new Date(d.lastSeenAt), new Date(now)) }) : t("notSeen")}</span>
            {modeButtons(d.show, (v) => run(() => setQueueShow(outletId, d.id, v), t("saved")))}
            <div className="flex flex-wrap gap-2">
              <a className="btn btn-sec min-h-9 px-3 py-1 text-sm" href={d.link} target="_blank" rel="noreferrer" data-testid="queue-open">
                {t("open")}
              </a>
              <button
                className="btn btn-sec min-h-9 px-3 py-1 text-sm"
                onClick={async () => {
                  await navigator.clipboard?.writeText(d.link).catch(() => {});
                  setCopied(d.id);
                }}
              >
                {copied === d.id ? t("copied") : t("copy")}
              </button>
              {canEdit ? (
                confirm === d.id ? (
                  <button className="btn min-h-9 bg-bad px-3 py-1 text-sm text-white" disabled={pending} onClick={() => run(() => removeQueueDisplay(outletId, d.id), t("removed"), () => setConfirm(null))}>
                    {t("removeConfirm")}
                  </button>
                ) : (
                  <button className="px-2 text-sm font-bold text-bad" onClick={() => setConfirm(d.id)}>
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
          className="flex flex-col gap-2 rounded-xl bg-soft p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) run(() => addQueueDisplay(outletId, { name, show }), t("added"), () => setName(""));
          }}
        >
          <div className="flex flex-wrap gap-2">
            <input className="inp min-w-0 grow" maxLength={40} value={name} placeholder={t("namePh")} aria-label={t("name")} onChange={(e) => setName(e.target.value)} />
            <button className="btn" disabled={pending || !name.trim()}>
              + {t("add")}
            </button>
          </div>
          {modeButtons(show, setShow)}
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
