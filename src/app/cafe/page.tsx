import type { CSSProperties } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentDevice } from "@/modules/cafe/device";
import { mediaUrl } from "@/modules/media/media";
import { LockScreen, type LockStaff } from "./LockScreen";

export const metadata = { title: "AOMI · Café", robots: { index: false } };
export const dynamic = "force-dynamic";

const ROLE_ORDER = ["owner", "manager", "cashier", "waiter", "kitchen"];

/** Café tablet lock screen: tap your name, type your PIN. */
export default async function CafeLockPage({ searchParams }: PageProps<"/cafe">) {
  const t = await getTranslations("cafe");
  const device = await currentDevice();
  const admin = createAdminClient();
  if (!device || !admin) {
    const bad = (await searchParams).e === "badLink";
    return (
      <main className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center gap-3 px-4 py-10">
        <section className="card flex flex-col gap-3" data-testid="not-paired">
          <h1 className="text-2xl font-extrabold">☕ {t(bad ? "badLinkTitle" : "notPairedTitle")}</h1>
          <p className="m-0 text-muted">{t("notPairedBody")}</p>
          <Link href="/login?next=/portal" className="btn self-start">
            🔐 {t("ownerLogin")}
          </Link>
        </section>
      </main>
    );
  }
  const [{ data: o }, { data: members }] = await Promise.all([
    admin.from("outlets").select("name, brand_color, logo_path, theme, businesses ( name )").eq("id", device.outletId).single(),
    admin.from("business_members").select("user_id, role, outlet_ids").eq("business_id", device.businessId).not("pin_hash", "is", null),
  ]);
  const here = (members ?? []).filter((m) => !m.outlet_ids || m.outlet_ids.includes(device.outletId));
  const { data: names } = await admin.from("profiles").select("id, display_name").in("id", here.length ? here.map((m) => m.user_id) : ["00000000-0000-0000-0000-000000000000"]);
  const staff: LockStaff[] = here
    .map((m) => ({ userId: m.user_id, role: m.role as string, name: names?.find((n) => n.id === m.user_id)?.display_name?.trim() || "?" }))
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name));
  const logo = mediaUrl(o?.logo_path);
  const biz = (o?.businesses as unknown as { name: string } | null)?.name ?? "";
  return (
    <div data-theme={o?.theme === "dark" ? "dark" : "light"} style={{ "--brand": o?.brand_color ?? "#e2582b" } as CSSProperties} className="flex min-h-full grow flex-col bg-bg text-ink">
      <header className="mx-auto flex w-full max-w-[1100px] items-center gap-3 px-[max(3vw,14px)] py-4">
        <div
          className="grid size-12 flex-none place-items-center rounded-[14px] text-xl font-extrabold text-white"
          style={{ background: logo ? `center / cover url("${logo}")` : "var(--brand)" }}
          aria-hidden
        >
          {logo ? "" : biz.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 grow">
          <b className="block truncate text-xl">{biz}</b>
          <span className="text-sm text-muted">
            {o?.name} · {device.name}
          </span>
        </div>
        <LanguageSwitcher />
      </header>
      <main className="mx-auto w-full max-w-[1100px] grow px-[max(3vw,14px)] pb-10">
        <LockScreen staff={staff} />
        <p className="mt-8 text-center text-sm text-muted">
          {t("ownerHint")}{" "}
          <Link href="/login?next=/portal" className="font-bold text-brand">
            {t("ownerLogin")}
          </Link>
        </p>
      </main>
    </div>
  );
}
