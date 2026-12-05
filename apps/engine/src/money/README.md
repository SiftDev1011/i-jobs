# Communities and money

## The rules (all settings; change them in `.env`, not code)

| Rule | Setting | Default |
|---|---|---|
| Lowest price an owner can set | `MINIMUM_PRICE_KOBO` | ₦5,000 |
| i-jobs' share of each payment | `PLATFORM_SHARE_BPS` | 30% (stored per community when it's created) |
| Membership periods | `billing_period` per community | monthly 30 days, quarterly 90, yearly 365 |
| Free trial | owner's choice, `TRIAL_DAYS`; only when texts are on (`SMS_DRIVER` not `none`) | 7 days, once per person (phone, card) |
| Access after a missed renewal | `GRACE_DAYS` | 3 days (none if the community was banned) |
| Payouts | `PAYOUT_HOLD_DAYS`, `PAYOUT_MINIMUM_KOBO` | monthly, money at least 7 days old, from ₦5,000 |
| Selar codes | per batch | owner prepays our share per code; each code = one period; never expire; non-refundable |

Prices only appear on the owner pages and the join page (the payment step). Search and public pages
never show them.

## Paying

`POST /memberships/{id}/checkout` (needs an `Idempotency-Key`) creates a pending payment and a Paga
payment request; the member pays on Paga's page. Paga calls `/v1/hooks/paga`. The callback's hash
is checked (SHA-512 of notificationId + statusCode + externalReferenceNumber + state +
outstandingBalance + hash key), and only a pending payment can succeed, once. Then:

- **Membership:** active; the period starts when the current one (or the trial) ends, so paying
  early never loses days. Ledger: cash +100%, i-jobs −30%, owner −70%.
- **Code batch:** the codes are created (`LTH-7K4P9QXA`), downloadable as CSV for Selar. Ledger:
  cash +100%, i-jobs −100%.

Unused payment links fail after 7 days.

**Payments not set up yet.** With `PAGA_DRIVER=off` (allowed in production, no keys needed) the
engine runs normally but both checkouts (membership and Selar codes) answer 503 `payments_off` before
creating anything, Paga callbacks are refused, and `GET /v1/features` says `payments: false` so the web
app shows "payments open soon" instead of a pay button.

**Demo payments.** With `PAGA_DRIVER=fake` (development and demos; refused in production) the
checkout link is the web app's `/demo-pay/<payment id>` page. Its button calls
`POST /v1/dev/demo-payments/{id}/complete`, which sends a correctly signed success callback through the
same code as a real payment. `GET /v1/features` says `demo_payments: true` so apps know.

**What we send Paga.** Checked against Paga's Collect docs: Basic auth is `publicKey:secretKey`, and the
`hash` header is SHA-512 of referenceNumber + amount + currency + payer phone + payer email + four empty
payee fields + hash key. The reference is `IJ` + the first 20 hex digits of the payment id (Paga refused
the full 36-character id live); it is stored in `payments.provider_ref` and comes back in callbacks as
`externalReferenceNumber`. Two settings shape the rest: `PAGA_PAYMENT_METHODS` (default
`REQUEST_MONEY,BANK_TRANSFER,FUNDING_USSD`; keep `REQUEST_MONEY`, it gives the pay page) and
`PAGA_PAYER_FEE_SHARE` (default 0: i-jobs pays Paga's fee).

**When Paga refuses checkouts.** The log line `Paga payment request … failed` shows Paga's answer and
what we sent (no keys or contact details). A `401` means the keys don't match the address (sandbox keys
on `https://beta-collect.paga.com`, live keys on `https://collect.paga.com`). For anything else, try
request shapes against Paga directly; nobody is charged and nothing is saved:

```bash
docker compose exec api node dist/scripts/paga-try.js you@yourdomain.com --phone 08031234567
```

Use a real email (placeholder addresses are refused). It prints each key's length (never the key), then
which shapes Paga accepts, with the reference and time of each request so Paga support can look them up. Set `PAGA_PAYMENT_METHODS` / `PAGA_PAYER_FEE_SHARE` to match and
restart. If Paga refuses every shape, the account isn't switched on for Collect payment requests yet:
ask Paga business support.

## The ledger

Double entry, debits positive and credits negative, every event adding to zero (`ledger_unbalanced`
must always be empty). `owner_balances` shows what we owe each community, as a positive number.

## Payouts

1st of each month, 09:00 Lagos: one payout per community whose settled balance (money older than 7
days, minus payouts already in progress) is at least ₦5,000. During the beta a person sends each one:

1. `POST /admin/payouts/{id}/release` checks the owner's identity and bank account are verified, the
   community has no open fraud review, and the hold has passed.
2. Finance sends the transfer from Paga's business account to the owner's verified bank account.
3. `POST /admin/payouts/{id}/paid` with the transfer reference. Only now does the ledger move the money.

Automatic transfers through Paga's business API can replace step 2 once the flow is proven.

## Bans

`POST /admin/communities/{id}/ban`: unused codes are voided and unsent payouts frozen (a database
trigger), the owner's identity is banned (they can't return under a new name: ID and bank account
are checked), people waiting to join are cancelled. Paying members keep access to the end of what
they paid for, then see a switch offer.

## Fraud checks (daily, a person decides)

One card paying for four or more accounts; communities where 70%+ of 10+ paid members never set
anything up after two weeks (possibly memberships bought by the owner; people on free days staff approved don't count); three or more refunds or
reversals in 30 days. Trial reuse is caught when it happens. Underpayments are flagged. An open
signal blocks that community's payouts.

## Not yet

- Refunds: the ledger function exists (`recordRefund`); the policy and endpoint wait for your decision.
- Flyer images for pasted jobs: text only for now.
- Automatic payout transfers (see above).
