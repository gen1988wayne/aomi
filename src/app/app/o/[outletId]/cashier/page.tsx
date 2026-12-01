import { getTranslations } from "next-intl/server";
import { HelpButton, ScreenHead } from "@/components/HelpButton";
import { loadCashier } from "@/modules/cashier/data";
import { loadMenu } from "@/modules/menu/data";
import { loadTiming, priceNow } from "@/modules/menu/timed";
import { createClient } from "@/lib/supabase/server";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { Cashier } from "./Cashier";
import { can } from "@/modules/tenancy/roles";
import { loadSetupFacts } from "@/modules/setup/data";

export default async function CashierPage({ params }: PageProps<"/app/o/[outletId]/cashier">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const [data, menu, setup] = await Promise.all([
    loadCashier(outletId, ctx.business.name),
    loadMenu(outletId),
    // The set-up checklist is for owners and managers.
    can(ctx.role, "outlet.settings") ? loadSetupFacts(outletId) : null,
  ]);
  // Happy-hour prices and menu hours, as they are right now (the page refreshes every few seconds).
  const now = priceNow(menu.items, await loadTiming((await createClient())!, outletId));
  const timedMenu = {
    ...menu,
    items: menu.items.map((i) => {
      const x = now.get(i.id);
      return x ? { ...i, price: x.price, ...(x.promo ? { basePrice: i.price } : {}), ...(x.available ? {} : { notNow: true }) } : i;
    }),
  };
  const t = await getTranslations("cashier");
  return (
    <>
      <Cashier
        head={<ScreenHead title={t("title")} topic="cashier" outlet={outletId} />}
        help={<HelpButton topic="cashier" outlet={outletId} />}
        setup={setup}
        outletId={outletId} data={data} menu={timedMenu} needsPin={ctx.role === "cashier" || ctx.role === "waiter"} />
    </>
  );
}
