# Accounting exports (SQL Accounting, Bukku)

Status: **draft layouts**. The brief requires the columns to match each system's
official import template. They are not verified yet.

What the drafts do now (`src/modules/reports/reports.ts`):

- One row per receipt line, plus separate lines for service charge, SST and
  rounding, so each document's lines add up to the receipt total (tested).
- Voided receipts are left out. Dates are the outlet's local date. Amounts are
  decimal strings with 2 places.

To finish before launch:

1. Get the current import templates from the pilot cafes' SQL Accounting and
   Bukku accounts (or their accountant).
2. Map each column: document type (cash sale vs invoice), customer/debtor code,
   item/GL account codes, tax code for SST, payment account per method.
3. Update `sqlAccountingRows` / `bukkuRows` and their tests, then remove the
   "draft" labels in `messages/*.json` (`reports.exportSql`, `reports.exportBukku`,
   `reports.draftNote`).
4. Later (paid add-on): direct sync via SQL Accounting's REST API and Bukku's API.
