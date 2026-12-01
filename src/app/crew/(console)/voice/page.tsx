import { getFormatter, getTranslations } from "next-intl/server";
import { requireAdmin } from "@/modules/admin/access";
import { loadOwnerVoice } from "@/modules/admin/data";
import { CATALOG_IDS, FEATURE_CATALOG } from "@/modules/features/catalog";

/** AOMI Crew → Owner voice: which features cafés keep on, what they vote, and what they tell us. */
export default async function OwnerVoicePage() {
  await requireAdmin("view");
  const t = await getTranslations("admin.voice");
  const tf = await getTranslations("settings.hub.f");
  const f = await getFormatter();
  const v = await loadOwnerVoice(CATALOG_IDS);
  const icon = new Map(FEATURE_CATALOG.map((e) => [e.id, e.icon]));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      <section className="card overflow-x-auto p-0" data-testid="voice-features">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-left text-[13px] text-muted">
              <th className="border-b border-line px-3 py-2.5">{t("feature")}</th>
              <th className="border-b border-line px-3 py-2.5">{t("switchedOn")}</th>
              <th className="border-b border-line px-3 py-2.5 text-right">👍</th>
              <th className="border-b border-line px-3 py-2.5 text-right">👎</th>
            </tr>
          </thead>
          <tbody>
            {v.features.map((x) => {
              const pct = x.outletsOn !== null && x.outletsTotal ? Math.round((x.outletsOn / x.outletsTotal) * 100) : null;
              return (
                <tr key={x.id}>
                  <td className="border-b border-line px-3 py-2.5 font-semibold">
                    {icon.get(x.id)} {tf(`${x.id}.name` as "members.name")}
                  </td>
                  <td className="border-b border-line px-3 py-2.5">
                    {pct === null ? (
                      <span className="text-muted">{t("setupBased")}</span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-24 overflow-hidden rounded-full bg-soft">
                          <span className="block h-full rounded-full bg-ok" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="tabular-nums">
                          {pct}% ({x.outletsOn}/{x.outletsTotal})
                        </span>
                      </span>
                    )}
                  </td>
                  <td className="border-b border-line px-3 py-2.5 text-right tabular-nums">{x.up}</td>
                  <td className={`border-b border-line px-3 py-2.5 text-right tabular-nums ${x.down > x.up ? "font-bold text-bad" : ""}`}>{x.down}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className="card flex flex-col gap-2" data-testid="voice-messages">
        <h2 className="text-lg font-bold">💬 {t("messages")}</h2>
        {v.messages.length === 0 ? <p className="m-0 text-sm text-muted">{t("noMessages")}</p> : null}
        {v.messages.map((m) => (
          <div key={m.id} className="flex flex-col gap-0.5 border-t border-line py-2 text-sm first:border-0">
            <span>
              {m.rating ? <b className="mr-1.5">{"★".repeat(m.rating)}</b> : null}
              <b>{m.businessName ?? "–"}</b>
              <span className="text-muted">
                {" "}
                · {m.email} · {f.dateTime(new Date(m.createdAt), { dateStyle: "medium", timeStyle: "short" })}
              </span>
            </span>
            <span className="whitespace-pre-wrap">{m.message}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
