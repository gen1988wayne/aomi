"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DEMO_EMAIL, demoPassword, prepareDemo } from "@/modules/demo/account";
import { allowRateForIp } from "@/modules/security/rate-limit";

export type DemoState = { error?: string };

/** Sign this browser in to the shared demo cafe and open the cashier. */
export async function startDemo(): Promise<DemoState> {
  if (!(await allowRateForIp("demoIp"))) return { error: "tooMany" };
  let outletId: string;
  try {
    outletId = await prepareDemo();
    const supabase = await createClient();
    if (!supabase) return { error: "failed" };
    await supabase.auth.signOut();
    const { error } = await supabase.auth.signInWithPassword({ email: DEMO_EMAIL, password: demoPassword() });
    if (error) return { error: "failed" };
  } catch {
    return { error: "failed" };
  }
  redirect(`/app/o/${outletId}/cashier`);
}
