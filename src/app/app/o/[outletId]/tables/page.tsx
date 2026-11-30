import QRCode from "qrcode";
import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { ADDONS, ALL_IN_PRO, FREE_PLAN } from "@/config/pricing";
import { tableLink } from "@/modules/tables/tables";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { TablesManager, type TableCard } from "./TablesManager";

export default async function TablesPage({ params }: PageProps<"/app/o/[outletId]/tables">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const supabase = (await createClient())!;
  const [{ data: rows, error }, { data: limit }] = await Promise.all([
    supabase.from("dining_tables").select("id, label, sort, qr_token").eq("outlet_id", outletId).order("sort"),
    supabase.rpc("table_limit", { p_outlet: outletId }),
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
        limit={(limit as number | null) ?? FREE_PLAN.maxTables}
        freeLimit={FREE_PLAN.maxTables}
        canEdit={can(ctx.role, "outlet.settings")}
        addonPrice={ADDONS.unlimited_tables.monthly?.MYR ?? 0}
        allInPrice={ALL_IN_PRO.monthly.MYR}
      />
    </>
  );
}
