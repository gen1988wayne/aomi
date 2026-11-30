import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { loadOverview } from "@/modules/admin/data";
import { formatMoney } from "@/modules/money";

export default async function AdminOverview() {
  const t = await getTranslations("admin.overview");
  const o = await loadOverview();
  const tiles: {
    label: string;
    value: string;
    hint?: string;
    href?: string;
  }[] = [
    {
      label: t("businesses"),
      value: String(o.businesses),
      hint: t("newThisWeek", { n: o.newThisWeek }),
      href: "/admin/businesses",
    },
    {
      label: t("outlets"),
      value: String(o.outlets),
      hint: t("active7d", { n: o.activeOutlets7d }),
    },
    { label: t("ordersToday"), value: String(o.ordersToday) },
    { label: t("salesToday"), value: formatMoney(o.salesToday, "MYR") },
    {
      label: t("sales30d"),
      value: formatMoney(o.sales30d, "MYR"),
      hint: t("gmvHint"),
    },
    { label: t("members"), value: String(o.members) },
    {
      label: t("pro"),
      value: String(o.proOutlets),
      href: "/admin/businesses?f=pro",
    },
    {
      label: t("paidAddons"),
      value: String(o.paidAddons),
      hint: t("adminAddons", { n: o.adminAddons }),
    },
    { label: t("trialsEnding"), value: String(o.trialsEnding7d) },
    {
      label: t("suspended"),
      value: String(o.suspended),
      href: "/admin/businesses?f=suspended",
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {tiles.map((x) => {
          const body = (
            <>
              <span className="text-sm text-muted">{x.label}</span>
              <b className="text-2xl tabular-nums">{x.value}</b>
              {x.hint ? (
                <span className="text-xs text-muted">{x.hint}</span>
              ) : null}
            </>
          );
          return x.href ? (
            <Link
              key={x.label}
              href={x.href}
              className="card flex flex-col gap-1 p-4 hover:border-ink"
            >
              {body}
            </Link>
          ) : (
            <div key={x.label} className="card flex flex-col gap-1 p-4">
              {body}
            </div>
          );
        })}
      </div>
      <p className="m-0 text-sm text-muted">{t("note")}</p>
    </div>
  );
}
