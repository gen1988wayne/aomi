import { TopBar } from "@/components/TopBar";
import { OnboardingForm } from "./OnboardingForm";

export default function OnboardingPage() {
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-lg px-4 py-10">
        <OnboardingForm />
      </main>
    </>
  );
}
