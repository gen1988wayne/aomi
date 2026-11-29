import Link from "next/link";
import { getTranslations } from "next-intl/server";

/** The "?" on every screen: opens that screen's how-to video / help topic. */
/** Link to a help topic; with the outlet id, the topic's "Open this screen" button works. */
export function helpHref(topic: string, outlet?: string) {
  return `/help/${topic}${outlet ? `?o=${outlet}` : ""}`;
}

export async function HelpButton({ topic, outlet }: { topic: string; outlet?: string }) {
  const t = await getTranslations("common");
  return (
    <Link
      href={helpHref(topic, outlet)}
      target="_blank"
      aria-label={t("help")}
      title={t("help")}
      className="grid size-[34px] flex-none place-items-center rounded-full border border-line bg-card font-extrabold text-muted"
    >
      ?
    </Link>
  );
}

export async function ScreenHead({ title, topic, outlet, children }: { title: string; topic: string; outlet?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3 print:hidden">
      <div className="flex items-center gap-2.5">
        <h1 className="text-2xl font-extrabold">{title}</h1>
        <HelpButton topic={topic} outlet={outlet} />
      </div>
      <div className="flex flex-wrap items-center gap-2.5">{children}</div>
    </div>
  );
}
