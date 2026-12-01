import { redirect } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser } from "@/modules/tenancy/data";
import { OnboardingForm } from "./OnboardingForm";

export default async function OnboardingPage() {
  // AOMI crew logins have no café to set up.
  if (isCrewOnlyEmail((await getCurrentUser())?.email)) redirect("/crew");
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-lg px-4 py-10">
        <OnboardingForm />
      </main>
    </>
  );
}
