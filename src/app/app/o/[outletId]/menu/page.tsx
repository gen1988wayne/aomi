import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { loadMenu } from "@/modules/menu/data";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { MenuEditor } from "./MenuEditor";
import { aiEnabled } from "@/modules/ai/server";
import { MenuTimes, type CategoryHours, type PromoRow } from "./MenuTimes";
import { createClient } from "@/lib/supabase/server";
import { hhmm } from "@/modules/menu/schedule";

export default async function MenuPage({ params }: PageProps<"/app/o/[outletId]/menu">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const db = (await createClient())!;
  const [menu, cats, promos] = await Promise.all([
    loadMenu(outletId),
    db.from("menu_categories").select("id, name, available_days, available_from, available_to").eq("outlet_id", outletId).order("sort"),
    db.from("promotions").select("id, name, percent_off_bp, category_ids, days, start_time, end_time, active").eq("outlet_id", outletId).order("created_at"),
  ]);
  const hours: CategoryHours[] = (cats.data ?? []).map((c) => ({ id: c.id, name: c.name, days: c.available_days, from: hhmm(c.available_from), to: hhmm(c.available_to) }));
  const promoRows: PromoRow[] = (promos.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    percent: p.percent_off_bp / 100,
    categoryIds: p.category_ids ?? [],
    days: p.days,
    from: hhmm(p.start_time)!,
    to: hhmm(p.end_time)!,
    active: p.active,
  }));
  const t = await getTranslations("menu");
  return (
    <>
      <ScreenHead title={t("title")} topic="menu" outlet={outletId} />
      <MenuEditor
        outletId={outletId}
        businessId={ctx.business.id}
        currency={ctx.outlet.currency}
        categories={menu.categories}
        items={menu.items}
        canEdit={can(ctx.role, "menu.edit")}
        canSoldOut={can(ctx.role, "orders.take")}
        aiOn={aiEnabled()}
      />
      <MenuTimes outletId={outletId} categories={hours} promotions={promoRows} canEdit={can(ctx.role, "menu.edit")} />
    </>
  );
}
