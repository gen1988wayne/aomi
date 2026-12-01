"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Switch } from "@/components/Sheet";
import { CATALOG_GROUPS, FEATURE_CATALOG } from "@/modules/features/catalog";
import type { Features } from "@/modules/features/features";
import { SERVICE_STYLES, type ServiceStyle } from "@/modules/features/presets";
import { screenHref } from "@/modules/portal/links";
import { applyServiceStyle, saveFeatures, voteFeature } from "./actions";

export type FeatureStatus = { state: "on" | "off" | "setup"; note?: string };

/** Settings → Features: every optional feature in one place, with a quick "how do you serve" setup. */
export function FeaturesHub({
  outletId,
  features,
  statuses,
  votes,
  style,
  canEdit,
}: {
  outletId: string;
  features: Features;
  statuses: Record<string, FeatureStatus>;
  votes: Record<string, number>;
  style: ServiceStyle | null;
  canEdit: boolean;
}) {
  const t = useTranslations("settings.hub");
  const router = useRouter();
  const [f, setF] = useState(features);
  const [myVotes, setMyVotes] = useState(votes);
  const [confirm, setConfirm] = useState<ServiceStyle | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();

  function toggle(id: keyof Features, on: boolean) {
    const next = { ...f, [id]: on };
    setF(next);
    start(async () => {
      const r = await saveFeatures(outletId, next);
      setMsg(r.ok ? { text: t("saved") } : { text: t("failed"), bad: true });
      if (r.ok) router.refresh();
    });
  }
  function vote(id: string, v: 1 | -1) {
    const next = myVotes[id] === v ? 0 : v;
    setMyVotes({ ...myVotes, [id]: next });
    void voteFeature(outletId, id, next);
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3" data-testid="quick-setup">
        <h2 className="text-lg font-bold">{t("styleTitle")}</h2>
        <p className="m-0 text-sm text-muted">{t("styleHint")}</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICE_STYLES.map((s) => (
            <button
              key={s}
              disabled={!canEdit || pending}
              onClick={() => setConfirm(s)}
              aria-pressed={style === s}
              className={`flex flex-col items-start gap-1 rounded-xl border-2 p-3 text-left ${style === s ? "border-brand bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]" : "border-line bg-card"}`}
              data-testid={`style-${s}`}
            >
              <b>
                {t(`style.${s}.icon`)} {t(`style.${s}.name`)}
              </b>
              <span className="text-[13px] text-muted">{t(`style.${s}.hint`)}</span>
              {style === s ? <span className="text-xs font-bold text-brand">✓ {t("current")}</span> : null}
            </button>
          ))}
        </div>
        {style === null ? <span className="text-xs text-muted">{t("ownMix")}</span> : null}
        {confirm ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-soft p-3">
            <span className="grow text-sm">{t("confirm", { style: t(`style.${confirm}.name`) })}</span>
            <button
              className="btn min-h-9 px-3 py-1 text-sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await applyServiceStyle(outletId, confirm);
                  setConfirm(null);
                  setMsg(r.ok ? { text: t("styleApplied") } : { text: t("failed"), bad: true });
                  if (r.ok) router.refresh();
                })
              }
            >
              {t("apply")}
            </button>
            <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={() => setConfirm(null)}>
              {t("cancel")}
            </button>
          </div>
        ) : null}
      </section>

      {CATALOG_GROUPS.map((g) => (
        <section key={g} className="card flex flex-col gap-1" data-testid={`group-${g}`}>
          <h2 className="mb-1 text-lg font-bold">{t(`group.${g}`)}</h2>
          {FEATURE_CATALOG.filter((e) => e.group === g).map((e) => {
            const st = e.switch ? (f[e.switch] ? (statuses[e.id]?.state === "setup" ? "setup" : "on") : "off") : (statuses[e.id]?.state ?? "off");
            return (
              <div key={e.id} className="flex flex-wrap items-center gap-3 border-t border-line py-3 first-of-type:border-0" data-testid={`feature-${e.id}`}>
                <span className="text-2xl" aria-hidden>
                  {e.icon}
                </span>
                <div className="min-w-0 grow basis-60">
                  <b className="block">{t(`f.${e.id}.name`)}</b>
                  <span className="text-[13px] text-muted">{t(`f.${e.id}.hint`)}</span>
                  {statuses[e.id]?.note ? <span className="block text-xs text-muted">{statuses[e.id].note}</span> : null}
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${st === "on" ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" : st === "setup" ? "bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn" : "bg-soft text-muted"}`}
                >
                  {t(`state.${st}`)}
                </span>
                {e.setup && (st !== "off" || !e.switch) ? (
                  <Link href={screenHref(outletId, e.setup)} className="text-sm font-bold text-brand">
                    {t("setUp")} →
                  </Link>
                ) : null}
                {e.switch ? <Switch on={f[e.switch]} label={t(`f.${e.id}.name`)} disabled={!canEdit || pending} onChange={(v) => toggle(e.switch!, v)} /> : null}
                <span className="flex gap-1" aria-label={t("voteLabel")}>
                  {([1, -1] as const).map((v) => (
                    <button
                      key={v}
                      onClick={() => vote(e.id, v)}
                      aria-pressed={myVotes[e.id] === v}
                      title={t(v === 1 ? "useful" : "notForMe")}
                      aria-label={t(v === 1 ? "useful" : "notForMe")}
                      className={`grid size-8 place-items-center rounded-full border text-sm ${myVotes[e.id] === v ? "border-brand bg-[color-mix(in_srgb,var(--brand)_12%,transparent)]" : "border-line opacity-60"}`}
                      data-testid={`vote-${e.id}-${v === 1 ? "up" : "down"}`}
                    >
                      {v === 1 ? "👍" : "👎"}
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </section>
      ))}
      <p className="m-0 text-xs text-muted">{t("voteHint")}</p>
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
