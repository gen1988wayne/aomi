import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { requireAdmin } from "@/modules/admin/access";
import { adminCan } from "@/modules/admin/roles";
import { AdminNav } from "./AdminNav";

export const metadata: Metadata = {
  title: "AOMI Admin",
  robots: { index: false },
};

/** The AOMI team's console. Everyone else gets a 404. */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const admin = await requireAdmin("view");
  const t = await getTranslations("admin");
  const tc = await getTranslations("common");
  const items = [
    { href: "/admin", label: t("nav.overview") },
    { href: "/admin/businesses", label: t("nav.businesses") },
    { href: "/admin/plans", label: t("nav.plans") },
    { href: "/admin/audit", label: t("nav.audit") },
    ...(adminCan(admin.role, "team")
      ? [{ href: "/admin/team", label: t("nav.team") }]
      : []),
  ];
  return (
    <div className="flex min-h-full grow flex-col bg-bg text-ink">
      <header className="sticky top-0 z-50 border-b border-line bg-[#1f1a17] text-[#f3eee9] print:hidden">
        <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-[max(3vw,14px)] py-2.5">
          <Link
            href="/admin"
            className="flex items-center gap-2 text-[19px] font-extrabold tracking-tight"
          >
            <i className="grid size-[30px] place-items-center rounded-[9px] bg-[#e2582b] text-base not-italic text-white">
              A
            </i>
            {t("title")}
          </Link>
          <span className="hidden rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold sm:inline">
            {t(`roles.${admin.role}`)}
          </span>
          <div className="grow" />
          <span className="hidden truncate text-sm text-white/70 md:inline">
            {admin.email}
          </span>
          <div className="[&_select]:border-white/20 [&_select]:bg-transparent [&_select]:text-white">
            <LanguageSwitcher />
          </div>
          <form action={signOut}>
            <button className="btn min-h-9 border border-white/20 bg-transparent px-3 py-1.5 text-sm text-white">
              {tc("signOut")}
            </button>
          </form>
        </div>
        <AdminNav items={items} />
      </header>
      <main className="mx-auto w-full max-w-[1320px] px-[max(3vw,14px)] pt-5 pb-16">
        {children}
      </main>
    </div>
  );
}
