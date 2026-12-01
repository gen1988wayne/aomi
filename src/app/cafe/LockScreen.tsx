"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { pinSignIn } from "./actions";

export type LockStaff = { userId: string; name: string; role: string };

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"];

/** Staff tiles, then a big PIN pad for the tapped person. */
export function LockScreen({ staff }: { staff: LockStaff[] }) {
  const t = useTranslations("cafe");
  const tr = useTranslations("roles");
  const [who, setWho] = useState<LockStaff | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(p: string) {
    if (!who || p.length < 4) return;
    start(async () => {
      const r = await pinSignIn(who.userId, p);
      // Success redirects; we only get here on failure.
      setPin("");
      setError(r.error === "wrong" ? t("wrong", { left: r.left ?? 0 }) : t(`errors.${r.error}`));
    });
  }
  function press(k: string) {
    setError(null);
    if (k === "⌫") setPin(pin.slice(0, -1));
    else if (k === "OK") submit(pin);
    else if (pin.length < 6) setPin(pin + k);
  }

  if (staff.length === 0) {
    return (
      <section className="card mx-auto flex max-w-md flex-col gap-2" data-testid="no-staff">
        <h1 className="text-xl font-bold">{t("noStaffTitle")}</h1>
        <p className="m-0 text-muted">{t("noStaffBody")}</p>
      </section>
    );
  }
  if (!who) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-center text-2xl font-extrabold sm:text-3xl">👋 {t("whoAreYou")}</h1>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {staff.map((s) => (
            <button
              key={s.userId}
              onClick={() => {
                setWho(s);
                setPin("");
                setError(null);
              }}
              className="card flex min-h-32 flex-col items-center justify-center gap-2 text-center hover:border-brand"
              data-testid="staff-tile"
            >
              <span className="grid size-14 place-items-center rounded-full bg-brand text-2xl font-extrabold text-white" aria-hidden>
                {s.name.slice(0, 1).toUpperCase()}
              </span>
              <b className="text-lg leading-tight">{s.name}</b>
              <span className="text-sm text-muted">{tr(s.role as "owner")}</span>
            </button>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="mx-auto flex max-w-sm flex-col items-center gap-4" data-testid="pin-pad">
      <button className="self-start text-sm font-bold text-muted" onClick={() => setWho(null)}>
        ← {t("back")}
      </button>
      <span className="grid size-16 place-items-center rounded-full bg-brand text-3xl font-extrabold text-white" aria-hidden>
        {who.name.slice(0, 1).toUpperCase()}
      </span>
      <h1 className="text-2xl font-extrabold">{t("hello", { name: who.name })}</h1>
      <p className="m-0 text-muted">{t("typePin")}</p>
      <div className="flex gap-3" aria-label={t("pinLabel")} data-testid="pin-dots">
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
          <span key={i} className={`size-4 rounded-full ${i < pin.length ? "bg-ink" : "border-2 border-line"}`} />
        ))}
      </div>
      {/* Hardware keyboards: type the PIN and press Enter. */}
      <input
        className="sr-only"
        autoFocus
        inputMode="numeric"
        aria-label={t("pinLabel")}
        value={pin}
        onChange={(e) => {
          setError(null);
          setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 6));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit(pin);
        }}
        data-testid="pin-input"
      />
      {error ? (
        <p role="alert" className="m-0 text-center font-semibold text-bad">
          {error}
        </p>
      ) : null}
      <div className="grid w-full grid-cols-3 gap-3">
        {KEYS.map((k) => (
          <button
            key={k}
            disabled={pending || (k === "OK" && pin.length < 4)}
            onClick={() => press(k)}
            className={`min-h-16 rounded-2xl text-2xl font-extrabold ${k === "OK" ? "bg-brand text-white disabled:opacity-40" : "border border-line bg-card"}`}
            aria-label={k === "⌫" ? t("delete") : k === "OK" ? t("signIn") : k}
          >
            {k === "OK" ? t("signIn") : k}
          </button>
        ))}
      </div>
    </section>
  );
}
