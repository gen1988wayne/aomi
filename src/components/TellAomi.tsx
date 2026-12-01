"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { sendAppFeedback } from "@/app/app/voice-actions";

/** Dashboard card: owners tell the AOMI team what they like and what's missing or confusing. */
export function TellAomi({ businessId, page }: { businessId: string | null; page: string }) {
  const t = useTranslations("voice");
  const [rating, setRating] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sent" | "error">("idle");
  const [pending, start] = useTransition();
  return (
    <section className="card flex flex-col gap-2" data-testid="tell-aomi">
      <h2 className="text-lg font-bold">💬 {t("title")}</h2>
      {state === "sent" ? (
        <p className="m-0 font-semibold text-ok">{t("thanks")}</p>
      ) : (
        <>
          <p className="m-0 text-sm text-muted">{t("hint")}</p>
          <div className="flex gap-1" role="radiogroup" aria-label={t("rate")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={t("stars", { n })}
                onClick={() => setRating(n)}
                className={`text-2xl leading-none ${rating !== null && n <= rating ? "" : "opacity-30 grayscale"}`}
              >
                ⭐
              </button>
            ))}
          </div>
          <textarea className="inp min-h-20" maxLength={1000} value={message} placeholder={t("placeholder")} onChange={(e) => setMessage(e.target.value)} data-testid="tell-aomi-text" />
          <button
            className="btn btn-sec self-start"
            disabled={pending || !message.trim()}
            onClick={() =>
              start(async () => {
                const r = await sendAppFeedback({ businessId, rating, message, page });
                setState(r.ok ? "sent" : "error");
              })
            }
          >
            {t("send")}
          </button>
          {state === "error" ? <p className="m-0 text-sm font-semibold text-bad">{t("failed")}</p> : null}
        </>
      )}
    </section>
  );
}
