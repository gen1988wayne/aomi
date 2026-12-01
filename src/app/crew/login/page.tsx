import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getAdmin } from "@/modules/admin/access";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser } from "@/modules/tenancy/data";
import { CrewShell } from "../CrewShell";
import { CrewLoginForm } from "./CrewLoginForm";

export const metadata: Metadata = { title: "AOMI Crew", robots: { index: false, follow: false } };

/** AOMI Crew Log in (separate from the café login). */
export default async function CrewLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  if (user && (await getAdmin())) redirect("/crew");
  const t = await getTranslations("crew.login");
  // Signed in with a café login: say so (logging in here replaces it).
  const cafeLogin = user && !isCrewOnlyEmail(user.email) ? user.email : null;
  return (
    <CrewShell>
      <h1 className="text-xl font-extrabold">{t("title")}</h1>
      {sp.e === "notCrew" && cafeLogin ? (
        <p className="m-0 rounded-xl bg-white/10 p-3 text-sm" data-testid="not-crew">
          {t("notCrewSignedIn", { email: cafeLogin })}
        </p>
      ) : null}
      <CrewLoginForm />
    </CrewShell>
  );
}
