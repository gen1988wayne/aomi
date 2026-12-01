"use client";
import Link from "next/link";
import { screenHref } from "@/modules/portal/links";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useLocalStore } from "@/lib/local-store";
import { SETUP_STEPS, setupDone, setupProgress, type SetupFacts, type SetupStepId } from "@/modules/setup/checklist";
import { usePrinter } from "@/modules/printing/usePrinter";

type Local = { ticked: SetupStepId[]; hidden: boolean };
const START: Local = { ticked: [], hidden: false };

/** "Go live in 10 minutes": shown until everything is done (or hidden). */
export function SetupChecklist({ outletId, facts, alwaysShow = false, narrow = false }: { outletId: string; facts: SetupFacts; alwaysShow?: boolean; narrow?: boolean }) {
  const t = useTranslations("setup");
  const printer = usePrinter();
  const [local, setLocal] = useLocalStore<Local>(`aomi:setup:${outletId}`, START);
  // On busy screens only the next step shows until the owner asks for all of them.
  const [expanded, setExpanded] = useState(alwaysShow);
  // Finished: fold the list away (it stays one tap away).
  const [showDone, setShowDone] = useState(false);
  const done = setupDone(facts, printer.settings.mode !== "dialog", local.ticked);
  const p = setupProgress(done);
  if (!alwaysShow && (p.complete || local.hidden)) return null;
  const next = SETUP_STEPS.find((s) => !done[s.id]);
  const folded = alwaysShow && p.complete && !showDone;

  return (
    <section className="card flex flex-col gap-3" aria-label={t("title")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{p.complete ? t("doneTitle") : t("title")}</h2>
          <p className="m-0 text-sm text-muted">{p.complete ? t("doneHint") : t("progress", { done: p.done, total: p.total })}</p>
        </div>
        {!alwaysShow ? (
          <button className="text-sm font-bold text-muted underline" onClick={() => setLocal((l) => ({ ...l, hidden: true }))}>
            {t("hide")}
          </button>
        ) : null}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-soft" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.done}>
        <div className="h-full rounded-full bg-ok transition-all" style={{ width: `${(p.done / p.total) * 100}%` }} />
      </div>
      {alwaysShow && p.complete ? (
        <button className="self-start text-sm font-bold text-brand" aria-expanded={!folded} onClick={() => setShowDone((v) => !v)}>
          {folded ? t("showAll", { total: p.total }) : t("showLess")}
        </button>
      ) : null}
      {folded ? null : (
      <ol className={`m-0 grid list-none gap-2 p-0 ${narrow || !expanded ? "" : "md:grid-cols-2"}`}>
        {SETUP_STEPS.map((s, i) => ({ s, i }))
          .filter(({ s }) => expanded || s.id === next?.id)
          .map(({ s, i }) => {
          const ok = done[s.id];
          const isNext = next?.id === s.id;
          return (
            <li key={s.id} className={`flex items-start gap-2.5 rounded-xl border p-2.5 ${isNext ? "border-brand bg-[color-mix(in_srgb,var(--brand)_6%,transparent)]" : "border-line"}`}>
              <span className={`grid size-7 flex-none place-items-center rounded-full text-sm font-bold ${ok ? "bg-ok text-white" : "bg-soft text-muted"}`}>{ok ? "✓" : i + 1}</span>
              <div className="flex grow flex-col gap-1">
                <b className={`text-[15px] leading-tight ${ok ? "text-muted line-through" : ""}`}>{t(`steps.${s.id}.name`)}</b>
                {!ok ? <span className="text-[13px] text-muted">{t(`steps.${s.id}.hint`)}</span> : null}
                {!ok ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                    <Link href={screenHref(outletId, s.path)} className={`btn min-h-8 px-3 py-1 text-sm ${isNext ? "" : "btn-sec"}`}>
                      {t("open")}
                    </Link>
                    <Link href={`/help/${s.help}?o=${outletId}`} target="_blank" className="text-sm font-bold text-brand">
                      {t("how")}
                    </Link>
                    {s.manual ? (
                      <button className="text-sm text-muted underline" onClick={() => setLocal((l) => ({ ...l, ticked: [...l.ticked, s.id] }))}>
                        {t("notNeeded")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      )}
      {!alwaysShow && !p.complete ? (
        <button className="self-start text-sm font-bold text-brand" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
          {expanded ? t("showLess") : t("showAll", { total: p.total })}
        </button>
      ) : null}
    </section>
  );
}
