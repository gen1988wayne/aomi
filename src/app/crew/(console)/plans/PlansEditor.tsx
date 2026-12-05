"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Switch } from "@/components/Sheet";
import { ADDON_IDS, ALWAYS_PAID, type PlanSettings } from "@/modules/plans/plans";
import { savePlans } from "../actions";

/** "59" / "59.90" → 5900; invalid → null. */
const toMinor = (v: string): number | null => (/^\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? Math.round(parseFloat(v) * 100) : null);
const fromMinor = (n: number) => (n % 100 === 0 ? String(n / 100) : (n / 100).toFixed(2));

type Money = { MYR: string; USD: string };
const m = (p: { MYR: number; USD: number }): Money => ({ MYR: fromMinor(p.MYR), USD: fromMinor(p.USD) });

export function PlansEditor({ initial, enforced, canEdit }: { initial: PlanSettings; enforced: boolean; canEdit: boolean }) {
  const t = useTranslations("admin.plans");
  const tp = useTranslations("settings.plan");
  const te = useTranslations("admin.errors");
  const router = useRouter();
  const [enforce, setEnforce] = useState(enforced);
  const [addons, setAddons] = useState(Object.fromEntries(ADDON_IDS.map((id) => [id, { sold: initial.addons[id].sold, monthly: m(initial.addons[id].monthly) }])));
  const [pro, setPro] = useState({ monthly: m(initial.pro.monthly), yearly: m(initial.pro.yearly) });
  const [num, setNum] = useState({
    freeTables: String(initial.limits.freeTables),
    freeHistoryDays: String(initial.limits.freeHistoryDays),
    freePopups: String(initial.limits.freePopups),
    addonDays: String(initial.trials.addonDays),
    proDays: String(initial.trials.proDays),
    slots: String(initial.founding.slots),
    discountPct: String(initial.founding.discountPct),
  });
  const [confirmEnforce, setConfirmEnforce] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();

  function build(): PlanSettings | null {
    const money = (x: Money) => {
      const a = toMinor(x.MYR), b = toMinor(x.USD);
      return a === null || b === null ? null : { MYR: a, USD: b };
    };
    const int = (v: string) => (/^\d{1,6}$/.test(v.trim()) ? Number(v) : NaN);
    const ad: PlanSettings["addons"] = {};
    for (const id of ADDON_IDS) {
      const p = money(addons[id].monthly);
      if (!p) return null;
      ad[id] = { sold: addons[id].sold, monthly: p };
    }
    const pm = money(pro.monthly), py = money(pro.yearly);
    if (!pm || !py) return null;
    const out = {
      addons: ad,
      pro: { monthly: pm, yearly: py },
      limits: { freeTables: int(num.freeTables), freeHistoryDays: int(num.freeHistoryDays), freePopups: int(num.freePopups) },
      trials: { addonDays: int(num.addonDays), proDays: int(num.proDays) },
      founding: { slots: int(num.slots), discountPct: int(num.discountPct) },
    };
    return Object.values({ ...out.limits, ...out.trials, ...out.founding }).some((v) => Number.isNaN(v)) ? null : out;
  }

  function save() {
    const s = build();
    if (!s) return setMsg({ text: t("checkNumbers"), bad: true });
    start(async () => {
      const r = await savePlans(s, enforce);
      setMsg(r.ok ? { text: t("saved") } : { text: te(r.error), bad: true });
      if (r.ok) router.refresh();
    });
  }

  const box = (value: string, onChange: (v: string) => void, label: string, prefix?: string) => (
    <label className="flex items-center gap-1 rounded-[10px] border border-line bg-card px-2">
      {prefix ? <span className="text-xs font-bold text-muted">{prefix}</span> : null}
      <input className="min-h-10 w-20 bg-transparent text-right tabular-nums outline-none" inputMode="decimal" aria-label={label} disabled={!canEdit} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
  const card = (title: string, hint: string | null, children: ReactNode) => (
    <section className="card flex flex-col gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {hint ? <p className="m-0 text-sm text-muted">{hint}</p> : null}
      {children}
    </section>
  );

  return (
    <div className="flex max-w-[860px] flex-col gap-4">
      {!canEdit ? <p className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold">{t("readOnly")}</p> : null}
      <section className={`card flex flex-col gap-3 border-2 ${enforce ? "border-brand" : "border-ok"}`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{t("enforce")}</h2>
            <b className={enforce ? "text-brand" : "text-ok"}>{enforce ? t("enforcedOn") : t("enforcedOff")}</b>
          </div>
          <Switch
            on={enforce}
            label={t("enforce")}
            disabled={!canEdit}
            onChange={(v) => {
              if (v && !enforced) setConfirmEnforce(true);
              setEnforce(v);
            }}
          />
        </div>
        <p className="m-0 text-sm text-muted">{t("enforceHint", { paid: ALWAYS_PAID.map((id) => tp(`addons.${id}` as "addons.takeaway")).join(", ") })}</p>
        <ul className="m-0 flex list-disc flex-col gap-0.5 pl-5 text-sm">
          <li>{t("gate.pickup")}</li>
          <li>{t("gate.crm")}</li>
          <li>{t("gate.staff")}</li>
          <li>{t("gate.tables")}</li>
          <li>{t("gate.history")}</li>
        </ul>
        {confirmEnforce && enforce ? <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] p-3 text-sm font-semibold">{t("enforceWarn")}</p> : null}
      </section>

      {card(
        t("proTitle"),
        null,
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-24 font-semibold">{t("monthly")}</span>
          {box(pro.monthly.MYR, (v) => setPro({ ...pro, monthly: { ...pro.monthly, MYR: v } }), `${t("proTitle")} ${t("monthly")} RM`, "RM")}
          {box(pro.monthly.USD, (v) => setPro({ ...pro, monthly: { ...pro.monthly, USD: v } }), `${t("proTitle")} ${t("monthly")} USD`, "USD")}
          <span className="w-full" />
          <span className="w-24 font-semibold">{t("yearly")}</span>
          {box(pro.yearly.MYR, (v) => setPro({ ...pro, yearly: { ...pro.yearly, MYR: v } }), `${t("proTitle")} ${t("yearly")} RM`, "RM")}
          {box(pro.yearly.USD, (v) => setPro({ ...pro, yearly: { ...pro.yearly, USD: v } }), `${t("proTitle")} ${t("yearly")} USD`, "USD")}
        </div>,
      )}

      {card(
        t("addonsTitle"),
        t("addonsHint"),
        <div className="flex flex-col">
          {ADDON_IDS.map((id) => (
            <div key={id} className="flex flex-wrap items-center gap-2 border-b border-line py-2 last:border-0" data-testid={`price-${id}`}>
              <b className="min-w-0 grow">{tp(`addons.${id}` as "addons.takeaway")}</b>
              <label className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--brand)]" disabled={!canEdit} checked={addons[id].sold} onChange={(e) => setAddons({ ...addons, [id]: { ...addons[id], sold: e.target.checked } })} />
                {t("soldAlone")}
              </label>
              {box(addons[id].monthly.MYR, (v) => setAddons({ ...addons, [id]: { ...addons[id], monthly: { ...addons[id].monthly, MYR: v } } }), `${id} RM`, "RM")}
              {box(addons[id].monthly.USD, (v) => setAddons({ ...addons, [id]: { ...addons[id], monthly: { ...addons[id].monthly, USD: v } } }), `${id} USD`, "USD")}
            </div>
          ))}
        </div>,
      )}

      {card(
        t("limitsTitle"),
        t("limitsHint"),
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          {(
            [
              ["freeTables", t("freeTables")],
              ["freeHistoryDays", t("freeHistoryDays")],
              ["freePopups", t("freePopups")],
              ["addonDays", t("addonTrial")],
              ["proDays", t("proTrial")],
              ["slots", t("foundingSlots")],
              ["discountPct", t("foundingDiscount")],
            ] as const
          ).map(([k, label]) => (
            <div key={k} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-1.5">
              <span className="font-semibold">{label}</span>
              {box(num[k], (v) => setNum({ ...num, [k]: v }), label)}
            </div>
          ))}
        </div>,
      )}

      {canEdit ? (
        <button className="btn self-start" disabled={pending} onClick={save} data-testid="save-plans">
          {t("save")}
        </button>
      ) : null}
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
