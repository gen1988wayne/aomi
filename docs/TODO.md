# AOMI to-do (waiting on something)

## 1. Email from AOMI (waiting on the owner) — domain aomipos.com is bought and live
Emails (sign-up confirm, password reset) come from hello@aomipos.com.
- A. resend.com → sign up → Domains → Add domain `aomipos.com`, region Tokyo (ap-northeast-1).
- B. DNS records: use Resend's auto-configure, or send Claude a screenshot of the records to add them in Vercel → Domains → aomipos.com. Then Verify in Resend.
- C. Resend → API Keys → Create (Sending access, `re_…`, never paste in chat). Supabase → Authentication → Emails → SMTP Settings → Enable custom SMTP: sender `hello@aomipos.com`, name `AOMI`, host `smtp.resend.com`, port `465`, username `resend`, password = the key.
- D. Supabase → Authentication → Emails → Templates: Confirm signup (subject "Confirm your AOMI email", body `deploy/email-templates/confirm-signup.html`) and Reset password (subject "Reset your AOMI password", body `deploy/email-templates/reset-password.html`).
- E. Then Claude: turn on "Confirm email" and test a real sign-up + password reset.

## 2. Email receipt (after step 1 is done)
- Cashier receipt screen: an **Email** button beside **Print**. Staff type the customer's email; the receipt is sent in the café's name via Resend.
- The email links to the customer's receipt page, which also offers:
  - **Join & get points** for this receipt (turns walk-in customers into members).
  - **Rate & Google review** (the existing feedback stars + Google review link).
- Ideas discussed, not chosen yet: a "Digital receipt" QR on the cashier screen for the customer to scan, a WhatsApp send button, e-Invoice request on the receipt page, a QR printed on paper receipts.

## 3. Still to confirm on real devices / live
- Stripe live: finish account verification (live account, not sandbox) → live secret key + webhook `https://aomipos.com/api/stripe/webhook` + customer portal → "keys done" → redeploy → run `deploy/stripe-go-live.sql`.
- Receipt printer and cash drawer on a real café tablet.
- Self-order kiosk on a real counter tablet.
- Check aomipos.com on a phone (login + table QR).
