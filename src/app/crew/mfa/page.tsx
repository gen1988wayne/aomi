import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getAdmin } from "@/modules/admin/access";
import { getCurrentUser } from "@/modules/tenancy/data";
import { CrewShell } from "../CrewShell";
import { crewLogout } from "../login/actions";
import { MfaForm } from "./MfaForm";

export const metadata: Metadata = { title: "AOMI Crew", robots: { index: false, follow: false } };

/** Two-step login for the AOMI crew: set up an authenticator app once, then enter its code each login. */
export default async function CrewMfaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/crew/login");
  const admin = await getAdmin();
  if (!admin) redirect("/crew/login");
  if (admin.mustChangePassword) redirect("/crew/password");
  if (admin.mfa === "done") redirect("/crew");
  const t = await getTranslations("adminMfa");
  return (
    <CrewShell>
      <h1 className="text-xl font-extrabold">{t(admin.mfa === "setup" ? "setupTitle" : "verifyTitle")}</h1>
      <p className="m-0 text-sm text-white/70">
        {t("signedInAs")} <b>{admin.name}</b>
      </p>
      <MfaForm mode={admin.mfa} />
      <form action={crewLogout}>
        <button className="text-sm font-bold text-white/60 underline">{t("otherAccount")}</button>
      </form>
    </CrewShell>
  );
}
