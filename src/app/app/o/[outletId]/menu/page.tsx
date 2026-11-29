import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { loadMenu } from "@/modules/menu/data";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { MenuEditor } from "./MenuEditor";

export default async function MenuPage({ params }: PageProps<"/app/o/[outletId]/menu">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const menu = await loadMenu(outletId);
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
      />
    </>
  );
}
