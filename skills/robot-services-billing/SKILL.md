---
name: robot-services-billing
description: >-
  Your end customers billed for the work your robots deliver: contracts with your rates, work matched to them, monthly statements checked against mission evidence, finalized, emailed as PDF on your letterhead and handed to your finance system. Use when asked to bill a customer for robot work, set up or change a contract, its rates or letterhead, map a site or robot to a contract, find unbilled work, fix a held statement or reconciliation flag, finalize, resend or export a statement. Not for what rFabric charges you: that is `billing-usage`.
---

# Bill your end customers for robot work

The user ends up with each end customer's work rated on their contract, every statement checked against what the robots did, finalized, delivered to the customer's contacts and in their finance system. Entities, all in one Workspace:

- **EndCustomer** (`ecu_...`): the user's customer, with `contacts` (each `email`, `name`, `receivesStatements`).
- **Contract** (`ctrs_...`): binds an end customer to rates in one `currency` and `billingPeriod` (calendar month or year), with a `locale` (a BCP 47 tag such as `en-GB`) for amounts and dates on its statements. Its prices live in **ContractVersion**s (`ctrv_...`), each in force from `effectiveFrom`: rating rules per service metric, a minimum, SLA terms, recurring fees.
- **Letterhead** (`lthd_...`): the user's business details printed on statements (`name`, `businessName`, `businessAddress`, `taxId`, `paymentInstructions`, an optional PNG or JPEG `logo`); one Organization has several, and each contract picks one in `letterheadId`.
- **ContractMapping** (`ctrm_...`): which fleet, site or robot works for a contract, from `effectiveFrom`.
- **ServiceMetric** (`sm_...`): a unit of billable robot work (`code`, `unit`); **WorkEvent** (`wke_...`): one recorded quantity of it, matched to the contract mapped when it occurred, or kept `unbilled`.
- **Statement** (`sttm_...`): one contract's rated period with its lines (`stln_...`), `draft` -> `under_review` -> `finalized`, or `held` while a reconciliation flag is open.
- **ReconciliationRule** (`rclr_...`) and **ReconciliationFlag** (`rclf_...`): billed work compared with evidence from missions or intervention sessions; a **DerivationRule** (`drul_...`) says how that evidence becomes work.
- **StatementDelivery** (`stdl_...`): one email of a finalized statement to one contact.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

Step 1 always; then the jobs the request names. rFabric drafts statements by itself every day at 00:05 UTC for each ended period of an `active` contract, and reconciles the open periods every day at 03:00 UTC.

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Read the state | agent | `robot-services-billing.overview`, `statements.list`, `reconciliation-flags.list` | none |
| 2 | Set up an end customer and contract | agent, user gives the terms | `service-metrics.list`, `service-metrics.create`, `end-customers.create`, `letterheads.list`, `letterheads.logo-uploads`, `letterheads.create`, `contracts.create`, `robot-services-billing.create-contracts-versions`, `robot-services-billing.contract-mappings-preview`, `contract-mappings.create`, `robot-services-billing.contracts-transition` | none |
| 3 | Record work, map unbilled work | robots and site systems; agent | `work-events.batch`, `work-events.list`, `robot-services-billing.unbilled-work` | none |
| 4 | Check work against evidence | agent | `derivation-rules.create`, `robot-services-billing.derivation-rules-dry-run`, `reconciliation-rules.create`, `reconciliation-rules.list` | the next reconciliation, 03:00 UTC |
| 5 | Review a statement | agent | `robot-services-billing.contracts-statement-preview`, `robot-services-billing.statements-lines`, `robot-services-billing.statement-lines-explanation`, `robot-services-billing.excluded-work`, `robot-services-billing.rate-period` | the period's draft, 00:05 UTC after it ends |
| 6 | Fix a reconciliation flag | agent, user decides | `robot-services-billing.reconciliation-flags-backfill-preview`, `robot-services-billing.reconciliation-flags-backfill`, `robot-services-billing.reconciliation-flags-duplicate-work-events`, `robot-services-billing.reconciliation-flags-void`, `robot-services-billing.reconciliation-flags-override` | none |
| 7 | Finalize and deliver | agent, user decides | `robot-services-billing.statements-transition`, `robot-services-billing.statements-finalize`, `statement-deliveries.list`, `robot-services-billing.statements-resend` | emails, retried for about 4 hours |
| 8 | Hand to finance | agent | `robot-services-billing.statements-export.pdf`, `robot-services-billing.statements-export.json`, `robot-services-billing.statements-export.csv`, `statements.update`, `robot-services-billing.revenue-dashboard` | none |
| 9 | Change a rate | agent, user decides | `robot-services-billing.list-contracts-versions`, `robot-services-billing.contracts-versions-preview`, `robot-services-billing.create-contracts-versions` | none |

## Before you start

- **Permissions**: reading needs `commercialData:view`, every change `commercialData:manage`, plus access to the Workspace. The organization roles `owner` and `admin` hold both. Without them a call answers 403 with `reason` `commercial_data_denied` or `commercial_data_manage_denied` in `details`.
- **Needs**: the fleets, sites and robots that do the work (`fleet-inventory`). For evidence from missions or intervention sessions, those records in the same Workspace.
- **Ask the user** (read first what `robot-services-billing.overview` and the lists already answer):

| Input | Why | How to find it or default |
| --- | --- | --- |
| The Workspace | everything here lives in one | `workspaces.list`; the Workspace whose robots do the work |
| The end customer and the contacts that receive statements | finalizing emails the statement to the contacts it has then; one added later gets it only by a resend | the user's own records |
| The contract terms: metrics, prices, minimum, SLA, fees, currency, start, language and formats of its statements | they decide every amount and what the customer reads | the signed contract; default `monthly` |
| The letterhead: business name, address, tax ID, payment instructions, logo file | printed on every statement; an active contract needs one | `letterheads.list`; the user's own documents |
| What works for the contract: fleet, site or robot | decides which work is billed to whom | `sites.list`, `fleets.list` |

## Decisions

Fixing a flag (step 6):

| Option | Choose when | Consequence |
| --- | --- | --- |
| Backfill (`under_reporting`, `gap`) | missions or sessions show work that was not reported | the missing work events are derived from them and billed; the statement is re-rated |
| Void duplicates (`over_reporting`) | the same work was reported twice | the duplicate work events are voided and no longer billed; the statement is re-rated |
| Override (any type) | what was billed is right, for a reason the evidence cannot see | nothing changes; the user's rationale stays with the flag and in the audit trail |

Each fix needs a `rationale` in the user's words. Backfill and void measure the period again: within the rule's tolerance the flag closes; beyond it the flag stays `open` with the new quantities and the fix kept in `fixes` of `details`, and keeps holding the statement. A statement is released once no flag of its period is open.

Contract status (`robot-services-billing.contracts-transition`):

| Option | Choose when | Consequence |
| --- | --- | --- |
| `active` | the contract is signed and set up | new work is matched to it; statements are drafted for its ended periods |
| `suspended` | the customer must not be invoiced for now | work goes on being recorded, but no statement of the contract finalizes; `active` again lifts it |
| `ended` | the contract is over | no new work is matched; ending cannot be undone |

## Steps

### 1. Read the state

`robot-services-billing.overview` (`workspaceId`): `activeContractCount`, `ratedSoFar` per currency (each active contract rated over its period in progress, written nowhere), each end customer's `activeContractCount`, `robotCount` and `ratedSoFar`, `heldStatementCount`, `unbilledWorkEventCount`, and `reconciliationLastRunAt`. Then `statements.list` (`workspaceId`, `status`) and `reconciliation-flags.list` (`workspaceId`, `status` `open`).

Tell the user in three lines: what is owed so far per currency, what waits for them (held statements, open flags, unbilled work), and when reconciliation last ran. The user sees the same in the app: Billing in the organization menu, tab Robot services, with the Workspace picked there.

### 2. Set up an end customer and contract

1. `service-metrics.list` (`workspaceId`): the metrics work can be recorded in. A missing one: `service-metrics.create` with `code`, `name`, `unit` and `aggregationType` (`sum` for quantities such as hours or items).
2. `end-customers.create`: `organizationId`, `workspaceId`, `name`, optional `externalReference` (the customer's id in the user's finance system), `contacts` (up to 50; `receivesStatements` true for each address that gets statements), `billingAddress`.
3. Letterhead: `letterheads.list` (`organizationId`) and reuse one the user names. A new one: `letterheads.create` with `organizationId`, `name` (unique in the Organization), `businessName`, `businessAddress` (one line per address line), optional `taxId` and `paymentInstructions` (printed at the foot of each statement). A logo (PNG or JPEG, at most 1 MiB): `letterheads.logo-uploads` with `organizationId`, the file's `sha256`, `size`, `crc32c` and `contentType`, send the file with the returned grant (`rfabric-basics`, Bytes; `upload` null: already stored, nothing to send), then pass `logo` (`sha256`, `size`, `contentType`) to `letterheads.create` or `letterheads.update`. Letterheads are also managed in the app: Robot services tab, section Letterheads.
4. `contracts.create`: `organizationId`, `workspaceId`, `endCustomerId`, `name`, `effectiveFrom`, `billingPeriod`, `currency`, `locale`, `letterheadId`. It starts `draft`.
5. Prices: `robot-services-billing.create-contracts-versions` with `effectiveFrom` (the contract's) and the complete set of `ratingRules`, each `serviceMetricCode`, `name`, `pricingModel` (`per_unit`, `graduated`, `volume`, `package` or `flat_fee`), `unitAmountCents` or `tiers`, `includedUnits`, optional `minimumAmountCents`, `capAmountCents` and `dimensionConditions`. Optional for the whole version: `minimumAmountCents` (a shortfall line tops the period up to it), `recurringFees` (`name`, `amountCents`, prorated by days) and `slaTerms` (`metric`, `scheduledQuantity` per period, `thresholdPercent`, `creditPercent`: when the delivered quantity falls below the threshold share of the scheduled quantity, the statement credits that percent of the period's usage amount). Read the rules back to the user as prices before the call.
6. Who works for it: `robot-services-billing.contract-mappings-preview` with the body of the mapping (`contractId`, `scopeType` `fleet`, `site` or `robot` with its id, `effectiveFrom`) shows the unbilled work it would take over and the change of the period's total; then `contract-mappings.create` with the same body.
7. `robot-services-billing.contracts-transition` with `status` `active`; a contract becomes `active` only with a letterhead. Say first that work is billed to this customer from now on.

Done when: `contracts.get` shows `status` `active`, `robot-services-billing.list-contracts-versions` the version, and `contract-mappings.list` (`contractId`) the mapping.

### 3. Record work, map unbilled work

Work events come from the robots and from the user's own systems: `work-events.batch` takes up to 100 events, each `organizationId`, `workspaceId`, `serviceMetricCode`, `quantity` (a decimal string), `occurredAt`, `idempotencyKey` and `dimensions` (for example `siteId`). The same `idempotencyKey` with the same payload is never billed twice. An event is matched to the contract mapped to its robot, site or fleet at `occurredAt`; with none it is kept `unbilled`.

`robot-services-billing.unbilled-work` (`workspaceId`) groups the unbilled work by site (or robot) and metric: `workEventCount`, `quantity`, `robotIds`, `since`. Unbilled work is never dropped: map the site or robot to its contract (step 2, point 6) and it is billed on that contract's statement. Tell the user how much work waits and since when.

### 4. Check work against evidence

A reconciliation rule compares, per contract, metric and open period, the billed quantity with the evidence, and raises a flag beyond `tolerancePercent`.

1. The evidence comes from a derivation rule: `derivation-rules.create` with `organizationId`, `workspaceId`, `name`, `sourceType` `mission` (one unit per mission) or `intervention_session` (its minutes), `serviceMetricCode`, `quantityExtraction` `{}`, optional `outcomeGate` (`{"requiredOutcome": "<outcome>"}`: only missions with that outcome count) and `dimensionMapping` (work event dimension to mission field). Check it with `robot-services-billing.derivation-rules-dry-run` (`periodStart`, `periodEnd`): each source record with what it would derive, or why it is excluded.
2. `reconciliation-rules.create` with `serviceMetricCode`, `evidenceSource` (`mission.completions` or `intervention.sessions`), `tolerancePercent` and `enabled` true.
3. `reconciliation-rules.list`: `evidenceStatus` must be `available`. `no_derivation_rule`: point 1 is missing for that metric. `not_recorded`: rFabric records no data for that evidence source (the telemetry ones); such a rule raises no flag.

Flags appear after the next reconciliation (03:00 UTC). It covers every period of an `active` contract whose statement is not finalized, the period in progress, and the one before it. An open flag holds its period's statement (`held`); a later run that finds the work back within tolerance closes it as `resolved`.

### 5. Review a statement

- Before the period ends: `robot-services-billing.contracts-statement-preview` (`periodStart`, `periodEnd`) rates the period so far, written nowhere.
- After it: `statements.list` with `contractId`; `robot-services-billing.statements-lines` lists every line with `lineType` (`usage`, `minimum_shortfall`, `recurring_fee`, `sla_credit`, `adjustment`, `credit_memo`), `quantity`, `unitAmountCents`, `totalCents`; `robot-services-billing.statement-lines-explanation` (`pathParameters` `id`, the line) adds the work events it rated and the tier math.
- What was not billed and why: `robot-services-billing.excluded-work` (`workspaceId`, `periodStart`, `periodEnd`), per derivation rule and `exclusionReason`.
- Work added or mapped after the draft: `robot-services-billing.rate-period` (`contractId`, `periodStart`, `periodEnd`) rates the period again into its open statement, keeping its status.

Walk the user through the total: usage per metric, minimum, fees, SLA credit. Compare with the previous period's statement when asked "why is it higher".

### 6. Fix a reconciliation flag

`reconciliation-flags.get`: `flagType`, `serviceMetricCode`, `billedQuantity` against `evidenceQuantity`, `divergencePercent` (signed: below 0 billed less than the evidence). Explain it in one sentence, then offer the fixes of the Decisions table that fit, each with its preview:

- **Backfill**: `robot-services-billing.reconciliation-flags-backfill-preview` gives `workEventsAdded`, `quantityAdded` and the statement's `totalCentsBefore` and `totalCentsAfter`. Compare `quantityAdded` with the gap (`evidenceQuantity` minus `billedQuantity`): a backfill adds every derived event not recorded under the derivation rule's own key, so work the robots already reported under their own keys is added again. When it adds more than the gap, do not backfill: tell the user, and either override with that reason, or record only the missing work with `work-events.batch` (the next reconciliation closes the flag; then rate the period again, step 5). Otherwise `robot-services-billing.reconciliation-flags-backfill` with `rationale`: the flag comes back `backfilled`, or still `open` (Decisions).
- **Void duplicates**: `robot-services-billing.reconciliation-flags-duplicate-work-events` lists them (`count` true for the number); then `robot-services-billing.reconciliation-flags-void` with `workEventIds` (up to 1000, only ids from that list) and `rationale`. The flag comes back `voided`, or still `open` (Decisions). Voiding cannot be undone.
- **Override**: `robot-services-billing.reconciliation-flags-override` with `rationale`. Flag `overridden`.

A flag still `open` after a fix: show the user the new `billedQuantity`, `evidenceQuantity` and `divergencePercent` and the fixes in `fixes` of `details`, then offer the remaining fixes or an override. Verify with `statements.get`: the statement left `held` once no flag of its period is open.

### 7. Finalize and deliver

1. Optional: `robot-services-billing.statements-transition` with `status` `under_review` while the user checks it (`draft` moves it back).
2. `robot-services-billing.statements-finalize`. Before the call say: "This numbers and locks the statement for <end customer>, <total> <currency>, and emails it with its PDF to <contacts>. It cannot be changed afterwards." It reconciles the period first, so a divergence found now raises a flag and refuses the finalize (Problems). It gets `statementNumber` (`STMT-<year>-<nnnn>`, per Workspace) and `finalizedAt`. Its PDF is stored as issued: the same bytes on every download and in every email, whatever later edits of the letterhead, contract or end customer. The email comes from the letterhead's business name and carries one attachment, `<statementNumber>.pdf`.
3. `statement-deliveries.list` (`statementId`): one row per contact and attempt. Finalizing records one `pending` row for each contact that receives statements at that moment; those recipients are fixed then, so a contact added to the end customer later gets the statement only by a resend. Each row settles `sent` with `sentAt` (the mail service accepted the email at that time, not proof it reached the inbox) or `failed` with `error`; a retryable failure gets a new `pending` row (`attempt` plus one, due at `nextRetryAt`) 15 minutes later, the wait doubling, up to 5 attempts. To send again or to a later contact: `robot-services-billing.statements-resend`, optionally with `recipients` (contacts that receive statements); it attaches the same PDF and answers the settled rows.

### 8. Hand to finance

- `robot-services-billing.statements-export.pdf`: the statement document on the contract's letterhead, as the end customer receives it (labels in English, amounts and dates in the contract's `locale`). `robot-services-billing.statements-export.json` (statement, lines, totals) or `robot-services-billing.statements-export.csv` (one row per line) for import. A statement that is not `finalized` exports marked as a draft (the PDF watermarked `DRAFT`): never send it as an invoice.
- `statements.update` with `externalReference`: the invoice number the user's finance system gave it, for both systems to match.
- Automatic hand-off: a webhook subscription to the event family `statement.*` sends each drafted and finalized statement to the user's endpoint (`webhook-subscription`).
- `robot-services-billing.revenue-dashboard` (`workspaceId`, `periodStart`, `periodEnd`, `sliceBy` `contract`, `endCustomer` or `metric`): revenue of the period's statements, every status, and `unbilledEventCount`.

### 9. Change a rate

1. `robot-services-billing.list-contracts-versions`: the version in force, newest first.
2. `robot-services-billing.contracts-versions-preview` with the last closed period (`periodStart`, `periodEnd`) and the proposed `version` (all its rules, as in step 2): `current`, `proposed` and `differenceCents`. Show the user what the last period would have cost.
3. `robot-services-billing.create-contracts-versions` with `effectiveFrom` and the complete set of rules (unchanged rates restated). Work from `effectiveFrom` on is rated on it; statements already finalized keep their version.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `409` `CONFLICT`, `reason` `reconciliation_flags_open`, `reconciliationFlagIds` in `details` | open flags hold the statement | step 6 for each flag |
| `409` `CONFLICT`, `reason` `contract_suspended` on finalize | the contract is `suspended` | make it `active` again when the user decides (Decisions) |
| `409` `CONFLICT`, `reason` `statement_immutable` | the statement or its period is finalized | a finalized period changes only by a credit memo; nothing to rate again |
| `409` `CONFLICT`, `reason` `contract_mapping_overlap` | another contract's mapping covers the same fleet, site or robot at that time | end the other mapping first (`contract-mappings.update` with `effectiveTo`), or choose the date after it |
| `409` `CONFLICT`, `reason` `contract_version_before_finalized_statement` | a finalized statement covers time after `effectiveFrom` | start the version after that statement's period |
| `422` `VALIDATION_ERROR`, `reason` `contract_version_not_after_latest` | the version must start after the latest one starts | a later `effectiveFrom` |
| `409` `CONFLICT`, `reason` `invalid_status_transition` | the contract cannot move there from its status | read its `status`; `ended` is final |
| `409` `CONFLICT` on activation, or `422` `VALIDATION_ERROR` on create or update of an `active` or `suspended` contract, `reason` `contract_letterhead_required` | the contract has no letterhead | pick one in `letterheadId` (step 2, point 3), then activate |
| `422` `VALIDATION_ERROR`, `reason` `letterhead_out_of_scope` | the letterhead belongs to another Organization | `letterheads.list` of the contract's Organization |
| `422` `VALIDATION_ERROR`, `reason` `letterhead_logo_not_uploaded` | the logo bytes were not sent, or not in full | send the file with the grant of `letterheads.logo-uploads`, then write the letterhead again |
| `409` `CONFLICT`, `reason` `letterhead_in_use` on delete, `contractIds` in `details` | contracts print on it | give those contracts another letterhead first |
| `409` `CONFLICT`, `reason` `reconciliation_flag_not_open` | the flag was fixed or resolved already | read the flag again |
| `422` `VALIDATION_ERROR`, `reason` `work_event_outside_flag` or `work_event_not_duplicate` (`workEventIds` in `details`) | a work event is not of the flag's contract, metric and period, or is not one of its duplicates | void only ids from `robot-services-billing.reconciliation-flags-duplicate-work-events` |
| `409` `CONFLICT`, `reason` `reconciliation_backfill_empty` | the evidence of the period lacks no work event: there is nothing to backfill | void duplicates or override |
| `422` `VALIDATION_ERROR`, `reason` `statement_recipient_not_contact` | a recipient is not a contact that receives statements | add it to the end customer's `contacts` first |
| Reconciliation rule `evidenceStatus` `no_derivation_rule` or `not_recorded` | the rule has nothing to compare with and raises no flag | step 4 |
| Work stays `unbilled` | no mapping covered the robot, site or fleet when it occurred, or the contract is not `active` | step 3 |

## Done when

- [ ] `contracts.get` shows each contract `active` with its version and mappings.
- [ ] `robot-services-billing.unbilled-work` is empty, or the user knows what is left and why.
- [ ] Each statement of the period is `finalized`, with every flag fixed with a rationale.
- [ ] `statement-deliveries.list` shows `sent` (accepted by the mail service) for every contact, and `externalReference` is set when the user's finance system numbered it.

## Next

- `webhook-subscription`: statements sent to the user's finance system as they are drafted and finalized.
- `fleet-inventory`: sites, fleets and robots to map.
- `audit-review`: who changed a contract, a rate or a statement.
- `billing-usage`: what rFabric charges the user.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| State | `rfabric robot-services-billing overview`, `rfabric statement ls`, `rfabric reconciliation-flag ls` |
| Contracts | `rfabric end-customer ls`, `rfabric contract ls`, `rfabric contract update <contract-id> --letterhead <letterhead-id>`, `rfabric robot-services-billing list-contracts-versions <contract-id>` |
| Letterheads | `rfabric letterhead ls`, `rfabric letterhead create --name <name> --business-name <name> --business-address <address> --logo <file>` |
| Unbilled work | `rfabric robot-services-billing unbilled-work` |
| Review | `rfabric robot-services-billing statements-lines <statement-id>` |
| Finalize | `rfabric robot-services-billing statements-finalize <statement-id>` |
| Export | `rfabric robot-services-billing statements-export.pdf <statement-id> --out <file>`, `rfabric robot-services-billing statements-export.json <statement-id>` |
