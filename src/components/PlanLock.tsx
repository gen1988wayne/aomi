import { getTranslations } from "next-intl/server";
import type { AddonId } from "@/config/pricing";
import { formatMoney } from "@/modules/money";
import type { Plans } from "@/modules/plans/server";

/** Shown instead of a feature the outlet's plan doesn't include (plans enforced by AOMI). */
export async function PlanLock({ addon, plans }: { addon: AddonId; plans: Plans }) {
  const t = await getTranslations("planLock");
  const tp = await getTranslations("settings.plan");
  const a = plans.addons[addon];
  const pro = formatMoney(plans.pro.monthly.MYR, "MYR").replace(/\.00$/, "");
  const name = tp(`addons.${addon}` as "addons.takeaway");
  return (
    <div className="flex flex-col gap-1 rounded-xl border-2 border-dashed border-line bg-soft p-4" data-testid="plan-lock">
      <b>🔒 {t("title", { name })}</b>
      <span className="text-sm text-muted">
        {a?.sold ? t("addonOrPro", { price: formatMoney(a.monthly.MYR, "MYR").replace(/\.00$/, ""), pro }) : t("proOnly", { pro })}{" "}
        {t("trial", { days: a?.sold ? plans.trials.addonDays : plans.trials.proDays })}
      </span>
    </div>
  );
}
