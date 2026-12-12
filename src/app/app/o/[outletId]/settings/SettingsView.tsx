import Link from "next/link";
import { redirect } from "next/navigation";
import { CAFE_SECTIONS, PORTAL_SECTIONS, settingsHref, type CafeSection, type PortalSection } from "@/modules/portal/links";
import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { createClient } from "@/lib/supabase/server";
import { ADDONS, billingCurrencyFor, type AddonId } from "@/config/pricing";
import { PlanLock } from "@/components/PlanLock";
import { businessHas, getPlans, outletHas } from "@/modules/plans/server";
import { ALWAYS_PAID } from "@/modules/plans/plans";
import type { PaymentMethod } from "@/modules/cashier/data";
import { bpToPercent, currencyOr } from "@/modules/money";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createdByBusiness } from "@/modules/staff/staff";
import { StaffSection, type StaffRow } from "./StaffSection";
import { FeaturesHub, type FeatureStatus } from "./FeaturesHub";
import { matchStyle } from "@/modules/features/presets";
import { BrandingForm, BusinessForm, CustomerLanguagesForm, DisplayForm, FeedbackForm, PaymentsForm, PickupForm, TaxesForm } from "./SettingsForms";
import { portalFor } from "@/modules/accounts/portal-access";
import QRCode from "qrcode";
import { siteOrigin } from "@/lib/site";
import { loadPickupConfig } from "@/modules/pickup/data";
import { pickupPath } from "@/modules/pickup/pickup";
import { scannerPath } from "@/modules/scanner/scanner";
import { ScannerSection, type ScannerRow } from "./ScannerSection";
import { PlanSection, type PlanPrices, type PlanRow } from "./PlanSection";
import { billingReady } from "@/modules/payments/stripe";
import { PrinterSetup } from "./PrinterSetup";
import { LoyaltySection, type VoucherType } from "./LoyaltySection";
import { SETTINGS_HELP } from "@/modules/help/topics";
import { readCustomerLanguages, readFeatures } from "@/modules/features/features";
import { PopupsSection, type PopupItem, type TemplateTexts } from "./PopupsSection";
import { loadPopups } from "@/modules/popups/data";
import { localDate, POPUP_PLACES, POPUP_TEMPLATES, runningPopups } from "@/modules/popups/popups";
import { localClock } from "@/modules/menu/schedule";
import { withFallback } from "@/modules/i18n/messages";
import { LOCALES } from "@/modules/i18n/config";
import { EinvoiceSection } from "./EinvoiceSection";
import { invoiceCountry, readSeller, recentMonths } from "@/modules/einvoice";

type Section = PortalSection | CafeSection;

/**
 * Settings, split in two: the café screen keeps what staff need at the counter
 * (printer, display, own PIN); everything that changes how the business runs
 * lives in the owner's Backend Portal. Old links to a section in the other
 * area are sent there.
 */
export async function SettingsView({ outletId, s, area, flash }: { outletId: string; s: unknown; area: "cafe" | "portal"; flash?: unknown }) {
  const SECTIONS: readonly Section[] = area === "portal" ? PORTAL_SECTIONS : CAFE_SECTIONS;
  const wanted = String(s ?? "");
  if (wanted && !(SECTIONS as readonly string[]).includes(wanted) && ([...PORTAL_SECTIONS, ...CAFE_SECTIONS] as readonly string[]).includes(wanted)) redirect(settingsHref(outletId, wanted));
  const section: Section = (SECTIONS as readonly string[]).includes(wanted) ? (wanted as Section) : SECTIONS[0];
  const ctx = await getOutletContext(outletId);
  const db = (await createClient())!;
  const [{ data: o, error }, { data: addons }] = await Promise.all([
    db
      .from("outlets")
      .select("name, currency, tax_name, sst_bp, service_charge_bp, cash_rounding, payment_methods, company_reg_no, sst_reg_no, address, phone, receipt_footer, brand_color, theme, logo_path, cover_path, voucher_paths, features, google_review_url, timezone, einvoice_on, einvoice_seller")
      .eq("id", outletId)
      .single(),
    db.from("outlet_addons").select("addon, status, current_period_end, cancel_at_period_end, source").eq("outlet_id", outletId),
  ]);
  if (error) throw error;
  const t = await getTranslations("settings");
  const plans = await getPlans();
  // In the portal, the person who opened it (owner or manager) decides; managers don't see Staff or Plan.
  const portal = area === "portal" ? await portalFor(ctx.business.id) : null;
  const isOwner = area === "portal" ? portal?.role === "owner" : can(ctx.role, "staff.manage");
  if (area === "portal" && !isOwner && (section === "staff" || section === "plan")) redirect(settingsHref(outletId, "business"));
  // Settings pages for features that are switched off stay out of the way (turn them on in Features).
  const feat = readFeatures(o.features);
  const hiddenWhenOff: Partial<Record<Section, boolean>> = { loyalty: !feat.members, feedback: !feat.feedback, scanner: !feat.phoneScanner };
  const sections = SECTIONS.filter((x) => (x !== "staff" || (isOwner && !ctx.business.isDemo)) && (x !== "plan" || isOwner) && (!hiddenWhenOff[x] || x === section));

  // Staff list (owners only): members + names (profiles) + login emails (admin).
  let staff: StaffRow[] = [];
  let pinOf = new Map<string, boolean>();
  let outlets: { id: string; name: string }[] = [];
  if (section === "staff" && isOwner) {
    const admin = createAdminClient();
    const [{ data: members }, { data: outs }] = await Promise.all([
      db.from("business_members").select("user_id, role, outlet_ids, staff_code").eq("business_id", ctx.business.id).order("created_at"),
      db.from("outlets").select("id, name").eq("business_id", ctx.business.id).order("created_at"),
    ]);
    outlets = outs ?? [];
    const ids = (members ?? []).map((m) => m.user_id);
    const { data: profiles } = await db.from("profiles").select("id, display_name").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
    staff = await Promise.all(
      (members ?? []).map(async (m) => {
        const u = admin ? (await admin.auth.admin.getUserById(m.user_id)).data.user : null;
        return {
          userId: m.user_id,
          name: profiles?.find((x) => x.id === m.user_id)?.display_name ?? "",
          email: u?.email ?? "",
          role: m.role,
          outletIds: m.outlet_ids,
          isMe: m.user_id === ctx.userId,
          hasPin: false,
          code: m.staff_code ?? "",
          createdHere: createdByBusiness(u?.app_metadata, ctx.business.id),
        };
      }),
    );
  }
  // Who has a PIN (the hashes never leave the database).
  if (section === "staff" && isOwner) {
    const { data: pins } = await db.rpc("staff_pins", { p_business: ctx.business.id });
    pinOf = new Map(((pins ?? []) as { user_id: string; has_pin: boolean }[]).map((r) => [r.user_id, r.has_pin]));
  }
  // Loyalty (members): points, stamp card and voucher types.
  let loyalty = { pointsOn: true, pointsPerUnit: 1, stampsOn: false, stampsNeeded: 10 };
  let voucherTypes: VoucherType[] = [];
  if (section === "loyalty") {
    const [ls, vs] = await Promise.all([
      db.from("loyalty_settings").select("points_on, points_per_unit, stamps_on, stamps_needed").eq("business_id", ctx.business.id).maybeSingle(),
      db.from("vouchers").select("id, name, kind, value, min_spend, source, points_cost, valid_days, active").eq("business_id", ctx.business.id).order("created_at"),
    ]);
    if (ls.data) loyalty = { pointsOn: ls.data.points_on, pointsPerUnit: ls.data.points_per_unit, stampsOn: ls.data.stamps_on, stampsNeeded: ls.data.stamps_needed };
    voucherTypes = (vs.data ?? []).map((v) => ({
      id: v.id,
      name: v.name,
      kind: v.kind === "percent" ? "percent" : "amount",
      value: v.value,
      minSpend: v.min_spend,
      source: v.source as VoucherType["source"],
      pointsCost: v.points_cost,
      validDays: v.valid_days,
      active: v.active,
    }));
  }
  // Self pickup: settings, plus the link and its QR code to print.
  let pickup: { config: Awaited<ReturnType<typeof loadPickupConfig>>; link: string; svg: string } | null = null;
  if (section === "pickup") {
    const link = `${await siteOrigin()}${pickupPath(outletId)}`;
    pickup = { config: await loadPickupConfig(outletId, db), link, svg: await QRCode.toString(link, { type: "svg", margin: 1 }) };
  }
  // Scanner phones: each with its pairing link and QR code.
  let phones: ScannerRow[] = [];
  if (section === "scanner") {
    const origin = await siteOrigin();
    const { data: rows } = await db.from("scanner_devices").select("id, name, token, last_seen_at").eq("outlet_id", outletId).order("created_at");
    phones = await Promise.all(
      (rows ?? []).map(async (r) => {
        const link = `${origin}${scannerPath(r.token)}`;
        return { id: r.id, name: r.name, link, svg: await QRCode.toString(link, { type: "svg", margin: 1 }), lastSeenAt: r.last_seen_at };
      }),
    );
  }
  // Features hub: what each feature is doing right now, and this person's 👍 / 👎.
  let hub: { statuses: Record<string, FeatureStatus>; votes: Record<string, number> } | null = null;
  if (section === "features") {
    const th = await getTranslations("settings.hub.note");
    const [ps, phones, screens, queues, promos, timed, votes, kiosks, pops] = await Promise.all([
      db.from("pickup_settings").select("enabled, pay_qr_path").eq("outlet_id", outletId).maybeSingle(),
      db.from("scanner_devices").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
      db.from("kitchen_screens").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
      db.from("queue_displays").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
      db.from("promotions").select("id", { count: "exact", head: true }).eq("outlet_id", outletId).eq("active", true),
      db.from("menu_categories").select("id", { count: "exact", head: true }).eq("outlet_id", outletId).not("available_from", "is", null),
      db.from("feature_votes").select("feature, vote").eq("business_id", ctx.business.id).eq("user_id", ctx.userId),
      db.from("kiosks").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
      db.from("popups").select("id", { count: "exact", head: true }).eq("outlet_id", outletId).eq("active", true),
    ]);
    const n = (r: { count: number | null }) => r.count ?? 0;
    const googleUrl = (o as { google_review_url?: string | null }).google_review_url;
    hub = {
      votes: Object.fromEntries((votes.data ?? []).map((v) => [v.feature, v.vote])),
      statuses: {
        pickup: ps.data?.enabled ? (ps.data.pay_qr_path ? { state: "on" } : { state: "setup", note: th("pickupQr") }) : { state: "off" },
        menuTimes: n(promos) + n(timed) ? { state: "on", note: th("menuTimes", { promos: n(promos), cats: n(timed) }) } : { state: "off" },
        phoneScanner: n(phones) ? { state: "on", note: th("phones", { n: n(phones) }) } : { state: "setup", note: th("noPhone") },
        feedback: googleUrl ? { state: "on" } : { state: "setup", note: th("noGoogle") },
        kitchenScreens: n(screens) ? { state: "on", note: th("screens", { n: n(screens) }) } : { state: "off" },
        queueDisplay: n(queues) ? { state: "on", note: th("screens", { n: n(queues) }) } : { state: "off" },
        kiosk: n(kiosks) ? { state: "on", note: th("screens", { n: n(kiosks) }) } : { state: "off" },
        popups: n(pops) ? { state: "on", note: th("popups", { n: n(pops) }) } : { state: "off" },
      },
    };
  }
  // Pop-ups: the list, the menu (for "open this item" buttons) and template texts in all three languages.
  let popupData: { popups: Awaited<ReturnType<typeof loadPopups>>; running: string[]; today: string; items: PopupItem[]; categories: { id: string; name: string; name_ms: string; name_zh: string; name_th?: string; name_id?: string; name_vi?: string }[]; limit: number | null; templates: TemplateTexts } | null = null;
  if (section === "popups") {
    const [popups, its, cats, tz, lim] = await Promise.all([
      loadPopups(db, outletId),
      db.from("menu_items").select("id, name, name_ms, name_zh, name_th, name_id, name_vi, category_id").eq("outlet_id", outletId).order("sort"),
      db.from("menu_categories").select("id, name, name_ms, name_zh, name_th, name_id, name_vi").eq("outlet_id", outletId).order("sort"),
      db.from("outlets").select("timezone").eq("id", outletId).maybeSingle(),
      db.rpc("popup_limit", { p_outlet: outletId }),
    ]);
    const zone = (tz.data?.timezone as string) || "Asia/Kuala_Lumpur";
    const today = localDate(new Date(), zone);
    const clock = localClock(new Date(), zone);
    const running = new Set(POPUP_PLACES.flatMap((pl) => runningPopups(popups, pl, today, clock).map((p) => p.id)));
    // Each language's own file (the request's translations are only in the screen's language).
    type Tpl = Record<string, { title: string; body: string }>;
    const all = await Promise.all(LOCALES.map(async (l) => [l, (await withFallback(l)).popups.templates as Tpl] as const));
    const per = (id: (typeof POPUP_TEMPLATES)[number]["id"], k: "title" | "body") => Object.fromEntries(all.map(([l, tp]) => [l, l !== "en" && tp[id][k] === all[0][1][id][k] ? "" : tp[id][k]]));
    const templates = Object.fromEntries(POPUP_TEMPLATES.map(({ id }) => [id, { title: per(id, "title"), body: per(id, "body") }])) as TemplateTexts;
    const limit = typeof lim.data === "number" && lim.data < 1000 ? lim.data : null;
    popupData = {
      popups,
      running: [...running],
      today,
      items: (its.data ?? []).map((i) => ({ id: i.id, name: i.name, name_ms: i.name_ms, name_zh: i.name_zh, name_th: i.name_th, name_id: i.name_id, name_vi: i.name_vi, categoryId: i.category_id })),
      categories: cats.data ?? [],
      limit,
      templates,
    };
  }
  // Plan & add-ons: prices from AOMI Crew → Plans & prices, this outlet's subscriptions (Stripe).
  let planData: { prices: PlanPrices; rows: PlanRow[]; hasCustomer: boolean } | null = null;
  if (section === "plan") {
    const cur = billingCurrencyFor(currencyOr(o.currency));
    const { data: biz } = await db.from("businesses").select("stripe_customer_id").eq("id", ctx.business.id).maybeSingle();
    planData = {
      hasCustomer: !!biz?.stripe_customer_id,
      rows: (addons ?? []).map((a) => ({ addon: a.addon, status: a.status, currentPeriodEnd: a.current_period_end, cancelAtPeriodEnd: !!a.cancel_at_period_end, source: a.source })),
      prices: {
        pro: { month: plans.pro.monthly[cur], year: plans.pro.yearly[cur], trialDays: plans.trials.proDays },
        addons: (Object.keys(ADDONS) as AddonId[]).map((id) => ({ id, sold: plans.addons[id].sold, month: plans.addons[id].monthly[cur] })),
        addonTrialDays: plans.trials.addonDays,
        freeTables: plans.limits.freeTables,
        freeDays: plans.limits.freeHistoryDays,
        enforced: plans.enforced,
        alwaysPaid: [...ALWAYS_PAID],
      },
    };
  }
  const activeRows = new Set((addons ?? []).filter((a) => a.status === "active" || a.status === "trialing").map((a) => a.addon));
  const active = activeRows;
  const receiptInfo = {
    businessName: ctx.business.name,
    outletName: o.name,
    logoPath: o.logo_path,
    companyRegNo: o.company_reg_no,
    sstRegNo: o.sst_reg_no,
    taxName: o.tax_name || "SST",
    address: o.address,
    phone: o.phone,
    footer: o.receipt_footer,
    showPoweredBy: !active.has("remove_branding") && !active.has("all_in_pro"),
    invoiceUrl: o.einvoice_on && invoiceCountry(o.currency) ? `${await siteOrigin()}/e/` : null,
    invoiceCountry: o.einvoice_on ? invoiceCountry(o.currency) : null,
  };

  return (
    <>
      <ScreenHead title={area === "portal" ? t(`nav.${section}`) : t("title")} topic={SETTINGS_HELP[section] ?? "settings"} outlet={outletId} />
      {area === "cafe" ? <nav aria-label={t("sections")} className="mb-5 flex max-w-full gap-1 overflow-x-auto overflow-y-hidden rounded-xl bg-soft p-1 [scrollbar-width:none]">
        {sections.map((s) => (
          <Link
            key={s}
            href={`?s=${s}`}
            aria-current={s === section ? "page" : undefined}
            className={`min-h-10 flex-none rounded-[9px] px-3.5 py-2 text-[15px] font-bold ${s === section ? "bg-card text-ink shadow" : "text-muted"}`}
          >
            {t(`nav.${s}`)}
          </Link>
        ))}
      </nav> : null}
      <div className="max-w-[760px]">
        {section === "business" ? (
          <BusinessForm
            outletId={outletId}
            initial={{
              businessName: ctx.business.name,
              outletName: o.name,
              companyRegNo: o.company_reg_no ?? "",
              sstRegNo: o.sst_reg_no ?? "",
              address: o.address ?? "",
              phone: o.phone ?? "",
              receiptFooter: o.receipt_footer ?? "",
            }}
          />
        ) : null}
        {section === "taxes" ? (
          <TaxesForm
            outletId={outletId}
            initial={{ sst: bpToPercent(o.sst_bp), service: bpToPercent(o.service_charge_bp), cashRounding: o.cash_rounding, taxName: o.tax_name || "SST" }}
            currency={o.currency}
            hasSales={((await db.from("bills").select("id", { count: "exact", head: true }).eq("outlet_id", outletId)).count ?? 0) > 0}
          />
        ) : null}
        {section === "einvoice" ? (
          <EinvoiceSection
            outletId={outletId}
            country={invoiceCountry(o.currency)}
            currency={currencyOr(o.currency)}
            timezone={o.timezone}
            initial={{ on: !!o.einvoice_on, seller: readSeller(o.einvoice_seller) }}
            months={recentMonths(o.timezone, 3)}
          />
        ) : null}
        {section === "payments" ? <PaymentsForm outletId={outletId} initial={o.payment_methods as PaymentMethod[]} /> : null}
        {section === "features" && hub ? <FeaturesHub outletId={outletId} features={feat} statuses={hub.statuses} votes={hub.votes} style={matchStyle(feat)} canEdit={can(ctx.role, "outlet.settings")} /> : null}
        {section === "loyalty" ? (
          <LoyaltySection
            outletId={outletId}
            currency={currencyOr(o.currency)}
            initial={loyalty}
            vouchers={voucherTypes}
            lock={(await businessHas(ctx.business.id, "crm_vouchers")) ? null : <PlanLock addon="crm_vouchers" plans={plans} />}
          />
        ) : null}
        {section === "feedback" ? (
          <FeedbackForm
            outletId={outletId}
            initial={{ on: readFeatures(o.features).feedback, googleUrl: (o as { google_review_url?: string | null }).google_review_url ?? "" }}
            link={`${await siteOrigin()}/f/${outletId}`}
            linkSvg={await QRCode.toString(`${await siteOrigin()}/f/${outletId}`, { type: "svg", margin: 1 })}
          />
        ) : null}
        {section === "pickup" && pickup && !(await outletHas(outletId, "takeaway")) ? <PlanLock addon="takeaway" plans={plans} /> : null}
        {section === "pickup" && pickup && (await outletHas(outletId, "takeaway")) ? (
          <PickupForm
            outletId={outletId}
            businessId={ctx.business.id}
            initial={pickup.config}
            link={pickup.link}
            linkSvg={pickup.svg}
            membersOn={readFeatures(o.features).members}
          />
        ) : null}
        {section === "scanner" ? <ScannerSection outletId={outletId} on={readFeatures(o.features).phoneScanner} phones={phones} now={new Date().toISOString()} /> : null}
        {section === "staff" && isOwner && !ctx.business.isDemo ? <StaffSection
            outletId={outletId}
            staff={staff.map((r) => ({ ...r, hasPin: !!pinOf.get(r.userId) }))}
            outlets={outlets}
            lock={(await businessHas(ctx.business.id, "staff_management")) ? null : <PlanLock addon="staff_management" plans={plans} />}
          /> : null}
        {section === "branding" ? (
          <BrandingForm
            outletId={outletId}
            businessId={ctx.business.id}
            businessName={ctx.business.name}
            initial={{ brandColor: o.brand_color, logoPath: o.logo_path, coverPath: o.cover_path, voucherPaths: o.voucher_paths }}
          />
        ) : null}
        {section === "branding" ? <div className="mt-4"><CustomerLanguagesForm outletId={outletId} initial={readCustomerLanguages(o.features)} /></div> : null}
        {section === "popups" && popupData ? (
          <PopupsSection
            outletId={outletId}
            businessId={ctx.business.id}
            brandColor={o.brand_color}
            {...popupData}
            lock={popupData.limit !== null ? <PlanLock addon="crm_vouchers" plans={plans} /> : null}
          />
        ) : null}
        {section === "display" ? (
          <DisplayForm outletId={outletId} initial={o.theme === "dark" ? "dark" : "light"} />
        ) : null}
        {section === "plan" && planData ? (
          <PlanSection
            outletId={outletId}
            currency={currencyOr(o.currency)}
            prices={planData.prices}
            rows={planData.rows}
            ready={billingReady()}
            hasCustomer={planData.hasCustomer}
            isDemo={ctx.business.isDemo}
            flash={flash === "success" || flash === "cancel" ? flash : null}
            now={new Date().toISOString()}
          />
        ) : null}
        {section === "printer" ? <PrinterSetup currency={currencyOr(o.currency)} info={receiptInfo} /> : null}
        {area === "cafe" ? (
          <section className="card mt-4 flex flex-col gap-2" data-testid="portal-note">
            <h2 className="text-lg font-bold">🔐 {t("portalNote.title")}</h2>
            <p className="m-0 text-sm text-muted">{t(isOwner ? "portalNote.owner" : "portalNote.staff")}</p>
            {isOwner ? (
              <Link href={`/portal/o/${outletId}/settings`} className="btn btn-sec self-start" data-testid="open-portal">
                {t("portalNote.open")} →
              </Link>
            ) : null}
          </section>
        ) : null}
      </div>
    </>
  );
}
