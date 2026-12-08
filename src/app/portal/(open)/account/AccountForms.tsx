"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { changePassword, type AccountResult } from "./actions";

/** Business login password (email + password used on the café screen). */
export function AccountForms() {
  const t = useTranslations("portal.account");
  const [pending, start] = useTransition();
  const [r, setR] = useState<AccountResult | null>(null);
  return (
    <form
      className="card flex max-w-[640px] flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => setR(await changePassword(String(fd.get("current") ?? ""), String(fd.get("next") ?? ""))));
      }}
    >
      <h2 className="text-lg font-bold">🔑 {t("passwordTitle")}</h2>
      <p className="m-0 text-sm text-muted">{t("passwordLead")}</p>
      <label className="field">
        {t("currentPassword")}
        <input className="inp" name="current" type="password" autoComplete="current-password" required />
      </label>
      <label className="field">
        {t("newPassword")}
        <input className="inp" name="next" type="password" autoComplete="new-password" minLength={8} required />
        <span className="text-xs font-normal">{t("passwordHint")}</span>
      </label>
      <button className="btn self-start" disabled={pending}>
        {t("savePassword")}
      </button>
      {r ? (
        <p role={r.ok ? "status" : "alert"} className={`m-0 text-sm font-semibold ${r.ok ? "text-ok" : "text-bad"}`}>
          {r.ok ? t("saved") : t(`errors.${r.error}`)}
        </p>
      ) : null}
    </form>
  );
}
