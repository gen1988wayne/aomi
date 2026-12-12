"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import { BULK_COLUMNS, parseCSV, templateRows, toCSV, validateBulkRows, type BulkResult } from "@/modules/menu";
import { importItems } from "./actions";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

async function readTable(file: File): Promise<unknown[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import("read-excel-file/browser");
    // Keep numbers as the text Excel stored, so prices never pass through floats.
    return readSheet(file, { parseNumber: (s: string) => s });
  }
  if (/\.(csv|txt)$/i.test(file.name) || file.type === "text/csv") return parseCSV(await file.text());
  throw new Error("fileType");
}

export function BulkUploadSheet({
  outletId,
  currency,
  onClose,
  onImported,
}: {
  outletId: string;
  currency: CurrencyCode;
  onClose: () => void;
  onImported: (count: number) => void;
}) {
  const t = useTranslations("menu.bulk");
  const tm = useTranslations("menu");
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const good = result?.rows.filter((r) => r.errors.length === 0) ?? [];
  const bad = (result?.rows.length ?? 0) - good.length;

  function downloadTemplate() {
    // BOM so Excel opens Chinese names correctly.
    const blob = new Blob(["﻿" + toCSV(templateRows(currency))], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "aomi-menu-template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function copyForSheets() {
    await navigator.clipboard.writeText(templateRows(currency).map((r) => r.join("\t")).join("\n"));
    setCopied(true);
  }

  async function onFile(file: File | undefined) {
    setResult(null);
    setError(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setError(t("errors.tooBig"));
    try {
      const table = await readTable(file);
      const r = validateBulkRows(table, currency);
      if (r.headerError) setError(t(`errors.${r.headerError}` as "errors.noRows"));
      else setResult(r);
    } catch (e) {
      setError(t((e as Error).message === "fileType" ? "errors.fileType" : "errors.unreadable"));
    }
  }

  return (
    <Sheet
      wide
      title={t("title")}
      onClose={onClose}
      footer={
        <>
          <div className="grow" />
          <button
            className="btn"
            disabled={!good.length || pending}
            onClick={() =>
              start(async () => {
                const r = await importItems(outletId, good.map((x) => x.item));
                if (r.ok) onImported(r.count ?? good.length);
                else setError(tm(`errors.${r.error}` as "errors.saveFailed"));
              })
            }
          >
            {pending ? t("importing") : t("import", { count: good.length })}
          </button>
        </>
      }
    >
      <ol className="m-0 flex flex-col gap-1 pl-5">
        <li>{t("step1")}</li>
        <li>
          {t.rich("step2", { code: (c) => <code className="rounded bg-soft px-1">{c}</code> })}
        </li>
        <li>{t("step3")}</li>
      </ol>
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" onClick={downloadTemplate}>
          {t("downloadTemplate")}
        </button>
        <button type="button" className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" onClick={copyForSheets}>
          {copied ? t("copied") : t("copyForSheets")}
        </button>
        <span className="text-[13px] text-muted">{t("columns", { columns: BULK_COLUMNS.join(", ") })}</span>
      </div>
      <label className="cursor-pointer rounded-[14px] border-2 border-dashed border-line p-[18px] text-center text-muted">
        {t("chooseFile")}
        <input
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(e) => onFile(e.target.files?.[0])}
        />
      </label>
      {error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {error}
        </p>
      ) : null}
      {result ? (
        <>
          <p className="m-0">
            {t("summary", { ok: good.length, total: result.rows.length })}
            {bad ? <span className="font-semibold text-bad"> {t("skipped", { count: bad })}</span> : null}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-[13px] text-muted">
                  {["row", "category", "name", "price", "options", "check"].map((h) => (
                    <th key={h} className={`border-b border-line px-2.5 py-2 ${h === "price" ? "text-right" : ""}`}>
                      {t(`col.${h}` as "col.row")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.line} className="align-top">
                    <td className="border-b border-line px-2.5 py-2">{r.line}</td>
                    <td className="border-b border-line px-2.5 py-2">{r.item.category}</td>
                    <td className="border-b border-line px-2.5 py-2">
                      {r.item.name}
                      {r.item.name_zh ? <div className="text-muted">{r.item.name_zh}</div> : null}
                    </td>
                    <td className="border-b border-line px-2.5 py-2 text-right tabular-nums">{r.errors.some((e) => e.code === "priceNotNumber" || e.code === "missingPrice") ? "—" : formatMoney(r.item.price, currency)}
                    </td>
                    <td className="border-b border-line px-2.5 py-2">
                      {r.item.optionGroups.map((g) => (
                        <div key={g.name}>
                          {g.name}
                          {g.required ? "*" : ""}: {g.choices.map((c) => c.name).join(", ")}
                        </div>
                      ))}
                    </td>
                    <td className="border-b border-line px-2.5 py-2">
                      {r.errors.length ? (
                        <span className="font-semibold text-bad">
                          {r.errors.map((e) => t(`rowErrors.${e.code}` as "rowErrors.missingName", e.values ?? {})).join("; ")}
                        </span>
                      ) : (
                        "✓"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </Sheet>
  );
}
