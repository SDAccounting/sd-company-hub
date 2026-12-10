---
name: close-transaction-checks
description: Month-end transaction review for a client's QBO file, replacing Double's review checks. Lists transactions without payees, expense-coding inconsistencies, tax-code inconsistencies, and lines coded to parent accounts, for one client and one month. Use when staff say "run the transaction review checks for [client]", "no payees for [client]", "expense inconsistency", "tax inconsistency", or "coded to parent accounts" from the Company Hub close tracker.
---

# Close transaction checks (QBO, via QuickBooks Labs)

Run for one client and one close month. Read-only: list findings, never change QBO unless asked.

1. Open the client's file. It is a client book of the S&D firm: `company_directory`, then `company_select` with the firm's realm id to list client books, then use that client's `realm_id` on each call (no need to save the selection).
2. Month = the close month (statement month), e.g. 2026-11-01 to 2026-11-30.

## Transactions without payees
`reports_run` report `TransactionList`, columns `tx_date, txn_type, doc_num, name, memo, account_name, subt_nat_amount`. List rows where Name is blank. Leave out transaction types that legitimately have no name: Transfer, Credit Card Payment. Flag a Credit Card Credit with no name (usually a card payment entered the wrong way). Give date, type, memo, account, amount, and a likely payee when the memo makes it obvious.

## Transactions coded to parent accounts
`accounts_search` for accounts that have sub-accounts, then `transactions_search_lines` (`account_id` = the parent, month window). Any line posted directly to a parent account is a finding. Skip the parent's own sub-account lines.

## Expense inconsistency
`reports_run` `TransactionDetailByAccount` for the month, expense and COGS accounts. Group by vendor; flag a vendor whose lines hit different expense accounts, or whose account differs from how the same vendor was coded in the prior two months (run the prior months for comparison). Say which account looks usual and which is the outlier.

## Tax inconsistency
From the same detail (add the tax code column if available, or use `TaxDetail`): flag the same vendor/customer with different tax codes (e.g. HST on one line, exempt on another), HST on bank fees or insurance, missing HST on a normal taxable purchase, and revenue with no tax code.

## Output
For each check: a count, then a short table of findings with date, name, account, amount, and the QBO transaction id. End with a one-line verdict per check ("0 findings", "12 to fix"). Do not fix anything; the preparer works from the list.
