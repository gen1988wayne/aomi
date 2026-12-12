"use client";
import { useTranslations } from "next-intl";
import { LOCALE_NAMES, NAME_LOCALES, type NameLocale } from "@/modules/i18n/config";

export type NameDraft = Record<`name_${NameLocale}`, string>;
export const EMPTY_NAMES: NameDraft = { name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "" };

/** The other-language names a café can type: Malay and Chinese, then Thai / Indonesian / Vietnamese behind "More languages". */
export function NameFields({
  values,
  onChange,
  maxLength,
  base,
  labels = true,
}: {
  values: Partial<NameDraft>;
  onChange: (key: keyof NameDraft, value: string) => void;
  maxLength: number;
  /** The English name, shown as a hint in empty boxes. */
  base?: string;
  /** Show a label above each box (else placeholder only). */
  labels?: boolean;
}) {
  const t = useTranslations("menu");
  const more = NAME_LOCALES.filter((l) => l !== "ms" && l !== "zh");
  const box = (l: NameLocale) => {
    const key = `name_${l}` as const;
    const label = t("nameIn", { lang: LOCALE_NAMES[l] });
    const input = (
      <input
        className="inp"
        lang={l}
        placeholder={labels ? base || "" : base ? `${LOCALE_NAMES[l]}: ${base}` : label}
        aria-label={label}
        value={values[key] ?? ""}
        maxLength={maxLength}
        onChange={(e) => onChange(key, e.target.value)}
      />
    );
    return labels ? (
      <label key={l} className="field">
        {label}
        {input}
      </label>
    ) : (
      <span key={l} className="contents">
        {input}
      </span>
    );
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-2">{(["ms", "zh"] as const).map(box)}</div>
      <details className="group" open={more.some((l) => !!values[`name_${l}`]) || undefined}>
        <summary className="cursor-pointer text-sm font-bold text-brand select-none">
          🌐 {t("moreLanguages")} <span className="font-normal text-muted">({more.map((l) => LOCALE_NAMES[l]).join(" · ")})</span>
        </summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">{more.map(box)}</div>
      </details>
    </div>
  );
}
