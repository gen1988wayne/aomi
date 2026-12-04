import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>;

/**
 * Names of staff for shift banners and reports: their profile name, or their
 * Staff ID when they have no name (e.g. the demo owner "demo").
 */
export async function loadStaffNames(db: Db, ids: readonly (string | null | undefined)[]): Promise<(id: string | null | undefined) => string | null> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return () => null;
  const [profiles, members] = await Promise.all([
    db.from("profiles").select("id, display_name").in("id", want),
    db.from("business_members").select("user_id, staff_code").in("user_id", want),
  ]);
  return (id) => {
    if (!id) return null;
    const name = (profiles.data ?? []).find((p) => p.id === id)?.display_name?.trim();
    return name || (members.data ?? []).find((m) => m.user_id === id)?.staff_code || null;
  };
}
