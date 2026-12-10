---
name: close-transaction-checks
description: Month-end transaction review for a client's QBO file, replacing Double's review checks. Lists transactions without payees, expense-coding inconsistencies, tax-code inconsistencies, and lines coded to parent accounts, for one client and one month. Use when staff say "run the transaction review checks for [client]", "no payees for [client]", "expense inconsistency", "tax inconsistency", or "coded to parent accounts" from the Company Hub close tracker.
---

# Close transaction checks (QBO, via QuickBooks Labs)

Run for one client and one close month. Find the problems, propose a fix for each, and apply only what the preparer approves.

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

## Fixing (after the preparer approves)
1. Show the findings as a numbered list with the proposed fix next to each: the payee to set (only when the memo makes it obvious, such as a known vendor or customer), the account to recode to, or the tax code to use.
2. Anything unclear (e.g. a mobile deposit with no name) is NOT guessed: ask the preparer, or leave it on the list.
3. Wait for the preparer to approve, edit or drop items. Then apply with the QuickBooks Labs write tools (`transactions_update` to set a payee or tax code, `transactions_reclassify_lines` to recode lines; `contacts_create` first if the payee doesn't exist yet). Re-read each transaction right before changing it, because line references go stale after any write.
4. Do not touch a transaction dated on or before books_closed_through, reconciled transactions, or anything that came from a bank feed match without saying so first.
5. Finish with what changed (counts and a short list) and what is left, then tell the preparer to tick the task in the Hub.

For each check give a count first, then the table (date, name, account, amount, QBO transaction id). End with a one-line verdict per check ("0 findings", "12 fixed, 2 left for you").
