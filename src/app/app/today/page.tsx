import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/modules/tenancy/data";
import { loadToday } from "@/modules/today/data";
import { TodayView } from "./TodayView";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("today");
  return { title: `${t("title")} · AOMI` };
}

/** Owner phone view: today's sales across all outlets, live. */
export default async function TodayPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/app/today");
  const businesses = await loadToday(user.id);
  return <TodayView businesses={businesses} loadedAt={new Date().toISOString()} />;
}
