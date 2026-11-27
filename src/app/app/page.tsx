import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { signOut } from "@/app/actions";
import { getCurrentUser, listMyBusinesses } from "@/modules/tenancy/data";

const CHECKLIST = ["business", "menu", "tables", "printer", "kitchen"] as const;

export default async function OwnerHome() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/app");
  const businesses = await listMyBusinesses(user.id);
  if (businesses.length === 0) redirect("/onboarding");

  const t = await getTranslations("dashboard");
  const tr = await getTranslations("roles");
  const tc = await getTranslations("common");
  return (
    <>
      <TopBar>
        <form action={signOut}>
          <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm">{tc("signOut")}</button>
        </form>
      </TopBar>
      <main className="mx-auto grid w-full max-w-[1320px] gap-4 px-[max(3vw,14px)] py-6 lg:grid-cols-[1fr_360px]">
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h1 className="text-2xl font-extrabold">{t("title")}</h1>
            <Link href="/onboarding" className="btn btn-sec">
              + {t("createBusiness")}
            </Link>
          </div>
          {businesses.map((b) => (
            <article key={b.id} className="card flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">{b.name}</h2>
                <span className="rounded-full bg-soft px-2.5 py-0.5 text-xs font-bold text-muted">
                  {t("yourRole", { role: tr(b.role) })}
                </span>
              </div>
              <p className="m-0 text-sm text-muted">{t("outlets", { count: b.outlets.length })}</p>
              <ul className="m-0 list-none p-0">
                {b.outlets.map((o) => (
                  <li key={o.id} className="border-t border-line">
                    <Link href={`/app/o/${o.id}`} className="flex items-center justify-between gap-2 py-2.5">
                      <span className="font-semibold">{o.name}</span>
                      <span className="text-sm text-muted">
                        {o.currency === "MYR" ? "RM" : o.currency} <span aria-hidden>→</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
        <aside className="card h-fit">
          <h2 className="mb-2 text-lg font-bold">{t("checklistTitle")}</h2>
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {CHECKLIST.map((k, i) => (
              <li key={k} className="flex items-center gap-2 py-1">
                <span
                  className={`grid size-6 flex-none place-items-center rounded-full text-xs font-bold ${
                    i === 0 ? "bg-ok text-white" : "bg-soft text-muted"
                  }`}
                >
                  {i === 0 ? "✓" : i + 1}
                </span>
                <span className="grow">{t(`checklist.${k}`)}</span>
                {i > 0 ? <span className="text-xs whitespace-nowrap text-muted">{t("comingSoon")}</span> : null}
              </li>
            ))}
          </ol>
        </aside>
      </main>
    </>
  );
}
