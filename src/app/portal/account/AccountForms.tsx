"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { changePassword, saveName, savePhone, type AccountResult } from "./actions";

function Msg({ r }: { r: AccountResult | null }) {
  const t = useTranslations("portal.account");
  if (!r) return null;
  return r.ok ? (
    <p role="status" className="m-0 text-sm font-semibold text-ok">
      {t("saved")}
    </p>
  ) : (
    <p role="alert" className="m-0 text-sm font-semibold text-bad">
      {t(`errors.${r.error}`)}
    </p>
  );
}

export function AccountForms({ name, phone, email }: { name: string; phone: string; email: string | null }) {
  const t = useTranslations("portal.account");
  const [pending, start] = useTransition();
  const [r1, setR1] = useState<AccountResult | null>(null);
  const [r2, setR2] = useState<AccountResult | null>(null);
  const [r3, setR3] = useState<AccountResult | null>(null);
  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      <form
        className="card flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => setR1(await saveName(String(fd.get("name") ?? ""))));
        }}
      >
        <h2 className="text-lg font-bold">{t("nameTitle")}</h2>
        <label className="field">
          {t("name")}
          <input className="inp" name="name" defaultValue={name} maxLength={60} required />
        </label>
        <button className="btn self-start" disabled={pending}>
          {t("save")}
        </button>
        <Msg r={r1} />
      </form>

      <form
        className="card flex flex-col gap-3"
        data-testid="phone-form"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => setR2(await savePhone(String(fd.get("phone") ?? ""), String(fd.get("password") ?? ""))));
        }}
      >
        <h2 className="text-lg font-bold">📱 {t("phoneTitle")}</h2>
        <p className="m-0 text-sm text-muted">{phone ? t("phoneHint") : t("phoneMissing")}</p>
        <label className="field">
          {t("phone")}
          <input className="inp" name="phone" type="tel" inputMode="tel" placeholder="012-345 6789" defaultValue={phone} required />
        </label>
        <label className="field">
          {t("currentPassword")}
          <input className="inp" name="password" type="password" autoComplete="current-password" required />
        </label>
        <button className="btn self-start" disabled={pending}>
          {t("savePhone")}
        </button>
        <Msg r={r2} />
        {email ? <p className="m-0 text-xs text-muted">{t("emailNote", { email })}</p> : null}
      </form>

      <form
        className="card flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => setR3(await changePassword(String(fd.get("current") ?? ""), String(fd.get("next") ?? ""))));
        }}
      >
        <h2 className="text-lg font-bold">🔑 {t("passwordTitle")}</h2>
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
        <Msg r={r3} />
      </form>
    </div>
  );
}
