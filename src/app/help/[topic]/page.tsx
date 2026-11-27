import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";

const TOPICS = ["cashier", "menu", "tables", "kitchen", "reports", "settings"] as const;

export default async function HelpTopic({ params }: PageProps<"/help/[topic]">) {
  const { topic } = await params;
  const t = await getTranslations("help");
  const tt = await getTranslations("owner.tabs");
  const known = (TOPICS as readonly string[]).includes(topic);
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-2xl px-4 py-8">
        <h1 className="mb-4 text-2xl font-extrabold">
          {t("title", { topic: known ? tt(topic as (typeof TOPICS)[number]) : topic })}
        </h1>
        <div className="grid aspect-video place-items-center rounded-[14px] bg-[linear-gradient(135deg,#2a2420,#4a3a30)] p-4 text-center text-[#f3eee9]">
          <div>
            <b className="block text-5xl leading-none">▶</b>
            <p className="mt-2">{t("videoSoon")}</p>
          </div>
        </div>
      </main>
    </>
  );
}
