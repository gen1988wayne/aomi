import { redirect } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser } from "@/modules/tenancy/data";
import { OnboardingForm } from "./OnboardingForm";
import { getTranslations } from "next-intl/server";
import { switchAccount } from "@/app/(auth)/actions";
import { createClient } from "@/lib/supabase/server";
import { formatPhone, isPhoneOnlyEmail } from "@/modules/accounts/phone";

export default async function OnboardingPage() {
  const user = await getCurrentUser();
  // AOMI crew logins have no café to set up.
  if (isCrewOnlyEmail(user?.email)) redirect("/crew");
  const t = await getTranslations("auth");
  const { data } = user ? await (await createClient())!.from("profiles").select("phone").eq("id", user.id).maybeSingle() : { data: null };
  const login = formatPhone(data?.phone) || (isPhoneOnlyEmail(user?.email) ? "" : (user?.email ?? ""));
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-lg px-4 py-10">
        <OnboardingForm />
        {login ? (
          <form action={switchAccount} className="mt-4 text-center text-sm text-muted">
            <input type="hidden" name="next" value="/app" />
            {t("signedInAs")} <b>{login}</b> ·{" "}
            <button className="font-bold text-brand" data-testid="onboarding-switch">
              {t("otherAccount")}
            </button>
          </form>
        ) : null}
      </main>
    </>
  );
}
