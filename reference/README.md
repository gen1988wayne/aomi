# Prototype reference

The working prototype from Claude chat is the reference for screens and flows:
https://claude.ai/artifact/2NPJd6CVQ39eTmX3FVFhG3 (single `index.html`, ~1,160 lines).

It is private to the owner's Claude account, so it is not copied here. Rules
taken from it so far (and now covered by tests in `src/modules/money`):

- Totals: subtotal → service charge (% of subtotal) → SST (% of subtotal +
  service charge) → cash rounding to the nearest 5 sen, **only when paid in
  cash** and the outlet has rounding on.
- Receipt number `YYMMDD-NNN`, counting from 001 each day.
- Quick cash buttons: next RM 1, next RM 10, next RM 50, RM 100 (only those ≥ total).
- Split by item: customer picks quantities per line, pays their own total
  with tax; the remainder stays on the table. Voiding a split returns items.
- Order numbers: `Q001` for QR/table orders, `C001` for counter, per day.
- Default payment methods: Cash, Card, Touch 'n Go, GrabPay, DuitNow QR.
- Default cancel reasons: Customer changed mind, Out of stock, Wrong order,
  Duplicate order, Other.
- Look: warm white ground, near-black ink, persimmon brand `#e2582b` (owner can
  change), Plus Jakarta Sans + Noto Sans SC, big tap targets. Kitchen is always dark.
