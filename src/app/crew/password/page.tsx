import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getAdmin } from "@/modules/admin/access";
import { CrewShell } from "../CrewShell";
import { PasswordForm } from "./PasswordForm";

export const metadata: Metadata = { title: "AOMI Crew", robots: { index: false, follow: false } };

/** First login with a temporary password: choose your own. */
export default async function CrewPasswordPage() {
  const admin = await getAdmin();
  if (!admin) redirect("/crew/login");
  if (!admin.mustChangePassword) redirect("/crew");
  const t = await getTranslations("crew.password");
  return (
    <CrewShell>
      <h1 className="text-xl font-extrabold">{t("title", { name: admin.name })}</h1>
      <p className="m-0 text-sm text-white/70">{t("hint")}</p>
      <PasswordForm />
    </CrewShell>
  );
}
