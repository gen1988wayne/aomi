/**
 * Instruction-manual style line drawings for the landing page: round-head
 * figures, thick ink outlines, flat fills, one brand accent. Decorative only
 * (aria-hidden); every scene is a 240 × 180 viewBox.
 */
import type { ReactNode } from "react";

const INK = "var(--ink)";
const PAPER = "var(--card)";
const SOFT = "var(--soft)";
const BRAND = "var(--brand)";

function Scene({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 240 180"
      aria-hidden="true"
      className={`h-auto w-full ${className}`}
      fill={PAPER}
      stroke={INK}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

const Floor = () => <path d="M14 166h212" fill="none" />;

/** Small QR code drawn from squares, top-left at (x, y), size s. */
function Qr({ x, y, s }: { x: number; y: number; s: number }) {
  const c = s / 3.2;
  return (
    <g strokeWidth="1.5">
      <rect x={x} y={y} width={s} height={s} rx="1.5" />
      <rect x={x + 2} y={y + 2} width={c} height={c} fill={INK} stroke="none" />
      <rect x={x + s - c - 2} y={y + 2} width={c} height={c} fill={INK} stroke="none" />
      <rect x={x + 2} y={y + s - c - 2} width={c} height={c} fill={INK} stroke="none" />
      <rect x={x + s - c - 2} y={y + s - c - 2} width={c / 2} height={c / 2} fill={INK} stroke="none" />
    </g>
  );
}

/** Customer seated at a table scans the table QR with a phone. */
export function ScanScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      {/* chair */}
      <path d="M38 76v90M38 124h46M84 124v42" fill="none" />
      {/* customer */}
      <circle cx="68" cy="52" r="13" />
      <path d="M53 75q15-8 30 0l3 48H52z" fill={SOFT} />
      <path d="M56 120h50v11H56z" fill={SOFT} />
      <path d="M104 131v35h10" fill="none" />
      <path d="M80 82l20 10 6-12" fill="none" />
      {/* phone */}
      <rect x="100" y="62" width="14" height="22" rx="3" fill={BRAND} />
      {/* scan beam */}
      <path d="M118 72l60 18" fill="none" stroke={BRAND} strokeDasharray="4 5" />
      {/* table */}
      <path d="M122 110h98v7h-98z" />
      <path d="M134 117v49M208 117v49" fill="none" />
      {/* QR stand */}
      <path d="M176 110l4-28h20l4 28z" />
      <Qr x={182} y={86} s={16} />
    </Scene>
  );
}

/** Chef sees the new ticket on the kitchen tablet, with an alert. */
export function KitchenScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      {/* chef */}
      <path d="M57 44q-8-15 5-18q6-11 16-1q13 1 7 19z" />
      <circle cx="70" cy="58" r="12" />
      <path d="M52 80q18-9 36 0l5 60H47z" />
      <path d="M58 92h24l3 48H55z" fill={SOFT} />
      <path d="M60 140v26M80 140v26" fill="none" />
      <path d="M88 88l26 2" fill="none" />
      {/* counter */}
      <path d="M106 140h120v8H106z" fill={SOFT} />
      <path d="M116 148v18M216 148v18" fill="none" />
      {/* tablet (kitchen screen is always dark) */}
      <path d="M166 120v20" fill="none" />
      <rect x="120" y="58" width="94" height="62" rx="6" fill="#1e1b19" />
      <rect x="127" y="66" width="24" height="46" rx="2" strokeWidth="1.5" />
      <rect x="155" y="66" width="24" height="46" rx="2" strokeWidth="1.5" />
      <rect x="183" y="66" width="24" height="46" rx="2" strokeWidth="1.5" />
      <path d="M183 68h24v8h-24z" fill={BRAND} stroke="none" />
      <path d="M131 82h14M131 90h10M159 82h14M159 90h10M187 84h14M187 92h10" fill="none" strokeWidth="1.5" />
      {/* alert */}
      <path d="M220 52q8 8 0 16M228 46q13 14 0 28" fill="none" stroke={BRAND} />
    </Scene>
  );
}

/** Cashier at the POS tablet, receipt printing, cash drawer open. */
export function CashierScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      {/* cashier behind counter */}
      <circle cx="66" cy="50" r="13" />
      <path d="M48 74q18-9 36 0l3 38H45z" fill={SOFT} />
      <path d="M83 82l28 8" fill="none" />
      {/* counter */}
      <path d="M28 110h188v56H28z" fill={SOFT} />
      {/* POS tablet on stand */}
      <path d="M140 110l-6-10" fill="none" />
      <path d="M108 66l52-6 6 40-52 6z" />
      <path d="M116 74l36-4M117 82l24-3M118 90l30-3" fill="none" strokeWidth="1.5" />
      {/* receipt printer + paper */}
      <path d="M180 82l2-26h20l2 26" fill={PAPER} />
      <path d="M186 64h12M186 70h10M186 76h12" fill="none" strokeWidth="1.5" />
      <rect x="172" y="82" width="40" height="28" rx="4" />
      <circle cx="202" cy="96" r="3" fill={BRAND} stroke="none" />
      {/* open cash drawer */}
      <path d="M112 130h72v14h-72z" />
      <path d="M118 130v-6h60v6" fill="none" strokeWidth="1.5" />
      <circle cx="148" cy="137" r="2.5" fill={INK} stroke="none" />
    </Scene>
  );
}

/** Owner signs up on a phone; a green check appears. */
export function SignupScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      <circle cx="70" cy="40" r="13" />
      <path d="M54 63q16-8 32 0l3 50H51z" fill={SOFT} />
      <path d="M62 113l-3 53M78 113l3 53" fill="none" />
      <path d="M86 72l20 12" fill="none" />
      <rect x="104" y="36" width="54" height="96" rx="9" />
      <rect x="114" y="50" width="14" height="14" rx="4" fill={BRAND} stroke="none" />
      <path d="M114 76h34M114 88h34" fill="none" strokeWidth="1.5" />
      <rect x="114" y="102" width="34" height="12" rx="4" fill={BRAND} stroke="none" />
      <circle cx="184" cy="48" r="16" fill="var(--ok)" />
      <path d="M176 48l6 6 11-12" fill="none" stroke="#fff" strokeWidth="3" />
    </Scene>
  );
}

/** Spreadsheet menu goes into the tablet menu, items with photos. */
export function MenuScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      {/* spreadsheet */}
      <rect x="18" y="52" width="66" height="80" rx="4" />
      <path d="M18 64h66" fill="none" />
      <path d="M20 54h62v9H20z" fill="var(--ok)" stroke="none" />
      <path d="M40 64v68M62 64v68M18 80h66M18 96h66M18 112h66" fill="none" strokeWidth="1.5" />
      {/* arrow */}
      <path d="M92 92h24M108 84l8 8-8 8" fill="none" stroke={BRAND} strokeWidth="3" />
      {/* tablet menu */}
      <rect x="124" y="30" width="98" height="120" rx="9" />
      {[44, 76, 108].map((y, i) => (
        <g key={y}>
          <rect x="133" y={y} width="22" height="22" rx="4" fill={SOFT} strokeWidth="1.5" />
          <path d={`M162 ${y + 7}h34M162 ${y + 15}h20`} fill="none" strokeWidth="1.5" />
          <rect x="198" y={y + 4} width="16" height="9" rx="4.5" fill={i === 1 ? SOFT : BRAND} strokeWidth="1.5" />
        </g>
      ))}
    </Scene>
  );
}

/** QR sheet comes out of the printer and goes onto each table. */
export function PrintQrScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      {/* printer */}
      <rect x="30" y="44" width="56" height="48" rx="2" />
      <Qr x={36} y={50} s={20} />
      <Qr x={60} y={50} s={20} />
      <path d="M44 80h28" fill="none" strokeWidth="1.5" />
      <rect x="18" y="90" width="80" height="40" rx="6" fill={SOFT} />
      <path d="M30 118h56" fill="none" />
      <circle cx="86" cy="102" r="3" fill={BRAND} stroke="none" />
      <path d="M44 130v8M72 130v8" fill="none" />
      {/* arrow to table */}
      <path d="M104 76q40-34 70 4" fill="none" stroke={BRAND} strokeWidth="3" strokeDasharray="6 6" />
      <path d="M166 76l8 6 3-10" fill="none" stroke={BRAND} strokeWidth="3" />
      {/* table with QR stand */}
      <path d="M130 116h92v7h-92z" />
      <path d="M142 123v43M210 123v43" fill="none" />
      <path d="M164 116l4-26h20l4 26z" />
      <Qr x={170} y={94} s={16} />
    </Scene>
  );
}

/** Kitchen tablet shows a pairing code; a phone scans it. */
export function PairScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      <rect x="40" y="34" width="110" height="80" rx="8" />
      <Qr x={75} y={48} s={40} />
      <path d="M95 114v30M70 144h50" fill="none" />
      <path d="M150 74q22 0 34 14" fill="none" stroke={BRAND} strokeDasharray="4 5" />
      {/* hand + phone */}
      <path d="M196 166v-40q0-8 8-8h10" fill="none" />
      <rect x="176" y="80" width="30" height="50" rx="6" fill={BRAND} />
      <rect x="181" y="87" width="20" height="30" rx="2" fill={PAPER} strokeWidth="1.5" />
      <path d="M186 102l4 4 7-8" fill="none" stroke="var(--ok)" strokeWidth="2.5" />
    </Scene>
  );
}

/** Cafe owner keeps every coin: 0% badge. */
export function CoinsScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      <circle cx="74" cy="46" r="13" />
      <path d="M57 69q17-8 34 0l4 56H53z" />
      <path d="M62 84h24l3 41H59z" fill={SOFT} />
      <path d="M64 125v41M84 125v41" fill="none" />
      <path d="M92 80l22 14" fill="none" />
      {/* coin stack */}
      {[150, 140, 130, 120, 110].map((y) => (
        <g key={y}>
          <path d={`M118 ${y}v8a26 8 0 0 0 52 0v-8`} fill={BRAND} />
          <ellipse cx="144" cy={y} rx="26" ry="8" fill={BRAND} />
        </g>
      ))}
      <ellipse cx="144" cy="110" rx="16" ry="4.5" fill="none" stroke="#fff" strokeWidth="1.5" />
      {/* 0% tag */}
      <circle cx="196" cy="56" r="22" fill={PAPER} />
      <text x="196" y="63" textAnchor="middle" fontSize="19" fontWeight="800" fill={INK} stroke="none">
        0%
      </text>
    </Scene>
  );
}

/** Gift box: the free forever plan. */
export function GiftScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      <rect x="66" y="84" width="108" height="82" rx="3" />
      <rect x="58" y="64" width="124" height="22" rx="3" fill={SOFT} />
      <path d="M112 64h16v102h-16z" fill={BRAND} />
      <path d="M120 64q-30-34-38-8q-4 12 38 8M120 64q30-34 38-8q4 12-38 8" />
      <path d="M40 44l6 6M46 44l-6 6M196 34l6 6M202 34l-6 6M204 98l5 5M209 98l-5 5" fill="none" stroke={BRAND} />
    </Scene>
  );
}

/** Stopwatch with the first 10 minutes filled in. */
export function TimerScene({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <Floor />
      <path d="M112 28h16M120 28v12M164 50l8-8" fill="none" />
      <circle cx="120" cy="98" r="58" />
      <path d="M120 98V40a58 58 0 0 1 50.2 29z" fill={BRAND} />
      <circle cx="120" cy="98" r="58" fill="none" />
      {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((a) => {
        const r = (a * Math.PI) / 180;
        const p = (n: number) => n.toFixed(1);
        return (
          <path
            key={a}
            d={`M${p(120 + 48 * Math.sin(r))} ${p(98 - 48 * Math.cos(r))}L${p(120 + 54 * Math.sin(r))} ${p(98 - 54 * Math.cos(r))}`}
            fill="none"
            strokeWidth="2"
          />
        );
      })}
      <path d="M120 98l26-26" fill="none" strokeWidth="3.5" />
      <circle cx="120" cy="98" r="5" fill={INK} />
    </Scene>
  );
}
