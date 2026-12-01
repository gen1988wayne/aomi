"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { TeamMember } from "@/modules/admin/data";
import { ADMIN_ROLES } from "@/modules/admin/roles";
import { addTeamMember, removeTeamMember, resetTeamTwoStep, type AdminResult } from "../actions";

export function TeamView({ team, me }: { team: TeamMember[]; me: string }) {
  const t = useTranslations("admin.team");
  const tr = useTranslations("admin.roles");
  const te = useTranslations("admin.errors");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<(typeof ADMIN_ROLES)[number]>("support");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const run = (p: () => Promise<AdminResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await p();
      setMsg(r.ok ? { text: ok } : { text: te(r.error), bad: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-2">
        <p className="m-0 text-sm text-muted">{t("hint")}</p>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          {ADMIN_ROLES.map((r) => (
            <li key={r}>
              <b>{tr(r)}</b>: {t(`roleHint.${r}`)}
            </li>
          ))}
        </ul>
      </section>
      <section className="card flex flex-col gap-2">
        {team.map((m) => (
          <div
            key={m.userId}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 last:border-0"
            data-testid="team-row"
          >
            <span className="min-w-0 truncate font-semibold">
              {m.email || m.userId}{" "}
              {m.userId === me ? (
                <span className="text-xs text-muted">({t("you")})</span>
              ) : null}
              <span
                className={`ml-2 rounded-full px-2 py-0.5 text-xs font-bold ${m.twoStep ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" : "bg-soft text-muted"}`}
              >
                {m.twoStep ? t("twoStepOn") : t("twoStepOff")}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <select
                className="inp min-h-9 w-auto py-1 text-sm"
                value={m.role}
                disabled={pending || m.userId === me}
                aria-label={t("role")}
                onChange={(e) =>
                  run(() => addTeamMember(m.email, e.target.value), t("saved"))
                }
              >
                {ADMIN_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {tr(r)}
                  </option>
                ))}
              </select>
              {m.userId !== me && m.twoStep ? (
                <button
                  className="px-2 text-sm font-bold text-muted"
                  disabled={pending}
                  onClick={() => run(() => resetTeamTwoStep(m.userId), t("reset2faDone"))}
                >
                  {t("reset2fa")}
                </button>
              ) : null}
              {m.userId !== me ? (
                <button
                  className="px-2 text-sm font-bold text-bad"
                  disabled={pending}
                  onClick={() =>
                    run(() => removeTeamMember(m.userId), t("removed"))
                  }
                >
                  {t("remove")}
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </section>
      <form
        className="card flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addTeamMember(email, role),
            t("added"),
            () => setEmail(""),
          );
        }}
      >
        <label className="field min-w-0 grow">
          {t("email")}
          <input
            className="inp"
            type="email"
            value={email}
            required
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@aomi.my"
          />
        </label>
        <label className="field">
          {t("role")}
          <select
            className="inp"
            value={role}
            onChange={(e) =>
              setRole(e.target.value as (typeof ADMIN_ROLES)[number])
            }
          >
            {ADMIN_ROLES.map((r) => (
              <option key={r} value={r}>
                {tr(r)}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" disabled={pending || !email.trim()}>
          + {t("add")}
        </button>
        <p className="m-0 w-full text-[13px] text-muted">{t("addHint")}</p>
      </form>
      {msg ? (
        <p
          role={msg.bad ? "alert" : "status"}
          className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}
        >
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
