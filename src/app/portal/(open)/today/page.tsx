import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requirePortal } from "@/modules/accounts/portal-access";
import { loadToday } from "@/modules/today/data";
import { TodayView } from "./TodayView";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("today");
  return { title: `${t("title")} · AOMI` };
}

/** Owner phone view: today's sales across all outlets, live. */
export default async function TodayPage() {
  const { userId } = await requirePortal("/portal/today");
  const businesses = await loadToday(userId);
  return <TodayView businesses={businesses} loadedAt={new Date().toISOString()} />;
}
