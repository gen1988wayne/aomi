"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Switch } from "@/components/Sheet";
import type { Addon, BusinessDetail } from "@/modules/admin/data";
import { addonInForce, type AddonState } from "@/modules/admin/roles";
import {
  FEATURE_GROUPS,
  type FeatureId,
  type Features,
} from "@/modules/features/features";
import {
  addNote,
  setOutletAddon,
  setOutletFeatures,
  setSuspended,
  type AdminResult,
} from "../../actions";

function useRun() {
  const t = useTranslations("admin.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const run = (
    p: () => Promise<AdminResult>,
    okText: string,
    after?: () => void,
  ) =>
    start(async () => {
      const r = await p();
      if (r.ok) {
        setMsg({ text: okText });
        after?.();
        router.refresh();
      } else setMsg({ text: t(r.error), bad: true });
    });
  const status = msg ? (
    <p
      role={msg.bad ? "alert" : "status"}
      className={`m-0 rounded-xl bg-soft p-2.5 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}
    >
      {msg.text}
    </p>
  ) : null;
  return { pending, run, status };
}

const DAY_CHOICES = [14, 30, 90, 365, null] as const;

/** One outlet: its plan / add-ons (give, trial, extend, switch off) and its feature switches. */
export function OutletPanel({
  outlet,
  addonIds,
  canManage,
  canFeatures,
}: {
  outlet: BusinessDetail["outlets"][number];
  addonIds: string[];
  /** May change plans and add-ons. */
  canManage: boolean;
  /** May change the feature switches. */
  canFeatures: boolean;
}) {
  const t = useTranslations("admin.business");
  const tp = useTranslations("settings.plan");
  const f = useFormatter();
  const { pending, run, status } = useRun();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<{
    state: AddonState;
    days: number | null;
    note: string;
  }>({ state: "active", days: 30, note: "" });
  const [feat, setFeat] = useState<Features>(outlet.features);
  const featDirty = (Object.keys(feat) as FeatureId[]).some(
    (k) => feat[k] !== outlet.features[k],
  );
  const byId = new Map<string, Addon>(outlet.addons.map((a) => [a.addon, a]));
  const proOn = byId.has("all_in_pro") && addonInForce(byId.get("all_in_pro")!);
  const name = (id: string) =>
    id === "all_in_pro" ? tp("allIn") : tp(`addons.${id}` as "addons.takeaway");

  return (
    <section className="card flex flex-col gap-3" data-testid="admin-outlet">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">🏪 {outlet.name}</h2>
        <span className="text-xs text-muted">
          {outlet.currency} ·{" "}
          {t("since", {
            date: f.dateTime(new Date(outlet.createdAt), {
              dateStyle: "medium",
            }),
          })}
        </span>
      </div>

      <h3 className="text-sm font-bold tracking-wide text-muted uppercase">
        {t("plan")}
      </h3>
      <div className="flex flex-col">
        {addonIds.map((id) => {
          const a = byId.get(id);
          const own = a ? addonInForce(a) : false;
          // Single add-ons are part of All-in Pro while it is on.
          const viaPro = !own && proOn && id !== "all_in_pro";
          const on = own || viaPro;
          return (
            <div
              key={id}
              className="flex flex-col gap-2 border-b border-line py-2 last:border-0"
              data-testid={`addon-${id}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <b className={id === "all_in_pro" ? "text-brand" : ""}>
                    {name(id)}
                  </b>
                  <span className="block text-[13px] text-muted">
                    {viaPro
                      ? t("viaPro")
                      : own
                        ? `${t(a!.status === "trialing" ? "stateTrial" : "stateOn")}${a!.currentPeriodEnd ? ` · ${t("until", { date: f.dateTime(new Date(a!.currentPeriodEnd), { dateStyle: "medium" }) })}` : ` · ${t("noEnd")}`}`
                        : a && a.status !== "cancelled"
                          ? t("stateEnded")
                          : t("stateOff")}
                    {a
                      ? ` · ${t(a.source === "admin" ? "byAomi" : "byBilling")}`
                      : ""}
                    {a?.note ? ` · “${a.note}”` : ""}
                  </span>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${on ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" : "bg-soft text-muted"}`}
                  >
                    {on ? t("on") : t("off")}
                  </span>
                  {canManage ? (
                    <button
                      className="btn btn-sec min-h-9 px-3 py-1 text-sm"
                      onClick={() => {
                        setEditing(editing === id ? null : id);
                        setForm({
                          state: own ? "off" : "active",
                          days: own ? null : 30,
                          note: "",
                        });
                      }}
                    >
                      {t("change")}
                    </button>
                  ) : null}
                </div>
              </div>
              {editing === id ? (
                <div className="flex flex-col gap-2 rounded-xl bg-soft p-3">
                  <div
                    className="flex flex-wrap gap-1.5"
                    role="radiogroup"
                    aria-label={t("change")}
                  >
                    {(["active", "trialing", "off"] as const).map((s) => (
                      <button
                        key={s}
                        role="radio"
                        aria-checked={form.state === s}
                        onClick={() => setForm({ ...form, state: s })}
                        className={`min-h-9 rounded-full border px-3 text-sm font-bold ${form.state === s ? "border-ink bg-ink text-bg" : "border-line bg-card"}`}
                      >
                        {t(`states.${s}`)}
                      </button>
                    ))}
                  </div>
                  {form.state !== "off" ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">{t("for")}</span>
                      {DAY_CHOICES.map((d) => (
                        <button
                          key={String(d)}
                          aria-pressed={form.days === d}
                          onClick={() => setForm({ ...form, days: d })}
                          className={`min-h-9 rounded-full border px-3 text-sm font-bold ${form.days === d ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
                        >
                          {d ? t("days", { n: d }) : t("forever")}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <input
                    className="inp"
                    maxLength={200}
                    value={form.note}
                    placeholder={t("notePh")}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                  />
                  <div className="flex gap-2">
                    <button
                      className="btn"
                      disabled={pending}
                      onClick={() =>
                        run(
                          () =>
                            setOutletAddon({
                              outletId: outlet.id,
                              addon: id as "all_in_pro",
                              state: form.state,
                              days: form.state === "off" ? null : form.days,
                              note: form.note,
                            }),
                          t("saved"),
                          () => setEditing(null),
                        )
                      }
                    >
                      {t("save")}
                    </button>
                    <button
                      className="btn btn-sec"
                      onClick={() => setEditing(null)}
                    >
                      {t("cancel")}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <h3 className="text-sm font-bold tracking-wide text-muted uppercase">
        {t("features")}
      </h3>
      <p className="m-0 text-[13px] text-muted">{t("featuresHint")}</p>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {[...FEATURE_GROUPS.customer, ...FEATURE_GROUPS.cashier].map((k) => (
          <div
            key={k}
            className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2"
          >
            <span className="text-sm font-semibold">
              {t(`featureNames.${k}`)}
            </span>
            <Switch
              on={feat[k]}
              label={t(`featureNames.${k}`)}
              disabled={!canFeatures}
              onChange={(v) => setFeat({ ...feat, [k]: v })}
            />
          </div>
        ))}
      </div>
      {canFeatures && featDirty ? (
        <button
          className="btn self-start"
          disabled={pending}
          onClick={() =>
            run(() => setOutletFeatures(outlet.id, feat), t("saved"))
          }
        >
          {t("saveFeatures")}
        </button>
      ) : null}
      {status}
    </section>
  );
}

export function SuspendPanel({
  businessId,
  suspendedAt,
  reason,
  isDemo,
  canManage,
}: {
  businessId: string;
  suspendedAt: string | null;
  reason: string | null;
  isDemo: boolean;
  canManage: boolean;
}) {
  const t = useTranslations("admin.business");
  const f = useFormatter();
  const { pending, run, status } = useRun();
  const [why, setWhy] = useState("");
  const [confirm, setConfirm] = useState(false);
  return (
    <section
      className={`card flex flex-col gap-2 ${suspendedAt ? "border-bad" : ""}`}
    >
      <h2 className="text-lg font-bold">{t("account")}</h2>
      {suspendedAt ? (
        <>
          <p className="m-0 text-sm font-semibold text-bad">
            {t("suspendedSince", {
              date: f.dateTime(new Date(suspendedAt), {
                dateStyle: "medium",
                timeStyle: "short",
              }),
            })}
            {reason ? ` · “${reason}”` : ""}
          </p>
          {canManage ? (
            <button
              className="btn self-start bg-ok text-white"
              disabled={pending}
              onClick={() =>
                run(() => setSuspended(businessId, false, ""), t("reactivated"))
              }
            >
              {t("reactivate")}
            </button>
          ) : null}
        </>
      ) : (
        <>
          <p className="m-0 text-sm text-muted">{t("activeHint")}</p>
          {canManage && !isDemo ? (
            confirm ? (
              <div className="flex flex-col gap-2">
                <input
                  className="inp"
                  maxLength={200}
                  value={why}
                  autoFocus
                  placeholder={t("suspendWhy")}
                  onChange={(e) => setWhy(e.target.value)}
                />
                <span className="text-[13px] text-muted">
                  {t("suspendHint")}
                </span>
                <div className="flex gap-2">
                  <button
                    className="btn bg-bad text-white"
                    disabled={pending || !why.trim()}
                    onClick={() =>
                      run(
                        () => setSuspended(businessId, true, why),
                        t("suspendedDone"),
                        () => setConfirm(false),
                      )
                    }
                  >
                    {t("suspendConfirm")}
                  </button>
                  <button
                    className="btn btn-sec"
                    onClick={() => setConfirm(false)}
                  >
                    {t("cancel")}
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="self-start text-sm font-bold text-bad underline"
                onClick={() => setConfirm(true)}
              >
                {t("suspend")}
              </button>
            )
          ) : null}
        </>
      )}
      {status}
    </section>
  );
}

export function NotesPanel({
  businessId,
  notes,
  canManage,
}: {
  businessId: string;
  notes: BusinessDetail["notes"];
  canManage: boolean;
}) {
  const t = useTranslations("admin.business");
  const f = useFormatter();
  const { pending, run, status } = useRun();
  const [body, setBody] = useState("");
  return (
    <section className="card flex flex-col gap-2">
      <h2 className="text-lg font-bold">{t("notes")}</h2>
      {canManage ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim())
              run(
                () => addNote(businessId, body),
                t("noteAdded"),
                () => setBody(""),
              );
          }}
        >
          <textarea
            className="inp min-h-20"
            maxLength={2000}
            value={body}
            placeholder={t("notePlaceholder")}
            onChange={(e) => setBody(e.target.value)}
          />
          <button
            className="btn btn-sec self-start"
            disabled={pending || !body.trim()}
          >
            {t("addNote")}
          </button>
        </form>
      ) : null}
      {status}
      {notes.length === 0 ? (
        <p className="m-0 text-sm text-muted">{t("noNotes")}</p>
      ) : null}
      {notes.map((n) => (
        <div
          key={n.id}
          className="border-b border-line pb-2 text-sm last:border-0"
        >
          <p className="m-0 whitespace-pre-wrap">{n.body}</p>
          <span className="text-xs text-muted">
            {n.adminEmail} ·{" "}
            {f.dateTime(new Date(n.createdAt), {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>
        </div>
      ))}
    </section>
  );
}
