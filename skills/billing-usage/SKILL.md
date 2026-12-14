---
name: billing-usage
description: >-
  A clear picture of what rFabric costs, why, where it is heading, and the controls to keep it in bounds. Use when asked about the bill, spend or usage by workspace, project, fleet or robot, what compute, GPUs or storage cost, a forecast, quota or "quota exceeded", a budget or "budget exceeded", credits, an invoice, a failed payment, a dispute, what a job will cost, exporting usage records, or changing or cancelling the plan. Not for billing your own end customers for robot work: that is `robot-services-billing`.
---

# Billing and usage

The user ends up knowing what they spend and on what, what the period will cost, how close they are to their limits, and with a budget, a plan change or a paid invoice in place when they decide so. Entities:

- **BillingAccount** (`ba_...`): who pays; owns one or more Organizations, their Subscription, Invoices and Credits, all in its one `currency`.
- **Subscription** (`sub_...`): joins the billing account to a **Plan** version (`pln_...`), which prices usage and sets limits.
- **UsageEvent** (`ue_...`): one metered fact (a quantity of one billable metric, in one Workspace).
- **Invoice** (`inv_...`) with **InvoiceLineItem**s (`ili_...`): the charges of one closed period, one line per plan component for the whole billing account.
- **Credit** (`crd_...`): prepaid, promotional or refund balance that finalized invoices consume.
- **BillingBudget** (`bbgt_...`): a spend limit per period that notifies, or stops new compute.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

Each row is one job. Step 1 always; then the jobs the request names.

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Find the account and its state | agent | `introspect.whoami`, `billing-accounts.list`, `billing.overview-by-organization` | none |
| 2 | Explain where spend goes | agent | `billing.metric-usage-by-organization`, `billing.cost-query`, `billing.showback`, `billing.robot-economics`, `usage-events.list` | none |
| 3 | Read compute and storage usage | agent | `workspaces.compute-quota-usage`, `storage-usage.summary`, `billing.metric-usage-by-organization` | none |
| 4 | Say where the period is heading | agent | `billing.invoice-preview-by-organization`, `billing.forecast-by-organization` | none |
| 5 | Check limits and budgets | agent, user decides | `billing.quota-state-by-organization`, `billing-entitlement-overrides.list`, `billing-budgets.list`, `billing-budgets.create`, `billing-budgets.update` | budgets are checked every hour |
| 6 | Price a job before it runs | agent | `billing.cost-preview` | none |
| 7 | Explain an invoice, credits, dispute a charge | agent, user decides | `invoices.list`, `invoice-line-items.list`, `billing.invoice-line-items-explanation`, `billing.credits-balance-by-organization`, `billing.disputes`, `billing-disputes.list` | rFabric reviews a dispute |
| 8 | Pay a failed invoice | user in the app, then agent | `billing-payment-methods.list`, `billing.invoices-collect` | the user enters a card |
| 9 | Export usage records | agent | `billing.usage-exports`, `billing-usage-export-schedules.create` | none |
| 10 | Change plan or billing details | agent, user decides | `plans.list`, `billing.subscriptions-change-plan-preview`, `billing.subscriptions-change-plan`, `billing.subscriptions-cancel`, `billing-accounts.update` | none |

## Before you start

- **Permissions** (`introspect.whoami` shows what the user holds):

| To | The user needs | Built-in roles |
| --- | --- | --- |
| See usage of a Workspace, quota state, the overview without money | `billing:readUsage` | owner, admin, member |
| See amounts: the overview's amounts, previews, forecast, metric pricing, showback, quota lifts; dispute a charge, pay an invoice, change or cancel the plan, edit billing details | `billing:administer` | owner, admin |
| Create and change budgets | `billing:manageBudgets` | owner, admin |
| Export usage records, once or on a schedule | `billing:manageExports` | owner, admin |
| Read a Workspace's compute quota | `compute:read` | owner, admin, operator, member, auditor |

  Without `billing:administer`, the overview returns `soFarCents`, `forecastCents`, `creditSummary` and `paymentStatus` null, every `amountCents` null and `invoices` empty. Say that the user cannot see financial data; do not report "no invoices" or "nothing spent".
- **Needs**: an Organization (`workspace-setup`). Every billing call reads or changes the user's own Organization only; another Organization's ids answer 403, and a member reaches only the Workspaces granted to them. Prices, previews and forecasts need a current Subscription; usage is recorded without one. Quota lifts and credits are granted by rFabric only.
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| The question, and the period it is about | every figure is for a period | default: the Subscription's current period (`currentPeriodStart` to `currentPeriodEnd`); without one, the current calendar month in UTC; say which period you used |
| The slice: Workspace, project, fleet, robot or metric | decides `sliceBy` | default `metric` for "what", `workspace` for "who" |
| For a plan change: the target plan | the change is theirs to choose | `plans.list` (step 10) |

## Reading the numbers

- Money is a string of cents in a field ending in `Cents`, in the response's `currency` (the billing account's). Every billing currency has two decimal places, so `"308880"` with `USD` is 3,088.80 USD and with `EUR` 3,088.80 EUR. Never add amounts in different currencies.
- Quantities are decimal strings in the metric's unit. Never add quantities of different metrics: only costs add up.
- Compute is billed through `compute.cost`: its quantity is the cost of the work run on rFabric's own capacity (managed pools), in USD (each attempt: its machine's hourly price x wall time x the share of the machine the task reserved), and the plan prices each USD of it; the price per USD is the markup (120 cents per USD, cost plus 20%, on rFabric's Team and Enterprise plans). Work on the user's own connected or self-hosted machines adds nothing to it. `compute.gpu_seconds` and `compute.cpu_seconds` measure the time on every machine, for quotas and usage views; a plan does not have to price them.
- Included units, tiers and packages apply once to the whole billing account, not per Workspace: a Workspace's share of a line is its `quantity` in `workspaceUsage`, never a price of its own.
- A period is `periodStart` (inclusive) to `periodEnd` (exclusive), ISO 8601 in UTC.
- Give every figure with its period and one of these labels, in the same line:

| Figure from | Label | Period to name |
| --- | --- | --- |
| `billing.overview-by-organization` `soFarCents`, `billing.invoice-preview-by-organization`, `billing.metric-usage-by-organization` | estimate, non-binding: the running period so far, before credits and tax | the Subscription's period start to now |
| `billing.cost-query`, `billing.showback`, `billing.robot-economics` | estimate: usage priced at the plan's rates | the `periodStart` and `periodEnd` you sent |
| `billing.forecast-by-organization`, overview `forecastCents`, preview `projectedEndOfPeriodTotalCents` | projection | the whole period |
| `billing.cost-preview` | estimate | the current period |
| A `draft` Invoice | not yet billed: a closed period rFabric has not finalized | the Invoice's period |
| An Invoice that is `finalized`, `paid` or `overdue`, and its line items | invoiced | the Invoice's period |
| `billing.usage-aggregation`, quota state, compute quota | measured quantity, no money | the period sent; quota: until `resetAt`; compute: the month to date |

- Payment data stays out of the conversation: never ask for or accept a card number or bank details. A card is entered only in the rFabric app (step 8).

## Decisions

When a limit is reached (step 5):

| Option | Choose when | Consequence |
| --- | --- | --- |
| Wait for the reset | the work can wait until `resetAt` | no cost; work on that metric stays refused until then |
| Change the plan | the higher level is the new normal | changes the bill from `effectiveAt`; flat fees prorated by days (step 10) |
| Ask rFabric for a quota lift | a temporary peak | rFabric decides and grants it; once granted it shows as `lifted` true until its `expiresAt` |

What a budget does at its limit (step 5):

| Option | Choose when | Consequence |
| --- | --- | --- |
| `breachAction` `notify` (recommended first) | the user wants to watch spend, not stop work | each threshold with `notify` true sends the Organization's owners and admins (those who reach the budget's Workspace) a notification in the app and an email, once per threshold per period; nothing is refused |
| `breachAction` `enforce` | spend must not pass the amount | from the hourly check that finds 100% reached, new compute in the budget's Workspace (every Workspace of the Organization when it names none) is refused until the next period or a higher amount; running work goes on |

When cancelling the Subscription (step 10):

| Option | Choose when | Consequence |
| --- | --- | --- |
| At the end of the period (recommended) | the user leaves or pauses | paid features stay until `currentPeriodEnd`; then the free plan in the account's currency and its limits apply, or, with no such free plan, the Subscription ends |
| Immediately | the user insists | the same, now: the free plan applies at once (work above its limits is refused), or the Subscription ends at once |

## Steps

### 1. Find the account and its state

1. `introspect.whoami` for the Organization (`org`); `billing-accounts.list` for its billing account: `name`, `email`, `currency`, `taxId`, `billingAddress`, `paymentTerms` (`card` or `net_terms`), `dunningState`.
2. `billing.overview-by-organization` (`pathParameters` `organizationId`): `plan` (version, `billingPeriod`), `subscription`, `soFarCents` and `forecastCents`, one `usage` line per plan component (`name`, `billableMetricCode`, `unit`, `quantity`, `price` with `includedUnits`, `amountCents`, `workspaceUsage`), `unpricedMetrics` (usage the plan records but does not bill), `creditSummary`, the latest 12 `invoices`, `paymentStatus`, `workspaceCount`.

Tell the user in three lines: plan and Subscription `status`, the amount so far against the forecast, and payment state. For each usage line say the `quantity` against `includedUnits`. A plan may price one metric in several components, each with a `usageFilter`: it prices only the usage events whose `properties` hold every key with exactly that value (for example `{"gpuClass": "h100"}`); null prices every event of the metric. Each such component is its own usage line; `plan-components.get` (`pathParameters` `id`, the line's `planComponentId`) shows its `usageFilter`. Name the filter with the line, so "Compute (h100)" is not read as all compute.

| Field | Value | Say |
| --- | --- | --- |
| `plan`, `subscription` | null | no current Subscription (also after one ended): usage is recorded, costs read as 0, previews and forecasts are unavailable |
| Subscription `status` | `trialing` | on trial until `trialEnd`; then the free plan in the account's currency applies, or, with none, the Subscription ends |
| | `active` | running; `cancelledAt` set means a cancellation is pending: at `currentPeriodEnd` the Subscription moves to the free plan in the account's currency (`cancelledAt` clears), or, with none, ends (`status` `cancelled`, `cancelledAt` the end) |
| | `past_due` | a payment failed; step 8 |
| `paymentStatus` | `current`, `paid`, `carried` | nothing owed now (`carried`: collected with the next invoice, step 7) |

Several Organizations on one billing account: `governance.billing-accounts-enterprise` (`pathParameters` `billingAccountId`) lists them with aggregate counts.

### 2. Explain where spend goes

| Question | Operation | Notes |
| --- | --- | --- |
| What does one metric cost me (compute, storage) | `billing.metric-usage-by-organization` (`billableMetricCode`) | this period: `quantity`, `price`, `pricing` (`billableQuantity` after included units, `appliedTiers`, `amountCents`), `workspaces`, and `byTaskType` (`taskType`, `quantity`, `operationCount`): which kind of work used it |
| What do we spend on | `billing.cost-query` with `sliceBy` `metric` | one slice per billable metric: `quantity`, `costCents`, `eventCount` |
| Which Workspace, project, fleet or robot spends it | `billing.cost-query` with `sliceBy` `workspace`, `project`, `fleet`, `robot` | usage that names none goes under `unattributed`: report it, it is often the largest surprise |
| Internal chargeback per Workspace | `billing.showback` | one row per Workspace and `totalCostCents`; ignore a row's `quantity`, it mixes units |
| Cost per robot of one fleet | `billing.robot-economics` (`fleetId`) | one slice per robot |
| Which jobs caused it | `usage-events.list` with `workspaceId`, `billableMetricCode` | each event's `properties` name the source: `operationId`, `taskType`, `computeTaskId`; compute events also `computePoolId`, `placement`, `spot`, `gpuClass` and `instanceType` (the instance type it ran on) |

- `pricing` is null when the plan does not price the metric, or without `billing:administer`. `planComponentId`, `price` and `pricing` are all null, with a `quantity`, when several components of the plan price the metric (each its own `usageFilter`): the quantities are the metric's whole usage. Take each component's amount from its usage line in the overview (step 1).
- With `workspaceId`, `billing.cost-query` needs only `readUsage` in that Workspace (one the user is granted; a Workspace of another Organization answers 403, one not in the Organization 404); without it, `administer`. Without a current Subscription its `currency` is null and every amount 0.
- A slice carries up to 100 `drilldownEventIds`. Open a few with `usage-events.get` to name the jobs behind a cost: "62% of compute cost came from 3 training runs on H100" is the answer the user wants, not a table of ids.
- Compare with the previous period (same call, earlier `periodStart` and `periodEnd`) whenever the question is "why is it higher".

### 3. Read compute and storage usage

**Compute**: `workspaces.compute-quota-usage` (`pathParameters` `id`, the Workspace) returns the month to date: `gpuSeconds`, `cpuSeconds`, against `gpuHoursPerMonth`, `cpuHoursPerMonth`. Divide seconds by 3600 before comparing. `hardStop` true: once the month's usage plus the estimate of new work passes the quota, new compute work is refused (`422` `quota_exceeded`); false: it is admitted with a warning. The quota is a Workspace setting; `compute-setup` covers changing it. What compute costs: `billing.metric-usage-by-organization` with `compute.cost` (Reading the numbers); `byTaskType` says which kind of work spent it, and `usage-events.list` with `compute.cost` the GPU class and machine of each attempt.

**Storage**: `storage-usage.summary` (`workspaceId`): `totalBytes` split into `rawBytes` and `derivedBytes`, `connectedBytes` (data that stays in the user's own connected storage), the `topDatasets` and a `trend`. `storage-usage-snapshots.list` (`workspaceId`) adds the daily history: `snapshotAt` and `tierBreakdown` per storage tier. What storage costs: `billing.metric-usage-by-organization` with `storage.gb_month.standard` (and the other `storage.gb_month` tiers): the period's average GB-month per Workspace in `workspaces`, priced in `pricing`.

Report sizes in GB or TB, the three largest Datasets by name, and the trend in one sentence. To shrink storage, point to `data-governance` (retention).

### 4. Say where the period is heading

| Question | Operation | Notes |
| --- | --- | --- |
| What is the bill so far | `billing.invoice-preview-by-organization` | `label` `non_binding_preview`: `soFarCents` (before credits and tax), `projectedEndOfPeriodTotalCents`, `lineItems` |
| What will the period cost | `billing.forecast-by-organization` | `currentTotalCents`, `projectedTotalCents`; `method` `linear_run_rate` over `confidenceBasisDays` days |
| Is spend unusual | `billing.cost-query` for this period and for the previous one | compare `costCents` slice by slice |

- The forecast runs the period's sum and count metrics at their rate so far to the period's end; flat fees and gauge metrics count as they are. With few `confidenceBasisDays`, or work that comes in bursts, say that it is rough.
- For a rise, slice both periods by `workspace` and by `metric` (step 2) and name what grew. With no usage in the previous period there is nothing to compare with: say so instead of "normal".

### 5. Check limits and budgets

`billing.quota-state-by-organization` returns one entry per limited metric: `metricCode`, `limit`, `consumed`, `remaining`, `resetAt`, `enforcementMode`, `lifted`.

| `enforcementMode` | At the limit |
| --- | --- |
| `hard` | further usage of the metric is refused: `429` `quota_exceeded`, whose `details` carry `limit`, `consumed`, `resetAt` |
| `soft`, `warn` | not refused; usage goes on being metered and priced by the plan |
| `none` | tracked only |

- Report every entry at or above 90% of its limit (where rFabric itself starts to warn), and when it resets.
- `degraded` true: billing data could not be loaded fully; the figures may be stale. Say so and read again later.
- No entries: no current Subscription, or the plan limits nothing.
- `compute.gpu_seconds` with `limit` `"0"` and `enforcementMode` `hard` (the Free plan): the plan includes no GPU compute on rFabric's capacity. Launching work that needs a GPU on a rFabric-managed pool is refused with `429` `quota_exceeded`; CPU work, and GPU work on the user's own connected or self-hosted pools (`compute-setup`), still run. A plan with GPU compute is the way out (step 10).
- A lift rFabric granted: `billing-entitlement-overrides.list` shows it (`beo_...`, `liftedLimit`, `expiresAt`, `status` `active`). It ends by itself at `expiresAt`.

The Workspace compute quota of step 3 is a separate limit with its own setting (`compute-setup`). A refusal names which one: `429` from this step's quota, `422` from the compute quota.

**Budgets**: `billing-budgets.list` (`organizationId`) shows the Organization's budgets, each with `spentCents`, the rated spend it counts in the period so far (a UTC month, or the calendar year for `annual`). Create one with `billing-budgets.create`: `organizationId`, `name`, `amountCents`, `currency` (the billing account's), `period` (`monthly` or `annual`), optional `workspaceId`, optional `scope` (`projectId` or `fleetId` of the same Organization: only that spend counts), `thresholds` (each a `percent` of the amount and `notify`) and `breachAction` (Decisions). Before the call say the limit, what spend counts, who is notified and what happens at 100%. Budgets are checked every hour; an `enforce` budget is also checked at 100% whatever its `thresholds` list (that stop notifies only when a 100% threshold has `notify` true).

- Raising `amountCents` (or changing `thresholds` or `breachAction`) with `billing-budgets.update` takes effect at once in the current period: a stop the new amount no longer reaches is lifted.
- `status` `paused` stops a budget without deleting it.

### 6. Price a job before it runs

`billing.cost-preview` with `organizationId`, `metricCode` and `projectedQuantityDelta` (the extra units, as a string) returns `projectedMonthlyDeltaCents` in `currency` and the `pricingModel`: how much this period's amount grows, through the account's included units, tiers and packages. It is a POST that changes nothing; the host may still ask the user to approve it.

- Take `metricCode` from the quota state or a `usage` line, and its unit from `billing.metric-usage-by-organization`. Compute on rFabric's capacity is billed as `compute.cost` in USD: send the launching skill's cost estimate as the delta, for example a training preview's `estimateCostUsd` of 12.5 as `"12.5"`, or an estimate in micro-USD (`costMicros`) divided by 1,000,000. GPU or CPU seconds tell what counts against a quota, not what is billed. Work on the user's own connected or self-hosted pools adds no `compute.cost`: rFabric bills none of it.
- `unavailable` true with a zero amount: no component prices every event of the metric. Report "no price", not "free", unless the plan prices it only through components with a `usageFilter` (step 1): then price it by hand with the `price` of the usage line whose filter matches the work (its GPU class, for example) and say so.
- Add the remaining quota (step 5), the budgets (step 5) and the compute quota (step 3): a job the user can afford may still be refused by a limit.
- The launching skill (`training-run`, `simulation-suite`, `enrichment`, `evaluation-job`) gives the job's own estimate; use this step to turn units into money.

### 7. Explain an invoice, credits, dispute a charge

1. `invoices.list` with `billingAccountId` (always pass it) and optionally `status`. rFabric closes each Subscription period into one Invoice, a `draft`, then finalizes it (`finalized`, numbered `INV-<year>-<nnnn>`) and issues it through Stripe, rFabric's payment provider: `pdfUrl` is the invoice PDF Stripe hosts, `taxCents` the tax Stripe computed. A `draft` that already has its `invoiceNumber` is being finalized: the first attempt reserved that number and its credit, and its amounts no longer change. It becomes `paid`, or `overdue` when payment fails past its date, and can end `void` or `refunded`. `subtotalCents` minus `creditAppliedCents` plus `taxCents` is `totalCents`. `paymentStatus`, `paymentFailureReason`, `chargeAttemptCount`, `nextChargeAttemptAt` and `dueDate` tell where payment stands. `paymentStatus` `carried`: the amount is below the payment provider's minimum charge, so it is collected with a later invoice of the account, named in `collectingInvoiceId` once that invoice's finalize starts (it can be a `draft` whose finalize is retried; null while the amount waits, and again if that invoice is voided; kept once paid or refunded); it becomes `paid` when that invoice is paid, and `refunded` if that invoice is refunded in full. There is nothing to pay on it now.
   `taxDescription` names the tax treatment, for example `Standard rate`, `Reverse charge`, `Customer exempt`, `Not registered to collect tax` or `No tax`; `No tax: <why>` means tax could not be computed, for example because the billing address gives no tax location. Tax follows the billing account's `billingAddress` and an EU or UK VAT number in `taxId` (step 10).
2. `invoice-line-items.list` with `invoiceId`: one line per plan component for the whole account: `description`, `quantity`, `unitAmountCents`, `totalCents`, and `workspaceUsage` (each Workspace's `quantity`); `isPassthrough` true marks a provider cost passed on, with `providerCostCents` and `markupPercent`; `isProration` true a flat fee prorated by days.
3. For "why this amount": `billing.invoice-line-items-explanation` (`pathParameters` `id`, the line item) returns `billableMetricCode`, `unit`, `workspaceUsage`, `price` (with `includedUnits` and tiers), `pricing` (`billableQuantity`, `appliedTiers`, `exactAmountCents` before the one rounding, `minimumApplied`), `proration`, `passthrough`, `committedUse`, and the `usageEventIds` and `storageUsageSnapshotIds` behind it. Walk the user through it: quantity per Workspace, what the plan includes, the rate or tiers, the result. Open a few usage events to name the work.
4. Corrections recorded against an Invoice after it was finalized: `invoices.list-corrections`.

**Credits**: `billing.credits-balance-by-organization` returns `totalRemainingCents`, each credit (`type` `prepaid`, `promotional` or `refund`, `remainingAmountCents`, `expiresAt`), the `upcomingExpirations` (within 30 days) and the `consumptionHistory` per Invoice. `credits.list` with `billingAccountId` adds `originalAmountCents` and `reason`. Credits apply themselves when an Invoice is finalized, the soonest to expire first; they are taken at the first finalize attempt, so a `draft` with an `invoiceNumber` has already lowered `remainingAmountCents` while `consumptionHistory` lists it only once it is finalized. Warn about credits that expire before the period ends.

**Dispute**: when the user says a charge is wrong, first show the explanation of point 3. If they still dispute it, `billing.disputes` with `invoiceLineItemId` and `reason` (their words, with the usage events in question). The Invoice must be `finalized`, `paid` or `overdue`; one open dispute per line.

- It opens with status `open`. rFabric reviews it and either grants a `refund` credit (`resolved_credit`) or upholds the charge (`resolved_upheld`), with its note in `resolution`.
- Tell the user: the outcome arrives as a credit on the billing account; the disputed Invoice itself is not changed and is not held.
- Keep the dispute id (`bdsp_...`). Follow it with `billing-disputes.list` (`invoiceId`, `status`).

### 8. Pay a failed invoice

A card-paid account (`paymentTerms` `card`) is charged when an Invoice is finalized. When the charge fails, the Invoice shows `paymentStatus` `failed` and `paymentFailureReason` (the card issuer's reason, such as "Your card was declined."), and the account may go `past_due`. `nextChargeAttemptAt` set: the payment provider tries the card again at that time; null: no further attempt is scheduled, and the Invoice is paid with a new or the same card (below). A `net_terms` account pays by bank transfer outside rFabric; rFabric records it.

`billing-payment-methods.list` (`billingAccountId`) shows the default card: `brand`, `lastFour`, `expiryMonth`, `expiryYear`, `status`. A new card is entered only in the app:

```text
Your turn - rFabric app, about 2 minutes (an owner or admin of the organization)
Why: the card goes straight into Stripe's secure card field (rFabric's payment provider); it never passes through rFabric or this conversation.

1. Open Billing in the organization menu, tab Your plan.
2. Under Payment and details, choose Change next to Payment method (Add card when there is none).
3. Enter the card in the Card field and choose Save card. To pay the failed invoice at once, tick "Pay <invoice> ... with this card now".

Bring back: nothing, just tell me when the card is saved.
Then I: check the card and the invoice's payment status.
```

Verify with `billing-payment-methods.list` (the new card `isDefault` true) and `invoices.list`. To charge an unpaid card-paid Invoice now with the default card: `billing.invoices-collect` (`pathParameters` `id`). Before the call say: "This charges <totalCents> to the card ending <lastFour>." The response holds the outcome (`paymentStatus`, `paymentFailureReason`, `chargeAttemptCount`).

### 9. Export usage records

To the user's own storage: a writable storage connection (`storage-connection`) of the Organization or the Workspace. `recordType` is `usage_event`, `daily_rollup` (per UTC day, Workspace and metric), `storage_snapshot` or `invoice_line_item`; `format` `csv` or `jsonl`.

- Once: `billing.usage-exports` with `organizationId`, optional `workspaceId`, `recordType`, `format`, `periodStart`, `periodEnd`, `storageConnectionId`, `destinationPath`. It runs at once and returns the job: `status` `completed`, `rowCount` and `objectKey`, `<destinationPath>/<recordType>_<periodStart>_<periodEnd>.<format>` with UTC dates. The same object again returns the completed job instead of writing twice. A `workspaceId` the user cannot reach answers 403, one not of the Organization 404.
- On a schedule: `billing-usage-export-schedules.create` with the same fields (no period), `name` and `cadence`: `daily` exports the previous UTC day, `weekly` the last Monday-to-Monday week, `monthly` the previous calendar month, each once, at 06:00 UTC.

Tell the user the object key and row count. Without a storage connection, page `usage-events.list` (it has no period filter: keep the rows whose `timestamp` is in the period) and write the file in the working directory.

### 10. Change plan or billing details

**Plan change**: `plans.list` with `status` `active` and `currency` (the billing account's) lists the plans the account can move to: `code`, `name`, `version`, `billingPeriod`, `entitlements`. Preview first with `billing.subscriptions-change-plan-preview` (`pathParameters` `id`, the `sub_...` from step 1; body `planId`, optional `effectiveAt`, now when omitted): `segments` (each plan version's `days` and prorated `flatFeeCents`) and `chargedAtChangeCents`. Nothing is charged at the change; the split period shows on that period's invoice, each part's usage rated at its plan's prices. Show the preview, then `billing.subscriptions-change-plan` with the same body. It changes the bill: this is the user's decision, never a default. Verify with `billing.overview-by-organization`: `plan` is the target; then read the quota state again, since limits change with the plan.

- A plan change keeps the Subscription's `status`. On a `trialing` Subscription the trial still ends at `trialEnd` on the free plan in the account's currency, or the Subscription ends: say so before the change.

**Cancel**: when `subscription.cancelledAt` is already set, a cancellation is pending: say when it takes effect and do not cancel again (only `immediate` true may still bring it forward). Otherwise first `plans.list` with `code` `free`, `status` `active` and `currency` (the billing account's) tells which outcome applies: with that free plan the Subscription moves to it; without one it ends (`status` `cancelled`, `cancelledAt` the end) and the Organization has no Subscription afterwards. An ending Subscription gets its final `draft` Invoices: one for each ended period not yet closed, and one for the period it ends in, rated up to `cancelledAt` (flat fees prorated by days, `isProration` true; usage counted up to the end; the draft's `periodEnd` is `cancelledAt`). Then `billing.subscriptions-cancel` with body `{"immediate": false}` (see Decisions). Before the call say: "Paid features end at <`currentPeriodEnd`> (or now, with `immediate`). Then <the free plan and its limits apply, and usage above a `hard` limit is refused | the Subscription ends, and a final invoice covers the period up to the end>." Verify in `billing.overview-by-organization`: `subscription.cancelledAt` is set (pending); after `currentPeriodEnd` the `plan` is the free plan and `cancelledAt` is null again, or `plan` and `subscription` are null (ended) and `invoices.list` shows the final `draft`.

**Billing details**: `billing-accounts.update` with `name`, `email`, `taxId` or `billingAddress` (`line1`, `line2`, `city`, `state`, `postalCode`, `country`). Read them back to the user after the change; they appear on the next Invoice, and its tax is computed from the address and from `taxId` when it is an EU or UK VAT number (another kind of tax id is kept on the account but does not change the tax). The `currency` cannot change while the account has a Subscription that is not cancelled.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `403` `FORBIDDEN` naming `billing:administer` | the read or change needs `billing:administer` | name the permission; with `billing:readUsage` only, answer per Workspace with `billing.cost-query` and `workspaceId` |
| `404` `NOT_FOUND` "Subscription not found" on preview, forecast or cost preview | no current Subscription | report usage quantities (step 2) without prices; a plan starts with rFabric |
| `403` on quota lifts, credits, finalizing, voiding or marking an Invoice paid, adjustments, resolving a dispute | rFabric runs these | tell the user what to ask rFabric for and where the result shows (a lift in quota state, a credit, an Invoice status) |
| `429` `quota_exceeded` | a `hard` plan limit is reached; with `metricCode` `compute.gpu_seconds` and `limit` `"0"` on launching GPU work, the plan includes no GPU compute on rFabric's capacity (the Free plan) and nothing was started | step 5 and the Decisions table; for GPU work, change the plan (step 10) or run it on the user's own pool (`compute-setup`) |
| `422` `quota_exceeded` when launching compute work | the Workspace compute quota with `hardStop` | step 3; raising it is a setting (`compute-setup`) |
| `budget_exceeded` (422) with `billingBudgetId` in `details` | an `enforce` budget reached its amount for the period; new compute is stopped | show the budget's `spentCents` against `amountCents`; on the user's decision raise the amount (step 5), or wait for `periodEnd` in `details` |
| `422` `VALIDATION_ERROR`, `reason` `invoice_not_finalized` in `details`, on a dispute | the Invoice is a `draft` | wait until rFabric finalizes it |
| `409` `CONFLICT`, `reason` `dispute_already_open` | the line already has an open dispute | follow that one with `billing-disputes.list` |
| `409` `CONFLICT`, `reason` `invoice_not_collectable` | the Invoice is paid, being charged, void, a draft, `carried`, or paid by bank transfer | read it again; for `net_terms` the user pays by transfer; a `carried` amount is collected with the next invoice |
| `409` `CONFLICT`, `reason` `plan_currency_mismatch` | the plan is priced in another currency than the billing account | pick a plan from `plans.list` with the account's `currency` |
| `409` `CONFLICT`, `reason` `billing_account_has_subscriptions` | the currency cannot change while a Subscription is not cancelled | keep the currency, or ask rFabric |
| `422` `VALIDATION_ERROR`, `reason` `budget_scope_out_of_organization` | the budget's Workspace, project or fleet is not the Organization's | pick one of the Organization's |
| `422` `VALIDATION_ERROR` naming `currency` on a billing account change | not a billing currency: AUD, BRL, CAD, CHF, CZK, DKK, EUR, GBP, HKD, INR, MXN, NOK, NZD, PLN, SEK, SGD, USD or ZAR | pick one of those |
| `409` `CONFLICT`, `reason` `subscription_cancellation_pending`, `cancelledAt` in `details` | a cancellation at the period end was already asked for then; nothing changed | tell the user when it takes effect; to end now, cancel with `immediate` true |
| `409` `CONFLICT`, `reason` `subscription_cancelled`, `cancelledAt` in `details` | the Subscription already ended at that time; nothing changed | nothing to cancel; a new plan starts with rFabric |
| `422` "Target plan must be active or grandfathered", or `reason` `plan_version_not_movable` on the preview | wrong or retired `planId` | list plans again (step 10) |
| `409` `CONFLICT`, `reason` `quantity_delta_negative` on cost preview | `projectedQuantityDelta` is below 0 | send the extra units as a positive number |
| `data_storage_connection_not_writable` (422) on an export | the connection is not verified for writing, or the provider refused the write (the message says which) | `storage-connection`: fix it, then export again; the same object retries |
| Subscription `past_due`, account `dunningState` `past_due` | a payment is overdue; `dunningGraceDeadline` is when the grace period ends | step 8 |
| The app's Change payment method says "Card payments are not available yet" | this deployment has no payment provider for cards | the user arranges payment with rFabric |
| Asked to "apply credits" | credits apply by themselves when an Invoice is finalized | explain it and show the balance; there is nothing to call |

## Done when

- [ ] Every figure names its period, its scope, its currency and whether it is an estimate or an invoiced amount.
- [ ] A "why" question is answered with the slices and the jobs behind them, not only totals.
- [ ] A plan change shows in `billing.overview-by-organization`; a budget in `billing-budgets.list`; a payment as `paymentStatus` `paid` in `invoices.list`.
- [ ] Before each change to the plan, a budget or a payment the user saw what it changes on the bill and decided.
- [ ] No payment data was asked for or shown.

## Next

- `compute-setup`: compute quotas and the capacity that drives compute cost.
- `data-governance`: retention, to bring storage cost down.
- `storage-connection`: a writable destination for exports.
- `workspace-status`: what is running now and consuming.
- `audit-review`: who changed a plan, a budget or a card.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Overview, one metric | `rfabric billing overview-by-organization`, `rfabric billing metric-usage-by-organization --billable-metric-code compute.cost` |
| Billing account, plans | `rfabric billing-account ls`, `rfabric plan ls --currency <currency>` |
| Invoices and line items | `rfabric invoice ls`, `rfabric invoice-line-item ls`, `rfabric billing invoice-line-items-explanation <line-item-id>` |
| Credits, disputes | `rfabric credit ls`, `rfabric billing disputes --invoice-line-item <line-item-id> --reason "<reason>"`, `rfabric billing-dispute ls` |
| Pay now | `rfabric billing invoices-collect <invoice-id>` |
| Budgets | `rfabric billing-budget ls` |
| Plan change | `rfabric billing subscriptions-change-plan-preview <subscription-id> --plan <plan-id>`, `rfabric billing subscriptions-change-plan <subscription-id> --plan <plan-id>` |
| Usage events | `rfabric usage-event ls` |
