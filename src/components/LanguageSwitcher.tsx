"use client";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { setLocale } from "@/app/actions";
import { LOCALES, LOCALE_LABELS } from "@/modules/i18n/config";

export function LanguageSwitcher() {
  const t = useTranslations("common");
  const locale = useLocale();
  const [pending, start] = useTransition();
  return (
    <select
      className="inp w-auto min-h-9 px-2.5 py-1.5"
      aria-label={t("language")}
      value={locale}
      disabled={pending}
      onChange={(e) => {
        const fd = new FormData();
        fd.set("locale", e.target.value);
        start(() => setLocale(fd));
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
