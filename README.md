# AOMI

One brand, two products: **AOMI Eats** (free POS + QR table ordering for F&B,
building now) and **AOMI Shop** (later). See [CLAUDE.md](CLAUDE.md) for the
product brief and [reference/](reference/README.md) for the prototype.

## Stack

- Next.js 16 (App Router, TypeScript, Tailwind CSS 4), PWA later
- Supabase: Postgres with row-level security per business, Auth, Realtime, Storage
- next-intl: English, Malay, Chinese (`messages/*.json`)
- Payment gateway: not chosen yet (only needed for subscriptions and pay-at-table)

## What works (Step 1 + Step 2 free core)

- Accounts, businesses, outlets, staff roles (owner, manager, cashier, kitchen, waiter); EN / BM / 中文
- Menu: items, photos, option groups, categories, sold-out, sample menu, Excel/CSV bulk upload
- Tables & QR: secret QR link per table, free 5-table limit (add-on gated), print sheet
- Customer QR page: browse, options, cart, order, live status, vouchers, brand colour, dark mode
- Kitchen screens: paired tablets, category routing (e.g. bar), loud alert, New → Preparing → Ready → Served
- Cashier: table grid, POS orders, remove/cancel with reasons, print bill, cash and change,
  split by item, void, move/merge tables, counter orders, receipts (80 mm)
- Settings: business/receipt details, SST/service/rounding, payment methods, branding, display, plan, printer test
- Reports: today / 7 / 30 days, best sellers, payment methods, busy hours, daily sales,
  CSV and PDF export, SQL Accounting and Bukku exports (drafts, see docs/accounting-exports.md)

- Printing: USB thermal printers (e.g. XPrinter XP-N160II) straight from Chrome on Android via WebUSB:
  receipts as 576-dot raster (any language, logo), auto-cut, cash drawer on cash payments;
  print-dialog fallback. LAN printing needs the future Android app.

- Offline mode: installable PWA; till and kitchen open without internet (service worker). Orders, full payments
  and kitchen taps queue on the tablet and replay idempotently (client refs). Offline receipts print with a temporary
  OFF-xxxxxx reference; the real YYMMDD-NNN number is assigned on sync. Offline orders print a kitchen ticket.
  Remove/cancel/void/move/split need internet.

- Staff: owners add staff logins (manager / cashier / kitchen / waiter, per outlet), change roles, reset passwords,
  remove (login switched off, history kept). Manager PIN (hashed, lockout) for cashier/waiter removals, cancels, voids.

Not yet: LAN/network printers, subscriptions, equal split,
manager PIN, push realtime (screens poll every 3–5 s).

## Layout

```
src/modules/      shared modules every AOMI product reuses
  money/          sen-based money, SST/service/rounding, split & void, receipt numbers
  i18n/           locales, language negotiation, translated field picker
  tenancy/        roles & permissions, business/outlet data access, input schemas
  menu/           option groups, picks & pricing, bulk-upload parsing
  media/          image paths, upload resize
  tables/         table labels and QR links
  ordering/       cart pricing on the server, public QR menu
  kitchen/        tickets, routing by category, alert sounds
  cashier/        open bills by table, cashier data
  reports/        summaries, CSV / accounting exports
  printing/       ESC/POS encoder, receipt layout, raster renderer, WebUSB transport
  offline/        outbox (queued actions), sync hook, online state
  staff/          staff roles and input checks
src/config/       pricing (draft prices live here, not in UI code)
src/app/          screens (home, sign-in/up, onboarding, owner dashboard)
src/proxy.ts      refreshes the Supabase session, guards owner pages
supabase/         migrations, local config, plain-Postgres RLS tests
messages/         en / ms / zh translations (tests check they have the same keys)
```

Money is always an integer number of sen/cents; tax rates are basis points
(600 = 6%). Never use floats for money.

## Run locally

```bash
npm install
npx supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta,storage-api,realtime,mailpit
cp .env.example .env.local   # fill in API_URL, PUBLISHABLE_KEY and SECRET_KEY printed by `supabase start`
npm run dev
```

## Tests

```bash
npm test          # money, i18n, roles, validation (vitest)
npm run test:db   # fresh Postgres per file: RLS, money in SQL (parity with money.ts), orders, cashier
npm run typecheck && npm run lint
```

## Deploy (when ready)

Create a Supabase project in Singapore (ap-southeast-1), run
`npx supabase link` and `npx supabase db push`, then deploy to Vercel with the
two `NEXT_PUBLIC_SUPABASE_*` variables, `SUPABASE_SECRET_KEY` (server only),
`AOMI_SESSION_SECRET` (server only, its own random value: `openssl rand -base64 48`;
signs member logins) and `NEXT_PUBLIC_SITE_URL` (the domain printed in table QR codes).
To change `AOMI_SESSION_SECRET` without logging members out, move the old value to
`AOMI_SESSION_SECRET_PREVIOUS` for a while.
`CRON_SECRET` (server only, random) protects the daily cleanup job in `vercel.json`,
which deletes self-pickup payment screenshots 30 days after the pickup is finished. Set the Auth site URL and redirect URL
(`https://<domain>/auth/callback`) in Supabase.
