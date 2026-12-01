"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Switch } from "@/components/Sheet";
import { addScannerPhone, removeScannerPhone, setPhoneScanner } from "./actions";

export type ScannerRow = { id: string; name: string; link: string; svg: string; lastSeenAt: string | null };

/** Settings → Phone scanner: switch it on/off, pair cafe phones with a QR, remove them. */
export function ScannerSection({ outletId, on, phones, now }: { outletId: string; on: boolean; phones: ScannerRow[]; now: string }) {
  const t = useTranslations("settings.scanner");
  const ts = useTranslations("settings");
  const f = useFormatter();
  const router = useRouter();
  const [enabled, setEnabled] = useState(on);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (p: () => Promise<{ ok: boolean; error?: string }>, okText: string, after?: () => void) =>
    start(async () => {
      const r = await p();
      if (r.ok) {
        setMsg({ text: okText });
        after?.();
        router.refresh();
      } else setMsg({ text: ts(`errors.${r.error ?? "failed"}` as "errors.failed"), bad: true });
    });

  return (
    <div className="flex flex-col gap-3.5">
      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("title")}</h2>
        <p className="m-0 text-sm text-muted">{t("hint")}</p>
        <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-sm">
          <li>{t("how1")}</li>
          <li>{t("how2")}</li>
          <li>{t("how3")}</li>
        </ol>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
          <span className="font-semibold">{t("enabled")}</span>
          <Switch
            on={enabled}
            label={t("enabled")}
            disabled={pending}
            onChange={(v) => {
              setEnabled(v);
              run(() => setPhoneScanner(outletId, v), ts("saved"));
            }}
          />
        </div>
      </section>

      {enabled ? (
        <section className="card flex flex-col gap-3">
          <h2 className="text-lg font-bold">{t("phones")}</h2>
          {phones.length === 0 ? <p className="m-0 text-sm text-muted">{t("none")}</p> : null}
          {phones.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-3" data-testid="scanner-phone">
              <div className="w-[130px] rounded-xl bg-white p-1.5 leading-none [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={t("pairQr", { name: p.name })} dangerouslySetInnerHTML={{ __html: p.svg }} />
              <div className="flex min-w-0 grow flex-col gap-1.5">
                <b>📱 {p.name}</b>
                <span className="text-[13px] text-muted">
                  {p.lastSeenAt ? t("lastUsed", { when: f.relativeTime(new Date(p.lastSeenAt), new Date(now)) }) : t("notUsed")}
                </span>
                <span className="text-[13px] text-muted">{t("pairHint")}</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    className="btn btn-sec min-h-9 px-3 py-1 text-sm"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(p.link).catch(() => {});
                      setCopied(p.id);
                    }}
                  >
                    {copied === p.id ? t("copied") : t("copy")}
                  </button>
                  <a className="btn btn-sec min-h-9 px-3 py-1 text-sm" href={p.link} target="_blank" rel="noreferrer" data-testid="scanner-open">
                    {t("open")}
                  </a>
                  {confirm === p.id ? (
                    <button className="btn min-h-9 bg-bad px-3 py-1 text-sm text-white" disabled={pending} onClick={() => run(() => removeScannerPhone(outletId, p.id), t("removed"), () => setConfirm(null))}>
                      {t("removeConfirm")}
                    </button>
                  ) : (
                    <button className="px-2 text-sm font-bold text-bad" onClick={() => setConfirm(p.id)}>
                      {t("remove")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) run(() => addScannerPhone(outletId, name), t("added"), () => setName(""));
            }}
          >
            <input className="inp min-w-0 grow" maxLength={40} value={name} placeholder={t("namePh")} aria-label={t("name")} onChange={(e) => setName(e.target.value)} />
            <button className="btn" disabled={pending || !name.trim()}>
              + {t("add")}
            </button>
          </form>
        </section>
      ) : null}
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
