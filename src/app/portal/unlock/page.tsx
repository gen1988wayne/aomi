import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser, listMyBusinesses } from "@/modules/tenancy/data";
import { CreateOwnerForm, UnlockForm } from "./UnlockForms";

/** "Enter your ID and PIN" (or, the first time, "Create your Owner ID and PIN"). */
export default async function PortalUnlockPage({ searchParams }: PageProps<"/portal/unlock">) {
  const next = String((await searchParams).next ?? "/portal");
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (isCrewOnlyEmail(user.email)) redirect("/crew");
  const businesses = await listMyBusinesses(user.id);
  if (businesses.length === 0) redirect("/onboarding");
  const t = await getTranslations("unlock");
  // First time: an owned business whose owner has no ID yet.
  const owned = businesses.filter((b) => b.role === "owner");
  let firstFor: { id: string; name: string } | null = null;
  if (owned.length) {
    const { data } = await (await createClient())!.from("business_members").select("business_id, staff_code").eq("user_id", user.id).in("business_id", owned.map((b) => b.id));
    const missing = owned.find((b) => !(data ?? []).find((r) => r.business_id === b.id)?.staff_code);
    if (missing) firstFor = { id: missing.id, name: missing.name };
  }
  const { data: profile } = await createAdminClient()!.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  const isDemo = businesses.some((b) => b.isDemo);
  return (
    <main className="mx-auto flex w-full max-w-md grow flex-col justify-center gap-4 px-4 py-10">
      {firstFor ? (
        <CreateOwnerForm businessId={firstFor.id} businessName={firstFor.name} defaultName={profile?.display_name ?? ""} next={next} />
      ) : (
        <UnlockForm next={next} login={user.email ?? ""} demoHint={isDemo ? t("demoHint") : null} />
      )}
    </main>
  );
}
