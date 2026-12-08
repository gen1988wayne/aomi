import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { signOut } from "@/app/actions";
import { lockPortal } from "@/app/portal/unlock/actions";
import { readPortalSession } from "@/modules/accounts/portal";
import { getCurrentUser } from "@/modules/tenancy/data";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

export const metadata = { title: "AOMI Backend Portal", robots: { index: false } };

/** The owner's Backend Portal: dark header, so it never looks like the café screen. */
export default async function PortalLayout({ children }: LayoutProps<"/portal">) {
  const t = await getTranslations("portal");
  const tc = await getTranslations("common");
  const tr = await getTranslations("roles");
  const user = await getCurrentUser();
  const who = user ? await readPortalSession(user.id) : null;
  return (
    <div data-theme="light" className="flex min-h-full grow flex-col bg-bg text-ink">
      <header className="sticky top-0 z-50 bg-[#1f1a17] text-[#f3eee9] print:hidden">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-4 gap-y-1 px-[max(3vw,14px)] py-2.5">
          <Link href="/portal" className="flex items-center gap-2 text-[18px] font-extrabold tracking-tight" data-testid="portal-home">
            <i className="grid size-[30px] place-items-center rounded-[9px] bg-[#e2582b] text-base not-italic text-white">A</i>
            <span>
              AOMI <span className="font-semibold text-[#fdba74]">{t("name")}</span>
            </span>
          </Link>
          <div className="grow" />
          <nav className="flex flex-wrap items-center gap-1 text-sm font-bold">
            <Link href="/portal" className="rounded-lg px-2.5 py-1.5 hover:bg-white/10">
              🏠 {t("nav.home")}
            </Link>
            <Link href="/portal/today" className="rounded-lg px-2.5 py-1.5 hover:bg-white/10">
              📱 {t("nav.today")}
            </Link>
            {who?.role === "owner" ? (
              <Link href="/portal/account" className="rounded-lg px-2.5 py-1.5 hover:bg-white/10" data-testid="portal-account">
                🔑 {t("nav.account")}
              </Link>
            ) : null}
            <Link href="/help" target="_blank" className="rounded-lg px-2.5 py-1.5 hover:bg-white/10">
              {tc("helpCentre")}
            </Link>
          </nav>
          <div className="text-ink">
            <LanguageSwitcher />
          </div>
          {who ? (
            <span className="text-sm text-[#cfc6bd]" data-testid="portal-who">
              👤 {who.name} · {tr(who.role)}
            </span>
          ) : null}
          <form action={lockPortal}>
            <button className="rounded-lg bg-white/15 px-3 py-1.5 text-sm font-bold hover:bg-white/25" data-testid="portal-lock">
              🔒 {t("lock")}
            </button>
          </form>
          <form action={signOut}>
            <button className="rounded-lg border border-white/25 px-3 py-1.5 text-sm font-bold hover:bg-white/10">{tc("signOut")}</button>
          </form>
        </div>
      </header>
      {children}
    </div>
  );
}
