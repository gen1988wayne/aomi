import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/modules/tenancy/data";
import { ResetForm } from "../PasswordForms";

/** Reached from the reset email (which signs this browser in for a moment). */
export default async function ResetPasswordPage() {
  const user = await getCurrentUser();
  if (!user) {
    const t = await getTranslations("auth");
    return (
      <section className="card flex flex-col gap-3">
        <h1 className="text-2xl font-extrabold">{t("errors.resetLink")}</h1>
        <Link href="/forgot-password" className="btn self-start">
          {t("sendLink")}
        </Link>
      </section>
    );
  }
  return <ResetForm email={user.email ?? ""} />;
}
