import { notFound } from "next/navigation";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { createClient } from "@/lib/supabase/server";
import { readFeatures } from "@/modules/features/features";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { MembersView, type MemberRow } from "./MembersView";
import QRCode from "qrcode";
import { siteOrigin } from "@/lib/site";
import { BirthdaysView, type BirthdayRow } from "./BirthdaysView";
import { PlanLock } from "@/components/PlanLock";
import { businessHas, getPlans } from "@/modules/plans/server";

export default async function MembersPage({ params, searchParams }: PageProps<"/app/o/[outletId]/members">) {
  const { outletId } = await params;
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim().slice(0, 40);
  const view = sp.v === "birthdays" ? "birthdays" : "all";
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "outlet.settings")) notFound();
  const db = (await createClient())!;
  const t0 = await getTranslations("members");
  const tabs = (
    <nav aria-label={t0("views")} className="mb-4 flex gap-1 rounded-xl bg-soft p-1 sm:w-fit">
      {(["all", "birthdays"] as const).map((v) => (
        <Link
          key={v}
          href={v === "all" ? "?" : "?v=birthdays"}
          aria-current={view === v ? "page" : undefined}
          className={`min-h-10 grow rounded-[9px] px-3.5 py-2 text-center text-[15px] font-bold sm:grow-0 ${view === v ? "bg-card text-ink shadow" : "text-muted"}`}
        >
          {v === "all" ? t0("allMembers") : `🎂 ${t0("birthdays.title")}`}
        </Link>
      ))}
    </nav>
  );
  const crm = await businessHas(ctx.business.id, "crm_vouchers");
  if (view === "birthdays" && !crm) {
    return (
      <>
        <ScreenHead title={t0("title")} topic="birthdays" outlet={outletId} />
        {tabs}
        <PlanLock addon="crm_vouchers" plans={await getPlans()} />
      </>
    );
  }
  if (view === "birthdays") {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
    const month = Number(today.slice(5, 7));
    const next = (month % 12) + 1;
    const year = Number(today.slice(0, 4));
    const [a, b, ls, bv, origin] = await Promise.all([
      db.rpc("birthday_members", { p_business: ctx.business.id, p_month: month }),
      db.rpc("birthday_members", { p_business: ctx.business.id, p_month: next }),
      db.from("loyalty_settings").select("birthday_message").eq("business_id", ctx.business.id).maybeSingle(),
      db.from("vouchers").select("name").eq("business_id", ctx.business.id).eq("source", "birthday").eq("active", true).order("created_at").limit(1).maybeSingle(),
      siteOrigin(),
    ]);
    type R = { id: string; name: string; phone: string; birthday: string; marketing_ok: boolean; sent_this_year: boolean; voucher_this_year: boolean };
    const toRow = (r: R): BirthdayRow => ({ id: r.id, name: r.name, phone: r.phone, birthday: r.birthday, marketingOk: r.marketing_ok, sentThisYear: r.sent_this_year, voucherThisYear: r.voucher_this_year });
    const fmt = await getFormatter();
    const monthName = (m: number, y: number) => fmt.dateTime(new Date(Date.UTC(y, m - 1, 15)), { month: "long", timeZone: "UTC" });
    return (
      <>
        <ScreenHead title={t0("title")} topic="birthdays" outlet={outletId} />
        {tabs}
        <BirthdaysView
          outletId={outletId}
          thisMonth={((a.data ?? []) as R[]).map(toRow)}
          nextMonth={((b.data ?? []) as R[]).map(toRow)}
          monthNames={[monthName(month, year), monthName(next, next === 1 ? year + 1 : year)]}
          today={today.slice(5)}
          savedMessage={(ls.data as { birthday_message?: string } | null)?.birthday_message ?? ""}
          defaultMessage={t0.raw(bv.data ? "birthdays.standard" : "birthdays.standardNoVoucher") as string}
          cafe={ctx.business.name}
          voucherName={bv.data?.name ?? null}
          link={`${origin}/member/${outletId}`}
        />
      </>
    );
  }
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
      {tabs}
      <MembersView
        outletId={outletId}
        rows={rows}
        total={total.count ?? 0}
        query={q}
        vouchers={crm ? (vouchers.data ?? []) : []}
        featureOn={readFeatures(outlet.data?.features).members}
        stamps={loyalty.data?.stamps_on ? loyalty.data.stamps_needed : null}
        joinLink={joinLink}
        joinSvg={joinSvg}
      />
    </>
  );
}
