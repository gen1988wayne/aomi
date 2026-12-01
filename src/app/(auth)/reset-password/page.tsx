import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ResetForm } from "../PasswordForms";
import { setNewPassword } from "../actions";

/** Reached from the reset email (the callback signed this browser in). */
export default async function ResetPasswordPage() {
  const supabase = await createClient();
  const { data } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
  if (!data.user) redirect("/forgot?expired=1");
  return <ResetForm action={setNewPassword} />;
}
