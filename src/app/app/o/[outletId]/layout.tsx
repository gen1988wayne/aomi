import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { CSSProperties } from "react";
import { signOut } from "@/app/actions";
import { lockCafe } from "@/app/cafe/actions";
import { isPairedBrowser } from "@/modules/cafe/device";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { OwnerTabs } from "@/components/OwnerTabs";
import { tabsFor } from "@/components/owner-tabs";
import { createClient } from "@/lib/supabase/server";
import { readFeatures } from "@/modules/features/features";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { DEMO_MEMBER_PIN } from "@/modules/demo/account";

export default async function OutletLayout({ children, params }: LayoutProps<"/app/o/[outletId]">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const t = await getTranslations("owner");
  const tc = await getTranslations("common");
  // Tabs for switched-off features stay out of the way (Settings → Features turns them back on).
  const { data: fo } = await (await createClient())!.from("outlets").select("features").eq("id", outletId).maybeSingle();
  const feat = readFeatures(fo?.features);
  // On a paired café tablet: "Switch staff" locks the screen instead of signing out.
  const paired = await isPairedBrowser();
  const me = paired ? ((await (await createClient())!.from("profiles").select("display_name").eq("id", ctx.userId).maybeSingle()).data?.display_name ?? "") : "";
  const tabs = tabsFor(ctx.role).filter((k) => k !== "members" || feat.members);
  return (
    <div
      data-theme={ctx.outlet.theme}
      style={{ "--brand": ctx.outlet.brandColor } as CSSProperties}
      className="flex min-h-full grow flex-col overflow-x-clip bg-bg text-ink"
    >
      <header className="sticky top-0 z-50 border-b border-line bg-bg print:hidden">
        <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-[max(3vw,14px)] py-2.5">
          <Link href="/app" className="flex min-w-0 items-center gap-2 text-[19px] font-extrabold tracking-tight" title={t("allBusinesses")}>
            <i className="grid size-[30px] flex-none place-items-center rounded-[9px] bg-brand text-base not-italic text-white">A</i>
            <span className="truncate">{ctx.business.name}</span>
          </Link>
          <span className="hidden truncate text-sm text-muted sm:inline">· {ctx.outlet.name}</span>
          <div className="grow" />
          {ctx.role === "owner" ? (
            <Link href={`/portal/o/${outletId}/settings`} className="rounded-lg border border-line px-2.5 py-1 text-sm font-bold text-ink hover:border-brand" title={t("portalTitle")} data-testid="portal-link">
              🔐<span className="hidden md:inline"> {t("portal")}</span>
            </Link>
          ) : null}
          <Link href={`/help?o=${outletId}`} target="_blank" className="px-1.5 text-sm font-bold text-muted hover:text-ink">
            {tc("helpCentre")}
          </Link>
          <LanguageSwitcher />
          {paired ? (
            <form action={lockCafe}>
              <button className="btn min-h-9 px-3 py-1.5 text-sm" data-testid="switch-staff">
                🔒 {me ? <span className="hidden sm:inline">{me} · </span> : null}
                {t("switchStaff")}
              </button>
            </form>
          ) : (
            <form action={signOut}>
              <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm">{tc("signOut")}</button>
            </form>
          )}
        </div>
        <OwnerTabs outletId={outletId} tabs={tabs} />
      </header>
      <main className="mx-auto w-full max-w-[1320px] px-[max(3vw,14px)] pt-5 pb-16">
        {ctx.business.isDemo ? (
          <p data-testid="demo-banner" className="m-0 mb-4 rounded-xl bg-[#1f1a17] px-3.5 py-2 text-[13px] text-[#f3eee9] print:hidden">
            {tc("demoBanner", { pin: DEMO_MEMBER_PIN })}{" "}
            <Link href="/signup" className="font-bold whitespace-nowrap text-[#fdba74] underline">
              {tc("demoSignup")}
            </Link>
          </p>
        ) : null}
        {children}
      </main>
    </div>
  );
}
