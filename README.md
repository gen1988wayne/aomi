# AOMI

One brand, two products: **AOMI Eats** (free POS + QR table ordering for F&B,
building now) and **AOMI Shop** (later). See [CLAUDE.md](CLAUDE.md) for the
product brief and [reference/](reference/README.md) for the prototype.

## Stack

- Next.js 16 (App Router, TypeScript, Tailwind CSS 4), PWA later
- Supabase: Postgres with row-level security per business, Auth, Realtime, Storage
- next-intl: English, Malay, Chinese (`messages/*.json`)
- Payment gateway: not chosen yet (only needed for subscriptions and pay-at-table)

## Layout

```
src/modules/      shared modules every AOMI product reuses
  money/          sen-based money, SST/service/rounding, split & void, receipt numbers
  i18n/           locales, language negotiation, translated field picker
  tenancy/        roles & permissions, business/outlet data access, input schemas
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
cp .env.example .env.local   # fill in API_URL and PUBLISHABLE_KEY printed by `supabase start`
npm run dev
```

## Tests

```bash
npm test          # money, i18n, roles, validation (vitest)
npm run test:db   # applies migrations to a fresh Postgres and checks RLS (needs psql/createdb)
npm run typecheck && npm run lint
```

## Deploy (when ready)

Create a Supabase project in Singapore (ap-southeast-1), run
`npx supabase link` and `npx supabase db push`, then deploy to Vercel with the
two `NEXT_PUBLIC_SUPABASE_*` variables. Set the Auth site URL and redirect URL
(`https://<domain>/auth/callback`) in Supabase.
