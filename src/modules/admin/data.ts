import "server-only";
import { formatPhone, isPhoneOnlyEmail } from "@/modules/accounts/phone";
import { createAdminClient } from "@/lib/supabase/admin";
import { readFeatures, type Features } from "@/modules/features/features";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";
import { addonInForce } from "./roles";

const db = () => createAdminClient()!;

export type Overview = {
  businesses: number;
  suspended: number;
  newThisWeek: number;
  outlets: number;
  activeOutlets7d: number;
  ordersToday: number;
  salesToday: number;
  sales30d: number;
  members: number;
  paidAddons: number;
  adminAddons: number;
  proOutlets: number;
  trialsEnding7d: number;
};

export async function loadOverview(): Promise<Overview> {
  const { data, error } = await db().rpc("admin_overview", {
    p_tz: "Asia/Kuala_Lumpur",
  });
  if (error) throw error;
  return data as Overview;
}

export type Addon = {
  addon: string;
  status: string;
  currentPeriodEnd: string | null;
  source: string;
  note: string | null;
  updatedAt: string;
};

export type Stats = {
  outlets: number;
  orders30d: number;
  sales30d: number;
  lastOrderAt: string | null;
  members: number;
  tables: number;
  menuItems: number;
};

export type BusinessRow = {
  id: string;
  name: string;
  createdAt: string;
  isDemo: boolean;
  suspended: boolean;
  ownerEmail: string;
  /** "all_in_pro" | number of single add-ons in force | 0 (free). */
  plan: { pro: boolean; addons: number; trial: boolean };
  stats: Stats;
};

const emptyStats: Stats = {
  outlets: 0,
  orders30d: 0,
  sales30d: 0,
  lastOrderAt: null,
  members: 0,
  tables: 0,
  menuItems: 0,
};

async function statsFor(ids: string[]): Promise<Map<string, Stats>> {
  if (!ids.length) return new Map();
  const { data } = await db().rpc("admin_business_stats", {
    p_businesses: ids,
  });
  type R = {
    business_id: string;
    outlets: number;
    orders30d: number;
    sales30d: number;
    last_order_at: string | null;
    members: number;
    tables: number;
    menu_items: number;
  };
  return new Map(
    ((data ?? []) as R[]).map((r) => [
      r.business_id,
      {
        outlets: r.outlets,
        orders30d: r.orders30d,
        sales30d: Number(r.sales30d),
        lastOrderAt: r.last_order_at,
        members: r.members,
        tables: r.tables,
        menuItems: r.menu_items,
      },
    ]),
  );
}

/** Login names for user ids: the email, or the phone number for phone-only owners (a handful per page). */
async function emailsFor(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  const { data: phones } = await db().from("profiles").select("id, phone").in("id", unique.length ? unique : ["00000000-0000-0000-0000-000000000000"]);
  const phoneOf = new Map((phones ?? []).map((p) => [p.id as string, p.phone as string | null]));
  await Promise.all(
    unique.map(async (id) => {
      const { data } = await db().auth.admin.getUserById(id);
      const email = data.user?.email;
      if (email) out.set(id, isPhoneOnlyEmail(email) ? formatPhone(phoneOf.get(id)) || "📱" : email);
    }),
  );
  return out;
}

/** Find a login by email (scans pages of users; fine while AOMI has thousands, not millions). */
export async function findUserByEmail(
  email: string,
): Promise<{ id: string; email: string } | null> {
  const want = email.trim().toLowerCase();
  for (let page = 1; page <= 50; page++) {
    const { data } = await db().auth.admin.listUsers({ page, perPage: 200 });
    const u = data.users.find((x) => (x.email ?? "").toLowerCase() === want);
    if (u) return { id: u.id, email: u.email ?? want };
    if (data.users.length < 200) break;
  }
  return null;
}

export type BusinessFilter =
  | "all"
  | "pro"
  | "paid"
  | "free"
  | "suspended"
  | "demo";

/** Businesses for the list: search by business name or owner email, newest first. */
export async function listBusinesses(
  q: string,
  filter: BusinessFilter,
): Promise<BusinessRow[]> {
  let query = db()
    .from("businesses")
    .select("id, name, created_at, created_by, is_demo, suspended_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const term = q.trim();
  if (term.includes("@")) {
    const u = await findUserByEmail(term);
    if (!u) return [];
    const { data: m } = await db()
      .from("business_members")
      .select("business_id")
      .eq("user_id", u.id);
    const ids = (m ?? []).map((x) => x.business_id);
    if (!ids.length) return [];
    query = query.in("id", ids);
  } else if (term) {
    query = query.ilike("name", `%${term.replace(/[%,()]/g, "")}%`);
  }
  if (filter === "demo") query = query.eq("is_demo", true);
  else query = query.eq("is_demo", false);
  if (filter === "suspended") query = query.not("suspended_at", "is", null);
  const { data: rows, error } = await query;
  if (error) throw error;
  const ids = (rows ?? []).map((r) => r.id);
  const [stats, addons, emails] = await Promise.all([
    statsFor(ids),
    ids.length
      ? db()
          .from("outlet_addons")
          .select("business_id, addon, status, current_period_end")
          .in("business_id", ids)
      : Promise.resolve({ data: [] }),
    emailsFor(
      (rows ?? []).map((r) => r.created_by).filter(Boolean) as string[],
    ),
  ]);
  const list: BusinessRow[] = (rows ?? []).map((r) => {
    const mine = (
      (addons.data ?? []) as {
        business_id: string;
        addon: string;
        status: string;
        current_period_end: string | null;
      }[]
    ).filter(
      (a) =>
        a.business_id === r.id &&
        addonInForce({
          status: a.status,
          currentPeriodEnd: a.current_period_end,
        }),
    );
    return {
      id: r.id,
      name: r.name,
      createdAt: r.created_at,
      isDemo: r.is_demo,
      suspended: !!r.suspended_at,
      ownerEmail: (r.created_by && emails.get(r.created_by)) || "",
      plan: {
        pro: mine.some((a) => a.addon === "all_in_pro"),
        addons: mine.filter((a) => a.addon !== "all_in_pro").length,
        trial: mine.some((a) => a.status === "trialing"),
      },
      stats: stats.get(r.id) ?? emptyStats,
    };
  });
  if (filter === "pro") return list.filter((b) => b.plan.pro);
  if (filter === "paid")
    return list.filter((b) => b.plan.pro || b.plan.addons > 0);
  if (filter === "free")
    return list.filter((b) => !b.plan.pro && b.plan.addons === 0);
  return list;
}

export type BusinessDetail = {
  id: string;
  name: string;
  createdAt: string;
  isDemo: boolean;
  suspendedAt: string | null;
  suspendedReason: string | null;
  ownerEmail: string;
  staff: { userId: string; email: string; role: string }[];
  outlets: {
    id: string;
    name: string;
    currency: CurrencyCode;
    createdAt: string;
    features: Features;
    addons: Addon[];
  }[];
  stats: Stats;
  notes: { id: string; body: string; adminEmail: string; createdAt: string }[];
  audit: AuditRow[];
};

export type AuditRow = {
  id: number;
  adminEmail: string;
  action: string;
  businessId: string | null;
  businessName: string | null;
  outletId: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
};

export async function loadBusiness(id: string): Promise<BusinessDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data: b } = await db()
    .from("businesses")
    .select(
      "id, name, created_at, created_by, is_demo, suspended_at, suspended_reason",
    )
    .eq("id", id)
    .maybeSingle();
  if (!b) return null;
  const [outlets, addons, members, notes, auditRows, stats] = await Promise.all(
    [
      db()
        .from("outlets")
        .select("id, name, currency, created_at, features")
        .eq("business_id", id)
        .order("created_at"),
      db()
        .from("outlet_addons")
        .select(
          "outlet_id, addon, status, current_period_end, source, note, updated_at",
        )
        .eq("business_id", id),
      db()
        .from("business_members")
        .select("user_id, role")
        .eq("business_id", id)
        .order("created_at"),
      db()
        .from("admin_notes")
        .select("id, body, admin_email, created_at")
        .eq("business_id", id)
        .order("created_at", { ascending: false })
        .limit(50),
      loadAudit({ businessId: id, limit: 30 }),
      statsFor([id]),
    ],
  );
  const emails = await emailsFor([
    ...(members.data ?? []).map((m) => m.user_id),
    ...(b.created_by ? [b.created_by] : []),
  ]);
  return {
    id: b.id,
    name: b.name,
    createdAt: b.created_at,
    isDemo: b.is_demo,
    suspendedAt: b.suspended_at,
    suspendedReason: b.suspended_reason,
    ownerEmail: (b.created_by && emails.get(b.created_by)) || "",
    staff: (members.data ?? []).map((m) => ({
      userId: m.user_id,
      email: emails.get(m.user_id) ?? "",
      role: m.role,
    })),
    outlets: (outlets.data ?? []).map((o) => ({
      id: o.id,
      name: o.name,
      currency: isCurrencyCode(o.currency) ? o.currency : "MYR",
      createdAt: o.created_at,
      features: readFeatures(o.features),
      addons: (addons.data ?? [])
        .filter((a) => a.outlet_id === o.id)
        .map((a) => ({
          addon: a.addon,
          status: a.status,
          currentPeriodEnd: a.current_period_end,
          source: a.source,
          note: a.note,
          updatedAt: a.updated_at,
        })),
    })),
    stats: stats.get(id) ?? emptyStats,
    notes: (notes.data ?? []).map((n) => ({
      id: n.id,
      body: n.body,
      adminEmail: n.admin_email,
      createdAt: n.created_at,
    })),
    audit: auditRows,
  };
}

export async function loadAudit(
  opts: { businessId?: string; limit?: number } = {},
): Promise<AuditRow[]> {
  let q = db()
    .from("admin_audit")
    .select(
      "id, admin_email, action, business_id, outlet_id, detail, created_at, businesses ( name )",
    )
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 200);
  if (opts.businessId) q = q.eq("business_id", opts.businessId);
  const { data } = await q;
  return (data ?? []).map((r) => ({
    id: r.id,
    adminEmail: r.admin_email,
    action: r.action,
    businessId: r.business_id,
    businessName:
      (r.businesses as unknown as { name: string } | null)?.name ?? null,
    outletId: r.outlet_id,
    detail: (r.detail as Record<string, unknown>) ?? {},
    createdAt: r.created_at,
  }));
}

export type TeamMember = {
  userId: string;
  /** Login shown to the founder: the crew ID, or the email for email logins. */
  login: string;
  crewId: string | null;
  name: string;
  isFounder: boolean;
  permissions: string[];
  disabled: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  /** Has a verified authenticator app (two-step login). */
  twoStep: boolean;
};

export async function loadTeam(): Promise<TeamMember[]> {
  const { data } = await db()
    .from("platform_admins")
    .select("user_id, is_founder, permissions, display_name, crew_id, disabled_at, locked_until, last_login_at, created_at")
    .order("created_at");
  const rows = data ?? [];
  const emails = await emailsFor(rows.filter((r) => !r.crew_id).map((r) => r.user_id));
  const twoStep = new Map<string, boolean>();
  await Promise.all(
    rows.map(async (r) => {
      const { data: f } = await db().auth.admin.mfa.listFactors({ userId: r.user_id });
      twoStep.set(r.user_id, (f?.factors ?? []).some((x) => x.status === "verified"));
    }),
  );
  return rows
    .map((r) => ({
      userId: r.user_id,
      login: r.crew_id ?? emails.get(r.user_id) ?? "",
      crewId: r.crew_id,
      name: r.display_name ?? "",
      isFounder: r.is_founder,
      permissions: r.permissions ?? [],
      disabled: !!r.disabled_at,
      lockedUntil: r.locked_until && new Date(r.locked_until) > new Date() ? r.locked_until : null,
      lastLoginAt: r.last_login_at,
      createdAt: r.created_at,
      twoStep: twoStep.get(r.user_id) ?? false,
    }))
    .sort((x, y) => Number(y.isFounder) - Number(x.isFounder));
}

export type OwnerVoice = {
  features: { id: string; outletsOn: number | null; outletsTotal: number; up: number; down: number }[];
  messages: { id: string; businessName: string | null; email: string; rating: number | null; message: string; page: string; createdAt: string }[];
};

export type AiQuestionsSummary = {
  today: number;
  week: number;
  handoffs: number;
  /** Screens asked about most this week. */
  screens: { screen: string; count: number }[];
  recent: { id: string; businessName: string | null; question: string; screen: string; handoff: boolean; createdAt: string }[];
};

/** AOMI Crew → Owner voice: what owners ask AOMI AI (demo left out). */
export async function loadAiQuestions(): Promise<AiQuestionsSummary> {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const { data } = await db()
    .from("ai_questions")
    .select("id, question, screen, handoff, created_at, businesses!inner ( name, is_demo )")
    .eq("businesses.is_demo", false)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1000);
  type R = { id: string; question: string; screen: string; handoff: boolean; created_at: string; businesses: { name: string } | null };
  const rows = (data ?? []) as unknown as R[];
  const dayAgo = Date.now() - 86400_000;
  const by = new Map<string, number>();
  for (const r of rows) {
    const s = (r.screen || "home").split("?")[0];
    by.set(s, (by.get(s) ?? 0) + 1);
  }
  return {
    today: rows.filter((r) => Date.parse(r.created_at) > dayAgo).length,
    week: rows.length,
    handoffs: rows.filter((r) => r.handoff).length,
    screens: [...by].map(([screen, count]) => ({ screen, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    recent: rows.slice(0, 60).map((r) => ({ id: r.id, businessName: r.businesses?.name ?? null, question: r.question, screen: r.screen, handoff: r.handoff, createdAt: r.created_at })),
  };
}

/** What owners think: feature switches across cafés, 👍 / 👎 per feature, and "Tell AOMI" messages (demo left out). */
export async function loadOwnerVoice(catalogIds: readonly string[]): Promise<OwnerVoice> {
  const [adoption, votes, msgs] = await Promise.all([
    db().rpc("feature_adoption"),
    db().from("feature_votes").select("feature, vote, businesses!inner ( is_demo )").eq("businesses.is_demo", false),
    db().from("app_feedback").select("id, user_id, rating, message, page, created_at, businesses ( name, is_demo )").order("created_at", { ascending: false }).limit(200),
  ]);
  const ad = new Map(((adoption.data ?? []) as { feature: string; outlets_on: number; outlets_total: number }[]).map((r) => [r.feature, r]));
  const total = ((adoption.data ?? []) as { outlets_total: number }[])[0]?.outlets_total ?? 0;
  const tally = new Map<string, { up: number; down: number }>();
  for (const v of (votes.data ?? []) as { feature: string; vote: number }[]) {
    const x = tally.get(v.feature) ?? { up: 0, down: 0 };
    if (v.vote > 0) x.up++;
    else x.down++;
    tally.set(v.feature, x);
  }
  type M = { id: string; user_id: string; rating: number | null; message: string; page: string; created_at: string; businesses: { name: string; is_demo: boolean } | null };
  const rows = ((msgs.data ?? []) as unknown as M[]).filter((m) => !m.businesses?.is_demo);
  const emails = await emailsFor(rows.map((m) => m.user_id));
  return {
    features: catalogIds.map((id) => ({ id, outletsOn: ad.get(id)?.outlets_on ?? null, outletsTotal: total, up: tally.get(id)?.up ?? 0, down: tally.get(id)?.down ?? 0 })),
    messages: rows.map((m) => ({ id: m.id, businessName: m.businesses?.name ?? null, email: emails.get(m.user_id) ?? "", rating: m.rating, message: m.message, page: m.page, createdAt: m.created_at })),
  };
}
