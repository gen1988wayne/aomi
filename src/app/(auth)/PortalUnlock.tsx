"use client";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { switchAccount, unlockPortal, type AuthState } from "./actions";

/** "Type your password to open the Backend Portal" for someone already signed in. */
export function PortalUnlock({ name, login, next }: { name: string; login: string; next: string }) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState<AuthState, FormData>(unlockPortal, {});
  return (
    <div className="card flex flex-col gap-3" data-testid="portal-unlock">
      <span className="text-xs font-extrabold tracking-wide text-brand uppercase">🔐 {t("portalName")}</span>
      <h1 className="text-2xl font-extrabold">{t("unlockTitle", { name })}</h1>
      <p className="m-0 text-muted">{t("unlockWhy")}</p>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="next" value={next} />
        <div className="rounded-xl bg-soft px-3 py-2 text-sm">
          {t("signedInAs")} <b>{login}</b>
        </div>
        <label className="field">
          {t("password")}
          <input className="inp" name="password" type="password" autoComplete="current-password" required autoFocus />
        </label>
        {state.error ? (
          <p role="alert" className="m-0 font-semibold text-bad">
            {t(`errors.${state.error}` as "errors.generic")}
          </p>
        ) : null}
        <button className="btn min-h-14 text-lg" disabled={pending}>
          {t("unlock")}
        </button>
        <p className="m-0 text-xs text-muted">{t("unlockOnce")}</p>
      </form>
      <form action={switchAccount}>
        <input type="hidden" name="next" value={next} />
        <button className="text-sm font-bold text-brand">{t("notYou")}</button>
      </form>
    </div>
  );
}
