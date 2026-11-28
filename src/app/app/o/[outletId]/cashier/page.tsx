import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { loadCashier } from "@/modules/cashier/data";
import { loadMenu } from "@/modules/menu/data";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { Cashier } from "./Cashier";

export default async function CashierPage({ params }: PageProps<"/app/o/[outletId]/cashier">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const [data, menu] = await Promise.all([loadCashier(outletId, ctx.business.name), loadMenu(outletId)]);
  const t = await getTranslations("cashier");
  return (
    <>
      <ScreenHead title={t("title")} topic="cashier" />
      <Cashier outletId={outletId} data={data} menu={menu} needsPin={data.pinAlways || ctx.role === "cashier" || ctx.role === "waiter"} />
    </>
  );
}
