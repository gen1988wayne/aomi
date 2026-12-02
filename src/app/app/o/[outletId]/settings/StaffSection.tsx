"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition, type ReactNode } from "react";
import { Sheet } from "@/components/Sheet";
import { STAFF_ROLES, type StaffRole } from "@/modules/staff/staff";
import { isPinOnlyEmail } from "@/modules/cafe/pin";
import { addPinStaff, changeStaffRole, removeStaff, resetStaffPassword, setStaffLogin, type StaffResult } from "./staff-actions";

export type StaffRow = {
  userId: string;
  name: string;
  email: string;
  role: string;
  outletIds: string[] | null;
  isMe: boolean;
  createdHere: boolean;
  hasPin: boolean;
  /** Their ID for the Backend Portal and PIN checks ("" = not set). */
  code: string;
};

export function StaffSection({ outletId, staff, outlets, lock = null }: { outletId: string; staff: StaffRow[]; outlets: { id: string; name: string }[]; lock?: ReactNode }) {
  const t = useTranslations("settings.staff");
  const tr = useTranslations("roles");
  const [open, setOpen] = useState<null | { kind: "add" } | { kind: "password"; row: StaffRow } | { kind: "remove"; row: StaffRow } | { kind: "pin"; row: StaffRow }>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const report = (r: StaffResult, okText: string) => setMsg(r.ok ? { text: okText } : { text: t(`errors.${r.error}` as "errors.failed"), bad: true });
  const outletNames = (ids: string[] | null) => (ids ? ids.map((id) => outlets.find((o) => o.id === id)?.name).filter(Boolean).join(", ") : t("allOutlets"));

  return (
    <section className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{t("title")}</h2>
        {lock ? null : (
          <button className="btn" onClick={() => setOpen({ kind: "add" })}>
            + {t("add")}
          </button>
        )}
      </div>
      {lock}
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
      {staff.map((s) => (
        <div key={s.userId} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <div className="min-w-0">
            <b>{s.name || s.email}</b>
            {s.isMe ? <span className="ml-1.5 text-sm text-muted">({t("you")})</span> : null}
            <div className="truncate text-sm text-muted">
              {isPinOnlyEmail(s.email) ? t("pinOnly") : s.email} · {outletNames(s.outletIds)}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.hasPin ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" : "bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn"}`}
              onClick={() => setOpen({ kind: "pin", row: s })}
              data-testid="staff-pin"
            >
              🔢 {s.code ? `ID ${s.code}` : t("noId")} · {s.hasPin ? t("pinSet") : t("pinNone")}
            </button>
            {s.role === "owner" || s.isMe ? (
              <span className="rounded-full bg-soft px-2.5 py-0.5 text-xs font-bold text-muted">{tr(s.role as StaffRole)}</span>
            ) : (
              <select
                className="inp w-auto min-h-9 px-2 py-1 text-sm"
                aria-label={t("roleFor", { name: s.name || s.email })}
                value={s.role}
                disabled={pending}
                onChange={(e) => start(async () => report(await changeStaffRole(outletId, s.userId, e.target.value), t("roleChanged")))}
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {tr(r)}
                  </option>
                ))}
              </select>
            )}
            {!s.isMe && s.role !== "owner" && s.createdHere ? (
              <button className="text-sm font-bold text-muted" onClick={() => setOpen({ kind: "password", row: s })}>
                {t("resetPassword")}
              </button>
            ) : null}
            {!s.isMe && s.role !== "owner" ? (
              <button className="text-sm font-bold text-bad" onClick={() => setOpen({ kind: "remove", row: s })}>
                {t("remove")}
              </button>
            ) : null}
          </div>
        </div>
      ))}
      <div className="rounded-xl bg-soft p-3 text-sm">
        <b>{t("rolesTitle")}</b>
        <ul className="m-0 mt-1 flex list-disc flex-col gap-0.5 pl-5">
          {STAFF_ROLES.map((r) => (
            <li key={r}>
              <b>{tr(r)}</b>: {t(`roleInfo.${r}`)}
            </li>
          ))}
        </ul>
      </div>

      {open?.kind === "add" ? (
        <AddStaffSheet
          outletId={outletId}
          outlets={outlets}
          onClose={() => setOpen(null)}
          onDone={(r, name) => {
            report(r, t("added", { name }));
            if (r.ok) setOpen(null);
          }}
        />
      ) : null}
      {open?.kind === "pin" ? (
        <PinSheet
          row={open.row}
          onClose={() => setOpen(null)}
          pending={pending}
          onSave={(code, pin, setErr) =>
            start(async () => {
              const r = await setStaffLogin(outletId, open.row.userId, code, pin);
              if (r.ok) {
                report(r, t("loginSaved", { name: open.row.name || open.row.email }));
                setOpen(null);
              } else setErr(t(`errors.${r.error}` as "errors.failed"));
            })
          }
        />
      ) : null}
      {open?.kind === "password" ? (
        <PasswordSheet
          row={open.row}
          onClose={() => setOpen(null)}
          onSave={(pw) =>
            start(async () => {
              const r = await resetStaffPassword(outletId, open.row.userId, pw);
              report(r, t("passwordReset", { name: open.row.name || open.row.email }));
              if (r.ok) setOpen(null);
            })
          }
          pending={pending}
        />
      ) : null}
      {open?.kind === "remove" ? (
        <Sheet
          title={t("removeTitle", { name: open.row.name || open.row.email })}
          onClose={() => setOpen(null)}
          footer={
            <>
              <button className="btn btn-sec grow" onClick={() => setOpen(null)}>
                {t("cancel")}
              </button>
              <button
                className="btn grow bg-bad text-white"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await removeStaff(outletId, open.row.userId);
                    report(r, t("removed", { name: open.row.name || open.row.email }));
                    setOpen(null);
                  })
                }
              >
                {t("remove")}
              </button>
            </>
          }
        >
          <p className="m-0">{open.row.createdHere ? t("removeBodyLogin") : t("removeBody")}</p>
        </Sheet>
      ) : null}
    </section>
  );
}

function AddStaffSheet({
  outletId,
  outlets,
  onClose,
  onDone,
}: {
  outletId: string;
  outlets: { id: string; name: string }[];
  onClose: () => void;
  onDone: (r: StaffResult, name: string) => void;
}) {
  const t = useTranslations("settings.staff");
  const tr = useTranslations("roles");
  const [f, setF] = useState({ name: "", code: "", pin: "", role: "cashier" as StaffRole, all: true, outletIds: [] as string[] });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Sheet
      title={t("add")}
      onClose={onClose}
      footer={
        <>
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {t("cancel")}
          </button>
          <button
            className="btn"
            disabled={pending || !f.name.trim() || !f.code.trim() || !/^[0-9]{4,6}$/.test(f.pin)}
            onClick={() =>
              start(async () => {
                const r = await addPinStaff(outletId, { name: f.name, code: f.code, pin: f.pin, role: f.role, outletIds: f.all ? null : f.outletIds });
                if (!r.ok) setError(t(`errors.${r.error}` as "errors.failed"));
                else onDone(r, f.name.trim());
              })
            }
          >
            {t("addButton")}
          </button>
        </>
      }
    >
      <label className="field">
        {t("name")}
        <input className="inp" value={f.name} maxLength={60} autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={t("namePh")} />
      </label>
      <label className="field">
        {t("staffId")}
        <input className="inp" value={f.code} maxLength={20} autoCapitalize="none" autoComplete="off" placeholder={t("staffIdPh")} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase().replace(/\s/g, "") })} data-testid="new-staff-code" />
        <span className="text-xs font-normal">{t("staffIdHint")}</span>
      </label>
      <label className="field">
        {t("pin")}
        <input
          className="inp max-w-[200px] text-center text-2xl tracking-[0.4em]"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={f.pin}
          onChange={(e) => setF({ ...f, pin: e.target.value.replace(/[^0-9]/g, "").slice(0, 6) })}
          data-testid="new-staff-pin"
        />
        <span className="text-xs font-normal">{t("pinHint")}</span>
      </label>
      <label className="field">
        {t("role")}
        <select className="inp" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as StaffRole })}>
          {STAFF_ROLES.map((r) => (
            <option key={r} value={r}>
              {tr(r)}
            </option>
          ))}
        </select>
        <span className="text-xs font-normal">{t(`roleInfo.${f.role}`)}</span>
      </label>
      {outlets.length > 1 ? (
        <div className="field">
          {t("outlets")}
          <label className="flex items-center gap-2 font-normal text-ink">
            <input type="checkbox" checked={f.all} onChange={(e) => setF({ ...f, all: e.target.checked })} />
            {t("allOutlets")}
          </label>
          {!f.all
            ? outlets.map((o) => (
                <label key={o.id} className="ml-6 flex items-center gap-2 font-normal text-ink">
                  <input
                    type="checkbox"
                    checked={f.outletIds.includes(o.id)}
                    onChange={(e) => setF({ ...f, outletIds: e.target.checked ? [...f.outletIds, o.id] : f.outletIds.filter((x) => x !== o.id) })}
                  />
                  {o.name}
                </label>
              ))
            : null}
        </div>
      ) : null}
      {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
    </Sheet>
  );
}

function PasswordSheet({ row, onClose, onSave, pending }: { row: StaffRow; onClose: () => void; onSave: (pw: string) => void; pending: boolean }) {
  const t = useTranslations("settings.staff");
  const [pw, setPw] = useState("");
  return (
    <Sheet
      title={t("resetTitle", { name: row.name || row.email })}
      onClose={onClose}
      footer={
        <>
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn" disabled={pending || pw.length < 8} onClick={() => onSave(pw)}>
            {t("save")}
          </button>
        </>
      }
    >
      <label className="field">
        {t("newPassword")}
        <input className="inp" type="text" autoComplete="new-password" value={pw} autoFocus onChange={(e) => setPw(e.target.value)} />
        <span className="text-xs font-normal">{t("passwordHint")}</span>
      </label>
    </Sheet>
  );
}

function PinSheet({ row, onClose, onSave, pending }: { row: StaffRow; onClose: () => void; onSave: (code: string, pin: string, setErr: (e: string) => void) => void; pending: boolean }) {
  const t = useTranslations("settings.staff");
  const [code, setCode] = useState(row.code);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const pinOk = pin === "" ? row.hasPin : /^[0-9]{4,6}$/.test(pin);
  return (
    <Sheet
      title={t("loginTitle", { name: row.name || row.email })}
      onClose={onClose}
      footer={
        <>
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn" disabled={pending || !code.trim() || !pinOk} onClick={() => onSave(code, pin, setErr)} data-testid="save-staff-pin">
            {t("save")}
          </button>
        </>
      }
    >
      <label className="field">
        {t("staffId")}
        <input className="inp" value={code} maxLength={20} autoCapitalize="none" autoComplete="off" onChange={(e) => setCode(e.target.value.toLowerCase().replace(/\s/g, ""))} data-testid="staff-code-input" />
        <span className="text-xs font-normal">{t("staffIdHint")}</span>
      </label>
      <label className="field">
        {row.hasPin ? t("newPinOptional") : t("newPin")}
        <input
          className="inp max-w-[200px] text-center text-2xl tracking-[0.4em]"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={pin}
          onChange={(e) => {
            setErr(null);
            setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 6));
          }}
          data-testid="staff-pin-input"
        />
        <span className="text-xs font-normal">{t("pinHint")}</span>
      </label>
      {err ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {err}
        </p>
      ) : null}
    </Sheet>
  );
}
