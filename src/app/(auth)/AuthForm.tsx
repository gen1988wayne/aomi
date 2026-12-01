"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import type { AuthState } from "./actions";

type Props = {
  mode: "signIn" | "signUp";
  action: (prev: AuthState, fd: FormData) => Promise<AuthState>;
  next?: string;
};

export function AuthForm({ mode, action, next }: Props) {
  const t = useTranslations("auth");
  const tl = useTranslations("legal");
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="card flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold">{t(mode === "signIn" ? "signInTitle" : "signUpTitle")}</h1>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <label className="field">
        {t("email")}
        <input className="inp" name="email" type="email" autoComplete="email" required defaultValue={state.email} />
      </label>
      <label className="field">
        {t("password")}
        <input
          className="inp"
          name="password"
          type="password"
          minLength={8}
          required
          autoComplete={mode === "signIn" ? "current-password" : "new-password"}
        />
        {mode === "signUp" ? <span className="text-xs font-normal">{t("passwordHint")}</span> : null}
      </label>
      {mode === "signIn" ? (
        <Link className="-mt-1 self-end text-sm font-semibold text-brand" href="/forgot">
          {t("forgotLink")}
        </Link>
      ) : null}
      {state.error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {t(`errors.${state.error}` as "errors.generic")}
        </p>
      ) : null}
      {state.info ? (
        <p role="status" className="m-0 rounded-xl bg-soft p-3 text-sm">
          {t(state.info as "checkEmail")}
        </p>
      ) : null}
      {mode === "signUp" ? (
        <p className="m-0 text-[13px] text-muted">
          {tl.rich("agreeSignup", {
            terms: (c) => (
              <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-brand underline underline-offset-2">
                {c}
              </a>
            ),
            privacy: (c) => (
              <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-brand underline underline-offset-2">
                {c}
              </a>
            ),
          })}
        </p>
      ) : null}
      <button className="btn min-h-14 text-lg" disabled={pending}>
        {t(mode === "signIn" ? "signIn" : "signUp")}
      </button>
      <p className="m-0 text-sm text-muted">
        {mode === "signIn" ? t("noAccount") : t("haveAccount")}{" "}
        <Link className="font-bold text-brand" href={mode === "signIn" ? "/signup" : "/login"}>
          {mode === "signIn" ? t("signUp") : t("signIn")}
        </Link>
      </p>
    </form>
  );
}
