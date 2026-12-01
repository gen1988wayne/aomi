import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { formatPhone, isPhoneOnlyEmail } from "@/modules/accounts/phone";
import { requirePortal } from "@/modules/accounts/portal-access";
import { AccountForms } from "./AccountForms";

/** The owner's own login: name, phone number (the portal login) and password. */
export default async function AccountPage() {
  const { userId, email } = await requirePortal("/portal/account");
  const t = await getTranslations("portal.account");
  const { data } = await (await createClient())!.from("profiles").select("display_name, phone").eq("id", userId).maybeSingle();
  return (
    <main className="mx-auto w-full max-w-[1320px] px-[max(3vw,14px)] py-6">
      <h1 className="mb-1 text-2xl font-extrabold">👤 {t("title")}</h1>
      <p className="m-0 mb-5 text-muted">{t("lead")}</p>
      <AccountForms name={data?.display_name ?? ""} phone={formatPhone(data?.phone)} email={isPhoneOnlyEmail(email) ? null : email} />
    </main>
  );
}
