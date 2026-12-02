import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requirePortal } from "@/modules/accounts/portal-access";
import { AccountForms } from "./AccountForms";

/** Logins: the business login (email + password) and where to change IDs and PINs. */
export default async function AccountPage() {
  const { email, portal, businesses } = await requirePortal("/portal/account", { ownerOnly: true });
  const t = await getTranslations("portal.account");
  const outlet = businesses[0]?.outlets[0];
  return (
    <main className="mx-auto flex w-full max-w-[1320px] flex-col gap-4 px-[max(3vw,14px)] py-6">
      <div>
        <h1 className="mb-1 text-2xl font-extrabold">👤 {t("title")}</h1>
        <p className="m-0 text-muted">{t("lead")}</p>
      </div>
      <section className="card flex max-w-[640px] flex-col gap-2">
        <h2 className="text-lg font-bold">☕ {t("businessLogin")}</h2>
        <p className="m-0 text-sm">
          {t("email")}: <b data-testid="business-email">{email}</b>
        </p>
        <p className="m-0 text-sm text-muted">{t("businessLoginHint")}</p>
      </section>
      <section className="card flex max-w-[640px] flex-col gap-2">
        <h2 className="text-lg font-bold">🔢 {t("portalLogin")}</h2>
        <p className="m-0 text-sm">{t("youAre", { name: portal.name })}</p>
        <p className="m-0 text-sm text-muted">{t("portalLoginHint")}</p>
        {outlet ? (
          <Link href={`/portal/o/${outlet.id}/settings?s=staff`} className="btn btn-sec self-start">
            👥 {t("openStaff")}
          </Link>
        ) : null}
      </section>
      <AccountForms />
    </main>
  );
}
