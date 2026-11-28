"use client";
/**
 * Small single-series charts for reports (dataviz method: thin bars, 4px
 * rounded data-end square at the baseline, 2px gaps, value at the tip,
 * hover/focus tooltip on every mark, and a table view so nothing is
 * colour- or hover-only). Bar colour comes from the --chart CSS variable.
 */
import { useId, useState, type ReactNode } from "react";

type Tip = { x: number; y: number; value: string; label: string } | null;

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div
      role="presentation"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs shadow"
      style={{ left: tip.x, top: tip.y - 6 }}
    >
      <div className="text-sm font-bold text-ink tabular-nums">{tip.value}</div>
      <div className="text-muted">{tip.label}</div>
    </div>
  );
}

export function TableView({ summary, head, rows }: { summary: string; head: [string, string]; rows: [string, string][] }) {
  return (
    <details className="mt-2 text-sm print:hidden">
      <summary className="cursor-pointer text-muted">{summary}</summary>
      <table className="mt-1.5 w-full border-collapse">
        <thead>
          <tr className="text-left text-[13px] text-muted">
            <th className="border-b border-line py-1.5 pr-2">{head[0]}</th>
            <th className="border-b border-line py-1.5 text-right">{head[1]}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([a, b], i) => (
            <tr key={i}>
              <td className="border-b border-line py-1.5 pr-2">{a}</td>
              <td className="border-b border-line py-1.5 text-right tabular-nums">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Horizontal bars, one per category, largest first. Value printed at the tip. */
export function BarList({ data, empty }: { data: { label: string; value: number; display: string }[]; empty: ReactNode }) {
  const [tip, setTip] = useState<Tip>(null);
  const id = useId();
  if (!data.length) return <p className="m-0 text-sm text-muted">{empty}</p>;
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="relative flex flex-col gap-0.5" onPointerLeave={() => setTip(null)}>
      {data.map((d, i) => (
        <div key={`${id}-${i}`} className="grid grid-cols-[minmax(0,9em)_minmax(0,1fr)_auto] items-center gap-2.5 py-1 text-sm">
          <span className="truncate">{d.label}</span>
          <span
            tabIndex={0}
            aria-label={`${d.label}: ${d.display}`}
            className="group flex h-6 items-center outline-none"
            onPointerMove={(e) => {
              const box = (e.currentTarget.closest(".relative") as HTMLElement).getBoundingClientRect();
              setTip({ x: e.clientX - box.left, y: e.clientY - box.top, value: d.display, label: d.label });
            }}
            onFocus={(e) => {
              const box = (e.currentTarget.closest(".relative") as HTMLElement).getBoundingClientRect();
              const r = e.currentTarget.getBoundingClientRect();
              setTip({ x: r.left - box.left + 40, y: r.top - box.top, value: d.display, label: d.label });
            }}
            onBlur={() => setTip(null)}
          >
            <span
              className="block h-3.5 rounded-r-[4px] bg-[var(--chart)] transition-[filter] group-hover:brightness-110 group-focus-visible:ring-2 group-focus-visible:ring-ink"
              style={{ width: `${Math.max(1, (d.value / max) * 100)}%` }}
            />
          </span>
          <b className="tabular-nums">{d.display}</b>
        </div>
      ))}
      <Tooltip tip={tip} />
    </div>
  );
}

/** Vertical columns (hours of the day, days of the period). Only the peak is labelled. */
export function Columns({
  data,
  height = 140,
  tickEvery,
  ariaLabel,
}: {
  data: { label: string; tick: string; value: number; display: string }[];
  height?: number;
  tickEvery: number;
  ariaLabel: string;
}) {
  const [tip, setTip] = useState<Tip>(null);
  const max = Math.max(...data.map((d) => d.value), 0);
  const peak = max > 0 ? data.findIndex((d) => d.value === max) : -1;
  return (
    <div className="relative" role="group" aria-label={ariaLabel} onPointerLeave={() => setTip(null)}>
      <div className="flex items-end gap-[2px] border-b border-line" style={{ height }}>
        {data.map((d, i) => {
          const h = max ? (d.value / max) * (height - 22) : 0;
          return (
            <div
              key={i}
              tabIndex={0}
              aria-label={`${d.label}: ${d.display}`}
              className="group relative flex h-full flex-1 items-end justify-center outline-none"
              onPointerMove={(e) => {
                const box = (e.currentTarget.parentElement!.parentElement as HTMLElement).getBoundingClientRect();
                setTip({ x: e.clientX - box.left, y: height - h - 4, value: d.display, label: d.label });
              }}
              onFocus={(e) => {
                const box = (e.currentTarget.parentElement!.parentElement as HTMLElement).getBoundingClientRect();
                const r = e.currentTarget.getBoundingClientRect();
                setTip({ x: r.left - box.left + r.width / 2, y: height - h - 4, value: d.display, label: d.label });
              }}
              onBlur={() => setTip(null)}
            >
              {i === peak ? (
                <span className="absolute text-[11px] font-bold whitespace-nowrap text-ink tabular-nums" style={{ bottom: h + 4 }}>
                  {d.display}
                </span>
              ) : null}
              <span
                className="block w-full max-w-6 rounded-t-[4px] bg-[var(--chart)] group-hover:brightness-110 group-focus-visible:ring-2 group-focus-visible:ring-ink"
                style={{ height: d.value > 0 ? Math.max(2, h) : 0 }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-[2px] pt-1 text-[11px] text-muted">
        {data.map((d, i) => (
          <span key={i} className="flex-1 text-center whitespace-nowrap">
            {i % tickEvery === 0 ? d.tick : ""}
          </span>
        ))}
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}
