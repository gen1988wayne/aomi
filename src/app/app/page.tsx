import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { signOut } from "@/app/actions";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser, listMyBusinesses } from "@/modules/tenancy/data";

/** Café screen entry: open the outlet straight away, or pick one when there are several. */
export default async function CafeHome() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/app");
  if (isCrewOnlyEmail(user.email)) redirect("/crew");
  const businesses = await listMyBusinesses(user.id);
  if (businesses.length === 0) redirect("/onboarding");
  const outlets = businesses.flatMap((b) => b.outlets.map((o) => ({ ...o, business: b.name, role: b.role })));
  if (outlets.length === 1) redirect(`/app/o/${outlets[0].id}`);
  const [t, tc] = await Promise.all([getTranslations("portal.cafe"), getTranslations("common")]);
  const isOwner = businesses.some((b) => b.role === "owner");
  return (
    <>
      <TopBar>
        <form action={signOut}>
          <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm">{tc("signOut")}</button>
        </form>
      </TopBar>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-extrabold">☕ {t("choose")}</h1>
        {outlets.map((o) => (
          <Link key={o.id} href={`/app/o/${o.id}`} className="card flex items-center justify-between gap-3 hover:border-brand" data-testid="cafe-outlet">
            <span className="min-w-0">
              <b className="block truncate text-lg">{o.name}</b>
              <span className="text-sm text-muted">{o.business}</span>
            </span>
            <span className="text-xl" aria-hidden>
              →
            </span>
          </Link>
        ))}
        {isOwner ? (
          <Link href="/portal" className="btn btn-sec self-start">
            🔐 {t("portal")}
          </Link>
        ) : null}
      </main>
    </>
  );
}
