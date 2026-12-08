import { getFormatter, getTranslations } from "next-intl/server";
import type { FeedbackRow } from "@/modules/feedback/data";
import type { FeedbackSummary } from "@/modules/feedback/feedback";

/** Reports → customer feedback: average stars, Google clicks and the latest comments. */
export async function FeedbackPanel({ summary, recent, googleClicks, tableName }: { summary: FeedbackSummary; recent: FeedbackRow[]; googleClicks: number; tableName: (l: string) => string }) {
  const t = await getTranslations("reports.feedback");
  const f = await getFormatter();
  const max = Math.max(1, ...summary.stars);
  return (
    <section className="card flex flex-col gap-3" data-testid="feedback-panel">
      <h2 className="text-lg font-bold">⭐ {t("title")}</h2>
      {summary.count === 0 ? (
        <p className="m-0 text-sm text-muted">{t("none")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
          <div className="flex flex-col items-center justify-center rounded-xl bg-soft p-3 text-center">
            <b className="text-4xl tabular-nums" data-testid="feedback-average">
              {summary.average?.toFixed(1)}
            </b>
            <span className="text-sm">{"⭐".repeat(Math.round(summary.average ?? 0))}</span>
            <span className="text-xs text-muted">{t("count", { n: summary.count })}</span>
            <span className="mt-1 text-xs text-muted">{t("google", { n: googleClicks })}</span>
          </div>
          <div className="flex flex-col gap-1">
            {[5, 4, 3, 2, 1].map((s) => (
              <div key={s} className="flex items-center gap-2 text-sm">
                <span className="w-8 tabular-nums">{s}★</span>
                <div className="h-3 grow overflow-hidden rounded-full bg-soft">
                  <div className={`h-full rounded-full ${s >= 4 ? "bg-ok" : s === 3 ? "bg-warn" : "bg-bad"}`} style={{ width: `${(summary.stars[s - 1] / max) * 100}%` }} />
                </div>
                <span className="w-8 text-right tabular-nums text-muted">{summary.stars[s - 1]}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {recent.filter((r) => r.comment).length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {recent
            .filter((r) => r.comment)
            .map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 border-t border-line py-2 text-sm">
                <span>
                  <b className={r.rating <= 2 ? "text-bad" : r.rating === 3 ? "text-warn" : "text-ok"}>{"★".repeat(r.rating)}</b>{" "}
                  <span className="text-muted">
                    {r.tableLabel ? tableName(r.tableLabel) : t("counterLink")} · {f.dateTime(new Date(r.createdAt), { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </span>
                <span className="whitespace-pre-wrap">“{r.comment}”</span>
                {r.contact ? <span className="text-xs text-muted">{t("contact", { contact: r.contact })}</span> : null}
              </li>
            ))}
        </ul>
      ) : null}
    </section>
  );
}
