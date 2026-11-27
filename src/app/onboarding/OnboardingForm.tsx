"use client";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { createBusiness } from "./actions";
import { CURRENCY_CODES } from "@/modules/money";
import { LOCALES, LOCALE_LABELS } from "@/modules/i18n/config";

export function OnboardingForm() {
  const t = useTranslations("onboarding");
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
          <select className="inp" name="currency" defaultValue="MYR">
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
                {LOCALE_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
      </div>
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
