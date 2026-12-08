"use client";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import { formatPhone } from "@/modules/members/phone";
import { adjustPoints, getMemberDetail, giveVoucher, resetMemberPin, type MemberDetail } from "./actions";

export type MemberRow = {
  id: string;
  name: string;
  phone: string;
  birthday: string | null;
  points: number;
  stamps: number;
  visits: number;
  lastVisitAt: string | null;
  marketingOk: boolean;
  joinedAt: string;
};

export function MembersView({
  outletId,
  rows,
  total,
  query,
  vouchers,
  featureOn,
  stamps,
  joinLink,
  joinSvg,
}: {
  outletId: string;
  rows: MemberRow[];
  total: number;
  query: string;
  vouchers: { id: string; name: string; source: string }[];
  featureOn: boolean;
  stamps: number | null;
  joinLink: string;
  joinSvg: string;
}) {
  const t = useTranslations("members");
  const f = useFormatter();
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(query);
  // Keep the id only, so the panel shows fresh numbers after each change.
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find((r) => r.id === openId) ?? null;
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      {!featureOn ? (
        <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] p-3 text-sm font-semibold">
          {t("featureOff")}{" "}
          <Link className="text-brand underline" href={`/portal/o/${outletId}/settings?s=features`}>
            {t("turnOn")}
          </Link>
        </p>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="card flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">{t("count", { count: total })}</h2>
            <Link className="text-sm font-bold text-brand" href={`/portal/o/${outletId}/settings?s=loyalty`}>
              {t("loyaltySettings")} →
            </Link>
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              router.push(q.trim() ? `${path}?q=${encodeURIComponent(q.trim())}` : path);
            }}
          >
            <input className="inp min-w-0 grow" type="search" placeholder={t("search")} aria-label={t("search")} value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn btn-sec">{t("find")}</button>
          </form>
          {rows.length === 0 ? (
            <p className="m-0 text-muted">{query ? t("noMatch") : t("empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="text-left text-[13px] text-muted">
                    <th className="border-b border-line px-2 py-2">{t("col.name")}</th>
                    <th className="border-b border-line px-2 py-2">{t("col.phone")}</th>
                    <th className="border-b border-line px-2 py-2 text-right">{t("col.points")}</th>
                    {stamps ? <th className="border-b border-line px-2 py-2 text-right">{t("col.stamps")}</th> : null}
                    <th className="border-b border-line px-2 py-2 text-right">{t("col.visits")}</th>
                    <th className="border-b border-line px-2 py-2">{t("col.lastVisit")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.id} className="cursor-pointer hover:bg-soft" onClick={() => setOpenId(m.id)}>
                      <td className="border-b border-line px-2 py-2 font-semibold">
                        <button className="text-left">{m.name}</button>
                      </td>
                      <td className="border-b border-line px-2 py-2 whitespace-nowrap">{formatPhone(m.phone)}</td>
                      <td className="border-b border-line px-2 py-2 text-right tabular-nums">{m.points}</td>
                      {stamps ? (
                        <td className="border-b border-line px-2 py-2 text-right tabular-nums">
                          {m.stamps}/{stamps}
                        </td>
                      ) : null}
                      <td className="border-b border-line px-2 py-2 text-right tabular-nums">{m.visits}</td>
                      <td className="border-b border-line px-2 py-2 whitespace-nowrap text-muted">{m.lastVisitAt ? f.dateTime(new Date(m.lastVisitAt), { dateStyle: "medium" }) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <aside className="card flex h-fit flex-col items-center gap-2 text-center">
          <h2 className="text-[17px] font-bold">{t("joinTitle")}</h2>
          <p className="m-0 text-sm text-muted">{t("joinHint")}</p>
          <div className="w-[170px] rounded-xl bg-white p-2 leading-none [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={t("joinTitle")} dangerouslySetInnerHTML={{ __html: joinSvg }} />
          <div className="flex flex-wrap justify-center gap-2">
            <button
              className="btn btn-sec min-h-9 px-3 py-1 text-sm"
              onClick={async () => {
                await navigator.clipboard?.writeText(joinLink).catch(() => {});
                setCopied(true);
              }}
            >
              {copied ? t("copied") : t("copyLink")}
            </button>
            <a className="btn btn-sec min-h-9 px-3 py-1 text-sm" href={joinLink} target="_blank" rel="noreferrer">
              {t("openLink")}
            </a>
          </div>
        </aside>
      </div>
      {open ? <MemberSheet outletId={outletId} member={open} vouchers={vouchers} stamps={stamps} onClose={() => setOpenId(null)} onChanged={() => router.refresh()} /> : null}
    </div>
  );
}

function MemberSheet({
  outletId,
  member,
  vouchers,
  stamps,
  onClose,
  onChanged,
}: {
  outletId: string;
  member: MemberRow;
  vouchers: { id: string; name: string; source: string }[];
  stamps: number | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations("members");
  const f = useFormatter();
  const [detail, setDetail] = useState<MemberDetail | null>(null);
  const [pts, setPts] = useState("");
  const [note, setNote] = useState("");
  const [give, setGive] = useState(vouchers.find((v) => v.source === "manual")?.id ?? vouchers[0]?.id ?? "");
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const reload = useCallback(() => getMemberDetail(outletId, member.id).then((r) => r.ok && setDetail(r.data!)), [outletId, member.id]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const result = (ok: boolean, good: string, error?: string) => {
    setMsg(ok ? { text: good } : { text: t(`errors.${error ?? "failed"}`), bad: true });
    if (ok) {
      onChanged();
      void reload();
    }
  };

  return (
    <Sheet title={member.name} onClose={onClose} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="rounded-xl bg-soft p-3 text-sm">
            <div>
              📱 <b>{formatPhone(member.phone)}</b>
            </div>
            {member.birthday ? <div>🎂 {f.dateTime(new Date(member.birthday), { day: "numeric", month: "long" })}</div> : null}
            <div>
              ⭐ {t("pointsN", { n: member.points })}
              {stamps ? ` · ${t("stampsN", { n: member.stamps, total: stamps })}` : ""} · {t("visitsN", { n: member.visits })}
            </div>
            <div className="text-muted">
              {t("joined", { date: f.dateTime(new Date(member.joinedAt), { dateStyle: "medium" }) })} · {member.marketingOk ? t("marketingYes") : t("marketingNo")}
            </div>
          </div>

          <form
            className="flex flex-col gap-2 rounded-xl border border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const r = await adjustPoints(outletId, member.id, Number(pts), note);
                result(r.ok, t("pointsSaved"), r.ok ? undefined : r.error);
                if (r.ok) {
                  setPts("");
                  setNote("");
                }
              });
            }}
          >
            <b className="text-sm">{t("adjustTitle")}</b>
            <div className="flex gap-2">
              <input className="inp w-28" inputMode="numeric" placeholder="+50 / -20" aria-label={t("adjustPoints")} value={pts} onChange={(e) => setPts(e.target.value.replace(/[^0-9-]/g, ""))} />
              <input className="inp min-w-0 grow" placeholder={t("reasonPh")} aria-label={t("reason")} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button className="btn btn-sec w-fit" disabled={pending || !pts || pts === "-" || !note.trim()}>
              {t("save")}
            </button>
          </form>

          {vouchers.length ? (
            <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
              <b className="text-sm">{t("giveTitle")}</b>
              <div className="flex gap-2">
                <select className="inp min-w-0 grow" value={give} aria-label={t("giveTitle")} onChange={(e) => setGive(e.target.value)}>
                  {vouchers.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-sec"
                  disabled={pending || !give}
                  onClick={() =>
                    start(async () => {
                      const r = await giveVoucher(outletId, member.id, give);
                      result(r.ok, t("voucherGiven"), r.ok ? undefined : r.error);
                    })
                  }
                >
                  {t("give")}
                </button>
              </div>
            </div>
          ) : null}

          <form
            className="flex flex-col gap-2 rounded-xl border border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const r = await resetMemberPin(outletId, member.id, pin);
                result(r.ok, t("pinReset"), r.ok ? undefined : r.error);
                if (r.ok) setPin("");
              });
            }}
          >
            <b className="text-sm">{t("resetTitle")}</b>
            <span className="text-[13px] text-muted">{t("resetHint")}</span>
            <div className="flex gap-2">
              <input className="inp w-36 tracking-[0.3em]" type="password" inputMode="numeric" maxLength={6} aria-label={t("newPin")} placeholder="••••" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
              <button className="btn btn-sec" disabled={pending || pin.length < 4}>
                {t("setPin")}
              </button>
            </div>
          </form>
          {msg ? (
            <p role="status" className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
              {msg.text}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-3">
          <div>
            <b className="text-sm">{t("vouchersTitle")}</b>
            {!detail ? <p className="text-sm text-muted">…</p> : detail.vouchers.length === 0 ? <p className="m-0 text-sm text-muted">{t("noVouchers")}</p> : null}
            {detail?.vouchers.map((v) => (
              <div key={v.id} className="flex justify-between gap-2 border-b border-line py-1.5 text-sm">
                <span>
                  {v.name} <span className="font-mono text-xs text-muted">{v.code}</span>
                </span>
                <span className={v.usedAt ? "text-muted" : new Date(v.expiresAt) < new Date() ? "text-bad" : "text-ok"}>
                  {v.usedAt ? t("used") : new Date(v.expiresAt) < new Date() ? t("expired") : t("until", { date: f.dateTime(new Date(v.expiresAt), { dateStyle: "short" }) })}
                </span>
              </div>
            ))}
          </div>
          <div>
            <b className="text-sm">{t("historyTitle")}</b>
            {detail?.ledger.length === 0 ? <p className="m-0 text-sm text-muted">{t("noHistory")}</p> : null}
            {detail?.ledger.map((l) => (
              <div key={l.id} className="flex justify-between gap-2 border-b border-line py-1.5 text-sm">
                <span>
                  {t(`reason_${l.reason}` as "reason_earn")}
                  {l.note ? <span className="text-muted"> · {l.note}</span> : null}
                  <span className="block text-xs text-muted">{f.dateTime(new Date(l.createdAt), { dateStyle: "medium", timeStyle: "short" })}</span>
                </span>
                <span className={`tabular-nums ${l.points < 0 ? "text-bad" : "text-ok"}`}>
                  {l.points ? `${l.points > 0 ? "+" : ""}${l.points}` : ""}
                  {l.stamps ? ` ${l.stamps > 0 ? "+" : ""}${l.stamps}★` : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
