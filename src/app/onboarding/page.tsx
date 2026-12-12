import { redirect } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser } from "@/modules/tenancy/data";
import { OnboardingForm } from "./OnboardingForm";
import { getTranslations } from "next-intl/server";
import { switchAccount } from "@/app/(auth)/actions";
import { visitorCountry } from "@/modules/i18n/request";
import { currencyForCountry } from "@/modules/money";

export default async function OnboardingPage() {
  const user = await getCurrentUser();
  // AOMI crew logins have no café to set up.
  if (isCrewOnlyEmail(user?.email)) redirect("/crew");
  const t = await getTranslations("auth");
  const login = user?.email ?? "";
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-lg px-4 py-10">
        <OnboardingForm defaultCurrency={currencyForCountry(await visitorCountry())} />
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
