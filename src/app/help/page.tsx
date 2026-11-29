import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { HELP_TOPICS } from "@/modules/help/topics";
import { HelpSearch, type TopicCard } from "./HelpSearch";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("help");
  return { title: `${t("centreTitle")} · AOMI Eats` };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function HelpCentre({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const o = (await searchParams).o;
  const outlet = typeof o === "string" && UUID.test(o) ? o : null;
  const t = await getTranslations("help");
  const topics: TopicCard[] = HELP_TOPICS.map((x) => {
    const title = t(`topics.${x.id}.title` as "topics.menu.title");
    const summary = t(`topics.${x.id}.summary` as "topics.menu.summary");
    const steps = Array.from({ length: x.steps }, (_, i) => t(`topics.${x.id}.s${i + 1}` as "topics.menu.s1"));
    return { id: x.id, group: x.group, title, summary, text: [title, summary, ...steps].join(" ") };
  });
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-3xl px-4 py-8">
        <h1 className="mb-1 text-3xl font-extrabold">{t("centreTitle")}</h1>
        <p className="mt-0 mb-5 text-muted">{t("centreHint")}</p>
        <HelpSearch topics={topics} outlet={outlet} />
      </main>
    </>
  );
}
