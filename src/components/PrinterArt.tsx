/**
 * IKEA-style line drawings for the printer set-up steps. Simple outlines,
 * no words (captions are translated next to them), work in light and dark mode.
 */
import type { ReactNode } from "react";

export const ART = [
  "power",
  "paper",
  "usbCable",
  "pdHub",
  "drawerCable",
  "tapConnect",
  "testPrint",
  "lanRouter",
  "statusSheet",
  "typeIp",
  "trust",
  "playStore",
  "bridgeApp",
  "useBridge",
  "builtIn",
] as const;
export type ArtId = (typeof ART)[number];

const S = { fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SOFT = "var(--soft)";
const BRAND = "var(--brand)";

/** Receipt printer seen from the front-left, paper slot on top. */
function Printer({ x, y, paper = 0, lidOpen = false }: { x: number; y: number; paper?: number; lidOpen?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {paper ? <path {...S} fill="#fff" d={`M22 8 L22 ${8 - paper} L58 ${8 - paper} L58 8 M28 ${14 - paper} h24 M28 ${20 - paper} h18`} /> : null}
      <rect {...S} fill={SOFT} x="6" y="8" width="68" height="44" rx="8" />
      {lidOpen ? <path {...S} fill={SOFT} d="M10 8 L18 -22 L74 -22 L70 8" /> : <path {...S} d="M14 8 v6 h52 v-6" />}
      <circle {...S} cx="62" cy="40" r="4" />
      <path {...S} d="M14 40 h22" />
    </g>
  );
}

function Tablet({ x, y, w = 70, h = 96, children }: { x: number; y: number; w?: number; h?: number; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect {...S} fill={SOFT} width={w} height={h} rx="9" />
      <rect {...S} fill="#fff" x="6" y="8" width={w - 12} height={h - 18} rx="3" />
      {children}
    </g>
  );
}

function Router({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path {...S} d="M12 0 L8 -26 M48 0 L52 -26" />
      <rect {...S} fill={SOFT} x="0" y="0" width="60" height="22" rx="6" />
      <circle cx="14" cy="11" r="2.5" fill={BRAND} />
      <circle cx="24" cy="11" r="2.5" fill={BRAND} />
      <path {...S} d="M66 -16 q8 8 0 16 M72 -22 q14 14 0 28" />
    </g>
  );
}

function Drawer({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect {...S} fill={SOFT} width="96" height="30" rx="5" />
      <path {...S} d="M8 8 h80 M36 20 h24" />
    </g>
  );
}

/** A pointing finger, tip at (x, y). */
function Finger({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) ${flip ? "scale(-1 1)" : ""}`}>
      <path {...S} fill="#fff" d="M0 0 q-6 0 -6 8 v26 q-10 -6 -14 2 q8 8 16 22 h26 q8 -12 6 -30 q-1 -8 -8 -8 q-3 -6 -9 -3 q-3 -5 -9 -2 v-7 q0 -8 -6 -8 z" />
    </g>
  );
}

function Check({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cx="0" cy="0" r="15" fill={BRAND} />
      <path fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" d="M-7 0 l5 5 l9 -10" />
    </g>
  );
}

function Arrow({ d }: { d: string }) {
  return (
    <g>
      <path {...S} stroke={BRAND} strokeDasharray="5 5" d={d} />
    </g>
  );
}

function Plug({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect {...S} fill={SOFT} x="-8" y="0" width="16" height="14" rx="3" />
      <path {...S} d="M-4 0 v-6 M4 0 v-6" />
    </g>
  );
}

function scene(id: ArtId): ReactNode {
  switch (id) {
    case "power":
      return (
        <>
          <Printer x={50} y={62} />
          <path {...S} d="M124 92 q30 0 30 24 h32" />
          <Plug x={194} y={108} />
          <rect {...S} x="204" y="94" width="22" height="34" rx="4" />
          <Finger x={112} y={102} flip />
        </>
      );
    case "paper":
      return (
        <>
          <Printer x={70} y={78} lidOpen />
          <circle {...S} fill="#fff" cx="110" cy="30" r="15" />
          <circle {...S} cx="110" cy="30" r="5" />
          <Arrow d="M110 50 v18" />
          <path {...S} d="M125 32 q20 6 22 22" />
        </>
      );
    case "usbCable":
      return (
        <>
          <Printer x={10} y={70} />
          <path {...S} d="M84 104 q40 0 46 -20 q6 -20 40 -20" />
          <rect {...S} fill={BRAND} x="166" y="58" width="10" height="12" rx="2" />
          <Tablet x={176} y={22} w={56} h={84} />
        </>
      );
    case "pdHub":
      return (
        <>
          <Printer x={0} y={86} />
          <path {...S} d="M76 118 q22 0 30 -22" />
          <g transform="translate(96 62)">
            <rect {...S} fill={SOFT} width="40" height="34" rx="7" />
            <rect x="8" y="9" width="10" height="6" rx="1.5" fill={BRAND} />
            <rect x="22" y="9" width="10" height="6" rx="1.5" fill="currentColor" />
            <text x="20" y="28" fontSize="8" fontWeight="700" textAnchor="middle" fill="currentColor">
              PD
            </text>
          </g>
          <path {...S} d="M136 78 q14 0 22 -16" />
          <Tablet x={158} y={8} w={60} h={86} />
          <path {...S} stroke={BRAND} d="M116 62 q0 -35 -40 -35" />
          <rect {...S} fill={SOFT} x="20" y="14" width="34" height="26" rx="5" />
          <path {...S} d="M30 14 v-7 M44 14 v-7 M54 27 h22" />
          <path fill="none" stroke={BRAND} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" d="M196 40 l-6 12 h8 l-6 12" />
        </>
      );
    case "drawerCable":
      return (
        <>
          <Printer x={70} y={12} />
          <Drawer x={58} y={92} />
          <path {...S} stroke={BRAND} d="M146 52 q24 0 24 30 q0 24 -16 24" />
          <rect {...S} fill={BRAND} x="140" y="44" width="10" height="9" rx="1.5" />
        </>
      );
    case "tapConnect":
      return (
        <Tablet x={60} y={8} w={120} h={130}>
          <rect x="18" y="26" width="84" height="16" rx="5" fill={BRAND} />
          <path {...S} d="M18 58 h70 M18 74 h56 M18 90 h64" />
          <Finger x={70} y={36} />
        </Tablet>
      );
    case "testPrint":
      return (
        <>
          <Printer x={60} y={70} paper={50} />
          <Check x={170} y={44} />
        </>
      );
    case "lanRouter":
      return (
        <>
          <Printer x={8} y={74} />
          <path {...S} d="M84 108 q40 0 50 -14 q10 -14 32 -14" />
          <Router x={160} y={70} />
        </>
      );
    case "statusSheet":
      return (
        <>
          <Printer x={6} y={74} paper={22} />
          <Finger x={48} y={110} />
          <Arrow d="M92 70 q16 -26 40 -26" />
          <g transform="translate(136 14)">
            <path {...S} fill="#fff" d="M0 0 h92 v118 l-8 -5 l-8 5 l-8 -5 l-8 5 l-8 -5 l-8 5 l-8 -5 l-8 5 l-8 -5 l-8 5 l-8 -5 l-4 5 z" />
            <path {...S} strokeWidth={2} d="M12 16 h60 M12 30 h44 M12 44 h52" />
            <rect x="6" y="58" width="80" height="22" rx="4" fill="color-mix(in srgb, var(--brand) 18%, transparent)" stroke={BRAND} strokeWidth="2" />
            <text x="46" y="73" fontSize="11" fontWeight="700" fontFamily="monospace" textAnchor="middle" fill="currentColor">
              192.168.1.50
            </text>
            <path {...S} strokeWidth={2} d="M12 94 h56" />
          </g>
        </>
      );
    case "typeIp":
      return (
        <Tablet x={50} y={10} w={140} h={124}>
          <rect {...S} fill="#fff" x="16" y="26" width="108" height="22" rx="5" />
          <text x="24" y="41" fontSize="11" fontFamily="monospace" fill="currentColor">
            192.168.1.50
          </text>
          <rect x="16" y="60" width="62" height="18" rx="5" fill={BRAND} />
          <path {...S} d="M16 94 h100 M16 106 h80" />
        </Tablet>
      );
    case "trust":
      return (
        <Tablet x={50} y={8} w={140} h={130}>
          <path {...S} fill="#fff" d="M70 24 l22 8 v16 q0 18 -22 26 q-22 -8 -22 -26 v-16 z" />
          <path fill="none" stroke={BRAND} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" d="M61 49 l6 6 l12 -13" />
          <rect x="34" y="88" width="72" height="18" rx="5" fill={BRAND} />
          <Finger x={92} y={98} />
        </Tablet>
      );
    case "playStore":
      return (
        <Tablet x={70} y={8} w={100} h={130}>
          <path {...S} fill={BRAND} stroke="none" d="M34 34 l34 20 l-34 20 z" />
          <rect x="22" y="92" width="56" height="16" rx="5" fill={BRAND} />
        </Tablet>
      );
    case "bridgeApp":
      return (
        <>
          <Tablet x={14} y={24} w={70} h={100}>
            <rect x="15" y="22" width="40" height="40" rx="10" fill={BRAND} />
            <text x="35" y="47" fontSize="10" fontWeight="700" textAnchor="middle" fill="#fff">
              RawBT
            </text>
          </Tablet>
          <path {...S} stroke={BRAND} d="M100 60 q10 14 0 28 M110 52 q18 22 0 44 M120 44 q26 30 0 60" />
          <Printer x={140} y={56} />
        </>
      );
    case "useBridge":
      return (
        <Tablet x={60} y={8} w={120} h={130}>
          <rect x="18" y="24" width="84" height="16" rx="5" fill={SOFT} stroke="currentColor" strokeWidth="2" />
          <rect x="18" y="50" width="84" height="16" rx="5" fill={BRAND} />
          <path {...S} d="M18 86 h70 M18 100 h50" />
          <Finger x={70} y={60} />
        </Tablet>
      );
    case "builtIn":
      return (
        <>
          <rect {...S} fill={SOFT} x="70" y="20" width="100" height="116" rx="12" />
          <rect {...S} fill="#fff" x="80" y="40" width="80" height="60" rx="4" />
          <path {...S} fill="#fff" d="M92 20 v-14 h56 v14" />
          <circle {...S} cx="120" cy="118" r="7" />
        </>
      );
  }
}

export function PrinterArt({ id, className = "" }: { id: ArtId; className?: string }) {
  return (
    <svg viewBox="0 0 240 150" role="img" aria-hidden="true" className={`h-auto w-full text-ink ${className}`}>
      {scene(id)}
    </svg>
  );
}
