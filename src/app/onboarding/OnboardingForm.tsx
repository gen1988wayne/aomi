"use client";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { createBusiness } from "./actions";
import { SERVICE_STYLES } from "@/modules/features/presets";
import { CURRENCY_CODES, type CurrencyCode } from "@/modules/money";
import { LOCALES, LOCALE_NAMES } from "@/modules/i18n/config";

export function OnboardingForm({ defaultCurrency = "MYR" }: { defaultCurrency?: CurrencyCode }) {
  const t = useTranslations("onboarding");
  const th = useTranslations("settings.hub");
  const tc = useTranslations("currency");
  const tAuth = useTranslations("auth.errors");
  const locale = useLocale();
  const [state, action, pending] = useActionState(createBusiness, {});
  return (
    <form action={action} className="card flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <p className="m-0 text-muted">{t("lead")}</p>
      <label className="field">
        {t("businessName")}
        <input className="inp" name="name" required maxLength={80} placeholder={t("businessNamePh")} />
      </label>
      <label className="field">
        {t("outletName")}
        <input className="inp" name="outletName" maxLength={80} placeholder={t("outletNamePh")} />
        <span className="text-xs font-normal">{t("outletHint")}</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field">
          {t("currency")}
          <select className="inp" name="currency" defaultValue={defaultCurrency}>
            {CURRENCY_CODES.map((c) => (
              <option key={c} value={c}>
                {tc(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("language")}
          <select className="inp" name="locale" defaultValue={locale}>
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold text-muted">{t("styleQuestion")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {SERVICE_STYLES.map((st) => (
            <label key={st} className="flex cursor-pointer items-start gap-2 rounded-xl border border-line p-3 has-[:checked]:border-brand has-[:checked]:bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]">
              <input type="radio" name="style" value={st} defaultChecked={st === "both"} className="mt-1 accent-[var(--brand)]" />
              <span>
                <b className="block">
                  {th(`style.${st}.icon`)} {th(`style.${st}.name`)}
                </b>
                <span className="text-[13px] text-muted">{th(`style.${st}.hint`)}</span>
              </span>
            </label>
          ))}
        </div>
        <span className="text-xs text-muted">{t("styleLater")}</span>
      </fieldset>
      {state.error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {state.error === "generic" ? tAuth("generic") : t(`errors.${state.error}` as "errors.nameRequired")}
        </p>
      ) : null}
      <button className="btn min-h-14 text-lg" disabled={pending}>
        {t("submit")}
      </button>
    </form>
  );
}
