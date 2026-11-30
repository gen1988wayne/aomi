import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { createClient } from "@/lib/supabase/server";
import { readFeatures } from "@/modules/features/features";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { MembersView, type MemberRow } from "./MembersView";
import QRCode from "qrcode";
import { siteOrigin } from "@/lib/site";

export default async function MembersPage({ params, searchParams }: PageProps<"/app/o/[outletId]/members">) {
  const { outletId } = await params;
  const q = String((await searchParams).q ?? "").trim().slice(0, 40);
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "outlet.settings")) notFound();
  const db = (await createClient())!;
  let list = db
    .from("members")
    .select("id, name, phone, birthday, points, stamps, visits, last_visit_at, marketing_ok, created_at")
    .eq("business_id", ctx.business.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (q) {
    const digits = q.replace(/\D/g, "");
    const safe = q.replace(/[%,()]/g, "");
    list = digits.length >= 3 ? list.or(`phone.ilike.%${digits.replace(/^0/, "")}%,name.ilike.%${safe}%`) : list.ilike("name", `%${safe}%`);
  }
  const [members, total, vouchers, outlet, loyalty] = await Promise.all([
    list,
    db.from("members").select("id", { count: "exact", head: true }).eq("business_id", ctx.business.id),
    db.from("vouchers").select("id, name, source").eq("business_id", ctx.business.id).eq("active", true).order("name"),
    db.from("outlets").select("features").eq("id", outletId).single(),
    db.from("loyalty_settings").select("points_on, stamps_on, stamps_needed").eq("business_id", ctx.business.id).maybeSingle(),
  ]);
  const t = await getTranslations("members");
  const joinLink = `${await siteOrigin()}/member/${outletId}`;
  const joinSvg = await QRCode.toString(joinLink, { type: "svg", margin: 1 });
  const rows: MemberRow[] = (members.data ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    phone: m.phone,
    birthday: m.birthday,
    points: m.points,
    stamps: m.stamps,
    visits: m.visits,
    lastVisitAt: m.last_visit_at,
    marketingOk: m.marketing_ok,
    joinedAt: m.created_at,
  }));
  return (
    <>
      <ScreenHead title={t("title")} topic="members" outlet={outletId} />
      <MembersView
        outletId={outletId}
        rows={rows}
        total={total.count ?? 0}
        query={q}
        vouchers={vouchers.data ?? []}
        featureOn={readFeatures(outlet.data?.features).members}
        stamps={loyalty.data?.stamps_on ? loyalty.data.stamps_needed : null}
        joinLink={joinLink}
        joinSvg={joinSvg}
      />
    </>
  );
}
