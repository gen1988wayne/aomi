"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { TeamMember } from "@/modules/admin/data";
import { CREW_ID_RE, CREW_PERMISSIONS, CREW_PRESETS, type CrewPermission } from "@/modules/admin/roles";
import { createCrew, removeCrew, resetCrewPassword, resetCrewTwoStep, setCrewDisabled, updateCrew, type CrewResult } from "./actions";

/** A readable temporary password (no look-alike characters). */
function tempPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const a = new Uint32Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => chars[n % chars.length]).join("");
}

function Permissions({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const t = useTranslations("admin.team");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        <span className="self-center text-xs font-bold text-muted">{t("presets")}</span>
        {(Object.keys(CREW_PRESETS) as (keyof typeof CREW_PRESETS)[]).map((k) => (
          <button key={k} type="button" className="min-h-8 rounded-full border border-line bg-card px-3 text-xs font-bold" onClick={() => onChange([...CREW_PRESETS[k]])}>
            {t(`preset.${k}`)}
          </button>
        ))}
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {CREW_PERMISSIONS.map((p) => (
          <label key={p} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${value.includes(p) ? "border-brand bg-[color-mix(in_srgb,var(--brand)_6%,transparent)]" : "border-line"}`}>
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--brand)]"
              checked={value.includes(p)}
              disabled={p === "view"}
              onChange={(e) => onChange(e.target.checked ? [...value, p] : value.filter((x) => x !== p))}
              data-testid={`perm-${p}`}
            />
            <span>
              <b className="block">{t(`perm.${p}.name`)}</b>
              <span className="text-xs text-muted">{t(`perm.${p}.hint`)}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

export function TeamView({ team, me, now }: { team: TeamMember[]; me: string; now: string }) {
  const t = useTranslations("admin.team");
  const f = useFormatter();
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  // The temporary password is made in the browser when asked for (never during server rendering).
  const [form, setForm] = useState({ name: "", crewId: "", password: "", permissions: [...CREW_PRESETS.support] as string[] });
  const [created, setCreated] = useState<{ crewId: string; password: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ name: string; permissions: string[] }>({ name: "", permissions: [] });
  const [newPw, setNewPw] = useState<{ userId: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const run = (p: () => Promise<CrewResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await p();
      setMsg(r.ok ? { text: ok } : { text: t(`errors.${r.error}`), bad: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  const permText = (m: TeamMember) => (m.isFounder ? t("founderAll") : m.permissions.map((p) => t(`perm.${p as CrewPermission}.name`)).join(" · "));

  return (
    <div className="flex max-w-[900px] flex-col gap-4">
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      <section className="card flex flex-col gap-1 p-0">
        {team.map((m) => (
          <div key={m.userId} className="flex flex-col gap-2 border-b border-line p-4 last:border-0" data-testid="team-row">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <b className="block">
                  {m.name || m.login} {m.userId === me ? <span className="text-xs font-normal text-muted">({t("you")})</span> : null}
                </b>
                <span className="text-sm text-muted">
                  {m.crewId ? t("crewIdIs", { id: m.crewId }) : m.login}
                  {" · "}
                  {m.lastLoginAt ? t("lastLogin", { when: f.relativeTime(new Date(m.lastLoginAt), new Date(now)) }) : t("neverLoggedIn")}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {m.isFounder ? <span className="rounded-full bg-[#1f1a17] px-2.5 py-0.5 text-xs font-bold text-white">{t("founder")}</span> : null}
                {m.disabled ? <span className="rounded-full bg-bad px-2.5 py-0.5 text-xs font-bold text-white">{t("disabled")}</span> : null}
                {m.lockedUntil ? <span className="rounded-full bg-warn px-2.5 py-0.5 text-xs font-bold text-white">{t("locked")}</span> : null}
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${m.twoStep ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" : "bg-soft text-muted"}`}>
                  {m.twoStep ? t("twoStepOn") : t("twoStepOff")}
                </span>
              </div>
            </div>
            <span className="text-[13px]">{permText(m)}</span>
            {!m.isFounder && m.userId !== me ? (
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn btn-sec min-h-9 px-3 py-1 text-sm"
                  onClick={() => {
                    setEditing(editing === m.userId ? null : m.userId);
                    setEdit({ name: m.name, permissions: m.permissions });
                  }}
                >
                  {t("edit")}
                </button>
                <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" disabled={pending} onClick={() => setNewPw({ userId: m.userId, password: tempPassword() })}>
                  {t("resetPassword")}
                </button>
                {m.twoStep ? (
                  <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" disabled={pending} onClick={() => run(() => resetCrewTwoStep(m.userId), t("reset2faDone"))}>
                    {t("reset2fa")}
                  </button>
                ) : null}
                <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" disabled={pending} onClick={() => run(() => setCrewDisabled(m.userId, !m.disabled), m.disabled ? t("enabledDone") : t("disabledDone"))}>
                  {m.disabled ? t("enable") : t("disable")}
                </button>
                {confirm === m.userId ? (
                  <button className="btn min-h-9 bg-bad px-3 py-1 text-sm text-white" disabled={pending} onClick={() => run(() => removeCrew(m.userId), t("removed"), () => setConfirm(null))}>
                    {t("removeConfirm")}
                  </button>
                ) : (
                  <button className="px-2 text-sm font-bold text-bad" onClick={() => setConfirm(m.userId)}>
                    {t("remove")}
                  </button>
                )}
              </div>
            ) : null}
            {newPw?.userId === m.userId ? (
              <div className="flex flex-col gap-2 rounded-xl bg-soft p-3">
                <span className="text-sm">{t("newPasswordHint")}</span>
                <div className="flex flex-wrap gap-2">
                  <input className="inp min-w-0 grow font-mono" value={newPw.password} onChange={(e) => setNewPw({ ...newPw, password: e.target.value })} aria-label={t("tempPassword")} />
                  <button className="btn" disabled={pending} onClick={() => run(() => resetCrewPassword(m.userId, newPw.password), t("passwordResetDone", { password: newPw.password }), () => setNewPw(null))}>
                    {t("setPassword")}
                  </button>
                </div>
              </div>
            ) : null}
            {editing === m.userId ? (
              <div className="flex flex-col gap-3 rounded-xl bg-soft p-3">
                <label className="field">
                  {t("name")}
                  <input className="inp" maxLength={60} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                </label>
                <Permissions value={edit.permissions} onChange={(v) => setEdit({ ...edit, permissions: v })} />
                <button className="btn self-start" disabled={pending || !edit.name.trim()} onClick={() => run(() => updateCrew(m.userId, edit), t("saved"), () => setEditing(null))}>
                  {t("save")}
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </section>

      <form
        className="card flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const done = { crewId: form.crewId.trim().toLowerCase(), password: form.password };
          run(() => createCrew(form), t("created"), () => {
            setCreated(done);
            setForm({ name: "", crewId: "", password: "", permissions: [...CREW_PRESETS.support] });
          });
        }}
        data-testid="create-crew"
      >
        <h2 className="text-lg font-bold">+ {t("addTitle")}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="field">
            {t("name")}
            <input className="inp" required maxLength={60} value={form.name} placeholder={t("namePh")} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="field">
            {t("crewId")}
            <input
              className="inp"
              required
              maxLength={30}
              autoCapitalize="none"
              value={form.crewId}
              placeholder="ali"
              onChange={(e) => setForm({ ...form, crewId: e.target.value.toLowerCase().replace(/\s/g, "") })}
            />
          </label>
          <label className="field">
            {t("tempPassword")}
            <span className="flex gap-1.5">
              <input className="inp min-w-0 font-mono" required minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} data-testid="temp-password" />
              <button type="button" className="btn btn-sec px-3" title={t("generate")} aria-label={t("generate")} onClick={() => setForm({ ...form, password: tempPassword() })}>
                🎲
              </button>
            </span>
          </label>
        </div>
        {form.crewId && !CREW_ID_RE.test(form.crewId) ? <span className="text-sm font-semibold text-bad">{t("crewIdRule")}</span> : <span className="text-xs text-muted">{t("crewIdRule")}</span>}
        <Permissions value={form.permissions} onChange={(v) => setForm({ ...form, permissions: v })} />
        <button className="btn self-start" disabled={pending || !form.name.trim() || !CREW_ID_RE.test(form.crewId) || form.password.length < 10}>
          {t("create")}
        </button>
      </form>

      {created ? (
        <div className="card flex flex-col gap-1 border-2 border-ok" role="status" data-testid="created-box">
          <b>{t("handOver")}</b>
          <span className="text-sm">
            {t("handOverLink")} <code className="rounded bg-soft px-1.5">/crew/login</code>
          </span>
          <span className="text-sm">
            {t("crewId")}: <code className="rounded bg-soft px-1.5">{created.crewId}</code> · {t("tempPassword")}: <code className="rounded bg-soft px-1.5">{created.password}</code>
          </span>
          <span className="text-xs text-muted">{t("handOverHint")}</span>
        </div>
      ) : null}
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
