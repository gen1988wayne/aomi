import { createAdminClient } from "@/lib/supabase/admin";

// Uptime check for a monitor (e.g. UptimeRobot): 200 when the site and the
// database answer, 503 when the database does not. Reveals nothing private.
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let db = false;
  try {
    const admin = createAdminClient();
    if (admin) {
      const { error } = await admin.from("platform_settings").select("key", { head: true, count: "exact" }).limit(1);
      db = !error;
    }
  } catch {
    db = false;
  }
  return Response.json(
    { ok: db, db, ms: Date.now() - started },
    { status: db ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
