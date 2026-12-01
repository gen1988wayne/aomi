import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ADDONS, type AddonId } from "@/config/pricing";
import { requireAdmin } from "@/modules/admin/access";
import { loadBusiness } from "@/modules/admin/data";
import { adminCan } from "@/modules/admin/roles";
import { formatMoney } from "@/modules/money";
import { AuditList } from "../../AuditList";
import { NotesPanel, OutletPanel, SuspendPanel } from "./BusinessPanels";

export default async function AdminBusiness({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const admin = await requireAdmin("view");
  const b = await loadBusiness(id);
  if (!b) notFound();
  const t = await getTranslations("admin.business");
  const tr = await getTranslations("roles");
  const f = await getFormatter();
  const can = (a: Parameters<typeof adminCan>[1]) => adminCan(admin, a);
  const addonIds = ["all_in_pro", ...(Object.keys(ADDONS) as AddonId[])];
  const facts: [string, string][] = [
    [t("owner"), b.ownerEmail || "–"],
    [t("joined"), f.dateTime(new Date(b.createdAt), { dateStyle: "medium" })],
    [t("orders30d"), String(b.stats.orders30d)],
    [t("sales30d"), formatMoney(b.stats.sales30d, "MYR")],
    [
      t("lastOrder"),
      b.stats.lastOrderAt ? f.relativeTime(new Date(b.stats.lastOrderAt)) : "–",
    ],
    [t("members"), String(b.stats.members)],
    [t("tables"), String(b.stats.tables)],
    [t("menuItems"), String(b.stats.menuItems)],
  ];
  return (
    <div className="flex flex-col gap-4">
      <Link href="/crew/businesses" className="text-sm font-bold text-muted">
        ← {t("back")}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-extrabold">{b.name}</h1>
        {b.isDemo ? (
          <span className="rounded-full bg-soft px-2.5 py-0.5 text-xs font-bold text-muted">
            {t("demo")}
          </span>
        ) : null}
        {b.suspendedAt ? (
          <span className="rounded-full bg-bad px-2.5 py-0.5 text-xs font-bold text-white">
            {t("suspended")}
          </span>
        ) : null}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="card grid grid-cols-2 gap-3 sm:grid-cols-4">
            {facts.map(([k, v]) => (
              <div key={k} className="flex min-w-0 flex-col">
                <span className="text-xs text-muted">{k}</span>
                <b className="truncate tabular-nums" title={v}>
                  {v}
                </b>
              </div>
            ))}
          </section>
          {b.outlets.map((o) => (
            <OutletPanel
              key={o.id}
              outlet={o}
              addonIds={addonIds}
              canManage={can("plans")}
              canFeatures={can("features")}
            />
          ))}
          <section className="card flex flex-col gap-2">
            <h2 className="text-lg font-bold">{t("staff")}</h2>
            {b.staff.map((s) => (
              <div
                key={s.userId}
                className="flex justify-between gap-2 border-b border-line py-1.5 text-sm last:border-0"
              >
                <span className="truncate">{s.email || s.userId}</span>
                <span className="text-muted">{tr(s.role as "owner")}</span>
              </div>
            ))}
          </section>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <SuspendPanel
            businessId={b.id}
            suspendedAt={b.suspendedAt}
            reason={b.suspendedReason}
            isDemo={b.isDemo}
            canManage={can("suspend")}
          />
          <NotesPanel businessId={b.id} notes={b.notes} canManage={can("notes")} />
          <section className="card flex flex-col gap-2">
            <h2 className="text-lg font-bold">{t("history")}</h2>
            <AuditList rows={b.audit} compact />
          </section>
        </div>
      </div>
    </div>
  );
}
