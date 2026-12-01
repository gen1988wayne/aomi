"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { startPortalSession } from "@/modules/accounts/portal";
import { DEMO_EMAIL, demoPassword, prepareDemo } from "@/modules/demo/account";

export type DemoState = { error?: string };

/** Sign this browser in to the shared demo cafe and open the cashier. */
export async function startDemo(): Promise<DemoState> {
  let outletId: string;
  try {
    outletId = await prepareDemo();
    const supabase = await createClient();
    if (!supabase) return { error: "failed" };
    await supabase.auth.signOut();
    const { data, error } = await supabase.auth.signInWithPassword({ email: DEMO_EMAIL, password: demoPassword() });
    if (error || !data.user) return { error: "failed" };
    // Visitors may look around the demo Backend Portal too.
    await startPortalSession(data.user.id);
  } catch {
    return { error: "failed" };
  }
  redirect(`/app/o/${outletId}/cashier`);
}
