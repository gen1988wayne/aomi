"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Enrolment = { factorId: string; qr: string; secret: string };

/**
 * setup: create an authenticator (QR to scan), then confirm it with a code.
 * verify: enter the code from the app. Both end with a fully signed-in session.
 */
export function MfaForm({ mode }: { mode: "setup" | "verify" }) {
  const t = useTranslations("adminMfa");
  const router = useRouter();
  const [enrol, setEnrol] = useState<Enrolment | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const supabase = createClient();
      const { data, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) return setError(t("errors.notReady"));
      if (mode === "verify") {
        const f = data.totp.find((x) => x.status === "verified");
        return f ? setFactorId(f.id) : setError(t("errors.noFactor"));
      }
      // Remove half-finished set-ups from an earlier try, then start a new one.
      for (const f of data.all.filter((x) => x.factor_type === "totp" && x.status !== "verified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: e, error: enrolError } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `AOMI Admin ${new Date().toISOString().slice(0, 10)}` });
      if (enrolError || !e) return setError(t("errors.notReady"));
      setEnrol({ factorId: e.id, qr: e.totp.qr_code, secret: e.totp.secret });
      setFactorId(e.id);
    })();
  }, [mode, t]);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!factorId || !/^\d{6}$/.test(code)) return setError(t("errors.sixDigits"));
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (e) {
      setBusy(false);
      setCode("");
      return setError(t("errors.wrongCode"));
    }
    // The new (two-step) session is in the cookies now; the server reads it on the next page.
    router.replace("/admin");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {mode === "setup" ? (
        <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-sm">
          <li>{t("step1")}</li>
          <li>{t("step2")}</li>
          <li>{t("step3")}</li>
        </ol>
      ) : (
        <p className="m-0 text-sm">{t("verifyHint")}</p>
      )}
      {enrol ? (
        <div className="card flex flex-col items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrol.qr} alt={t("qrAlt")} className="size-52 rounded-xl bg-white p-2" data-testid="mfa-qr" />
          <span className="text-xs text-muted">{t("cantScan")}</span>
          <code className="rounded-lg bg-soft px-2 py-1 text-sm break-all select-all" data-testid="mfa-secret">
            {enrol.secret}
          </code>
        </div>
      ) : null}
      <form className="flex flex-col gap-2" onSubmit={submit}>
        <label className="field">
          {t("code")}
          <input
            className="inp text-center text-2xl tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            data-testid="mfa-code"
          />
        </label>
        <button className="btn min-h-12" disabled={busy || !factorId || code.length !== 6}>
          {busy ? t("checking") : t(mode === "setup" ? "turnOn" : "continue")}
        </button>
      </form>
      {error ? (
        <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
          {error}
        </p>
      ) : null}
      <p className="m-0 text-[13px] text-muted">{t("lostPhone")}</p>
    </div>
  );
}
