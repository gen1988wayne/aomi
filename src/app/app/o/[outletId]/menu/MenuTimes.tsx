"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Switch } from "@/components/Sheet";
import { deletePromotion, saveCategoryHours, savePromotion, type ActionResult } from "./actions";

export type CategoryHours = { id: string; name: string; days: number[] | null; from: string | null; to: string | null };
export type PromoRow = { id: string; name: string; percent: number; categoryIds: string[]; days: number[]; from: string; to: string; active: boolean };

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 0];

function DayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const t = useTranslations("menu.times");
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={t("days")}>
      {ALL_DAYS.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={value.includes(d)}
          onClick={() => onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d])}
          className={`min-h-9 min-w-11 rounded-full border px-2 text-sm font-bold ${value.includes(d) ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
        >
          {t(`day.${d}`)}
        </button>
      ))}
    </div>
  );
}

function daysText(t: ReturnType<typeof useTranslations>, days: number[] | null) {
  if (!days || days.length === 7) return t("everyDay");
  const s = [...days].sort();
  if (s.join() === "1,2,3,4,5") return t("weekdays");
  if (s.join() === "0,6") return t("weekends");
  return ALL_DAYS.filter((d) => s.includes(d)).map((d) => t(`day.${d}`)).join(", ");
}

/** Menu tab → which categories show at which times, and happy-hour promotions. */
export function MenuTimes({ outletId, categories, promotions, canEdit }: { outletId: string; categories: CategoryHours[]; promotions: PromoRow[]; canEdit: boolean }) {
  const t = useTranslations("menu.times");
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [editCat, setEditCat] = useState<string | null>(null);
  const [hours, setHours] = useState<{ limited: boolean; days: number[]; from: string; to: string }>({ limited: false, days: ALL_DAYS, from: "07:00", to: "11:00" });
  const blank = { name: "", percent: "20", categoryIds: [] as string[], days: [1, 2, 3, 4, 5], from: "15:00", to: "17:00", active: true };
  const [promo, setPromo] = useState<(typeof blank & { id: string | null }) | null>(null);

  const run = (p: () => Promise<ActionResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await p();
      setMsg(r.ok ? { text: ok } : { text: t("failed"), bad: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? "?";

  return (
    <div className="mt-5 grid gap-4 lg:grid-cols-2" data-testid="menu-times">
      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">🕒 {t("hoursTitle")}</h2>
        <p className="m-0 text-sm text-muted">{t("hoursHint")}</p>
        {categories.length === 0 ? <p className="m-0 text-sm text-muted">{t("noCategories")}</p> : null}
        {categories.map((c) => (
          <div key={c.id} className="flex flex-col gap-2 border-t border-line pt-2" data-testid="cat-hours">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <b>{c.name}</b>
                <span className="ml-2 text-sm text-muted">{c.from ? `${c.from}–${c.to} · ${daysText(t, c.days)}` : c.days ? daysText(t, c.days) : t("allDay")}</span>
              </span>
              {canEdit ? (
                <button
                  className="btn btn-sec min-h-9 px-3 py-1 text-sm"
                  onClick={() => {
                    setEditCat(editCat === c.id ? null : c.id);
                    setHours({ limited: !!(c.from || c.days), days: c.days ?? ALL_DAYS, from: c.from ?? "07:00", to: c.to ?? "11:00" });
                  }}
                >
                  {t("change")}
                </button>
              ) : null}
            </div>
            {editCat === c.id ? (
              <div className="flex flex-col gap-2 rounded-xl bg-soft p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t("limited")}</span>
                  <Switch on={hours.limited} label={t("limited")} onChange={(v) => setHours({ ...hours, limited: v })} />
                </div>
                {hours.limited ? (
                  <>
                    <DayPicker value={hours.days} onChange={(v) => setHours({ ...hours, days: v })} />
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <input type="time" className="inp w-auto" value={hours.from} onChange={(e) => setHours({ ...hours, from: e.target.value })} aria-label={t("from")} />
                      <span>–</span>
                      <input type="time" className="inp w-auto" value={hours.to} onChange={(e) => setHours({ ...hours, to: e.target.value })} aria-label={t("to")} />
                    </div>
                  </>
                ) : null}
                <button
                  className="btn self-start"
                  disabled={pending || (hours.limited && (!hours.days.length || hours.from === hours.to))}
                  onClick={() =>
                    run(
                      () => saveCategoryHours(outletId, c.id, hours.limited ? { days: hours.days, from: hours.from, to: hours.to } : { days: null, from: null, to: null }),
                      t("saved"),
                      () => setEditCat(null),
                    )
                  }
                >
                  {t("save")}
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">🎉 {t("promoTitle")}</h2>
          {canEdit && !promo ? (
            <button className="btn min-h-9 px-3 py-1 text-sm" onClick={() => setPromo({ ...blank, id: null })} data-testid="add-promo">
              + {t("addPromo")}
            </button>
          ) : null}
        </div>
        <p className="m-0 text-sm text-muted">{t("promoHint")}</p>
        {promotions.length === 0 && !promo ? <p className="m-0 text-sm text-muted">{t("noPromos")}</p> : null}
        {promotions.map((p) => (
          <div key={p.id} className={`flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 ${p.active ? "" : "opacity-55"}`} data-testid="promo-row">
            <span className="min-w-0">
              <b>
                {p.name} · −{p.percent}%
              </b>
              <span className="block text-sm text-muted">
                {p.from}–{p.to} · {daysText(t, p.days)} · {p.categoryIds.length ? p.categoryIds.map(catName).join(", ") : t("allItems")}
              </span>
            </span>
            {canEdit ? (
              <span className="flex items-center gap-2">
                <Switch on={p.active} label={t("active")} onChange={(v) => run(() => savePromotion(outletId, p.id, { ...p, active: v }), t("saved"))} />
                <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={() => setPromo({ ...p, percent: String(p.percent) })}>
                  {t("change")}
                </button>
              </span>
            ) : null}
          </div>
        ))}
        {promo ? (
          <div className="flex flex-col gap-2 rounded-xl bg-soft p-3" data-testid="promo-form">
            <div className="grid gap-2 sm:grid-cols-[1fr_110px]">
              <label className="field">
                {t("promoName")}
                <input className="inp" maxLength={40} value={promo.name} placeholder={t("promoNamePh")} onChange={(e) => setPromo({ ...promo, name: e.target.value })} />
              </label>
              <label className="field">
                {t("percent")}
                <input className="inp" inputMode="numeric" value={promo.percent} onChange={(e) => setPromo({ ...promo, percent: e.target.value.replace(/[^\d.]/g, "") })} />
              </label>
            </div>
            <span className="text-sm font-semibold text-muted">{t("which")}</span>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={promo.categoryIds.includes(c.id)}
                  onClick={() => setPromo({ ...promo, categoryIds: promo.categoryIds.includes(c.id) ? promo.categoryIds.filter((x) => x !== c.id) : [...promo.categoryIds, c.id] })}
                  className={`min-h-9 rounded-full border px-3 text-sm font-bold ${promo.categoryIds.includes(c.id) ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted">{promo.categoryIds.length ? "" : t("noneMeansAll")}</span>
            <DayPicker value={promo.days} onChange={(v) => setPromo({ ...promo, days: v })} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input type="time" className="inp w-auto" value={promo.from} onChange={(e) => setPromo({ ...promo, from: e.target.value })} aria-label={t("from")} />
              <span>–</span>
              <input type="time" className="inp w-auto" value={promo.to} onChange={(e) => setPromo({ ...promo, to: e.target.value })} aria-label={t("to")} />
            </div>
            <span className="text-xs text-muted">{t("promoRule")}</span>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn"
                disabled={pending || !promo.name.trim() || !(Number(promo.percent) >= 1 && Number(promo.percent) <= 90) || !promo.days.length || promo.from === promo.to}
                onClick={() =>
                  run(
                    () => savePromotion(outletId, promo.id, { name: promo.name, percent: Number(promo.percent), categoryIds: promo.categoryIds, days: promo.days, from: promo.from, to: promo.to, active: promo.active }),
                    t("saved"),
                    () => setPromo(null),
                  )
                }
              >
                {t("save")}
              </button>
              <button className="btn btn-sec" onClick={() => setPromo(null)}>
                {t("cancel")}
              </button>
              {promo.id ? (
                <button className="px-2 text-sm font-bold text-bad" disabled={pending} onClick={() => run(() => deletePromotion(outletId, promo.id!), t("deleted"), () => setPromo(null))}>
                  {t("delete")}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        {msg ? (
          <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
            {msg.text}
          </p>
        ) : null}
      </section>
    </div>
  );
}
