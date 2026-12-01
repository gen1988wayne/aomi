import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { getAdmin } from "@/modules/admin/access";
import { getCurrentUser } from "@/modules/tenancy/data";
import { switchToAdminLogin } from "../admin-access/actions";
import { MfaForm } from "./MfaForm";

export const metadata: Metadata = { title: "AOMI Admin", robots: { index: false } };

/** Two-step login for the AOMI team: set up an authenticator app once, then enter its code each login. */
export default async function AdminMfaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  const admin = await getAdmin();
  if (!admin) redirect("/admin-access");
  if (admin.mfa === "done") redirect("/admin");
  const t = await getTranslations("adminMfa");
  return (
    <>
      <TopBar />
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10">
        <h1 className="text-2xl font-extrabold">{t(admin.mfa === "setup" ? "setupTitle" : "verifyTitle")}</h1>
        <p className="m-0 text-sm text-muted">
          {t("signedInAs")} <b>{admin.email}</b>
        </p>
        <MfaForm mode={admin.mfa} />
        <form action={switchToAdminLogin}>
          <button className="text-sm font-bold text-muted underline">{t("otherAccount")}</button>
        </form>
      </main>
    </>
  );
}
