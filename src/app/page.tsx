import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { FREE_PLAN } from "@/config/pricing";

export default async function Home() {
  const t = await getTranslations("home");
  return (
    <>
      <TopBar>
        <Link href="/login" className="btn btn-sec min-h-9 px-3 py-1.5 text-sm">
          {t("signIn")}
        </Link>
      </TopBar>
      <main className="mx-auto grid max-w-[1240px] gap-8 px-[max(5vw,16px)] py-[clamp(24px,5vw,64px)]">
        <div className="max-w-2xl">
          <h1 className="text-[clamp(30px,5vw,48px)] leading-tight font-extrabold text-balance">{t("title")}</h1>
          <p className="mt-3 max-w-[52ch] text-lg text-muted">{t("lead", { tables: FREE_PLAN.maxTables })}</p>
          <h2 className="mt-6 mb-2 text-sm font-semibold text-muted">{t("chooseLabel")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Link href="/signup" className="rounded-[14px] border-2 border-brand bg-card p-4 text-left">
              <b className="block">{t("fnb")}</b>
              <span className="text-sm text-muted">{t("fnbSub")}</span>
            </Link>
            <div aria-disabled="true" className="rounded-[14px] border-2 border-line bg-card p-4 text-left opacity-55">
              <b className="block">{t("shop")}</b>
              <span className="text-sm text-muted">{t("shopSub")}</span>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/signup" className="btn min-h-14 rounded-[14px] text-lg">
              {t("getStarted")}
            </Link>
            <Link href="/demo" className="btn btn-sec min-h-14 rounded-[14px] text-lg">
              {t("tryDemo")}
            </Link>
            <span className="text-sm text-muted">
              {t("haveAccount")}{" "}
              <Link href="/login" className="font-bold text-brand">
                {t("signIn")}
              </Link>
            </span>
          </div>
        </div>
      </main>
    </>
  );
}
