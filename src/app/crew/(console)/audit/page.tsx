import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/modules/admin/access";
import { loadAudit } from "@/modules/admin/data";
import { AuditList } from "../AuditList";

export default async function AdminAudit() {
  await requireAdmin("audit");
  const t = await getTranslations("admin.audit");
  const rows = await loadAudit({ limit: 200 });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      <section className="card">
        <AuditList rows={rows} />
      </section>
    </div>
  );
}
