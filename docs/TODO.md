# AOMI to-do (waiting on something)

## 1. Domain + email (waiting on the owner)
1. Buy the AOMI domain.
2. Set up Resend with the domain (sending email).
3. Supabase → Auth → SMTP: use Resend.
4. Paste the AOMI email templates into Supabase.
5. Turn on "Confirm email".

## 2. Email receipt (after step 1 is done)
- Cashier receipt screen: an **Email** button beside **Print**. Staff type the customer's email; the receipt is sent in the café's name via Resend.
- The email links to the customer's receipt page, which also offers:
  - **Join & get points** for this receipt (turns walk-in customers into members).
  - **Rate & Google review** (the existing feedback stars + Google review link).
- Ideas discussed, not chosen yet: a "Digital receipt" QR on the cashier screen for the customer to scan, a WhatsApp send button, e-Invoice request on the receipt page, a QR printed on paper receipts.

## 3. Still to confirm on real devices / live
- Stripe: test trial worked? Then switch Stripe to live mode.
- Receipt printer and cash drawer on a real café tablet.
- Self-order kiosk on a real counter tablet.
