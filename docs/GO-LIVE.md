# AOMI go-live report (night of 12–13 Dec 2026)

## What was done tonight

| # | Done | Live? |
|---|---|---|
| 1 | **Tax invoice requests per country** (Backend Portal → e-Invoice). Malaysia: LHDN e-Invoice. Thailand: full tax invoice. Vietnam: e-invoice. Indonesia and USD: nothing to do (PB1 restaurants issue no Faktur Pajak). Receipts get a QR code: "Need an e-Invoice? Scan this month". The customer fills in their details on their phone. The owner sees the requests, taps **Issued**, and downloads a CSV. For Malaysia there is also the **monthly consolidated e-Invoice** CSV (General Public, due by the 7th). The Backend Portal home shows a reminder from the 1st to the 7th, and how many requests are still waiting. | ⏳ Waiting for you to run 1 SQL file |
| 2 | **Friendly error pages** in 6 languages. A wrong or old table QR link now says "ask staff for a new QR" instead of a blank error. | ✅ Live |
| 3 | **Security headers**: other websites can't embed AOMI screens (blocks click-tricks on the portal), plus other safe defaults. The camera still works for the QR scanner. | ✅ Live |
| 4 | **Health check** at `https://aomipos.com/api/health`, so an uptime monitor can warn you if the site or database goes down. | ✅ Live |
| 5 | **Privacy Policy** now names Stripe (subscription payments) and Anthropic (AOMI AI and menu translation). It also covers e-invoice details, which go live with feature 1. | ✅ Live (e-invoice part comes with feature 1) |
| 6 | Checks: no errors in production in the last 7 days. Every protected server action checks who is calling. The customer menu opens in about 1.3 s on slow 4G. Owners' photos are already shrunk before upload. | ✅ |

Also tested the Thai and Vietnamese request forms end to end. Fixed: Thai branch numbers like "0" are now padded to 00000.

Tests: 308 app tests and 36 database test files pass.

## What you need to do (5 minutes)

1. Open **Supabase → SQL Editor**, paste all of `deploy/update-einvoice.sql`, press **Run**, then tell Claude **"done"**.
2. Claude then checks the database and publishes the e-invoice feature. The code is waiting on branch `claude/einvoice`.

## Decisions for you (pick one per line)

1. **Demo café e-Invoice**: switch it on in the demo café, with sample tax details, so visitors see the QR on the receipt?
   - **A. Yes (recommended)**
   - B. No
2. **Closing an account** (the Privacy Policy promises it):
   - **A. By email request for now; AOMI Crew deletes it (recommended for launch)**
   - B. Build a "Close my account" button in the Backend Portal
3. **Uptime monitor**: free UptimeRobot or Better Stack checking `https://aomipos.com/api/health` every 5 minutes and emailing you if it fails.
   - **A. Yes, I'll sign up (Claude guides you step by step) (recommended)**
   - B. Later
4. **What to build next**:
   - A. **Pay at table with HitPay**. It is a must-have before public launch, but you said to build it last, after the pilot.
   - B. **Ingredient stock** (deduct per sale, low-stock alert)
   - C. **Digital / email receipt** (needs the Resend email setup first)
   - D. **Pilot fixes first**: use it in Leafy Lane / Heiya / NUAN NUAN and send Claude what feels wrong **(recommended)**

5. **Button colour**: white text on AOMI's orange (#e2582b) is a bit light for small text (contrast 3.7, the accessibility rule asks for 4.5). Cafés' own pages use their own brand colour, so this only affects AOMI's own screens.
   - **A. Darken AOMI orange slightly to #c94a1f (recommended; it looks almost the same)**
   - B. Keep it as it is

## Go-live checklist

| Step | Who | Status |
|---|---|---|
| Domain aomipos.com, QR links use it | done | ✅ |
| Stripe live: finish verification → keys in Vercel → "keys done" → Claude redeploys → run `deploy/stripe-go-live.sql` | you, then Claude | ⏳ Verification in progress |
| Email from hello@aomipos.com (Resend → DNS → Supabase SMTP → templates), steps A–E in `docs/TODO.md` | you, then Claude | ⏳ |
| Turn on "Confirm email" for sign-ups (after email works) | Claude | ⏳ |
| e-Invoice SQL (above) | you | ⏳ |
| Open aomipos.com on your phone: log in, scan a table QR, place an order | you | ⏳ |
| Real receipt printer + cash drawer on a café tablet | you, at the café | ⏳ |
| Self-order kiosk on a real counter tablet | you, at the café | ⏳ |
| Pilot in your own 3 cafés for 1–2 weeks | you | ⏳ |
| Uptime monitor (decision 3) | you | ⏳ |
| Pay at table (HitPay), after the pilot | Claude | later |
