import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense, type CSSProperties } from "react";
import { createClient } from "@/lib/supabase/server";
import { requirePortal } from "@/modules/accounts/portal-access";
import { readFeatures } from "@/modules/features/features";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { PortalNav, type NavGroup } from "./PortalNav";
import { AomiAi } from "@/components/ai/AomiAi";
import { aiEnabled } from "@/modules/ai/server";

/** Portal pages for one outlet: side menu of owner settings + reports, and a way back to the café screen. */
export default async function PortalOutletLayout({ children, params }: LayoutProps<"/portal/o/[outletId]">) {
  const { outletId } = await params;
  const { businesses, portal } = await requirePortal(`/portal/o/${outletId}/settings`);
  const ctx = await getOutletContext(outletId);
  // The portal was opened for another business: ask for an ID + PIN of this one.
  if (ctx.business.id !== portal.businessId) redirect(`/portal/unlock?next=/portal/o/${outletId}/settings`);
  const isOwner = portal.role === "owner";
  const t = await getTranslations("portal");
  const { data: fo } = await (await createClient())!.from("outlets").select("features").eq("id", outletId).maybeSingle();
  const f = readFeatures(fo?.features);
  const st = (k: string) => `/portal/o/${outletId}/settings?s=${k}`;
  const groups: NavGroup[] = [
    { group: "business", items: [{ key: "business", icon: "🏪", href: st("business") }, { key: "taxes", icon: "🧮", href: st("taxes") }, { key: "payments", icon: "💳", href: st("payments") }, { key: "einvoice", icon: "🧾", href: st("einvoice") }] },
    {
      group: "features",
      items: [
        { key: "features", icon: "🎛", href: st("features") },
        { key: "pickup", icon: "🛍", href: st("pickup") },
        ...(f.members ? [{ key: "loyalty", icon: "⭐", href: st("loyalty") }] : []),
        ...(f.feedback ? [{ key: "feedback", icon: "💬", href: st("feedback") }] : []),
        ...(f.phoneScanner ? [{ key: "scanner", icon: "📱", href: st("scanner") }] : []),
      ],
    },
    { group: "menu", items: [{ key: "menu", icon: "📋", href: `/portal/o/${outletId}/menu` }] },
    { group: "people", items: isOwner && !ctx.business.isDemo ? [{ key: "staff", icon: "👥", href: st("staff") }] : [] },
    { group: "brand", items: [{ key: "branding", icon: "🎨", href: st("branding") }, { key: "popups", icon: "📣", href: st("popups") }, ...(isOwner ? [{ key: "plan", icon: "💎", href: st("plan") }] : [])] },
    { group: "numbers", items: [{ key: "reports", icon: "📊", href: `/portal/o/${outletId}/reports` }] },
  ].filter((g) => g.items.length);
  const allOutlets = businesses.flatMap((b) => b.outlets.map((o) => ({ ...o, business: b.name })));
  return (
    <div style={{ "--brand": ctx.outlet.brandColor } as CSSProperties} className="mx-auto grid w-full max-w-[1320px] gap-5 px-[max(3vw,14px)] py-5 lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="flex min-w-0 flex-col gap-3">
        <div className="rounded-xl border border-line bg-card p-3">
          <span className="text-[11px] font-extrabold tracking-wide text-muted uppercase">{t("outlet")}</span>
          <b className="block truncate">{ctx.business.name}</b>
          <span className="block truncate text-sm text-muted">{ctx.outlet.name}</span>
          {allOutlets.length > 1 ? (
            <details className="mt-1 text-sm">
              <summary className="cursor-pointer font-bold text-brand">{t("switchOutlet")}</summary>
              <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
                {allOutlets.map((o) => (
                  <li key={o.id}>
                    <Link href={`/portal/o/${o.id}/settings`} className={o.id === outletId ? "font-bold" : "text-muted"}>
                      {o.business} · {o.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <Link href={`/app/o/${outletId}/cashier`} className="btn btn-sec mt-2 min-h-9 w-full px-3 py-1 text-sm" data-testid="open-cafe">
            ☕ {t("openCafe")} ↗
          </Link>
        </div>
        <Suspense>
          <PortalNav groups={groups} />
        </Suspense>
      </aside>
      <main className="min-w-0 pb-16">{children}</main>
      {aiEnabled() ? <AomiAi outletId={outletId} area="portal" /> : null}
    </div>
  );
}
