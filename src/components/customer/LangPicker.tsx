"use client";
import { useTranslations } from "next-intl";
import { LOCALE_LABELS, LOCALE_NAMES, type Locale } from "@/modules/i18n/config";

/** Customer-page language choice: buttons for up to 3 languages, a menu for more. */
export function LangPicker({
  locales,
  locale,
  onPick,
  disabled,
  tone = "dark",
}: {
  locales: readonly Locale[];
  locale: Locale;
  onPick: (l: Locale) => void;
  disabled?: boolean;
  /** dark: on a cover photo; light: on the page background. */
  tone?: "dark" | "light";
}) {
  const t = useTranslations("common");
  if (locales.length < 2) return null;
  if (locales.length > 3) {
    return (
      <label className={`relative flex items-center rounded-xl p-1 ${tone === "dark" ? "bg-black/45 text-white" : "bg-soft"}`}>
        <span className="pointer-events-none px-2 text-[13px] font-bold" aria-hidden>
          🌐 {LOCALE_LABELS[locale]} ▾
        </span>
        <select
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label={t("language")}
          value={locale}
          disabled={disabled}
          onChange={(e) => onPick(e.target.value as Locale)}
          data-testid="lang-picker"
        >
          {locales.map((l) => (
            <option key={l} value={l}>
              {LOCALE_NAMES[l]}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className={`flex gap-1 rounded-xl p-1 ${tone === "dark" ? "bg-black/45" : "bg-soft"}`}>
      {locales.map((l) => (
        <button
          key={l}
          disabled={disabled}
          aria-pressed={l === locale}
          onClick={() => onPick(l)}
          className={`min-h-[34px] rounded-[9px] px-2.5 py-1.5 text-[13px] font-bold ${l === locale ? (tone === "dark" ? "bg-white text-[#1f1a17]" : "bg-card shadow") : tone === "dark" ? "text-white" : "text-muted"}`}
        >
          {LOCALE_LABELS[l]}
        </button>
      ))}
    </div>
  );
}
