// The made-up product of the data set "scale": invoicing, vendor payments and compliance. [title, Go package, type, page folder, stack size, its parts]
export const PROJECTS = [
  ['Bulk create invoices: import a file, price each line from history and review before sending', 'bulkinvoice', 'BulkInvoice', 'bulk-create', 48, ['import row', 'price suggestion', 'duplicate line', 'draft batch', 'upload error']],
  ['Vendor payment runs', 'payrun', 'PaymentRun', 'payment-runs', 37, ['scheduled run', 'run approval', 'bank file', 'held payment', 'cut-off time']],
  ['Multi-currency invoices and automatic exchange rates', 'fxinvoice', 'CurrencyInvoice', 'currencies', 31, ['exchange rate', 'settlement currency', 'rounding rule', 'rate override']],
  ['KYB: collect and verify beneficial owners', 'kyb', 'BusinessOwner', 'kyb', 27, ['beneficial owner', 'ownership chart', 'document request', 'verification result', 'manual review']],
  ['Recurring invoices v2', 'recurring', 'RecurringPlan', 'recurring', 24, ['billing cycle', 'paused plan', 'proration', 'price change']],
  ['Payment method fallback when a card or a bank account fails', 'payfallback', 'FallbackRule', 'payment-methods', 22, ['backup method', 'retry schedule', 'failure reason', 'client notice']],
  ['QuickBooks two-way sync', 'qbosync', 'SyncJob', 'integrations/quickbooks', 20, ['account mapping', 'sync conflict', 'token refresh', 'class tag']],
  ['Credit notes', 'creditnote', 'CreditNote', 'credit-notes', 18, ['partial credit', 'credit balance', 'credit reason']],
  ['Sales tax by state, with exemption certificates', 'salestax', 'TaxCase', 'sales-tax', 17, ['exemption certificate', 'tax rate', 'nexus state', 'tax report']],
  ['Client portal redesign', 'clientportal', 'PortalSession', 'portal', 16, ['saved card', 'invoice list', 'portal invite', 'receipt']],
  ['Approvals: who may pay how much', 'approvals', 'ApprovalPolicy', 'approvals', 15, ['approval limit', 'approval chain', 'approval delegate']],
  ['Vendor onboarding checklist', 'onboarding', 'OnboardingStep', 'onboarding', 14, ['bank verification', 'onboarding reminder', 'skipped step']],
  ['1099 forms: collect W-9s, calculate totals and file with the IRS', 'form1099', 'TaxForm', 'tax-forms', 13, ['W9 request', 'yearly total', 'filing batch', 'form correction']],
  ['Ad-hoc invoice returns', 'returns', 'InvoiceReturn', 'returns', 12, ['return reason', 'ledger reversal', 'return email']],
  ['Audit log for every change to money', 'auditlog', 'AuditEntry', 'audit-log', 12, ['log export', 'log filter', 'retention rule']],
  ['Proposal templates', 'proposaltpl', 'ProposalTemplate', 'templates', 11, ['template section', 'shared template', 'template version']],
  ['Late fees', 'latefee', 'LateFee', 'late-fees', 10, ['fee rule', 'grace period', 'waived fee']],
  ['ACH debits: same-day, with limits per vendor', 'achdebit', 'AchDebit', 'ach', 10, ['debit limit', 'return code', 'same-day window']],
  ['Team permissions and custom roles', 'teamroles', 'TeamRole', 'settings/team', 9, ['custom role', 'permission group', 'role change']],
  ['Xero integration', 'xerosync', 'XeroLink', 'integrations/xero', 9, ['tracking category', 'contact match']],
  ['Dunning emails', 'dunning', 'DunningSequence', 'dunning', 8, ['email step', 'quiet day']],
  ['Agreements: effective date in the past', 'agreements', 'AgreementTerm', 'agreements', 8, ['effective date', 'staged service']],
  ['Sanctions screening of vendors and payees', 'screening', 'ScreeningHit', 'screening', 8, ['watchlist match', 'cleared match', 'screening schedule']],
  ['Payout timeline on the payment page', 'payouts', 'PayoutEvent', 'payouts', 7, ['payout estimate', 'delayed payout']],
  ['Discounts on services and packages', 'discounts', 'DiscountRule', 'discounts', 7, ['package discount', 'discount end date']],
  ['Search everything', 'search', 'SearchEntry', 'search', 6, ['recent search', 'search index']],
  ['Bank reconciliation', 'reconcile', 'BankLine', 'reconciliation', 6, ['matching rule', 'unmatched line']],
  ['Invoice PDF: logo, colors and a footer per brand', 'invoicepdf', 'PdfLayout', 'branding', 6, ['brand color', 'invoice footer']],
  ['Data export for accountants', 'dataexport', 'ExportRequest', 'exports', 5, ['export column', 'scheduled export']],
  ['Statement of account', 'statements', 'Statement', 'statements', 5, ['opening balance', 'statement email']],
  ['Webhooks for partners', 'webhooks', 'WebhookTarget', 'developers', 4, ['signing secret', 'delivery attempt']],
  ['Vendor risk score', 'riskscore', 'RiskScore', 'risk', 4, ['risk signal', 'score history']],
  ['Read-only access for external bookkeepers', 'bookkeepers', 'BookkeeperSeat', 'bookkeepers', 4, ['seat invite', 'access end date']],
  ['Deposits', 'deposits', 'Deposit', 'deposits', 3, ['deposit request', 'applied deposit']],
  ['Service catalog', 'catalog', 'CatalogItem', 'catalog', 3, ['price tier', 'archived service']],
  ['Faster invoice list for vendors with more than ten thousand invoices', 'invoicelist', 'InvoiceRow', 'invoices', 2, ['list cursor', 'saved view']],
  ['Notification settings', 'notifyprefs', 'NotifyRule', 'settings/notifications', 2, ['daily summary', 'muted event']],
  ['Two-step sign-in', 'twostep', 'LoginFactor', 'settings/security', 1, ['recovery code', 'trusted device']],
  ['Tips', 'tips', 'TipOption', 'tips', 1, ['tip preset', 'tip report']],
  ['Stop using the old billing queue', 'billingqueue', 'QueueMessage', 'admin/queues', 1, ['dead message', 'queue switch']],
]

export const FINISHED = [
  ['Client notes', 'clientnotes', 'ClientNote', 'notes', 5, ['pinned note', 'note mention']],
  ['Invoice reminders by text message', 'smsreminder', 'TextReminder', 'reminders', 7, ['text template', 'opt-out']],
  ['Stripe account migration', 'stripemove', 'StripeAccount', 'admin/stripe', 9, ['moved account', 'old charge']],
  ['Custom invoice numbers', 'invoicenumber', 'NumberFormat', 'settings/invoices', 4, ['number prefix', 'number gap']],
  ['Partial payments', 'partialpay', 'PartialPayment', 'partial-payments', 8, ['remaining balance', 'minimum amount']],
]
export const ARCHIVED = [
  ['Holiday banner', 'banner', 'Banner', 'banner', 2, ['banner text', 'banner end date']],
  ['PayPal trial', 'paypal', 'PaypalLink', 'paypal', 3, ['trial vendor', 'paypal fee']],
  ['Old dashboard removal', 'olddash', 'DashRedirect', 'dashboard', 3, ['old link', 'saved chart']],
]

export const PEOPLE = ['Dana Frontend', 'Pat Product', 'Quinn Tester', 'Noa Backend', 'Sam Platform', 'Riley Support', 'Omer Fullstack']

// [title, what the ticket says, where, the cause Claude found]
export const BUGS = [
  ['Late fee of a 3-decimal currency rounds up', 'The late fee of an invoice in KWD shows 1.24. Expected 1.234.', 'backend', 'The fee is always rounded to 2 decimals, whatever the currency is.'],
  ['Blank page after the second click on Return', 'Open a returned invoice and press Return again: the page is blank.', 'frontend', 'The page does not handle the refusal of the second return.'],
  ['Invoices of one vendor do not reach QuickBooks', 'Invoices made after Tuesday are missing in QuickBooks.', 'backend', 'The token refresh skips a vendor that has two connections.'],
  ['A paused plan still sends an invoice', 'Pause a monthly plan on the last day of the month: the invoice goes out anyway.', 'backend', 'The job reads the plans before the pause is saved, and never looks again.'],
  ['The total of the import differs by one cent', 'Import 3 lines of 33.335: the preview says 100.01 and the invoice 100.00.', 'backend', 'The preview rounds each line and the invoice rounds the sum.'],
  ['Exemption certificate disappears after a reload', 'Upload a certificate, reload the page: it is not there.', 'frontend', 'The page keeps the file only in its own state until Save is pressed.'],
  ['Approver gets no email when the amount is exactly the limit', 'Set a limit of $5,000 and pay $5,000: nobody is asked.', 'backend', 'The limit is compared with "more than" and not with "at least".'],
  ['Time zone moves the due date by a day', 'A client in Hawaii sees the due date one day early.', 'frontend', 'The date is parsed as UTC and shown in the time of the browser.'],
  ['Cancelled payments are counted in the yearly total', 'The yearly total of a payee is $1,200 too high.', 'backend', 'The sum has no filter on the state of the payment.'],
  ['The owner list shows the same person twice', 'Add an owner, go back, add again: two rows with the same name.', 'backend', 'The request has no key, so a second click makes a second owner.'],
  ['Export stops after 10,000 rows', 'Export all invoices of a large vendor: the file ends at row 10,000.', 'backend', 'The reader stops at the page limit and does not ask for the next page.'],
  ['Refund email says "undefined"', 'The subject of the refund email is "Your refund of undefined".', 'frontend', 'The email template asks for a field with its old name.'],
  ['Discount is taken off twice on a package', 'A package with 10% off shows 19% off in the total.', 'backend', 'The discount is applied to each service and then to the package.'],
  ['Search does not find an invoice by its number', 'Search for INV-2041: no results. Search for 2041: found.', 'backend', 'The index splits the number at the dash.'],
  ['The fallback card is charged although the first one worked', 'Pay with card A: both cards are charged.', 'backend', 'A slow answer of the first charge is treated as a failure.'],
  ['Removed team member can still open the portal', 'Remove a member, then use their old link: it still opens.', 'backend', 'The session is checked when it starts and never again.'],
  ['Amounts overlap in the list on a phone', 'On a narrow screen the amount covers the name of the client.', 'frontend', 'The two columns have a fixed width.'],
  ['Webhook is sent again every minute', 'A partner got the same event 400 times.', 'backend', 'A redirect counts as a failed delivery, so it is tried again for ever.'],
  ['Statement misses invoices made on the first day', 'The statement of May starts with the second of May.', 'backend', 'The range is open at its start.'],
  ['Cut-off time ignores daylight saving', 'A run at 16:30 was sent the next day.', 'backend', 'The cut-off is kept as a fixed offset and not as a time zone.'],
  ['W-9 reminder goes to clients who sent the form', 'Clients who uploaded their W-9 still get a reminder.', 'backend', 'The reminder looks at the state of the request and not at the form.'],
  ['The risk score is empty for new vendors', 'A vendor made today shows no score.', 'backend', 'The job that calculates it runs only at night.'],
  ['Deposit is not taken off the final invoice', 'Pay a deposit of $500: the final invoice still asks for the full sum.', 'backend', 'The deposit is linked to the draft, and the final invoice is a copy.'],
  ['Saved view loses its sort order', 'Save a view sorted by amount, open it: sorted by date.', 'frontend', 'The sort is left out when the view is saved.'],
  ['Payout estimate says yesterday', 'A payout that is late shows an estimate in the past.', 'frontend', 'The page shows the first estimate and never the new one.'],
  ['The footer covers the last line of the PDF', 'An invoice with 22 lines: the last one is hidden.', 'backend', 'The height of the footer is not part of the page break.'],
  ['Client gets two receipts', 'Pay by ACH: one receipt when it starts and one when it settles.', 'backend', 'Both events send the same email.'],
  ['Role change needs a new login to work', 'Give a member the role Admin: the buttons stay grey.', 'frontend', 'The permissions are read once when the app starts.'],
  ['A line with a comma breaks the import', 'A description with a comma moves the price to the wrong column.', 'backend', 'The file is split by hand and not with a CSV reader.'],
  ['The balance flickers between two values', 'Open the statement while a payment settles: the balance jumps.', 'unclear', 'Either the cache of the page or the two database replicas disagree.'],
]

export const ALERTS = [
  'Agreement PDF render failed for 14 vendors', 'payment-run-worker: queue is 40 minutes behind', 'Spike of 402 answers from Stripe', 'QuickBooks sync: token refresh failed 120 times', 'Nightly tax report did not start', 'invoice-api p95 is over 4 s',
  'Duplicate key in the table vendor_owners', 'Email bounce rate over 8%', 'Screening provider answers with 503', 'Deadlock in ledger entries', 'Webhook deliveries stuck for one partner', 'Vendor cannot sign in after the role change', 'Export of a large vendor runs out of memory', 'ACH file rejected: wrong batch count',
]
export const IDEAS = [
  ['Weekly digest of merged fixes', 'Nobody sees what was fixed in a week.'], ['Let clients pick their payment day', 'Clients pay late because the due date does not fit their payday.'], ['Show the cost of a late payment to the vendor', 'Vendors do not know what late payments cost them.'],
  ['One page with all limits of a vendor', 'Support looks in four places to find why a payment was held.'], ['Suggest a price from similar services', 'New vendors do not know what to ask for a service.'], ['Undo for a sent invoice', 'A wrong invoice means a credit note and an apology.'],
  ['Split an invoice between two clients', 'Couples and partners pay one invoice with two cards.'], ['Warn before the exemption certificate ends', 'Certificates end and nobody notices until the audit.'],
]
export const TASKS = [
  'Burn down the lint baseline of the billing package', 'Delete feature flags that are open for everybody', 'Move the last cron jobs to the scheduler', 'Update the Stripe SDK in all services', 'Write the runbook for a stuck payment run', 'Find slow queries on the invoice table', 'Remove the old ledger columns',
]
export const NEW_TICKETS = [
  ['Resend all overdue invoices at once', 'specify'], ['Pay several invoices with one payment', 'plan'], ['Vendors choose which bank account gets a payout', 'split'], ['Notes on a payment that only the team sees', 'understand'], ['Import clients from a spreadsheet', 'clarify'], ['Warn when an invoice looks like a duplicate', 'plan'],
]
