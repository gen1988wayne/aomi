import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { AomiWordmark } from "./AomiLogo";
import { LanguageSwitcher } from "./LanguageSwitcher";

export function Logo() {
  return (
    <Link href="/" className="text-[20px]">
      <AomiWordmark product="Eats" />
    </Link>
  );
}

export async function TopBar({ children }: { children?: ReactNode }) {
  const t = await getTranslations("common");
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-bg">
      <div className="mx-auto flex max-w-[1320px] items-center gap-2 px-[max(3vw,14px)] py-2.5 sm:gap-3">
        <Logo />
        <div className="grow" />
        <Link href="/help" className="hidden px-1.5 text-sm font-bold text-muted hover:text-ink sm:inline">
          {t("helpCentre")}
        </Link>
        <LanguageSwitcher />
        {children}
      </div>
    </header>
  );
}
