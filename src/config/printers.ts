/**
 * Printers AOMI recommends, shown in Settings → Printer. Edit this list as
 * models are tested in the pilot cafes (status "tested").
 *
 * connect: how AOMI talks to it — "usb" (cable, Android Chrome), "epson"
 * (Epson on the network), "rawbt" (bridge app on Android), "soon" (planned).
 * setup: which picture steps the "Set up" button opens.
 * shopee: search words for the "Find on Shopee" button.
 */
export type PrinterConnect = "usb" | "epson" | "rawbt" | "soon";
export type PrinterStatus = "tested" | "supported" | "soon";
export type PrinterSetupFlow = "usb" | "epson" | "rawbt" | "builtIn";

export type RecommendedPrinter = {
  id: string;
  brand: string;
  model: string;
  /** shopee = cheap and easy to buy online; pro = Epson / Star business printers. */
  group: "shopee" | "pro";
  connect: PrinterConnect[];
  status: PrinterStatus;
  /** Best use: counter (receipts + drawer), kitchen (order tickets), mobile (carried by staff). */
  use: ("counter" | "kitchen" | "mobile")[];
  paper: 80 | 58;
  setup: PrinterSetupFlow;
  /** Extra tip shown on the card (key in settings.printer.notes). */
  note?: "cheapest" | "portable" | "cloud" | "network";
  shopee?: string;
  /** Rough price shown as-is, e.g. "≈ RM 220–360". Leave out if unsure. */
  price?: string;
};

export const RECOMMENDED_PRINTERS: RecommendedPrinter[] = [
  // Easy to buy on Shopee (work today over USB on an Android tablet)
  { id: "xprinter-n160ii", brand: "Xprinter", model: "XP-N160II", group: "shopee", connect: ["usb", "rawbt"], status: "tested", use: ["counter"], paper: 80, setup: "usb", shopee: "Xprinter XP-N160II" },
  { id: "rongta-rp326", brand: "Rongta", model: "RP326", group: "shopee", connect: ["usb", "rawbt"], status: "supported", use: ["counter"], paper: 80, setup: "usb", shopee: "Rongta RP326" },
  { id: "zywell-zy606", brand: "Zywell", model: "ZY606", group: "shopee", connect: ["usb", "rawbt"], status: "supported", use: ["counter"], paper: 80, setup: "usb", shopee: "Zywell ZY606" },
  { id: "xprinter-58iih", brand: "Xprinter", model: "XP-58IIH", group: "shopee", connect: ["usb"], status: "supported", use: ["counter"], paper: 58, setup: "usb", note: "cheapest", shopee: "Xprinter XP-58IIH" },
  { id: "xprinter-p300", brand: "Xprinter", model: "XP-P300 (portable)", group: "shopee", connect: ["rawbt"], status: "supported", use: ["mobile"], paper: 58, setup: "rawbt", note: "portable", shopee: "Xprinter XP-P300" },
  // Pro printers
  { id: "star-tsp143iv", brand: "Star", model: "TSP143IV UE", group: "pro", connect: ["soon"], status: "soon", use: ["kitchen", "counter"], paper: 80, setup: "usb", note: "cloud", shopee: "Star TSP143IV" },
  { id: "epson-m30iii", brand: "Epson", model: "TM-m30III", group: "pro", connect: ["epson", "usb"], status: "supported", use: ["counter", "kitchen"], paper: 80, setup: "epson", note: "network", shopee: "Epson TM-m30III" },
  { id: "epson-t82x-ii", brand: "Epson", model: "TM-T82X-II", group: "pro", connect: ["epson", "usb"], status: "supported", use: ["counter", "kitchen"], paper: 80, setup: "epson", shopee: "Epson TM-T82X" },
  { id: "sunmi-imin", brand: "Sunmi / iMin", model: "Built-in printer", group: "pro", connect: ["soon"], status: "soon", use: ["counter"], paper: 58, setup: "builtIn" },
];

/** Opens a Shopee Malaysia search for the model. */
export const shopeeSearchUrl = (q: string) => `https://shopee.com.my/search?keyword=${encodeURIComponent(q)}`;
