/**
 * Printers AOMI recommends, shown in Settings → Printer. Edit this list as
 * models are tested in the pilot cafes (status "tested").
 *
 * connect: how AOMI talks to it — "usb" (cable, Android Chrome), "epson"
 * (Epson on the network), "rawbt" (bridge app on Android), "soon" (planned).
 */
export type PrinterConnect = "usb" | "epson" | "rawbt" | "soon";
export type PrinterStatus = "tested" | "supported" | "soon";

export type RecommendedPrinter = {
  id: string;
  brand: string;
  model: string;
  connect: PrinterConnect[];
  status: PrinterStatus;
  /** Best use: counter (receipts + drawer) or kitchen (order tickets). */
  use: ("counter" | "kitchen")[];
  /** Short price hint shown as-is, e.g. "RM 150–250". Leave empty if unsure. */
  price?: string;
};

export const RECOMMENDED_PRINTERS: RecommendedPrinter[] = [
  { id: "xprinter-n160ii", brand: "Xprinter", model: "XP-N160II", connect: ["usb", "rawbt"], status: "tested", use: ["counter"] },
  { id: "epson-m30iii", brand: "Epson", model: "TM-m30III", connect: ["epson", "usb"], status: "supported", use: ["counter", "kitchen"] },
  { id: "epson-t82x-ii", brand: "Epson", model: "TM-T82X-II", connect: ["epson", "usb"], status: "supported", use: ["counter", "kitchen"] },
  { id: "epson-t82iv", brand: "Epson", model: "TM-T82IV", connect: ["epson", "usb"], status: "supported", use: ["counter", "kitchen"] },
  { id: "epson-t20iv", brand: "Epson", model: "TM-T20IV", connect: ["epson", "usb"], status: "supported", use: ["counter"] },
  { id: "zywell-zy606", brand: "Zywell", model: "ZY606", connect: ["usb", "rawbt"], status: "supported", use: ["counter", "kitchen"] },
  { id: "star-mc-print3", brand: "Star", model: "mC-Print3", connect: ["soon"], status: "soon", use: ["counter", "kitchen"] },
  { id: "star-tsp143iv", brand: "Star", model: "TSP143IV", connect: ["soon"], status: "soon", use: ["kitchen"] },
  { id: "sunmi-imin", brand: "Sunmi / iMin", model: "Built-in printer", connect: ["soon"], status: "soon", use: ["counter"] },
];
