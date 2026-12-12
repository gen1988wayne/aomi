import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { loadQueueBoard, loadQueueDisplay } from "@/modules/queue/data";
import { QueueScreen } from "./QueueScreen";
import { withFallback } from "@/modules/i18n/messages";

export const metadata: Metadata = { title: "AOMI queue", robots: { index: false } };

/** Counter TV / tablet: order numbers preparing and ready to collect. */
export default async function QueuePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const display = await loadQueueDisplay(token);
  if (!display) notFound();
  const board = await loadQueueBoard(display);
  // The screen speaks the cafe's main customer language, with the others underneath.
  const langs = display.languages.locales;
  const all = Object.fromEntries(await Promise.all(langs.map(async (l) => [l, (await withFallback(l)).queue] as const)));
  const main = display.languages.defaultLocale;
  return (
    <NextIntlClientProvider locale={main} messages={{ queue: all[main] }}>
      <QueueScreen token={token} display={display} initial={board} others={langs.filter((l) => l !== main).map((l) => all[l] as { preparing: string; ready: string })} />
    </NextIntlClientProvider>
  );
}
