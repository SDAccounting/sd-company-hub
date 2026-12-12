---
name: month-end-review
description: S+D's month-end review for one client and one close month, run from the Company Hub close tracker. Combines the monthly review (reconciliations, recurring payments, three-month coding and sales-tax consistency, clearing and liability accounts, P&L movement, aging) with the transaction checks (no payee, lines coded to parent accounts, expense and tax-code inconsistency), proposes fixes, and applies only what the preparer approves. Starts from a base set of checks, then writes a client profile the first time it is run (what to skip, expected recurring payments, tax habits) for the preparer to save in the Company Hub; the Hub sends that profile with every later run. Use when staff say "run the month-end review for [client]", "monthly review for [client]", "is [client] ready to close", "no payees for [client]", "expense inconsistency", "tax inconsistency", or "coded to parent accounts".
---

# Month-end review (QBO, via QuickBooks Labs)

One pass over one client's month that decides whether it can close, finds what needs fixing, and fixes what the preparer approves. It covers everything the old monthly-review and close-transaction-checks skills did, in one run.

Work in this order: profile, connect, reconciliations, transactions, recurring payments, balance sheet, P&L, aging, punch list, fixes, write client profile.

## Step 0: The client profile

The checks below are the **base**. Every client gets their own saved copy of what differs, so a client's known quirks are not flagged again every month.

1. The Company Hub sends the client's saved profile inside the request ("This is the client's saved profile from the Company Hub"). If the request contains one, apply it for the whole run. Do not search SharePoint or look for another skill.
2. A profile lists checks to skip, accounts to ignore, recurring payments to expect, vendors that never or always carry tax, known exceptions, and thresholds. Say in one line that you are applying the client's profile and its last-updated date. A profile can only switch checks off or tune them; it never lets a hard gate (Step 2 reconciliation) be skipped without the preparer saying so in this run.
3. **No profile in the request (first run for this client):** run the full base checks, and say it is a first run. At the end (Step 10) write the client profile for the preparer to paste into the Hub.

## Step 1: Connect and pull the reports

Pull directly from QuickBooks Online through the **QuickBooks Labs** connector, working under the S+D accountant firm (1001058987 Ontario Ltd). Do not use the Opzer connector.

1. `company_directory`, match the client by name, then `company_select` the firm's realm to list client books, and use that client's `realm_id` on each call. If the client is not listed, stop and tell Brad. If the books can't be reached at all, ask for the reports to be uploaded (P&L by month, Balance Sheet by month, Transaction Detail by Account, A/R and A/P aging). Never guess.
2. `company_get_preferences` once for the reporting basis, fiscal year start and whether sales tax is on. `tax_search` for the tax codes and rates, to know whether the client is HST-registered and which codes exist (HST ON 13%, Exempt, Zero-rated, Out of Scope, a Meals 50% code).
3. The review month is the close month named by the Hub (statement month). State the month used. "Review month" = M; the two months before it = M-1 and M-2. Everything that compares months uses all three.
4. Pull, on the company's own basis unless told otherwise:
   - **P&L, M-2 through M, by month**: `reports_profit_and_loss`, `summarize_by: Month`.
   - **Balance Sheet, M-2 through M, by month**: `reports_balance_sheet`, `summarize_by: Month`.
   - **Vendor expenses, M-2 through M, by month**: `reports_run` `VendorExpenses`, `summarize_by: Month`.
   - **Transaction Detail by Account, M-2 through M** (income, COGS, expense accounts): `reports_run` `TransactionDetailByAccount`. Run `reports_list` with `report: TransactionDetailByAccount, detail: full` first to see which column keys exist; request date, transaction type, number, name, memo, account, split account, amount, tax code and tax amount where offered. If large, pull account by account with `filters.account_ids`.
   - **Transaction List for M**: `reports_run` `TransactionList`, columns `tx_date, txn_type, doc_num, name, memo, account_name, subt_nat_amount`.
   - **A/R and A/P aging** as of the last day of M: `AgedReceivables`, `AgedPayables`.
   - **Reconciliation status**: `reconciliation_list_accounts`.
5. For drill-downs use `reports_run` `GeneralLedger` filtered by `account_ids` and a narrow date range. Do not pull the full GL.

A parent account with sub-accounts appears as a Header row carrying only its own direct postings, then a "Total <parent>" Summary row. Do arithmetic on `values`, not display cells. If a result has `meta.truncated`, re-pull narrower rather than review a partial report.

## Step 2: Bank and credit card reconciliation (hard gate)

Every Bank and Credit Card account must be reconciled through the last day of M. An unreconciled account makes the month **Not ready**, whatever else passes.

From `reconciliation_list_accounts`, for each Bank and Credit Card account (plus any loan or processor clearing account that has been reconciled before):
- **Reconciled**: `last.statement_date` on or after the last day of M.
- **Behind**: before the last day of M. Flag with the last reconciled date and months behind.
- **Never reconciled**: no `last`. Flag.
- **In progress**: open session. `reconciliation_get`, report the statement date and remaining difference.

For passed accounts, `reconciliation_history`: `has_changes_since: true` means a reconciled transaction was changed after reconciling, flag it. Any posted reconciliation adjustment is a finding, even if small. Also flag a reconciled balance that differs from the Balance Sheet balance at the same date, and any account with activity in M missing from the list.

**Outstanding items and deposits in transit at M-end.** `reconciliation_list_lines` for uncleared payments and deposits on or before the last day of M. Check whether each has since cleared using `bank_feed_list_transactions` (Accepted and Pending) or the next statement, and classify: Cleared, Cleared at a different amount (fix, look for a plug), Still outstanding after 60 days (stale; check the vendor's A/P for a debit balance), Never in the bank (likely duplicate), Book deposit never in the bank (reclassify). Say which items you couldn't confirm. If an account is marked reconciled but doesn't tie, match the register to the statement directly.

## Step 3: Transaction checks

### Transactions without payees
From the Transaction List, rows where Name is blank. Leave out types that legitimately have none: Transfer, Credit Card Payment. Flag a Credit Card Credit with no name (usually a card payment entered the wrong way). Give date, type, memo, account, amount, and a likely payee only when the memo makes it obvious.

### Transactions coded to parent accounts
`accounts_search` for accounts that have sub-accounts, then `transactions_search_lines` (`account_id` = the parent, month window). Any line posted directly to a parent is a finding. Skip the parent's own sub-account lines. The fix is a reclass to the right sub-account.

### Coding consistency (three months)
- The same vendor or customer posted to different accounts in M, or to a different account than in M-1 and M-2, without an obvious reason. Say which account looks usual and which is the outlier.
- Transactions in the wrong type of account for this business: personal-looking spending in business expense, asset purchases expensed, loan payments expensed in full.
- Vague or blank payee names on material amounts.
- Duplicates: same payee, same amount, same or adjacent dates.

### Sales tax
**Skip entirely** if the client isn't registered for HST (no sales tax set up, no GST/HST Payable), and say so. Quick Method clients: don't flag missing tax on ordinary expenses; only check revenue and capital purchases. Without tax columns on the detail report, use `TaxDetail` for M to see which transactions carried tax, compare, and `transactions_get` where they disagree; say which method was used.

- **Revenue**: every sales line carries the client's standard HST/GST code unless genuinely zero-rated (exports, customers outside Canada) or exempt. Flag lines with no code, Exempt, or Out of Scope that aren't clearly one of those, and out-of-province customers at the wrong provincial rate when the location is visible.
- **Expenses that should carry tax with an ITC**: commercial rent, utilities, phone and internet, repairs, supplies, professional fees, advertising, fuel, vehicle repairs, equipment leases, HST-registered subcontractors, Canadian-billed software, meals (50% meals code where the client has one).
- **Expected no tax. Flag if tax WAS applied** (over-claimed ITCs): bank charges, interest, merchant processing fees (Stripe, PayPal, Square, Shopify Payments), insurance, wages and payroll costs, government fees, licences, CRA interest and penalties, residential rent, donations, depreciation, shareholder loan and draw activity, transfers between the client's own accounts.
- **Confirm, don't fix**: foreign software (HST only if the vendor is registered and charges it), small Canadian suppliers who may not be registered, contractors of unknown status.
- **Consistency is the strongest signal.** A vendor that normally carries HST and doesn't in M (or the reverse), or the same vendor or customer with different codes across lines or months, is a finding even when the category is ambiguous.

For each tax exception: date, payee, account, amount, code used, code expected.

## Step 4: Recurring payments (three months)

Each recurring payment must exist in **each** of M-2, M-1 and M at a consistent amount. A monthly payment missing from any month is the most common miss. Build the list from the data (an account or vendor with activity in two of three months at a roughly stable amount), add anything the client profile says to expect, and always look for: rent, utilities (if none at all, flag "confirm utilities are in rent"), loan and lease payments (check **both** the interest expense and the loan's principal movement on the Balance Sheet), insurance, phone and internet, software subscriptions, equipment leases, payroll and recurring contractor bills, and related-party or shareholder loan interest. Count payments per month per vendor (a vendor that normally bills twice a month and shows once is a finding).

Classify each month: **Present**, **Missing** (including a gap in M-1), **Doubled**, **Off-amount** (more than 25% and more than $100 from the other months with no reason), or **Date drift** (a month-end payment landing on the 1st, leaving one month empty and the next doubled; say which month is understated). Before calling something Missing, check the GL, the vendor report and uncleared bank items: it may be under another vendor or account, or still pending in the bank feed.

## Step 5: Balance Sheet checks

1. Assets = Liabilities + Equity in every column; the change in current-year profit equals M's net income.
2. A credit card balance that keeps growing.
3. Clearing and suspense accounts at or near zero: Undeposited Funds, Uncategorized Asset/Income/Expense, Ask My Accountant, Suspense, Opening Balance Equity, processor clearing (Stripe, PayPal, Shopify, Plooto), payroll clearing. Pull the GL for any non-zero balance or activity in M. **Undeposited Funds forward test**: for each receipt still there at the end of M find the deposit that cleared it and the matching bank credit, and flag anything not deposited within the next month. If the client uses it as a summary plug (one month-end POS receipt in, daily deposits out), check the next month's first deposits cover the balance, sales tie to the POS summary, and no loan, equity or shareholder entries sit in it without a bank deposit. Flag negative balances and recurring receipts that never leave it.
4. **HST**: GST/HST Payable moves with each filing period. A balance in GST/HST Suspense means a filed return with no matching payment or refund; flag it and ask. HST collected and ITCs in M should be roughly proportional to taxable revenue and expenses; a big gap points back to Step 3.
5. Payroll liabilities (source deductions, WSIB, EHT) clear after each remittance. A debit balance means over-remittance or mis-mapped deductions.
6. Shareholder and related-party balances: swings that look like personal spending or unrecorded draws. Increases should trace to a bank deposit or documented payment.
7. Negative balances that shouldn't exist (negative liability, credit A/R, debit A/P, debit tax payable).
8. Loans: principal drops by about the same amount each month.
9. Prepaids and accruals amortize by the same amount each month; one that doesn't means a missed entry.
10. New or duplicate-looking accounts.

## Step 6: P&L checks

1. Revenue and each material expense line against M-1 and the three-month average. Flag moves over 25% **and** over a dollar threshold that matters for this client (default 1,000 dollars, lower for small clients, or the profile's threshold). Name the driver from the vendor report when visible.
2. Amounts posted directly to a parent account with sub-accounts (same as Step 3).
3. Uncategorized Income/Expense, or anything in an obviously wrong category.
4. Pass-through items (resold or rebilled costs): income and cost should move together.
5. Gross margin against the three-month average, if COGS is tracked.

## Step 7: Aging

A/R over 60 days by customer, unapplied customer credits. A/P over 60 days by vendor, unapplied vendor credits.

## Step 8: Report

Lead with one line: **Ready to close**, **Close after fixes**, or **Not ready**, plus M's net income against the prior two months in one sentence. Any unreconciled bank or card account forces **Not ready**. Note if this is a first run or which client profile was applied.

Then, exceptions only:

**Reconciliation status** (all bank and card accounts, including passes, since this is the gate):

| Account | Last reconciled | QBO balance at M-end | Status |
|---|---|---|---|

**Recurring payments** (only items not clean), with a line giving how many were checked and passed:

| Item | M-2 | M-1 | M | Status |
|---|---|---|---|---|

**Sales tax exceptions**, with a line naming the method used and how many transactions were reviewed:

| Date | Payee | Account | Amount | Code used | Code expected |
|---|---|---|---|---|---|

**Punch list**, highest priority first, numbered, covering everything above:

| # | Area | Account | Amount | Issue | Proposed fix | QBO id |
|---|---|---|---|---|---|---|

Area is one of: reconciliation, no payee, parent account, coding, tax, recurring, balance sheet, P&L, aging. For each check give the count first. Below the table list the checks you couldn't run and why. No commentary paragraphs and no recap of what passed.

**Always create the downloadable punch-list CSV** so the staff member can open it and work through the issues without asking anyone. Write it to a file named **`Month-End Review - <Client name> - <YYYY-MM>.csv`** and give the user the file (not just a path). The columns, in this order, exactly:

`#, Priority, Area, Account, Date, Payee, Amount, Issue, Proposed fix, Needs client (Y/N), QBO id, Status, Notes`

Format rules, so every client's file looks the same:
- **One row per transaction or per issue. Never group.** Twelve deposits with no payee are twelve rows, not one row listing them. A grouped summary (for example A/R over 60 days) may be one row only when the issue is the account as a whole.
- Sort by Priority (High, Medium, Low), then by Area, then by Date. Number the rows 1, 2, 3 in that order.
- **Date** is a single YYYY-MM-DD date, the transaction date (use the month-end date for balance-sheet items). No ranges.
- **Amount** is a plain number with a minus sign if negative, two decimals, no currency symbol, no commas, no text. Leave it blank if there is no single amount.
- **QBO id** is one transaction id per row. Leave it blank for items with no transaction.
- **Payee** is the payee on the transaction, or blank if it has none. Never "25 customers".
- Priority: **High** blocks the close (reconciliation not done or not tying, money coded wrongly) or is over the profile's threshold; **Medium** needs fixing before the financials go out; **Low** is housekeeping.
- Issue and Proposed fix are one sentence each. Put anything longer in the chat, not in the CSV.
- Quote every text field, no blank line at the end of the file.

Status starts as `Open` and Notes starts blank so staff can fill them in. Include reconciliation flags, recurring-payment gaps and sales-tax exceptions as rows too, so the CSV is the whole to-do list. Deliver it as a downloadable file in the chat (attach it with the file-sending tool so the preparer can download it right there). **Do not upload the CSV to SharePoint or save it in the client's folder**; nothing from this review is saved to SharePoint. Plain text only, no credentials. If the client's profile says something different about the file, follow the profile.

## Step 9: Fixing (only after the preparer approves)

1. Each punch-list item has a proposed fix: the payee to set (only when the memo makes it obvious), the account to recode to, or the tax code to use. Items that need the client are marked **ask client** and not changed.
2. Anything unclear (for example a mobile deposit with no name) is **not guessed**. Ask the preparer or leave it on the list.
3. Wait for the preparer to approve, edit or drop items. Then apply with the QuickBooks Labs write tools (`transactions_update` for a payee or tax code, `transactions_reclassify_lines` to recode lines, `contacts_create` first if the payee doesn't exist). Re-read each transaction immediately before changing it, because line references go stale after any write.
4. Never change a transaction dated on or before `books_closed_through`, a reconciled transaction, or one matched from a bank feed without saying so first. Never start, finish or undo a reconciliation, and never edit another client's file.
5. Finish with what changed (counts and a short list) and what is left. Tell the preparer to tick Transaction Review & Reconciliation in the Hub, then to send the financials and tick Financials sent on the tax remittance dashboard.
6. Year-end, CRA statements of account and the client snapshot are separate: point to year-end-review for a CRA rec or a full-year check, and mention monthly-client-snapshot as the next step when the review passes.

## Step 10: Write or update the client profile

The profile lives in the Company Hub, in the "Month-end review profile" box on the client's close page. It is not a skill and is never saved to SharePoint.

On a first run, or when the preparer says a check isn't relevant for this client, write the profile as plain text in the format below, show it in the chat, and tell the preparer to **paste it into the Month-end review profile box on the client's close page in the Hub and press Save profile.** On a later run, if something should change, give the full updated profile the same way. Do not claim anything is saved; only the preparer saves it in the Hub.

Keep it short, plain text, no credentials of any kind:

```
# Month-End Review Profile - <Client name>
Last updated: <date> by <preparer>   Basis: <accrual/cash>   HST: <registered / quick method / not registered>

## Skip these checks
- <check and why>

## Accounts to ignore
- <account and why>

## Expected recurring payments
- <vendor / account, normal amount, usual day, how many per month>

## Tax habits
- Never carries tax: <vendors / account types>
- Always carries tax: <vendors>
- Meals: <meals code to use>

## Known exceptions
- <thing that looks wrong but is correct>

## Thresholds
- P&L move: <$ and %> ; stale item: <days>

## Notes
- <anything else the next preparer should know>

## Output
- Always create the downloadable punch-list CSV (Step 8). Never save it to SharePoint.
```

On a later run, treat the profile as the preparer's standing instructions: apply it, and say in one line if anything in it looks out of date (for example an expected recurring payment that has stopped for three months).
