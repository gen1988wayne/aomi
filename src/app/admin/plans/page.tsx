import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/modules/admin/access";
import { adminCan } from "@/modules/admin/roles";
import { getPlans } from "@/modules/plans/server";
import { PlansEditor } from "./PlansEditor";

export default async function AdminPlans() {
  const admin = await requireAdmin("view");
  const t = await getTranslations("admin.plans");
  const { enforced, ...settings } = await getPlans();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <PlansEditor initial={settings} enforced={enforced} canEdit={adminCan(admin.role, "team")} />
    </div>
  );
}
