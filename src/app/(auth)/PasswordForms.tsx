"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import type { AuthState } from "./actions";

type Action = (prev: AuthState, fd: FormData) => Promise<AuthState>;

function Messages({ state }: { state: AuthState }) {
  const t = useTranslations("auth");
  return (
    <>
      {state.error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {t(`errors.${state.error}` as "errors.generic")}
        </p>
      ) : null}
      {state.info ? (
        <p role="status" className="m-0 rounded-xl bg-soft p-3 text-sm">
          {t(state.info as "resetSent")}
        </p>
      ) : null}
    </>
  );
}

/** Step 1: type the email, get a reset link. */
export function ForgotForm({ action, expired }: { action: Action; expired: boolean }) {
  const t = useTranslations("auth");
  const [state, formAction, pending] = useActionState(action, expired ? { error: "linkExpired" } : {});
  return (
    <form action={formAction} className="card flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold">{t("forgotTitle")}</h1>
      <p className="m-0 text-sm text-muted">{t("forgotHint")}</p>
      <label className="field">
        {t("email")}
        <input className="inp" name="email" type="email" autoComplete="email" required defaultValue={state.email} />
      </label>
      <Messages state={state} />
      <button className="btn min-h-14 text-lg" disabled={pending}>
        {t("sendResetLink")}
      </button>
      <p className="m-0 text-sm text-muted">
        <Link className="font-bold text-brand" href="/login">
          {t("backToSignIn")}
        </Link>
      </p>
    </form>
  );
}

/** Step 2: opened from the email link (already signed in); choose a new password. */
export function ResetForm({ action }: { action: Action }) {
  const t = useTranslations("auth");
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="card flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold">{t("resetTitle")}</h1>
      <label className="field">
        {t("newPassword")}
        <input className="inp" name="password" type="password" minLength={8} required autoComplete="new-password" />
        <span className="text-xs font-normal">{t("passwordHint")}</span>
      </label>
      <label className="field">
        {t("confirmPassword")}
        <input className="inp" name="confirm" type="password" minLength={8} required autoComplete="new-password" />
      </label>
      <Messages state={state} />
      <button className="btn min-h-14 text-lg" disabled={pending}>
        {t("saveNewPassword")}
      </button>
    </form>
  );
}
