import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { getAdmin } from "@/modules/admin/access";
import { getCurrentUser } from "@/modules/tenancy/data";
import { switchToAdminLogin } from "./actions";

export const metadata: Metadata = { title: "AOMI Admin", robots: { index: false } };

/** Signed in, but not on the AOMI team: say which login it is and offer to switch. */
export default async function AdminAccessPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  if (await getAdmin()) redirect("/admin");
  const t = await getTranslations("adminAccess");
  return (
    <>
      <TopBar />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-10">
        <h1 className="text-2xl font-extrabold">{t("title")}</h1>
        <p className="m-0">
          {t("signedInAs")} <b data-testid="signed-in-email">{user.email}</b>
        </p>
        <p className="m-0 text-muted">{t("text")}</p>
        <form action={switchToAdminLogin}>
          <button className="btn">{t("switch")}</button>
        </form>
      </main>
    </>
  );
}
