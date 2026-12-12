# AOMI Eats — Project Brief for Claude Code

This file describes the product to build. Read it fully before writing code.
The working prototype from Claude chat is the reference for screens and flows:
https://claude.ai/artifact/2NPJd6CVQ39eTmX3FVFhG3 (download its `index.html` into `/reference` if available).

## 1. Product

AOMI is one brand with two products on one website:

- **AOMI Eats** (build first): a free POS in the style of Loyverse, with **QR table ordering** as the main selling point. For cafes, restaurants, coffee shops and all F&B.
- **AOMI Shop** (later, month 6–9): suppliers and sellers list products, buyers order, sellers issue invoices. Reuses the AOMI Eats core.

Homepage offers two choices: "I run an F&B business" / "I sell products".

- Launch in **Malaysia first**, then Southeast Asia, then worldwide.
- Promise: **0% commission from AOMI**. Cafes pay only their payment gateway's fee.
- Pilot in the owner's own cafes (Leafy Lane Cafe, Heiya Coffee House, NUAN NUAN) before public launch.
- Long-term: more products for membership businesses (AOMI Salon, AOMI Tuition, AOMI Gym). **Build every feature as a shared module** (accounts, payments, members/points, vouchers, bookings, reports, languages) so new products only need their own screens.

## 2. Suggested tech stack (confirm before starting)

- Multi-tenant SaaS: each business has its own account and isolated data; one business can have many outlets.
- Web app usable on phone, tablet and desktop; installable as a PWA.
- Real-time updates between customer page, kitchen screen and cashier.
- Offline mode for cashier and kitchen (queue locally, sync when back online).
- Suggested: Next.js + TypeScript, PostgreSQL (e.g. Supabase for auth, database, realtime and storage), a Malaysian payment gateway (HitPay / Billplz / iPay88) for pay-at-table and subscriptions.

## 3. Languages and currency

- Malay, Chinese, English on owner screens, customer order page and receipts. Menu item names in all 3.
- RM or USD per outlet (menu, receipts, reports). Subscription billed in RM or USD.

## 4. AOMI Eats — Version 1 (free core)

### Owner setup
- Sign up, create business and outlet, load sample menu or add own menu. Goal: "live in 10 minutes" with a setup checklist.
- Printer and cash drawer setup step by step, with test print and drawer-open test (thermal printers via Wi-Fi/Bluetooth; drawer plugs into printer).
- Kitchen screen pairing: scan a code on any tablet, choose alert sound and which items it shows.

### Menu
- Items: photo, name (EN/MS/ZH), price, category, sold-out switch (hides instantly on QR menu).
- **Option groups** (size, sugar level, add-ons) with extra prices; each group required or optional; max picks per group.
- **Bulk upload** from Excel / Google Sheets template (.xlsx/.csv) with preview and error check before import.

### Tables & QR
- QR code + copyable link per table. **Free plan: 5 tables**; Unlimited Tables add-on removes the limit.

### Customer QR order page (phone)
- Cover photo, logo, voucher images, brand colour, language switch.
- Browse menu, choose options, cart, place order, live order status.

### Kitchen screen
- Always dark. New orders play a **loud alert**.
- Tickets move New → Preparing → Ready → Served.

### Cashier (match the prototype exactly)
- Table grid: free tables and tables with open bills (total, number of orders, time, status).
- **Tap any table** (free or with unpaid bill): left = menu with search + category tabs (one tap adds items without options; option picker for others); right = new items with +/−, **Send to kitchen** (adds a new order to the open bill), full bill with every order, time, status.
- Remove single item (✕) or **Cancel order** — both require a reason + optional note. Cancelled orders listed with reasons.
- Totals: subtotal → service charge → SST on (subtotal + service) → cash rounding to nearest 5 sen.
- **Print bill** (unpaid bill for customer to check).
- Payment methods: Cash, TNG, GrabPay, Card, DuitNow etc. Owner can **add custom methods** (e.g. ShopeePay, Boost, Bank transfer), switch each on/off, delete custom ones.
- Cash: cash received box, quick buttons (RM 12/20/50/100), change or amount short.
- **Paid · print receipt** / **Paid without printing**, with confirmation. Receipt number format `YYMMDD-NNN` (e.g. 261126-001).
- Receipt: logo, company registration no., address, phone, order numbers, cash received, change, custom footer.
- **Paid today** list with Reprint and **Void** (void reopens the bill).
- **Split bill** by item and quantity: customer's total with tax, own payment method and receipt (marked "Split"); remainder stays on table; voiding a split returns items to the bill. (Later: split equally between N people.)
- **Move table**: shows free/busy tables; moving onto a busy table merges the bills.
- **+ Counter / takeaway order** with customer name, opens the same order screen.
- Warn before leaving a table with unsent items.

### Reports
- Today / 7 days / 30 days (free plan keeps 31 days): total sales, orders, best sellers, payment methods, busy hours. Export to Excel/PDF.
- Accounting export in **SQL Accounting** and **Bukku** import formats (columns must be matched to each system's official import template).

### Settings
Sections: Business, Payments, Tables & QR, Branding (logo, landscape cover photo, voucher images, brand colour), Display (Day mode white / Dark mode — applies to owner screens and customer page; kitchen stays dark), Plan & add-ons, Printer, Taxes (SST, service charge, rounding), receipt details.

### Help
- A **?** button on every screen opens that function's how-to video/topic.
- Searchable Help Centre on the AOMI website (videos filmed during pilot).

### Points & membership
- Basic points and membership are free (Loyverse gives these free).

## 5. Must-have before public launch
- Offline mode
- Merge tables; "Call waiter" / "Request bill" buttons on QR page
- **Pay at table**: DuitNow QR / Touch 'n Go / card via the cafe's own payment gateway account; order marked paid automatically
- **Kitchen routing**: drinks to bar printer/screen, food to kitchen
- Shift close: opening cash, cash in/out, end-of-day cash count report
- **Manager PIN** for voids, refunds, discounts

## 6. Soon after launch
- Owner phone view: live sales across outlets + daily WhatsApp sales summary
- Menus by time of day; happy-hour pricing
- Feedback after payment, with Google review link for happy customers
- Queue number display for counter-service shops
- LHDN e-Invoice: QR on receipt for customer e-invoice request + monthly consolidated e-invoice (or push to SQL/Bukku to submit to MyInvois)

## 7. Later
- Self-order kiosk mode
- Ingredient stock deducted per sale
- GrabFood / foodpanda orders into the same kitchen screen
- Automatic accounting sync to SQL Accounting (REST API) and Bukku (API) — paid add-on

## 8. Pricing (per outlet, each add-on has 14-day free trial, cancel anytime)

| Plan / add-on | Price |
|---|---|
| Free forever | POS, menu, kitchen screen, 5 QR tables, basic points, 31-day reports, branding |
| Unlimited QR tables | RM15/month |
| Takeaway / self-pickup ordering | RM15/month |
| CRM & vouchers (customer list, birthday promos, WhatsApp campaigns) | RM20/month |
| Unlimited sales history & export | RM10/month |
| Staff management (logins, permissions, sales per staff) | RM10/month |
| Remove "Powered by AOMI" | RM10/month |
| Custom domain (e.g. order.mycafe.com) | RM15/month |
| **All-in Pro Plan** (everything) | **RM59/month, RM590/year** (USD 14.90/month) |

Prices are draft and can be changed — store them in config, not hard-coded.
Founding offer idea: first 50 cafes 30% off for life.

## 9. AOMI Shop (phase 2, plan only — do not build yet)
- Products instead of menu, invoices instead of receipts.
- Per-buyer price lists, quantity/wholesale pricing, stock, minimum order quantity, delivery dates.
- Invoices, delivery orders, credit terms (e.g. 30 days), unpaid invoice tracking.
- Export/sync to SQL Accounting and Bukku; LHDN e-Invoice via those systems.
- Draft pricing: free up to 50 products and 20 invoices/month; All-in RM79/month (USD 19.90).

## 10. Build order
1. Multi-tenant foundation: auth, businesses, outlets, staff roles, i18n (EN/MS/ZH), currency.
2. Free core: menu + options + bulk upload, tables & QR, customer page, kitchen screen, cashier (full flow above), reports, settings, branding.
3. Printer and cash drawer support; offline mode.
4. Pilot in own cafes; fix issues; Help Centre + videos.
5. Subscription billing (Malaysian gateway) and add-on gating.
6. Pay at table, kitchen routing, shift close, manager PIN.
7. Remaining add-ons, then post-launch features.

## Working rules for Claude Code
- Ask before choosing between options that are expensive to change (stack, database, payment gateway).
- Write tests for money logic (SST, service charge, rounding, split bill, void).
- Keep all user-facing text in translation files.
- Commit after each working feature.

## Decisions so far (confirmed with the owner)

- Stack: Next.js + TypeScript + Supabase (Postgres/RLS, Auth, Realtime, Storage). See README.md.
- Payment gateway: **HitPay** (chosen 29 Nov 2026) for pay-at-table (each cafe connects its own HitPay account via HitPay's Platform API / OAuth). **AOMI subscriptions use Stripe** (owner decision 2 Dec 2026): Stripe Checkout with inline prices from Plans & prices (trial the first time per outlet+product), webhook `/api/stripe/webhook` (signed, idempotent via `billing_events`) → `outlet_addons` (status mapping in `src/modules/payments/billing.ts`, past_due keeps 7 days grace), Stripe Customer Portal for card/invoices/cancel. Env: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. Fiuu is the possible second option. **Built last**, after the pilot flow is smooth (owner's decision); until then the cashier records the payment method manually. Keep payments behind the shared payments module.
- Money: integer sen/cents everywhere, rates in basis points; logic lives in `src/modules/money` with tests.
- Shared modules live in `src/modules/*`; product screens in `src/app`.
- Every tenant table gets RLS policies plus tests in `supabase/tests/rls_test.sql` (`npm run test:db`).
- Pricing (30 Nov 2026): **CRM & vouchers is All-in Pro only** (not sold as a single add-on). **All-in Pro has a 30-day free trial**; single add-ons keep 14 days. Both live in `src/config/pricing.ts` (`PRO_TRIAL_DAYS`, `ADDONS[...].monthly = null`).
- Plans (1 Dec 2026): AOMI Admin → Plans & prices holds prices, free-plan limits, trials and the **Enforce plans** switch (`platform_settings`; defaults from `src/config/pricing.ts`). Enforce plans starts **off (pilot mode)**: every add-on is free except remove_branding and custom_domain. When on: self pickup = takeaway, vouchers/points swaps/birthday messages = crm_vouchers (points and membership stay free), extra staff logins = staff_management, plus the table and report-history limits. Gate checks go through `has_addon` / `business_has_addon` (DB) and `src/modules/plans`.
- AOMI Crew (1 Dec 2026): the AOMI team console lives at **/crew** with its own login (**/crew/login**, "AOMI Crew Log in"), separate from the café login; /admin redirects there. The founder (gen1988@gmail.com, `platform_admins.is_founder`) has full access and creates crew logins with a **crew ID** + temporary password (Supabase user with a hidden `<id>@crew.aomi.invalid` email). Crew change the password at first login, then two-step login (TOTP) is required. Access = tick boxes (`permissions`: view, plans, features, suspend, notes, audit, pricing); managing the crew is founder-only. Rules live in `src/modules/admin/roles.ts`; crew-only logins can't open café screens or create businesses.
- Features & owner voice (1 Dec 2026): Settings → Features is the one place to switch features on/off (`src/modules/features/catalog.ts`), with a "How do you serve customers?" quick setup (simple / table / counter / both, `presets.ts`), also asked at onboarding. Switched-off features hide their tab and settings section (Members, Loyalty, Feedback, Phone scanner). Owners vote 👍/👎 per feature (`feature_votes`) and send "Tell AOMI" messages from the dashboard (`app_feedback`); AOMI Crew → Owner voice shows adoption (demo excluded), votes and messages.
- Logins (2 Dec 2026, replaces the phone-login/tablet-pairing design): the **business login is email + password** (e.g. heiyacoffee@gmail.com) and opens the café screen straight away (`/app`). The **Backend Portal** (`/portal`) opens with a personal **ID + PIN** (`business_members.staff_code` + PIN): the first visit asks the owner to create their Owner ID + PIN (`/portal/unlock`, `set_staff_login`); on a new phone it's the business email once, then ID + PIN. The portal session cookie (`aomi_portal`, signed, 12 h, `src/modules/accounts/portal.ts`) records who opened it (owner/manager); managers get everything except Staff, Plan and Logins (`requirePortal`/`portalFor` in `portal-access.ts`). The owner adds staff with name + Staff ID + role + PIN (PIN-only logins, hidden `@staff.aomi.invalid`). Because café screens run on the business login, voids/removals/cancels **always** need a manager PIN there, and a typed PIN is always checked (`approve_action`). Café settings = printer + display. Demo: ID `demo`, PIN 1234. (`profiles.phone` and `cafe_devices` remain in the database, unused.)
- Timed table QR (2 Dec 2026): Tables & QR (and the cashier's table screen) has **🖨 Print QR** per table: 1 h / 2 h / 3 h / 1 day / until paid (max 12 h) / permanent, printed as a receipt-printer slip (`Line` kind `qr`) or a browser card, with optional Wi-Fi (kept on the device). Timed codes live in `table_passes`; printing a new one ends the table's previous one; `resolve_table_token` (service role) decides permanent vs timed and `expired`; expired codes show "ask staff for a new QR". Outlets can switch permanent table QR codes off (`features.permanentQr = false`). Component: `src/components/PrintTableQr.tsx`.
- Self-order kiosk (2 Dec 2026): Kitchen tab → **Self-order kiosks** pairs a counter tablet by link (`kiosks` table, `/kiosk/<token>`, no login). Flow: Tap to order → dine in / take away → menu → review + optional name → big **K number** "pay at the counter"; idle 90 s / done 25 s → back to start; wake lock keeps the screen on. Orders use `create_order` with source `kiosk` (K001…, own counter bill "K012 · Ali 🥡"), so cashier, kitchen and queue TV treat them like counter orders. Pay-at-kiosk comes with the payment gateway later.
- Close counter (4 Dec 2026): cashier **🔒 Close counter** → warns about unpaid bills → counts the cash drawer if a shift is open (closes it) → shows the **daily report** (`src/modules/reports/daily.ts`: sales, receipts, orders, subtotal/discount/service/SST/rounding, payment methods, best sellers, voids, receipt range, cash drawer of that day's closed shifts) and asks **"Print the daily report?"** (Print / No, thanks). Reports tab → **Daily report** reprints any of the last 30 days (`getDailyReport`). Computed from receipts, no extra table.
- Counter (4 Dec 2026): with Shifts on, the cashier is **locked until someone shifts in** (count the drawer + own staff PIN; QR/kiosk orders still reach the kitchen). The **🧾 Counter** button shows who's on shift and offers Cash in / Cash out (amount + required remark + PIN), Shift out (count, over/short, PIN → shift report) or Shift in (handover hint "Ali left RM X", mismatch warning), and Close counter (also asks the PIN). The PIN identifies the staff member (`staff_for_pin`, PINs unique per business, lockout via `pin_attempts`); RPCs `shift_in`, `cash_move`, `shift_out` store `shifts.staff_id/closed_staff_id` and `cash_movements.staff_id`. The daily report lists each shift with staff name and over/short. UI: `cashier/CounterSheet.tsx`.
- AOMI AI (4 Dec 2026): the owner help chat — ✨ button bottom-right on the café screen and the Backend Portal (owners/staff, not customers). Model **Claude Haiku 5.5** (`src/config/ai.ts`, structured JSON answers, effort low, cached system prompt). Knows the help topics (in the screen's language) + every screen/settings section (`src/modules/ai/targets.ts` — **add new screens/sections here and keep help topics current so AOMI AI knows them**) + live café info (features, taxes, payment methods, menu, setup progress). Answers with "take me there" buttons and can prepare a change (feature on/off, taxes, payment method on/off/add, sold out) that runs only after the owner taps Yes, through the normal settings actions (portal settings need the portal open). Can't answer → "Ask the AOMI team" (Tell AOMI inbox). Every question logged in `ai_questions` (service role only) with a daily limit per business (50; demo 150); AOMI Crew → Owner voice shows AOMI AI questions. On only when `ANTHROPIC_API_KEY` is set (Vercel); `AOMI_AI_FAKE=1` gives fixed answers for local tests.
- Pop-ups (5 Dec 2026): Backend Portal → **Pop-ups** (`settings?s=popups`, `PopupsSection.tsx`, actions in `popup-actions.ts`). A pop-up = picture + title/message/button text in EN/MS/ZH (empty → English) + button (close / order an item → opens it in the item picker / open a category / https link), shown on table QR, self pickup and/or kiosk, with on/off switch, start/end dates, days, hours (outlet time zone) and frequency (every visit / once a day / only once, remembered per phone in localStorage; editing makes it show again; kiosk shows it to every new customer). One pop-up per visit, the owner's order decides which. Templates: new item, happy hour, closed/notice, festive, follow us. Logic in `src/modules/popups` (tests), table `popups` with RLS; **free plan: `limits.freePopups` (default 1) switched on at a time, CRM & vouchers / All-in Pro unlimited**, enforced by a DB trigger (`popup_limit`) and the customer page. Demo café gets a sample "New: Matcha Latte" pop-up.
- Cashier board (6 Dec 2026): the cashier home (`cashier/TableBoard.tsx`, logic `tableCard` in `src/modules/cashier/view.ts` with tests) shows every table as a card with a big number badge, coloured by what it needs: free (dashed), eating (brand), food ready (green), wants the bill (amber), calling staff (red ring); a tag (N new / Ready to serve / Bill please / Waiter), waiting time (red after `LATE_MIN` = 20 min) and a bar per order. Filters All / Busy / Free / Needs you, a kitchen line (new · cooking · ready), counter/takeaway/kiosk bills in their own row, compact setup bar, Paid today folded (receipt count only). **Money totals (open bills, today's sales) are owner-private: they live in Reports (Today → "Open bills now"), never on the cashier home.**
- Languages (10 Dec 2026): 6 languages — English, Malay, Chinese, **Thai, Indonesian, Vietnamese** (`src/modules/i18n/config.ts`, `messages/*.json`; missing keys fall back to English via `withFallback`; legal/admin/crew stay English). Customer pages pick the language automatically: saved choice (cookie) → phone's language → visitor's country (`x-vercel-ip-country`, e.g. TH→Thai, ID→Indonesian, VN→Vietnamese) → outlet default, limited to the languages the outlet offers (default: all). Menu items, categories, promotions and pop-ups have name boxes for every language (`NameFields.tsx`, extra ones under "More languages"); an empty name shows English, Indonesian falls back to Malay first. Language picker: `components/customer/LangPicker.tsx`.
- AI menu translate (11 Dec 2026): Menu → **✨ Translate menu** (asks first, then fills every empty name of items, option groups/choices and categories and saves) and **✨ Translate empty names** inside the item and categories sheets (fills the form; the owner checks and taps Save). Only empty boxes are filled, never typed names; target languages = the outlet's customer languages (all if only English). Same model and daily limit as AOMI AI (one question per batch of 60 unique names, logged as screen `menu-translate`); shown only when AOMI AI is on. Logic in `src/modules/ai/translate.ts` (tests), actions in `src/app/ai/translate-actions.ts`, button `src/components/TranslateButton.tsx`.
- Currencies (12 Dec 2026): outlets can use **MYR, USD, THB (baht), IDR (rupiah), VND (dong)** (`CURRENCIES` in `src/modules/money/money.ts`: symbol, decimals — rupiah/dong are whole numbers —, cash rounding unit, points unit, quick-cash buttons; `cash-count.ts` notes/coins). Amounts stay integers in the smallest unit. New cafés get the currency of the visitor's country (`currencyForCountry`), a local tax name (`outlets.tax_name`: SST / VAT / PB1 / Tax, shown on bills, receipts, reports) and local payment methods (PromptPay, QRIS/GoPay/OVO, MoMo/ZaloPay…). Settings → Taxes changes currency only **before the first bill** (`set_outlet_currency` RPC). AOMI subscriptions stay RM or USD (`billingCurrencyFor`).
- Website search (6 Dec 2026): the public pages **/**, **/privacy** and **/terms** also have language addresses **/ms…** and **/zh…** (e.g. /ms/privacy). `src/proxy.ts` rewrites them to the normal page with header `x-aomi-locale` (read first by `src/modules/i18n/request.ts`) and sets the language cookie; helpers, canonical + hreflang in `src/modules/i18n/site-urls.ts`. The landing page carries JSON-LD (`src/components/landing/StructuredData.tsx`: Organization, WebSite, SoftwareApplication with prices from Plans & prices, FAQPage). **/llms.txt** (`src/app/llms.txt/route.ts`) summarises AOMI for AI assistants from the English landing text and live prices — keep landing text accurate, it feeds both. robots.txt names search/AI crawlers in the same rule group as `*` (keep private paths in that one `disallow` list). Search Console / Bing verification: env `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION`.
- Tax invoice requests (13 Dec 2026): Backend Portal → **e-Invoice** (`settings?s=einvoice`, `EinvoiceSection.tsx`, actions `einvoice-actions.ts`), opt-in per outlet (`outlets.einvoice_on`, seller tax details in `einvoice_seller`). **Country follows the outlet currency**: MYR → LHDN e-Invoice (TIN, MSIC, activity; buyer TIN or NRIC/passport/BRN, state codes), THB → full tax invoice (13-digit tax ID with check digit, branch), VND → e-invoice (MST); IDR/USD → nothing (PB1 restaurants issue no Faktur Pajak). Receipts get a QR "Need an e-Invoice? Scan this month" → customer page **/e/<billId>** (no login, `request_invoice` RPC, service role, one request per receipt, closes at the end of the receipt's local month, rate-limited). The owner sees requests per month, marks them Issued (optional MyInvois UUID), downloads Requests CSV and (MY) the **monthly consolidated e-Invoice CSV** (buyer General Public EI00000000010, classification 004, requested receipts excluded, receipts ≥ RM10,000 listed apart, due the 7th). AOMI does not submit to MyInvois itself: the café issues in MyInvois / SQL / Bukku. Logic + tests in `src/modules/einvoice`, table `invoice_requests` with RLS.
- Go-live hardening (13 Dec 2026): branded `not-found.tsx` / `error.tsx` / `global-error.tsx` (texts in `errorPage.*`, layout `components/ErrorScreen.tsx`); security headers for every path in `next.config.ts` (frame-ancestors 'self', nosniff, referrer policy, Permissions-Policy with camera=(self) for the QR scanners: keep camera allowed); uptime check **/api/health** (200 / 503 when the database doesn't answer). The Privacy Policy names every outside service that receives data (Supabase, Vercel, Stripe, Anthropic): **update it when adding one** (e.g. Resend, HitPay) and bump `LEGAL.updated`. Go-live status and open decisions: `docs/GO-LIVE.md`.
