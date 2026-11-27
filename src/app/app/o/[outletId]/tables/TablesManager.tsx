"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import { formatMoney } from "@/modules/money";
import { addTable, deleteTable, renameTable, resetTableQr, type TableResult } from "./actions";

export type TableCard = { id: string; label: string; link: string; svg: string };

type Props = {
  outletId: string;
  businessName: string;
  tables: TableCard[];
  limit: number;
  freeLimit: number;
  canEdit: boolean;
  addonPrice: number;
  allInPrice: number;
};

export function useTableName() {
  const t = useTranslations("tables");
  return (label: string) => (/^\d+$/.test(label) ? t("tableN", { n: label }) : label);
}

export function TablesManager({ outletId, businessName, tables, limit, freeLimit, canEdit, addonPrice, allInPrice }: Props) {
  const t = useTranslations("tables");
  const tc = useTranslations("common");
  const name = useTableName();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [editing, setEditing] = useState<TableCard | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "delete" | "reset"; table: TableCard } | null>(null);
  const atLimit = tables.length >= limit;

  const run = (p: Promise<TableResult>, okText?: string, after?: () => void) =>
    start(async () => {
      const r = await p;
      if (r.ok) {
        setMsg(okText ? { text: okText } : null);
        after?.();
      } else if (r.error === "limit") setUpgrade(true);
      else setMsg({ text: t(`errors.${r.error}`), bad: true });
    });

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setMsg({ text: t("copied") });
    } catch {
      setMsg({ text: link });
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2.5 print:hidden">
        {canEdit ? (
          <button className="btn" disabled={pending} onClick={() => (atLimit ? setUpgrade(true) : run(addTable(outletId)))}>
            + {t("addTable")}
          </button>
        ) : null}
        <button className="btn btn-sec" onClick={() => window.print()}>
          {t("printAll")}
        </button>
        <span className="text-sm text-muted">{t("count", { count: tables.length })}</span>
      </div>
      {limit <= freeLimit ? (
        <div className="mb-3.5 rounded-xl border border-[color-mix(in_srgb,var(--brand)_30%,transparent)] bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] p-3 text-sm print:hidden">
          {t.rich("freeBanner", { limit: freeLimit, price: formatMoney(addonPrice, "MYR"), b: (c) => <b>{c}</b> })}
        </div>
      ) : null}
      {msg ? (
        <p role="status" className={`mb-3 rounded-xl bg-soft p-3 text-sm font-semibold print:hidden ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}

      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr))] print:grid-cols-3">
        {tables.map((tb) => (
          <div key={tb.id} className="card flex flex-col items-center gap-2 text-center break-inside-avoid print:border-black">
            <span className="hidden text-sm font-bold print:block">{businessName}</span>
            <b className="text-lg">{name(tb.label)}</b>
            <div
              className="w-[160px] rounded-xl bg-white p-2.5 leading-none [&_svg]:h-auto [&_svg]:w-full"
              role="img"
              aria-label={t("qrFor", { table: name(tb.label) })}
              dangerouslySetInnerHTML={{ __html: tb.svg }}
            />
            <span className="hidden text-sm print:block">{t("scanToOrder")}</span>
            <code className="text-xs break-all text-muted print:hidden">{tb.link}</code>
            <div className="flex flex-wrap justify-center gap-2 print:hidden">
              <button className="btn min-h-9 px-3 py-1.5 text-sm" onClick={() => copy(tb.link)}>
                {t("copyLink")}
              </button>
              <a className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" href={tb.link} target="_blank" rel="noreferrer">
                {t("open")}
              </a>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap justify-center gap-3 text-[13px] font-bold print:hidden">
                <button className="text-muted" onClick={() => setEditing(tb)}>
                  {t("rename")}
                </button>
                <button className="text-muted" onClick={() => setConfirm({ kind: "reset", table: tb })}>
                  {t("newQr")}
                </button>
                <button className="text-bad" onClick={() => setConfirm({ kind: "delete", table: tb })}>
                  {t("delete")}
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <p className="text-[13px] text-muted print:hidden">{t("printHint")}</p>

      {editing ? (
        <RenameSheet
          table={editing}
          pending={pending}
          onClose={() => setEditing(null)}
          onSave={(label) => run(renameTable(outletId, editing.id, label), t("saved"), () => setEditing(null))}
        />
      ) : null}
      {confirm ? (
        <Sheet
          title={confirm.kind === "delete" ? t("deleteTitle", { table: name(confirm.table.label) }) : t("newQrTitle", { table: name(confirm.table.label) })}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="btn btn-sec grow" onClick={() => setConfirm(null)}>
                {tc("cancel")}
              </button>
              <button
                className={`btn grow ${confirm.kind === "delete" ? "bg-bad text-white" : ""}`}
                disabled={pending}
                onClick={() =>
                  run(
                    confirm.kind === "delete" ? deleteTable(outletId, confirm.table.id) : resetTableQr(outletId, confirm.table.id),
                    confirm.kind === "delete" ? t("deleted") : t("qrReset"),
                    () => setConfirm(null),
                  )
                }
              >
                {confirm.kind === "delete" ? t("delete") : t("newQr")}
              </button>
            </>
          }
        >
          <p className="m-0">{confirm.kind === "delete" ? t("deleteBody") : t("newQrBody")}</p>
        </Sheet>
      ) : null}
      {upgrade ? (
        <Sheet
          title={t("upgradeTitle")}
          onClose={() => setUpgrade(false)}
          footer={
            <>
              <div className="grow" />
              <button className="btn" onClick={() => setUpgrade(false)}>
                {tc("close")}
              </button>
            </>
          }
        >
          <p className="m-0">
            {t.rich("upgradeBody", {
              limit: freeLimit,
              price: formatMoney(addonPrice, "MYR"),
              allIn: formatMoney(allInPrice, "MYR"),
              b: (c) => <b>{c}</b>,
            })}
          </p>
          <p className="m-0 text-sm text-muted">{t("upgradeSoon")}</p>
        </Sheet>
      ) : null}
    </>
  );
}

function RenameSheet({ table, pending, onClose, onSave }: { table: TableCard; pending: boolean; onClose: () => void; onSave: (label: string) => void }) {
  const t = useTranslations("tables");
  const tc = useTranslations("common");
  const [label, setLabel] = useState(table.label);
  return (
    <Sheet
      title={t("rename")}
      onClose={onClose}
      footer={
        <>
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {tc("cancel")}
          </button>
          <button className="btn" disabled={pending || !label.trim()} onClick={() => onSave(label)}>
            {tc("save")}
          </button>
        </>
      }
    >
      <label className="field">
        {t("labelField")}
        <input className="inp" value={label} maxLength={20} autoFocus onChange={(e) => setLabel(e.target.value)} />
        <span className="text-xs font-normal">{t("labelHint")}</span>
      </label>
    </Sheet>
  );
}
