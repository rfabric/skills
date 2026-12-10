---
name: webhook-subscription
description: >-
  rFabric events delivered to your own HTTPS endpoint - a signed webhook subscription, tested, watched, and recovered after an outage by replaying what was missed. Use when asked to send rFabric events (training runs, evaluations, models, deployments, datasets, alerts, robot services statements for an ERP) to a URL, set up or verify a webhook, check why deliveries fail, see dead-lettered deliveries, replay deliveries, pause or re-enable a webhook, or rotate its signing secret. Not for alerts in a Slack channel - that is `alerting`.
---

# Deliver rFabric events to your endpoint

The user ends up with a WebhookSubscription (`whsub_...`) that sends the events of one Workspace it selects to their HTTPS endpoint, signed, with every delivery traceable. Each event sent to a subscription is one WebhookDelivery (`whdlv_...`) with its attempts (`whatt_...`); rFabric retries a failed delivery for about 9 days, then dead-letters it, and replays it on request.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Choose the events | agent, user agrees | `event-catalog.list`, `event-catalog.get`, `webhook-subscriptions.list` | none |
| 2 | Create the subscription | agent, or the user in their own terminal | `webhook-subscriptions.create` | none |
| 3 | Verify signatures at the endpoint | user, in their receiver's code | none | the user's change |
| 4 | Send a test | agent | `webhook-subscriptions.test-delivery` | the endpoint's answer, up to 30 seconds |
| 5 | Watch deliveries | agent | `webhook-subscriptions.health`, `webhook-deliveries.list`, `webhook-deliveries.get` | none |
| 6 | Recover after an outage | agent, user decides | `webhook-subscriptions.dead-letters`, `webhook-subscriptions.enable`, `webhook-subscriptions.replay` | replays go out within 2 minutes |
| 7 | Rotate the secret | agent, or the user in their own terminal | `webhook-subscriptions.rotate-secret` | the receiver accepts the new secret within 24 hours |

A user with a subscription who asks why deliveries fail starts at step 5.

## Before you start

- **Permissions**: `webhook:create`, `webhook:update` and `webhook:test` to create, change, disable, enable and test (operator, admin, owner); `webhook:replay` and `webhook:rotate` to replay and rotate (admin, owner); `webhook:read` to read (member too). Changes also need write access to the workspace.
- **Needs**: an HTTPS endpoint reachable from the internet that answers a `2xx` within 30 seconds. When the Organization has an active egress allowlist, the endpoint's host must be on it (`data-governance`, step 7).
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| Endpoint URL | where deliveries go | theirs |
| Which events | a subscription sends only what it selects | propose from their request; `event-catalog.list` lists every type, `event-catalog.get` shows one type's payload |
| Payload profile | how much each delivery carries | default `thin` (Decisions) |
| Where the signing secret is kept | it is shown once | their secret manager |

## Decisions

| Option | Choose when | Consequence |
| --- | --- | --- |
| `payloadProfile` `thin` (recommended, the default) | the receiver reads the entity back from rFabric | `data` holds the entity's type and id plus a few fields per event type |
| `payloadProfile` `full` | the receiver must act without calling rFabric | `data` holds the whole event; drop fields with `redactionRules` |

| Option | Choose when | Consequence |
| --- | --- | --- |
| The user creates it in their own terminal (recommended) | always possible | the signing secret never enters this conversation |
| You create it | the user prefers | the secret appears once in this conversation: say so before the call |

## Steps

### 1. Choose the events

`event-catalog.list` lists every event type with its `family` and `description`. `event-catalog.get` with `pathParameters` `type` returns one type with `schema`, the JSON Schema of its `data`, and `example`, a `data` that matches it: show the user the example of each type they pick, so their receiver is written against real keys. A selector is an exact type (`trainingRun.statusChanged`) or a family (`trainingRun.*`). Check `webhook-subscriptions.list` (query `workspaceId`) for a subscription that already sends to the same URL: extend it with `webhook-subscriptions.update` instead of adding a second.

Evaluation and model events (families `evaluation.*` and `model.*`, and the deployment acceptance events of the `deployment.*` family) reach the subscriptions of their Workspace: their `data` carries `workspaceId` and `organizationId`, and names each entity by its own id key (`evaluationJobId`, `evaluationReportId`, `evaluationRunId`, `modelId`, `deploymentId`). With `payloadProfile` `thin`, `data` holds `entityType`, `entityId` and the type's thin fields, for example `evaluationReportId` for a generated report.

Robot services statements (family `statement.*`, `robot-services-billing`) reach the subscriptions of their Workspace: `statement.drafted` when a contract's billing period is rated into a draft statement, `statement.finalized` when it is numbered and locked. `data` carries `statementId`, `contractId`, `endCustomerId`, `statementNumber` (null until finalized), `periodStart`, `periodEnd`, `status`, `currency`, `totalCents`, `externalReference` and `finalizedAt`, no lines: an ERP receiver reads the lines with `robot-services-billing.statements-export.json`. With `payloadProfile` `thin`, `data` holds the entity's type and id and `statementId`.

### 2. Create the subscription

Body of `webhook-subscriptions.create`: `organizationId`, `workspaceId`, `url`, `eventSelectors`, and optionally `payloadProfile`, `entityFilter`, `redactionRules`, `concurrencyLimit` (deliveries in flight at once, 1 to 100; to stop deliveries, `webhook-subscriptions.disable`) and `deliveryRegion`. The answer holds the subscription in `data` and its signing `secret` once.

```text
Your turn - your own terminal, signed in to rFabric (about 1 minute)
Why: the answer holds the subscription's signing secret; it goes straight from rFabric to your secret manager.

1. Run:
   rfabric api post /api/webhook-subscriptions --output json --data '{"organizationId": "<org id>", "workspaceId": "<workspace id>", "url": "<endpoint>", "eventSelectors": ["trainingRun.*"], "payloadProfile": "thin"}'
2. Store "secret" in your secret manager; your receiver verifies with it.

Bring back: data.id (whsub_...), not the secret.
Then I: send a test delivery.
```

When you create it yourself: say first that the secret will appear once here, show it once in a code block with where it goes, and never repeat it.

### 3. Verify signatures at the endpoint

Every delivery is a POST with the headers `X-Rfabric-Event-Id`, `X-Rfabric-Event-Type`, `X-Rfabric-Delivery-Id`, `X-Rfabric-Timestamp` (unix seconds), `X-Rfabric-Replay` and `X-Rfabric-Signature`. The signature is `v1=<hex>`, HMAC-SHA256 with the secret over `<timestamp>.<raw body>`; after a rotation it carries one comma-separated `v1=` value per active secret. Tell the user their receiver must:

- verify against the raw body before parsing it, accepting a match with any `v1=` value;
- reject timestamps more than 300 seconds from its clock;
- deduplicate on `X-Rfabric-Event-Id`: a retry and a replay carry the same id;
- answer `2xx` within 30 seconds, and do slow work afterwards.

### 4. Send a test

`webhook-subscriptions.test-delivery` with `eventType` (one selected type, for example `trainingRun.statusChanged`) posts a test event (`test` true in `data`, `replay` true), signed like every delivery, and returns the endpoint's answer and the headers sent. Done when the answer is `2xx`; otherwise show the user the status and body their endpoint returned.

### 5. Watch deliveries

- `webhook-subscriptions.health`: over the last hour `successRate`, `latencyP50Ms`, `latencyP95Ms`, `retryDepth` (most attempts of one delivery), `deadLetterCount`, `lastSuccessAt`, `lastFailureAt`, and `autoDisabled`.
- `webhook-deliveries.list` with query `subscriptionId`, optionally `status`, `eventType`, `replay`, and `subjectEntityId` (the deliveries of one entity's events, such as one statement's `sttm_...` id): each delivery's `status` (table below), `attemptCount`, `lastAttemptAt`, `nextRetryAt`.
- `webhook-deliveries.get`: one delivery with every attempt (`attemptNumber`, `statusCode`, null when the endpoint gave no answer, `durationMs`, `responseBody` cut at 4,096 characters, `attemptedAt`). Show the user what their endpoint answered.

| `status` | Meaning |
| --- | --- |
| `pending`, `delivering` | waiting for a slot under `concurrencyLimit`, or being sent |
| `delivered` | the endpoint answered `2xx` |
| `failed` | the last attempt failed; the next is due at `nextRetryAt`: 60 s, 2 min, 5 min, 10 min, 30 min, 1 h, 2 h, 4 h, 8 h, 12 h, then every 24 h, up to 19 attempts (about 9 days) |
| `dead_lettered` | all 19 attempts failed; nothing more is sent unless replayed |
| `parked` | held while the subscription is not active; replay sends it |

rFabric disables a subscription by itself when, over the last hour, under 10% of its attempts succeeded and a delivery reached 10 attempts: `status` `disabled`, `autoDisabled` true in health.

### 6. Recover after an outage

1. Once the user says the endpoint works again, prove it with step 4.
2. A disabled subscription: `webhook-subscriptions.enable` (`active` again). It does not resend what was parked.
3. Find what was missed: `webhook-subscriptions.dead-letters` (newest first) and `webhook-deliveries.list` with `status` `parked`.
4. Replay with `webhook-subscriptions.replay`, one of:
   - `deliveryIds`: exactly those deliveries of the subscription;
   - `from`, `to` (creation time, inclusive), optionally `eventTypes`, and `confirm` true: every original delivery in that window, one per event.

   Say first how many deliveries go out again and that the receiver gets events it may have processed: they carry the original `X-Rfabric-Event-Id` and `X-Rfabric-Replay: true`. Each replay is a new delivery with `replay` true, sent within 2 minutes; follow them with step 5.

To pause an endpoint on purpose: `webhook-subscriptions.disable` stops new deliveries and parks pending and failed ones; `webhook-subscriptions.enable` and a replay bring them back.

### 7. Rotate the secret

`webhook-subscriptions.rotate-secret` returns the new `secret` once: same choice as step 2 (`rfabric api post /api/webhook-subscriptions/<id>/rotate-secret --data '{}'` in the user's own terminal). The old secret keeps signing beside the new one for 24 hours; the receiver must accept the new one within that time. Rotating again inside the 24 hours drops the oldest secret.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `422` "not on the organization egress allowlist" | the URL's host is outside the allowlist | `data-governance`, step 7, or another endpoint |
| test or attempts with `statusCode` null | the endpoint gave no answer within 30 seconds, or refused the connection | the user checks the endpoint is reachable from the internet and answers fast |
| attempts with `401` or `403` from the endpoint | the receiver rejects the signature | check it verifies over the raw body, with the current secret, and accepts any `v1=` value |
| `autoDisabled` true | the endpoint failed long enough for rFabric to disable the subscription | step 6 |
| `400` on replay | a bulk replay without `confirm` true | add `confirm` true after the user agreed to the count |
| 403 | the permission named in the message is missing (replay and rotate need admin or owner) | an organization admin grants it |

## Done when

- [ ] `webhook-subscriptions.get` shows `status` `active` with the URL and selectors the user agreed to.
- [ ] A test delivery answered `2xx`.
- [ ] The user stored the secret, and it was shown at most once in this conversation.
- [ ] After a recovery: the replayed deliveries are `delivered` (`webhook-deliveries.list` with `replay` true).

## Next

- `alerting`: alerts by email and in a Slack channel.
- `data-governance`: the egress allowlist and the audit of what left.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Event types | `rfabric api get /api/event-catalog --output json`; one type with its payload schema and example: `rfabric api get /api/event-catalog/<type> --output json` |
| Create (user's own terminal) | `rfabric api post /api/webhook-subscriptions --data @subscription.json --output json` |
| Test | `rfabric api post /api/webhook-subscriptions/<subscription-id>/test-delivery --data '{"eventType":"trainingRun.statusChanged"}'` |
| Health, deliveries | `rfabric api get /api/webhook-subscriptions/<subscription-id>/health`, `rfabric api get /api/webhook-deliveries --query-param subscriptionId=<subscription-id>`, `rfabric api get /api/webhook-deliveries/<delivery-id>` |
| Dead letters, replay | `rfabric api get /api/webhook-subscriptions/<subscription-id>/dead-letters`, `rfabric api post /api/webhook-subscriptions/<subscription-id>/replay --data '{"from":"<iso>","to":"<iso>","eventTypes":["trainingRun.statusChanged"],"confirm":true}'` |
| Disable, enable | `rfabric api post /api/webhook-subscriptions/<subscription-id>/disable`, `.../enable` |
| Rotate (user's own terminal) | `rfabric api post /api/webhook-subscriptions/<subscription-id>/rotate-secret --data '{}'` |
