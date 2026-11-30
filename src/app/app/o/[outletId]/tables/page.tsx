import QRCode from "qrcode";
import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { getPlans } from "@/modules/plans/server";
import { tableLink } from "@/modules/tables/tables";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { TablesManager, type TableCard } from "./TablesManager";

export default async function TablesPage({ params }: PageProps<"/app/o/[outletId]/tables">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const supabase = (await createClient())!;
  const [{ data: rows, error }, { data: limit }, plans] = await Promise.all([
    supabase.from("dining_tables").select("id, label, sort, qr_token").eq("outlet_id", outletId).order("sort"),
    supabase.rpc("table_limit", { p_outlet: outletId }),
    getPlans(),
  ]);
  if (error) throw error;
  const origin = await siteOrigin();
  const tables: TableCard[] = await Promise.all(
    rows.map(async (r) => {
      const link = tableLink(origin, r.qr_token);
      const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
      return { id: r.id, label: r.label, link, svg };
    }),
  );
  const t = await getTranslations("tables");
  return (
    <>
      <ScreenHead title={t("title")} topic="tables" outlet={outletId} />
      <TablesManager
        outletId={outletId}
        businessName={ctx.business.name}
        tables={tables}
        limit={(limit as number | null) ?? plans.limits.freeTables}
        freeLimit={plans.limits.freeTables}
        canEdit={can(ctx.role, "outlet.settings")}
        addonPrice={plans.addons.unlimited_tables.monthly.MYR}
        allInPrice={plans.pro.monthly.MYR}
      />
    </>
  );
}
