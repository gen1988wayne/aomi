import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { switchAccount } from "./actions";

/**
 * Someone is already logged in on this browser: say who, and offer to go on
 * or to log in with another account (never jump somewhere unexpected).
 */
export async function SignedInCard({ login, continueTo, hasCafe, next }: { login: string; continueTo: string; hasCafe: boolean; next: string }) {
  const t = await getTranslations("auth");
  return (
    <section className="card flex flex-col gap-3" data-testid="signed-in-card">
      <span className="text-xs font-extrabold tracking-wide text-brand uppercase">☕ AOMI Eats</span>
      <h1 className="text-2xl font-extrabold">{t("alreadyTitle")}</h1>
      <div className="rounded-xl bg-soft px-3 py-2 text-sm">
        {t("signedInAs")} <b data-testid="signed-in-as">{login}</b>
      </div>
      {!hasCafe ? <p className="m-0 text-sm text-muted">{t("noCafeYet")}</p> : null}
      <form action={switchAccount}>
        <input type="hidden" name="next" value={next} />
        <button className={`btn min-h-14 w-full text-lg ${hasCafe ? "btn-sec" : ""}`} data-testid="switch-account">
          {t("otherAccount")}
        </button>
      </form>
      <Link href={continueTo} className={`btn min-h-14 text-lg ${hasCafe ? "" : "btn-sec"}`} data-testid="continue">
        {hasCafe ? t("continueCafe") : t("setUpCafe")}
      </Link>
    </section>
  );
}
