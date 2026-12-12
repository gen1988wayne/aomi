"use client";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { usePathname } from "next/navigation";
import { setLocale } from "@/app/actions";
import { LOCALES, LOCALE_LABELS, isLocale } from "@/modules/i18n/config";
import { basePage, localizedPath } from "@/modules/i18n/site-urls";

export function LanguageSwitcher() {
  const t = useTranslations("common");
  const locale = useLocale();
  const [pending, start] = useTransition();
  const pathname = usePathname();
  return (
    <select
      className="inp w-auto min-h-9 px-2.5 py-1.5"
      aria-label={t("language")}
      value={locale}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        const fd = new FormData();
        fd.set("locale", next);
        start(async () => {
          await setLocale(fd);
          // Public pages have an address per language (/ms, /zh/privacy …): go there.
          const page = basePage(pathname);
          if (page && isLocale(next)) window.location.assign(localizedPath(page, next) + window.location.hash);
        });
      }}
    >
      {LOCALES.map((l) => (
        <option key={l} value={l}>
          {LOCALE_LABELS[l]}
        </option>
      ))}
    </select>
  );
}
