import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";

export const metadata: Metadata = { robots: { index: false } };

/** Shown to a business's staff while the AOMI team has suspended it. */
export default async function SuspendedPage() {
  const t = await getTranslations("suspended");
  return (
    <>
      <TopBar />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 py-10">
        <h1 className="text-2xl font-extrabold">{t("title")}</h1>
        <p className="m-0 text-muted">{t("text")}</p>
      </main>
    </>
  );
}
