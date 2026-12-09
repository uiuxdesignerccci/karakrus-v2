# Credit purchases and Xendit setup

Players select a bundle at `/buy-credits`, review the bundle price, processing fee and total, then choose their payment method on **Xendit's hosted checkout**. There are no payment fields or payment-method selectors on Kara Krus. One purchased credit adds one game coin. All money and wallet values are stored as integer hundredths: 100 credits add 10,000 wallet units; a PHP 100.00 price is stored as 10,000 centavos. Xendit API amounts are PHP major units, not centavos.

| Bundle price before fee | Credits |
| ----------------------: | ------: |
|                 PHP 100 |     100 |
|                 PHP 500 |     500 |
|               PHP 1,000 |   1,000 |
|               PHP 5,000 |   5,000 |
|              PHP 10,000 |  10,000 |
|              PHP 50,000 |  50,000 |

The implementation includes purchases and confirmation only. It does not implement withdrawals, KYC, exclusion screening, deposit limits, subscriptions, automated refunds, or a payment operations dashboard. These omissions must be resolved where required by the approved operating model before live launch. Existing staff grants and free starting coins are not automatically cash-backed.

## 1. Obtain business and gaming approval

This project uses redeemable credits in a game of chance. Do not assume a Xendit test account or completed integration establishes permission to accept real payments.

1. Present the complete model to [PAGCOR's Electronic Gaming Licensing Department](https://www.pagcor.ph/regulatory/cegs.php), including the coin-toss game, platform, brand/domain, operating entity, player flow and redemption model. Use its application kits and determine the applicable operator, platform and game approval route with qualified Philippine counsel.
2. Ask Xendit for a **written eligibility determination** covering wagering, redeemable credits and planned withdrawals. Its [Philippine terms](https://www.xendit.co/en-ph/terms-and-conditions/) restrict illegal gambling and products representing actual cash, including casino chips. Gaming authorization does not guarantee merchant or channel acceptance. Do not disguise the use case as ordinary retail goods.
3. Confirm your eligible business entity with Xendit. Register with SEC where applicable; obtain the business TIN and BIR Certificate of Registration (2303). Gather signatory identification, incorporation/partnership records, authority certificates and the current GIS where required. Submit the entity-specific package via account activation. Follow the [Xendit document checklist](https://help.xendit.co/hc/en-us/articles/11103239008793-PH-What-are-the-legal-documents-required-to-register-to-Xendit-for-Philippine-Merchants); additional industry licenses may be required.
4. Provide a settlement bank account with matching ownership evidence. Obtain the contracted fees, tax treatment, reserves, dispute/refund costs, settlement schedule and any minimum/monthly charges from Xendit.
5. Publish an accessible review website showing the real business, bundles and checkout, company/contact details, purchase terms, privacy notice, refund policy and applicable gaming disclosures. Obtain approval for the platform/domain and payment channels.
6. Complete player verification, exclusions, responsible-gaming controls, limits and reporting required by the approved operating model. Choose a fresh production database or perform an audited balance migration; do not silently convert demo balances, free starting coins or staff grants into redeemable money. Plan withdrawal operations separately.

`XENDIT_LIVE_APPROVED=true` is an operator's assertion that these prerequisites are complete; it does not perform or replace licensing, KYC or provider approval.

## 2. Activate Philippine payment channels

Review Xendit's [current channel catalogue](https://docs.xendit.co/docs/available-payment-methods) with your account manager. The integration accepts configured channel codes, so approved new channels require configuration rather than a new frontend integration.

| Category          | Channels to evaluate with Xendit                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| E-wallets         | GCash (`GCASH`), Maya (`PAYMAYA`), GrabPay (`GRABPAY`), ShopeePay (`SHOPEEPAY`)                                                  |
| QR                | QR Ph (`QRPH`)                                                                                                                   |
| Banks             | BDO, BPI, UnionBank, Chinabank, RCBC, Metrobank, Security Bank, Landbank, Maybank, PNB, PSBank, Robinsons Bank, Bank of Commerce |
| Bank rails        | Available direct-debit, bank-transfer, InstaPay and PESONet channels                                                             |
| Cash outlets      | 7-Eleven/CLIQQ, Cebuana, ECPay, M Lhuillier, Palawan, LBC, CVM, RD Pawnshop, USSC, SM/Robinsons bills payment                    |
| Cards / financing | Supported card schemes and BillEase, only if specifically approved for this use case                                             |

Request activation via **Payment Channels** in the Xendit dashboard and/or your account manager. Some outlets require a separate activation request; see [retail activation](https://help.xendit.co/hc/en-us/articles/360031933552-How-to-Activate-Retail-Outlet-as-Payment-Method). Do not include school/loan biller products for credit purchases. Recurring-only channels do not belong in this one-time-payment flow. Not every listed channel will approve redeemable gaming credits or customer-paid fees.

For every channel, record its exact current code, hosted-session support, approved business model, customer-fee permission and min/max transaction amounts. Configure **only** confirmed eligible channels. Pass every eligible code to hosted checkout, filtered by the purchase total. No channel is enabled by default, including in test mode.

Limits apply to **bundle price plus processing fee**. The catalogue currently lists a PHP 50,000 QR Ph maximum; a PHP 50,000 bundle with a fee cannot use that channel. Other methods may support that total. When no configured method supports a total, that bundle cannot be purchased. Customer wallet limits and provider outages can further limit checkout availability.

### Philippine sandbox channel preset

A ready-to-copy configuration is in [xendit-ph-test-channels.json](xendit-ph-test-channels.json). It defines 35 candidate one-time Philippine channels using the [official channel catalogue](https://docs.xendit.co/docs/available-payment-methods), checked on **7 December 2026**. This is a sandbox catalogue preset, not confirmation that every code is available to your particular account or that customer fees are approved for live gaming payments. The preset uses the catalogue's conservative minimums where an individual channel page lists a lower floor; the credit bundles all exceed those floors.

The JSON stores limits in **centavos**, while this table displays **PHP**. In the sandbox preset, `customerFeeAllowed: true` allows exercising the application's fee calculations; it is not a provider approval. Before live use, build an account-specific list from verified hosted-session availability and written customer-fee permission.

| Channel code                    | Minimum PHP |   Maximum PHP |
| ------------------------------- | ----------: | ------------: |
| `7ELEVEN`                       |       50.00 |     50,000.00 |
| `7ELEVEN_CLIQQ`                 |       50.00 |     50,000.00 |
| `BDO_ONLINE_BANKING`            |        1.00 |  2,000,000.00 |
| `BILLEASE`                      |       50.00 |    150,000.00 |
| `BOC_ONLINE_BANKING`            |       10.00 |  1,000,000.00 |
| `BPI_DIRECT_DEBIT`              |        1.00 |    500,000.00 |
| `BPI_ONLINE_BANKING`            |        1.00 |    250,000.00 |
| `CARDS`                         |       20.00 |    700,000.00 |
| `CEBUANA`                       |       50.00 |     30,000.00 |
| `CHINABANK_DIRECT_DEBIT`        |        1.00 |     50,000.00 |
| `CHINABANK_ONLINE_BANKING`      |        1.00 |  1,000,000.00 |
| `CVM`                           |       50.00 |     30,000.00 |
| `ECPAY`                         |        1.00 |     50,000.00 |
| `GCASH`                         |        1.00 |    100,000.00 |
| `GRABPAY`                       |        1.00 |    100,000.00 |
| `INSTAPAY_ONLINE_BANKING`       |        1.00 |     35,000.00 |
| `LANDBANK_ONLINE_BANKING`       |        1.00 |    250,000.00 |
| `LBC`                           |       50.00 |    200,000.00 |
| `MAYBANK_ONLINE_BANKING`        |        1.00 |  1,000,000.00 |
| `METROBANK_ONLINE_BANKING`      |        1.00 |  2,000,000.00 |
| `MLHUILLIER`                    |       50.00 |    200,000.00 |
| `PALAWAN`                       |       50.00 |     20,000.00 |
| `PAYMAYA`                       |        1.00 |    100,000.00 |
| `PESONET_ONLINE_BANKING`        |   50,000.01 | 20,000,000.00 |
| `PNB_ONLINE_BANKING`            |        1.00 |  1,000,000.00 |
| `PSBANK_ONLINE_BANKING`         |       10.00 |     25,000.00 |
| `QRPH`                          |        1.00 |     50,000.00 |
| `RCBC_DIRECT_DEBIT`             |        1.00 |     50,000.00 |
| `RCBC_ONLINE_BANKING`           |      500.00 |  1,000,000.00 |
| `RD_PAWNSHOP`                   |       50.00 |     20,000.00 |
| `ROBINSONS_BANK_ONLINE_BANKING` |       10.00 |  1,000,000.00 |
| `SECURITY_BANK_ONLINE_BANKING`  |        1.00 |    500,000.00 |
| `SHOPEEPAY`                     |        1.00 |    100,000.00 |
| `UBP_DIRECT_DEBIT`              |        1.00 |    100,000.00 |
| `UNIONBANK_ONLINE_BANKING`      |        1.00 |    100,000.00 |

These channel codes identify distinct integrations. `PAYMAYA` is Maya; card brands use `CARDS`, not separate Visa/Mastercard entries. Supported device wallets may be presented by Xendit on top of the card channel.

The following catalogue entries are deliberately outside this hosted one-time preset:

| Channel codes                                                          | Reason                                                                                                   |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `BPI_RECURRING`, `UBP_EADA`, `GCASH_LINK_AND_PAY`                      | Recurring or saved-method flows                                                                          |
| `ECPAY_DRAGONLOAN`, `ECPAY_SCHOOL`                                     | Loan/school billing products unrelated to credit bundles                                                 |
| `BANK_TRANSFER`, `ROBINSONS_BILLS_PAYMENT`, `SM_BILLS_PAYMENT`, `USSC` | Individual feature pages do not advertise Payment Link support; confirm compatibility before adding them |

References for the hosted exclusions: [Bank Transfer](https://docs.xendit.co/docs/bank-transfer), [Robinsons](https://docs.xendit.co/docs/robinson-bills), [SM](https://docs.xendit.co/docs/sm-bills-payment), [USSC](https://docs.xendit.co/docs/ussc). The catalogue alone is not a guarantee of hosted-session or merchant access. If Xendit rejects a code with `INVALID_PAYMENT_CHANNEL`, remove that code from the environment list and check its sandbox availability with Xendit; the application will not silently fall back to channels you did not configure.

To print the preset as a single `.env` assignment:

```sh
node --input-type=module -e 'import { readFileSync } from "node:fs"; console.log("XENDIT_CHANNELS=" + JSON.stringify(JSON.parse(readFileSync("docs/xendit-ph-test-channels.json", "utf8"))))'
```

Copy that output into `.env` as the `XENDIT_CHANNELS` value. The JSON file is a readable reference; the application still reads `XENDIT_CHANNELS` from its environment. Restart the app after updating it. Editing the JSON alone does not change checkout.

## 3. Configure test checkout

Use a dedicated staging/demo database. Set a public HTTPS origin for staging or an HTTPS tunnel forwarding to your local server. Xendit cannot send callbacks to localhost directly. Restrict credentials to the required Payment Sessions and payment-status access, and keep all keys and webhook tokens server-side.

From the Xendit **test** dashboard, generate the secret API key and retrieve the business ID and webhook verification token. Register this HTTPS callback URL for Payment Session completed/expired and payment capture/failure notifications:

```text
https://your-staging-domain.example/api/payments/xendit/webhook
```

Configure `.env` for direct npm usage, or your deployment's secret environment. Local Compose passes these variables explicitly, but remains a development deployment.

```dotenv
XENDIT_PURCHASES_ENABLED=true
XENDIT_MODE=test
CREDIT_WALLET_MODE=demo
XENDIT_LIVE_APPROVED=false
XENDIT_SECRET_KEY=xnd_development_REPLACE_WITH_TEST_KEY
XENDIT_WEBHOOK_TOKEN=REPLACE_WITH_TEST_WEBHOOK_TOKEN
XENDIT_BUSINESS_ID=REPLACE_WITH_BUSINESS_ID
XENDIT_RETURN_ORIGIN=https://your-staging-domain.example

# SAMPLE FEES ONLY, in PHP strings. Replace using approved pricing.
XENDIT_BUNDLE_FEES='{"100":"5.00","500":"15.00","1000":"25.00","5000":"100.00","10000":"200.00","50000":"1000.00"}'

# SAMPLE LIMITS ONLY, in CENTAVOS. Confirm all values and permissions.
XENDIT_CHANNELS='[{"code":"GCASH","min":100,"max":10000000,"customerFeeAllowed":true},{"code":"QRPH","min":100,"max":5000000,"customerFeeAllowed":true}]'
```

Every fee must be an explicit PHP decimal **string** with at most two decimal places. `"0.00"` is valid only if you intentionally approve zero fees. Missing/invalid fees disable the affected bundle. `customerFeeAllowed` must explicitly be `true`; channels that prohibit customer fees must be excluded. Confirm surcharge legality and provider rules before setting it. The example does not assert GCash or QR Ph approval for your business.

Xendit charges the merchant, not the end customer directly. Our fixed, disclosed fee per bundle is included in the session amount and itemized as a fee. It is **not** recalculated when the customer selects a method on Xendit, and may differ from actual gateway costs. Include taxes and other agreed costs when deciding the fee; the business carries the difference. See [Xendit's fee guidance](https://help.xendit.co/hc/en-us/articles/33586413086233-Are-we-able-to-charge-the-xendit-fee-to-the-end-customer).

Restart the app after configuration changes. No secret or business ID is exposed by the public bundle API. A missing key/token, mismatched key mode/wallet mode, non-HTTPS return origin, disabled switch, or absent eligible channels disables checkout. Test payments cannot credit a `live` wallet, and live credentials cannot credit a `demo` wallet. The first purchase also binds the database to its wallet type in `settings.credit_wallet_mode`; subsequent creation and crediting reject a different type. Isolation requires separate databases and secrets: never repurpose a demo database by changing the wallet-mode variable or editing this binding. An audited balance migration must explicitly account for that binding and every existing purchase/receipt.

## 4. Verify sandbox behavior

Use Xendit's documented test/simulation flows, never real payment details. Confirm all six bundles and the amount/fee breakdown. Complete available channel simulations, retry a failed attempt within the same session, abandon a session, expire it, and test a delayed webhook. The hosted session lasts 30 minutes; the app uses provider state rather than its browser timer to decide whether money moved.

Expected behavior:

- Checkout creation is idempotent per player/request ID; browser retries preserve that ID until a response is received.
- A browser redirect, query parameter, session completion, failed attempt or card authorization never adds credits by itself.
- Callback tokens are compared securely; the server retrieves the authoritative session and payment, checking merchant, environment, country, currency, gross total, permitted channel and full automatic capture.
- Receipt, balance, notification and audit entry commit together, once. Fees do not buy additional credits. Successful collection credits the player even after sign-out/deactivation or browser closure, preserving the money owed to that account; inactive accounts still cannot create purchases.
- The status page is owner-only and polls without initiating another charge. Late successful captures can resolve an expired/canceled checkout after verification.
- A separate worker checks up to five unresolved purchases per pass, approximately every 15 seconds; each purchase is checked at most once a minute. API failure retries never recreate a session.
- Signed-in players see a compact payment card in the lower-right alert area across player pages. It restores pending purchases after reload, links to full purchase details, and updates through live events with a ten-second polling fallback. The close button dismisses the whole card for that player in the current tab, including navigation and reloads; a new purchase or a changed status appears again. Closing it does not stop payment. Completed, expired, canceled, and failed checkouts leave the card; purchases requiring review remain visible. Server confirmation continues even when the player closes the page.
- An awaiting payment can be stopped from its details page after an inline confirmation. The owner-only cancellation endpoint checks the merchant, environment, and session before asking Xendit to cancel an ACTIVE session, then verifies the result. Uncertain results remain visible with an error. Stopping invalidates the checkout link; it does not refund money or reverse an in-flight payment. A verified late capture still adds credits exactly once. Paid, expired, or already canceled checkouts return their current state on repeated requests. See [Xendit Cancel Session](https://docs.xendit.co/apidocs/cancel-session).

Automated checks (no real credentials needed):

```sh
npm run typecheck
npm run build
node --test tests/api/credit-purchases.test.ts tests/api/credit-cancellation.test.ts
node tests/e2e/credit-purchases.ts
```

Set `TEST_DATABASE_URL` to a disposable PostgreSQL server account with database-creation permission to run PostgreSQL scenarios. The automated payment provider is a loopback mock available only in a `NODE_ENV=test` process with development credentials. Never set `XENDIT_TEST_API_URL` in a deployment.

## 5. Operate, reconcile and launch

Players can open **Payment history** from Buy Credits, their profile, or purchase details. It includes their existing and ongoing credit purchases, with search by reference and filters for status, bundle, test/live mode, and an inclusive creation-date range in Asia/Manila. Applied filters and pagination are preserved in the URL. Lists show ten transactions per page and refresh through live events with a ten-second polling fallback.

The admin **Payments** screen provides the same filters across all players; its search also matches player names and emails. **View details** shows a read-only amount breakdown and payment timestamps. Super Admin has access automatically. Grant **View payment transactions** (`payments.view`) through Roles for other staff; existing and newly seeded roles do not receive it automatically. Payment visibility is independent of room assignments. No balance changes, refunds, or payment status changes can be made from history.

Use the existing admin audit trail and Xendit dashboard to reconcile purchase IDs, payment IDs, gross amounts and credits. The purchase ID is the Xendit session `reference_id`. The `credit_receipts` table is the immutable record of credit grants; `credit_purchases` contains progress and review reasons. Reconcile gross collected amounts, not the net settlement after provider fees.

Useful read-only SQL:

```sql
SELECT id, user_id, mode, status, session_id, total, credits, created, review_reason
FROM credit_purchases
WHERE status IN ('creating','confirming','review') ORDER BY created;

SELECT p.id, r.payment_id, r.amount, r.credits, r.created
FROM credit_purchases p JOIN credit_receipts r ON r.purchase_id=p.id
ORDER BY r.created DESC;
```

If a create request has an uncertain result, the app does not blindly create another session. A later session callback can recover it using its reference. After 30 minutes without an identifiable session, it is flagged `creation_unknown`; find that reference in Xendit and replay its session webhook. Financial mismatches, reused payment IDs or balance overflows require an operator's investigation and an audited remediation; do not fix them by repeatedly pressing **Give coins** or manually editing receipt rows. Keep a purchase reference when a player reports payment without credits. Unknown/unrelated provider notifications are acknowledged without adding credits.

Provider failures are logged with purchase references only. Monitor `Credit checkout needs attention`, `Credit reconciliation will retry`, `Credit reconciliation failed`, and audit entries requiring review. Configure your deployment's log alerts and review unresolved payments against the dashboard daily. Configure support contact/refund procedures before live launch. Automated reversal/refund/chargeback debits are not implemented; handle them through the approved operational process without silently removing spent coins.

Before live launch: complete section 1, verify every channel and fee, finish operational controls, back up the production database and confirm demo balances are excluded. Deploy with `NODE_ENV=production`, PostgreSQL and existing production authentication/email requirements. Use live keys, a separate live webhook token, `XENDIT_MODE=live`, `CREDIT_WALLET_MODE=live` and `XENDIT_LIVE_APPROVED=true`. Register the production HTTPS webhook and return origin. Enable `XENDIT_PURCHASES_ENABLED=true` only after an authorized launch review, and conduct an authorized small live payment before opening availability broadly.

To stop **new** purchases, set `XENDIT_PURCHASES_ENABLED=false` and restart. Keep credentials, webhook routing and reconciliation running so already-collected payments can finish crediting. Do not change wallet modes or remove secrets to pause sales. Database upgrades are additive on SQLite and PostgreSQL; back up before upgrading, and use the documented importer for a deliberate SQLite-to-PostgreSQL cutover. Purchase snapshots, receipts and exact financial totals are included in that import.
