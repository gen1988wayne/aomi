"use client";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { changeCrewPassword, type PasswordState } from "../login/actions";

export function PasswordForm() {
  const t = useTranslations("crew.password");
  const [state, action, pending] = useActionState<PasswordState, FormData>(changeCrewPassword, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-white/70">
        {t("new")}
        <input name="password" type="password" required minLength={10} autoComplete="new-password" className="inp border-white/15 bg-white/10 text-white" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-white/70">
        {t("again")}
        <input name="password2" type="password" required minLength={10} autoComplete="new-password" className="inp border-white/15 bg-white/10 text-white" />
      </label>
      <button className="btn min-h-12 text-base" disabled={pending}>
        {pending ? t("saving") : t("save")}
      </button>
      {state.error ? (
        <p role="alert" className="m-0 rounded-xl bg-[#c2362b]/25 p-3 text-sm font-semibold text-[#ffb4a8]">
          {t(`errors.${state.error}`)}
        </p>
      ) : null}
    </form>
  );
}
