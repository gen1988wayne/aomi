"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useRef } from "react";
import type { AuthState } from "./actions";

const REMEMBER_KEY = "aomi_login";

type Props = {
  mode: "signIn" | "signUp";
  action: (prev: AuthState, fd: FormData) => Promise<AuthState>;
  next?: string;
  /** Where this login leads: the owner's Backend Portal or the café screen. */
  area?: "portal" | "cafe";
};

export function AuthForm({ mode, action, next, area = "portal" }: Props) {
  const t = useTranslations("auth");
  const tl = useTranslations("legal");
  const [state, formAction, pending] = useActionState(action, {});
  const loginRef = useRef<HTMLInputElement>(null);
  // This device remembers the phone number used last time.
  useEffect(() => {
    const el = loginRef.current;
    if (el && !el.value && mode === "signIn") el.value = localStorage.getItem(REMEMBER_KEY) ?? "";
  }, [mode]);
  return (
    <form
      action={formAction}
      onSubmit={() => {
        const v = loginRef.current?.value.trim();
        if (v) localStorage.setItem(REMEMBER_KEY, v);
      }}
      className="card flex flex-col gap-3"
    >
      {mode === "signIn" && area === "cafe" ? (
        <>
          <span className="text-xs font-extrabold tracking-wide text-brand uppercase">☕ AOMI Eats</span>
          <h1 className="text-2xl font-extrabold">{t("cafeTitle")}</h1>
        </>
      ) : (
        <>
          <span className="text-xs font-extrabold tracking-wide text-brand uppercase">🔐 {t("portalName")}</span>
          <h1 className="text-2xl font-extrabold">{t(mode === "signIn" ? "signInTitle" : "signUpTitle")}</h1>
        </>
      )}
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {mode === "signUp" ? (
        <label className="field">
          {t("name")}
          <input className="inp" name="name" autoComplete="name" required maxLength={60} defaultValue={state.name} />
        </label>
      ) : null}
      <label className="field">
        {t(mode === "signIn" ? "phoneOrEmail" : "phone")}
        <input
          ref={loginRef}
          className="inp"
          name="login"
          type={mode === "signIn" ? "text" : "tel"}
          inputMode={mode === "signIn" ? "text" : "tel"}
          autoComplete={mode === "signIn" ? "username" : "tel"}
          placeholder="012-345 6789"
          required
          defaultValue={state.login}
          data-testid="login-phone"
        />
        {mode === "signIn" ? <span className="text-xs font-normal">{t("phoneOrEmailHint")}</span> : null}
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
      {mode === "signUp" ? (
        <label className="field">
          {t("emailOptional")}
          <input className="inp" name="email" type="email" autoComplete="email" defaultValue={state.email} />
          <span className="text-xs font-normal">{t("emailOptionalHint")}</span>
        </label>
      ) : (
        <p className="m-0 text-xs text-muted">{t("remembered")}</p>
      )}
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
      {mode === "signIn" ? (
        <Link className="text-sm font-bold text-brand" href={area === "cafe" ? "/login?next=/portal" : "/login?next=/app"} data-testid="other-login">
          {area === "cafe" ? `🔐 ${t("toPortal")}` : `☕ ${t("toCafe")}`} →
        </Link>
      ) : null}
      <p className="m-0 text-sm text-muted">
        {mode === "signIn" ? t("noAccount") : t("haveAccount")}{" "}
        <Link className="font-bold text-brand" href={mode === "signIn" ? "/signup" : "/login"}>
          {mode === "signIn" ? t("signUp") : t("signIn")}
        </Link>
      </p>
    </form>
  );
}
