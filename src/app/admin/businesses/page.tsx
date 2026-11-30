import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { listBusinesses, type BusinessFilter } from "@/modules/admin/data";
import { formatMoney } from "@/modules/money";

const FILTERS: BusinessFilter[] = [
  "all",
  "pro",
  "paid",
  "free",
  "suspended",
  "demo",
];

export default async function AdminBusinesses({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = String(sp.q ?? "").slice(0, 80);
  const filter = (FILTERS as string[]).includes(String(sp.f))
    ? (sp.f as BusinessFilter)
    : "all";
  const t = await getTranslations("admin.businesses");
  const f = await getFormatter();
  const rows = await listBusinesses(q, filter);
  const href = (x: BusinessFilter) =>
    `?${new URLSearchParams({ ...(q ? { q } : {}), ...(x !== "all" ? { f: x } : {}) })}`;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <form className="flex gap-2">
        <input
          name="q"
          defaultValue={q}
          className="inp min-w-0 grow"
          placeholder={t("search")}
          aria-label={t("search")}
        />
        {filter !== "all" ? (
          <input type="hidden" name="f" value={filter} />
        ) : null}
        <button className="btn btn-sec">{t("find")}</button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((x) => (
          <Link
            key={x}
            href={href(x)}
            aria-current={filter === x ? "page" : undefined}
            className={`min-h-9 rounded-full border px-3.5 py-1.5 text-sm font-bold ${filter === x ? "border-ink bg-ink text-bg" : "border-line bg-card"}`}
          >
            {t(`filters.${x}`)}
          </Link>
        ))}
      </div>
      {rows.length === 0 ? <p className="m-0 text-muted">{t("none")}</p> : null}
      <div className="card overflow-x-auto p-0">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-left text-[13px] text-muted">
              {[
                "name",
                "owner",
                "plan",
                "outlets",
                "orders30d",
                "sales30d",
                "lastOrder",
                "joined",
              ].map((c) => (
                <th
                  key={c}
                  className={`border-b border-line px-3 py-2.5 ${["outlets", "orders30d", "sales30d"].includes(c) ? "text-right" : ""}`}
                >
                  {t(`col.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr
                key={b.id}
                className="hover:bg-soft"
                data-testid="admin-business-row"
              >
                <td className="border-b border-line px-3 py-2.5">
                  <Link
                    href={`/admin/businesses/${b.id}`}
                    className="font-bold text-brand underline-offset-2 hover:underline"
                  >
                    {b.name}
                  </Link>
                  {b.suspended ? (
                    <span className="ml-2 rounded-full bg-bad px-2 py-0.5 text-xs font-bold text-white">
                      {t("suspended")}
                    </span>
                  ) : null}
                  {b.isDemo ? (
                    <span className="ml-2 rounded-full bg-soft px-2 py-0.5 text-xs font-bold text-muted">
                      {t("demo")}
                    </span>
                  ) : null}
                </td>
                <td className="border-b border-line px-3 py-2.5 text-muted">
                  {b.ownerEmail}
                </td>
                <td className="border-b border-line px-3 py-2.5 whitespace-nowrap">
                  {b.plan.pro ? (
                    <b className="text-brand">{t("planPro")}</b>
                  ) : b.plan.addons ? (
                    t("planAddons", { n: b.plan.addons })
                  ) : (
                    <span className="text-muted">{t("planFree")}</span>
                  )}
                  {b.plan.trial ? (
                    <span className="ml-1.5 text-xs font-bold text-warn">
                      {t("trial")}
                    </span>
                  ) : null}
                </td>
                <td className="border-b border-line px-3 py-2.5 text-right tabular-nums">
                  {b.stats.outlets}
                </td>
                <td className="border-b border-line px-3 py-2.5 text-right tabular-nums">
                  {b.stats.orders30d}
                </td>
                <td className="border-b border-line px-3 py-2.5 text-right tabular-nums">
                  {formatMoney(b.stats.sales30d, "MYR")}
                </td>
                <td className="border-b border-line px-3 py-2.5 whitespace-nowrap text-muted">
                  {b.stats.lastOrderAt
                    ? f.relativeTime(new Date(b.stats.lastOrderAt))
                    : "–"}
                </td>
                <td className="border-b border-line px-3 py-2.5 whitespace-nowrap text-muted">
                  {f.dateTime(new Date(b.createdAt), { dateStyle: "medium" })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
