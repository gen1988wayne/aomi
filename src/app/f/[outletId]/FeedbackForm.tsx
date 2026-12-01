"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { browserSessionId } from "@/lib/local-store";
import { mediaUrl } from "@/modules/media/media";
import { COMMENT_MAX, isHappy } from "@/modules/feedback/feedback";
import type { FeedbackOutlet } from "@/modules/feedback/data";
import { markGoogleOpened, submitFeedback } from "./actions";

export function Stars({ value, onPick, size = "text-5xl" }: { value: number; onPick: (n: number) => void; size?: string }) {
  const t = useTranslations("feedback");
  return (
    <div className="flex justify-center gap-1.5" role="radiogroup" aria-label={t("rateLabel")}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={t("stars", { n })}
          onClick={() => onPick(n)}
          className={`${size} leading-none transition-transform active:scale-90 ${n <= value ? "" : "opacity-25 grayscale"}`}
          data-testid={`star-${n}`}
        >
          ⭐
        </button>
      ))}
    </div>
  );
}

/** Pick stars → happy: thanks + Google review button · unhappy: private note first (Google still offered). */
export function FeedbackForm({ outlet, token, initialRating }: { outlet: FeedbackOutlet; token: string | null; initialRating: number }) {
  const t = useTranslations("feedback");
  const [rating, setRating] = useState(initialRating);
  const [comment, setComment] = useState("");
  const [contact, setContact] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logo = mediaUrl(outlet.logoPath);
  const happy = rating > 0 && isHappy(rating);

  // The star rating is saved as soon as it's picked (the comment can follow).
  async function save(n: number, extra?: { comment: string; contact: string }) {
    setBusy(true);
    setError(null);
    const r = await submitFeedback(outlet.id, { rating: n, comment: extra?.comment ?? "", contact: extra?.contact ?? "", token: token ?? undefined, session: token ? browserSessionId() : undefined });
    setBusy(false);
    if (r.ok) setId(r.id);
    else setError(t(`errors.${r.error}`));
    return r.ok;
  }
  const first = useRef(false);
  useEffect(() => {
    if (initialRating && !first.current) {
      first.current = true;
      void save(initialRating);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const google = outlet.googleUrl ? (
    <a
      href={outlet.googleUrl}
      target="_blank"
      rel="noopener"
      onClick={() => id && void markGoogleOpened(outlet.id, id)}
      className={happy ? "btn min-h-14 w-full text-lg" : "text-center text-sm font-bold text-muted underline"}
      data-testid="google-link"
    >
      {happy ? `⭐ ${t("googleButton")}` : t("googleSmall")}
    </a>
  ) : null;

  return (
    <div data-theme={outlet.theme} style={{ "--brand": outlet.brandColor } as CSSProperties} className="min-h-full grow bg-bg text-ink">
      <main className="mx-auto flex min-h-screen max-w-[480px] flex-col gap-5 p-5">
        <div className="flex flex-col items-center gap-2 pt-4 text-center">
          <div
            className="grid size-16 place-items-center rounded-2xl bg-[var(--brand)] bg-cover bg-center text-2xl font-extrabold text-white shadow"
            style={logo ? { backgroundImage: `url("${logo}")` } : undefined}
          >
            {logo ? "" : outlet.businessName.slice(0, 1)}
          </div>
          <b className="text-lg">{outlet.businessName}</b>
        </div>
        <section className="card flex flex-col gap-4 text-center">
          <h1 className="text-2xl font-extrabold">{t("question")}</h1>
          <Stars
            value={rating}
            onPick={(n) => {
              setRating(n);
              setSent(false);
              void save(n);
            }}
          />
          {rating === 0 ? <p className="m-0 text-sm text-muted">{t("tapStar")}</p> : null}
        </section>

        {rating > 0 && happy ? (
          <section className="card flex flex-col gap-3 text-center" data-testid="happy">
            <b className="text-xl">🎉 {t("thanksHappy")}</b>
            {outlet.googleUrl ? <p className="m-0 text-sm text-muted">{t("googleAsk")}</p> : null}
            {google}
            <label className="field text-left">
              {t("commentOptional")}
              <textarea className="inp min-h-20" maxLength={COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)} />
            </label>
            {comment.trim() ? (
              <button className="btn btn-sec" disabled={busy} onClick={async () => (await save(rating, { comment, contact })) && setSent(true)}>
                {t("send")}
              </button>
            ) : null}
            {sent ? <p className="m-0 text-sm font-semibold text-ok">{t("sentHappy")}</p> : null}
          </section>
        ) : null}

        {rating > 0 && !happy ? (
          <section className="card flex flex-col gap-3" data-testid="unhappy">
            <b className="text-center text-xl">{t("sorry")}</b>
            {sent ? (
              <p className="m-0 text-center font-semibold text-ok">{t("sentUnhappy")}</p>
            ) : (
              <>
                <label className="field">
                  {t("whatWrong")}
                  <textarea className="inp min-h-24" maxLength={COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)} data-testid="comment" />
                </label>
                <label className="field">
                  {t("contact")}
                  <input className="inp" maxLength={80} value={contact} placeholder={t("contactPh")} onChange={(e) => setContact(e.target.value)} />
                </label>
                <button className="btn min-h-12" disabled={busy || !comment.trim()} onClick={async () => (await save(rating, { comment, contact })) && setSent(true)}>
                  {t("sendPrivate")}
                </button>
                <span className="text-center text-xs text-muted">{t("privateNote")}</span>
              </>
            )}
            {google}
          </section>
        ) : null}

        {error ? (
          <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
            {error}
          </p>
        ) : null}
        {token ? (
          <Link href={`/t/${token}`} className="text-center text-sm font-bold text-brand">
            ← {t("backToMenu")}
          </Link>
        ) : null}
      </main>
    </div>
  );
}
