"use client";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { crewLogin, type CrewLoginState } from "./actions";

export function CrewLoginForm() {
  const t = useTranslations("crew.login");
  const [state, action, pending] = useActionState<CrewLoginState, FormData>(crewLogin, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-white/70">
        {t("login")}
        <input name="login" required autoComplete="username" autoCapitalize="none" spellCheck={false} className="inp border-white/15 bg-white/10 text-white" placeholder={t("loginPh")} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-white/70">
        {t("password")}
        <input name="password" type="password" required autoComplete="current-password" className="inp border-white/15 bg-white/10 text-white" />
      </label>
      <button className="btn min-h-12 text-base" disabled={pending}>
        {pending ? t("checking") : t("submit")}
      </button>
      {state.error ? (
        <p role="alert" className="m-0 rounded-xl bg-[#c2362b]/25 p-3 text-sm font-semibold text-[#ffb4a8]">
          {t(`errors.${state.error}`)}
        </p>
      ) : null}
      <p className="m-0 text-xs text-white/50">{t("forgot")}</p>
    </form>
  );
}
