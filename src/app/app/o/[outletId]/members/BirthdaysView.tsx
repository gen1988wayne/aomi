"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BIRTHDAY_MESSAGE_MAX, fillBirthdayMessage, whatsappLink } from "@/modules/members/birthday";
import { formatPhone } from "@/modules/members/phone";
import { markBirthdaySent, saveBirthdayMessage } from "./actions";

export type BirthdayRow = {
  id: string;
  name: string;
  phone: string;
  birthday: string;
  marketingOk: boolean;
  sentThisYear: boolean;
  voucherThisYear: boolean;
};

/** Members tab → Birthdays: this month (send) and next month (plan ahead). */
export function BirthdaysView({
  outletId,
  thisMonth,
  nextMonth,
  monthNames,
  today,
  savedMessage,
  defaultMessage,
  cafe,
  voucherName,
  link,
}: {
  outletId: string;
  thisMonth: BirthdayRow[];
  nextMonth: BirthdayRow[];
  monthNames: [string, string];
  /** MM-DD in Malaysia. */
  today: string;
  savedMessage: string;
  defaultMessage: string;
  cafe: string;
  voucherName: string | null;
  link: string;
}) {
  const t = useTranslations("members.birthdays");
  const f = useFormatter();
  const router = useRouter();
  const [which, setWhich] = useState<"this" | "next">("this");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(savedMessage || defaultMessage);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [sentNow, setSentNow] = useState<string[]>([]);
  const [pending, start] = useTransition();
  // The saved greeting is used at once (before the page reloads).
  const [saved, setSaved] = useState(savedMessage);
  const template = saved || defaultMessage;
  const rows = which === "this" ? thisMonth : nextMonth;
  const fill = (name: string, tpl = template) => fillBirthdayMessage(tpl, { name, cafe, voucher: voucherName ?? "", link });

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-soft p-1" role="tablist">
            {(["this", "next"] as const).map((w, i) => (
              <button
                key={w}
                role="tab"
                aria-selected={which === w}
                onClick={() => setWhich(w)}
                className={`min-h-10 rounded-[9px] px-3.5 text-sm font-bold ${which === w ? "bg-card text-ink shadow-sm" : "text-muted"}`}
              >
                {monthNames[i]} · {(w === "this" ? thisMonth : nextMonth).length}
              </button>
            ))}
          </div>
          <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={() => setEditing((e) => !e)}>
            ✏️ {t("editMessage")}
          </button>
        </div>

        {editing ? (
          <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
            <label className="field">
              {t("message")}
              <textarea className="inp min-h-28" maxLength={BIRTHDAY_MESSAGE_MAX} value={draft} onChange={(e) => setDraft(e.target.value)} />
            </label>
            <span className="text-[13px] text-muted">{t.raw("placeholders") as string}</span>
            <div className="rounded-xl bg-[color-mix(in_srgb,var(--ok)_10%,transparent)] p-3 text-sm whitespace-pre-wrap">
              <b className="mb-1 block text-xs text-muted">{t("preview")}</b>
              {fill(thisMonth[0]?.name ?? "Ali", draft)}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const text = draft.trim() === defaultMessage.trim() ? "" : draft;
                    const r = await saveBirthdayMessage(outletId, text);
                    setMsg(r.ok ? { text: t("saved") } : { text: t("failed"), bad: true });
                    if (r.ok) {
                      setSaved(text);
                      setEditing(false);
                      router.refresh();
                    }
                  })
                }
              >
                {t("save")}
              </button>
              <button className="btn btn-sec" onClick={() => setDraft(defaultMessage)}>
                {t("useStandard")}
              </button>
            </div>
          </div>
        ) : null}

        {voucherName ? (
          <p className="m-0 text-sm text-muted">{t("voucherNote", { voucher: voucherName })}</p>
        ) : (
          <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] p-3 text-sm font-semibold">{t("noVoucher")}</p>
        )}
        {which === "next" ? <p className="m-0 text-sm text-muted">{t("nextHint")}</p> : null}
        {msg ? (
          <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
            {msg.text}
          </p>
        ) : null}

        {rows.length === 0 ? <p className="m-0 text-muted">{t("none")}</p> : null}
        <div className="flex flex-col">
          {rows.map((r) => {
            const isToday = r.birthday.slice(5) === today;
            const sent = r.sentThisYear || sentNow.includes(r.id);
            return (
              <div key={r.id} className={`flex flex-wrap items-center gap-3 border-b border-line py-2.5 ${isToday ? "bg-[color-mix(in_srgb,var(--brand)_7%,transparent)]" : ""}`} data-testid="birthday-row">
                <div className="w-14 flex-none text-center">
                  <b className="block text-lg leading-none">{Number(r.birthday.slice(8, 10))}</b>
                  <span className="text-xs text-muted">{f.dateTime(new Date(`${r.birthday}T00:00:00`), { month: "short" })}</span>
                </div>
                <div className="min-w-0 grow">
                  <b>
                    {r.name} {isToday ? `🎉 ${t("today")}` : ""}
                  </b>
                  <span className="block text-sm text-muted">
                    {formatPhone(r.phone)}
                    {sent ? ` · ✓ ${t("greeted")}` : ""}
                    {r.voucherThisYear || (sent && voucherName) ? ` · 🎁 ${t("voucherGiven")}` : ""}
                  </span>
                </div>
                {which === "this" ? (
                  r.marketingOk ? (
                    <a
                      href={whatsappLink(r.phone, fill(r.name))}
                      target="_blank"
                      rel="noreferrer"
                      data-testid="whatsapp"
                      className={`btn min-h-10 px-3.5 text-sm ${sent ? "btn-sec" : "bg-[#1fa855] text-white"}`}
                      onClick={() => {
                        setSentNow((s) => [...s, r.id]);
                        void markBirthdaySent(outletId, r.id).then((res) => {
                          if (!res.ok) setMsg({ text: t("failed"), bad: true });
                          else router.refresh();
                        });
                      }}
                    >
                      {sent ? t("sendAgain") : t("whatsapp")}
                    </a>
                  ) : (
                    <span className="text-[13px] text-muted" title={t("noConsentHint")}>
                      🚫 {t("noConsent")}
                    </span>
                  )
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
