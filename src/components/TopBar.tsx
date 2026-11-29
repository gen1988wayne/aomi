import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "./LanguageSwitcher";

export function Logo({ label = "AOMI Eats" }: { label?: string }) {
  return (
    <Link href="/" className="flex items-center gap-2 text-[19px] font-extrabold tracking-tight whitespace-nowrap">
      <i className="grid size-[30px] place-items-center rounded-[9px] bg-brand text-base not-italic text-white">A</i>
      {label}
    </Link>
  );
}

export async function TopBar({ children }: { children?: ReactNode }) {
  const t = await getTranslations("common");
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-bg">
      <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-[max(3vw,14px)] py-2.5">
        <Logo />
        <div className="grow" />
        <Link href="/help" className="px-1.5 text-sm font-bold text-muted hover:text-ink">
          {t("helpCentre")}
        </Link>
        <LanguageSwitcher />
        {children}
      </div>
    </header>
  );
}
