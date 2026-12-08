import type { Metadata } from "next";
import { screenHref } from "@/modules/portal/links";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { helpVideo } from "@/config/help-videos";
import { findTopic } from "@/modules/help/topics";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type K = "topics.menu.title";

export async function generateMetadata({ params }: PageProps<"/help/[topic]">): Promise<Metadata> {
  const topic = findTopic((await params).topic);
  const t = await getTranslations("help");
  return { title: `${topic ? t(`topics.${topic.id}.title` as K) : t("centreTitle")} · AOMI Eats` };
}

export default async function HelpTopicPage({ params, searchParams }: PageProps<"/help/[topic]">) {
  const topic = findTopic((await params).topic);
  const o = (await searchParams).o;
  const outlet = typeof o === "string" && UUID.test(o) ? o : null;
  const q = outlet ? `?o=${outlet}` : "";
  const t = await getTranslations("help");
  const locale = await getLocale();
  if (!topic) {
    return (
      <>
        <TopBar />
        <main className="mx-auto w-full max-w-2xl px-4 py-8">
          <p>{t("notFound")}</p>
          <Link className="btn" href={`/help${q}`}>
            {t("allTopics")}
          </Link>
        </main>
      </>
    );
  }
  const title = t(`topics.${topic.id}.title` as K);
  const video = helpVideo(topic.id, locale);
  return (
    <>
      <TopBar />
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-8">
        <Link href={`/help${q}`} className="text-sm font-bold text-brand">
          ← {t("allTopics")}
        </Link>
        <div>
          <h1 className="mb-1 text-3xl font-extrabold">{title}</h1>
          <p className="m-0 text-muted">{t(`topics.${topic.id}.summary` as K)}</p>
        </div>
        {video ? (
          <iframe
            className="aspect-video w-full rounded-[14px] border-0"
            src={`https://www.youtube-nocookie.com/embed/${video}`}
            title={t("videoTitle", { topic: title })}
            allow="encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <div className="grid aspect-video place-items-center rounded-[14px] bg-[linear-gradient(135deg,#2a2420,#4a3a30)] p-4 text-center text-[#f3eee9]">
            <div>
              <b className="block text-5xl leading-none">▶</b>
              <p className="mt-2">{t("videoSoon")}</p>
            </div>
          </div>
        )}
        <section className="card flex flex-col gap-3">
          <h2 className="text-lg font-bold">{t("steps")}</h2>
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {Array.from({ length: topic.steps }, (_, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="grid size-8 flex-none place-items-center rounded-full bg-ink text-sm font-extrabold text-bg" aria-label={t("stepN", { n: i + 1 })}>
                  {i + 1}
                </span>
                <span className="pt-1">{t(`topics.${topic.id}.s${i + 1}` as K)}</span>
              </li>
            ))}
          </ol>
          {outlet && topic.screen ? (
            <Link className="btn w-fit" href={screenHref(outlet, topic.screen)}>
              {t("openScreen")} →
            </Link>
          ) : null}
        </section>
        {topic.related.length ? (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-bold tracking-wide text-muted uppercase">{t("related")}</h2>
            <div className="flex flex-wrap gap-2">
              {topic.related.map((r) => (
                <Link key={r} href={`/help/${r}${q}`} className="rounded-full border border-line bg-card px-3.5 py-2 text-sm font-bold">
                  {t(`topics.${r}.title` as K)}
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </main>
    </>
  );
}
