"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addTablet, pairThisBrowser, removeTablet, type TabletResult } from "./tablet-actions";

const NEWEST = "newest";

export type TabletRow = { id: string; name: string; link: string; svg: string; lastSeenAt: string | null };

/** Portal → Café tablets: pair each counter/kitchen tablet once; staff then sign in on it with their PIN. */
export function TabletsSection({ outletId, tablets, now, staffWithPin }: { outletId: string; tablets: TabletRow[]; now: string; staffWithPin: number }) {
  const t = useTranslations("settings.tablets");
  const f = useFormatter();
  const router = useRouter();
  const [name, setName] = useState("");
  const [show, setShow] = useState<string | null>(tablets.length === 1 && !tablets[0].lastSeenAt ? tablets[0].id : null);
  // Right after adding, show the new tablet's link and QR.
  const shown = show === NEWEST ? tablets[tablets.length - 1]?.id : show;
  const [confirm, setConfirm] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const run = (p: () => Promise<TabletResult>, okText: string, after?: () => void) =>
    start(async () => {
      const r = await p();
      if (r.ok) {
        setMsg({ text: okText });
        after?.();
        router.refresh();
      } else setMsg({ text: t(`errors.${r.error}`), bad: true });
    });

  return (
    <div className="flex flex-col gap-3.5">
      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">📲 {t("title")}</h2>
        <p className="m-0 text-sm text-muted">{t("hint")}</p>
        <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-sm">
          <li>{t("how1")}</li>
          <li>{t("how2")}</li>
          <li>{t("how3")}</li>
        </ol>
        {staffWithPin === 0 ? <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--warn)_15%,transparent)] p-3 text-sm font-semibold">{t("noPins")}</p> : null}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => addTablet(outletId, name), t("added"), () => {
              setName("");
              setShow(NEWEST);
            });
          }}
        >
          <input className="inp max-w-xs grow" value={name} maxLength={40} placeholder={t("namePh")} onChange={(e) => setName(e.target.value)} aria-label={t("name")} data-testid="tablet-name" />
          <button className="btn" disabled={pending || !name.trim()}>
            + {t("add")}
          </button>
        </form>
        {msg ? (
          <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
            {msg.text}
          </p>
        ) : null}
      </section>

      {tablets.map((d) => (
        <section key={d.id} className="card flex flex-col gap-3" data-testid="tablet-row">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <b className="text-lg">📲 {d.name}</b>
              <span className="block text-[13px] text-muted">{d.lastSeenAt ? t("lastUsed", { when: f.relativeTime(new Date(d.lastSeenAt), new Date(now)) }) : t("notUsed")}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={() => setShow(shown === d.id ? null : d.id)}>
                {shown === d.id ? t("hideLink") : t("showLink")}
              </button>
              <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" disabled={pending} onClick={() => run(() => pairThisBrowser(outletId, d.id), t("paired"), () => router.push("/cafe"))} data-testid="use-this-device">
                {t("useHere")}
              </button>
              {confirm === d.id ? (
                <button className="btn min-h-9 bg-bad px-3 py-1 text-sm text-white" disabled={pending} onClick={() => run(() => removeTablet(outletId, d.id), t("removed"))}>
                  {t("removeConfirm")}
                </button>
              ) : (
                <button className="min-h-9 px-2 text-sm font-bold text-bad" onClick={() => setConfirm(d.id)}>
                  {t("remove")}
                </button>
              )}
            </div>
          </div>
          {shown === d.id ? (
            <div className="flex flex-wrap items-center gap-4 rounded-xl bg-soft p-3">
              <div className="w-[150px] rounded-xl bg-white p-1.5 leading-none [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={t("qr", { name: d.name })} dangerouslySetInnerHTML={{ __html: d.svg }} />
              <div className="flex min-w-0 grow flex-col gap-2 text-sm">
                <span>{t("pairHint")}</span>
                <code className="truncate rounded-lg bg-card px-2 py-1 text-xs" data-testid="tablet-link">
                  {d.link}
                </code>
                <button
                  className="btn btn-sec min-h-9 self-start px-3 py-1 text-sm"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(d.link).catch(() => {});
                    setCopied(d.id);
                  }}
                >
                  {copied === d.id ? t("copied") : t("copy")}
                </button>
                <span className="text-xs text-muted">{t("keepPrivate")}</span>
              </div>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
