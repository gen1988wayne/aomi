"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Sign out this login and go to the login page, coming back to AOMI Admin. */
export async function switchToAdminLogin() {
  const supabase = await createClient();
  await supabase?.auth.signOut();
  redirect("/login?next=/admin");
}
