---
name: alerting
description: >-
  Open alerts triaged and closed, and alerts that reach the right people - each one read, acknowledged, annotated and resolved, a summary of how alerts were handled, metric alert rules on training runs, and alerts posted to a Slack channel. Use when asked which alerts are firing, what an alert means, to look into, acknowledge, annotate, mark as false positive or resolve an alert, to review alert volume and response times, to be alerted when a training metric diverges or stalls, or to send alerts to Slack and test that. Not for fleet health without an alert: that is `fleet-monitoring`.
---

# Responding to alerts

The user ends up with every open alert understood and moved on: acknowledged by a named person, annotated with what was found, and resolved once the cause is gone; and, when they ask, alerts that reach them by email and in their team's chat. Entities:

- **Alert** (`alr_...`): something rFabric detected that needs a person, with its evidence and a timeline of what was done. It goes `firing` -> `acknowledged` -> `resolved`.
- **AlertRule** (`alrr_...`): a rule that raised the alert; it gives the alert its severity.
- **MetricAlertRule** (`marl_...`): a rule on one metric series of every run of an Experiment; a breach raises an alert about that run.
- **ChatRoutingRule** (`chtr_...`): posts the alerts it matches to one Slack channel through a chat IntegrationConnection (`intconn_...`).

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Find the open alerts | agent | `alerts.list` | none |
| 2 | Read one alert | agent | `alerts.get`, `alert-rules.get`, `metric-alert-rules.get` | none |
| 3 | Acknowledge | agent, user decides; or the user from the alert email | `alerts.ack` | none |
| 4 | Record what was found | agent, user says what | `alerts.annotate`, `alerts.false-positive` | none |
| 5 | Resolve | agent, user decides | `alerts.resolve` | none |
| 6 | Review how alerts were handled | agent | `alerts.analytics-summary` | none |

A question about one alert needs steps 1 and 2. Steps 3 to 5 change the alert and put the user's name on it. Step 6 stands alone. Setting up alerts: "Alerts on training runs" and "Alerts in a Slack channel", below.

## Before you start

- **Permissions**: access to the workspace of the alert to read it; `alert:acknowledge` to acknowledge and `alert:resolve` to resolve, both carried by the built-in roles `owner`, `admin`, `operator` and `member`. A metric alert rule needs `training:launch` (member, operator, admin, owner) and write access to the workspace. A chat routing rule and its test need `integration:create` and `integration:verify` (operator, admin, owner); giving rFabric the Slack bot token needs an organization `owner` or `admin`.
- **Needs**: nothing to set up for alerts rFabric raises itself.
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| Workspace | alerts are listed per workspace | `workspaces.list`; ask only when there is more than one |
| Which alert | when several are open | show the list from step 1 and ask; default the most severe, then the oldest |
| What they found | notes and the outcome come from the person who looked | ask before annotating, labelling or resolving |
| For step 6: the period | the summary counts alerts fired since a moment | ask; default the last 30 days, and say which period you used |

## Steps

### 1. Find the open alerts

`alerts.list` with `workspaceId`, `status` `firing` and `sort` `firedAt:desc`; then the same with `status` `acknowledged` for the alerts someone already took. Read every page.

- Filters: `workspaceId`, `status`, `severity`, `alertRuleId`, `scopeLevel`, `robotId` (the alerts of one robot) and `since` (fired from that time on). Another one is refused (400).
- `severity`: `info`, `warning`, `error`, `critical`.

Show one table, most severe first: title, severity, status, since when (`firedAt`), what it is about (step 2), who has it (`acknowledgedBy`, as a name from `identity.account-display`). No open alert is a result too: say so and stop.

### 2. Read one alert

`alerts.get`. Tell the user, in this order:

1. `title` and `severity`.
2. Since when (`firedAt`) and how often: `occurrenceCount` counts repeats folded into this alert.
3. What it is about (table below), with names instead of ids.
4. What rFabric saw: `evidence`, two or three fields in words, not the JSON.
5. What was already done: `timeline` (who did what, when) and `annotations`.

| The alert is about | How to tell | `evidence` holds | Fix it with | Closed by |
| --- | --- | --- | --- | --- |
| A storage connection that stopped working | `subjectType` `storageConnection`, `subjectId` the connection (`sc_...`) | `connectionName`, `affectedDatasets` (the datasets read through it), `diagnostics` (the failed checks and a `summary`) | `storage-connection`, section "Fix a failed or degraded connection" | rFabric, once the connection passes a check again |
| A shift in the data | `subjectType` `driftMonitor`, `subjectId` the monitor | `dimension` (what shifted), `distance` against `threshold`, `explanation`, `baselineWindow` and `currentWindow` (each with `start`, `end`, `episodes`) | `enrichment`: read the drift findings and decide whether the shift is expected | a person (step 5) |
| A training metric that broke a rule | `subjectType` `trainingRun`, `subjectId` the run, `metricAlertRuleId` set | `series`, `kind`, `observed` (the value that breached), `value` (the rule's limit), `step` | `training-run`: follow the run, cancel it or let it go on | a person (step 5) |
| A problem the training code reported | `subjectType` `trainingRun`, no rule id | `text`, `reportId`; the title `Alert rate limit reached` means the run sent more than 10 alerts in 60 minutes, with `limit` and `windowMinutes` | `training-run` or `external-training-run` | a person (step 5) |

| `status` | Meaning |
| --- | --- |
| `firing` | raised, nobody has taken it |
| `acknowledged` | someone has it: `acknowledgedBy`, `acknowledgedAt` |
| `resolved` | closed at `resolvedAt`; `resolvedBy` null means rFabric closed it because the condition cleared |

- What raised it: `alert-rules.get` with the alert's `alertRuleId`, or `metric-alert-rules.get` with its `metricAlertRuleId`, gives the rule's `name` and what it checks.
- A training alert fired again for the same run within 24 hours only raises `occurrenceCount`.
- Link: `https://app.rfabric.io/open/<alert id>`.

Done when: the user can say what is wrong, since when, and what it touches.

### 3. Acknowledge

`alerts.ack`. Before the call say: "This marks the alert as yours: everyone who lists alerts sees your name on it."

- It sets `status` `acknowledged` with the user as `acknowledgedBy`, adds a timeline entry, cancels the alert's pending escalation steps and is recorded in the audit log.
- Acknowledge when the user has decided to look into it, not before.
- An alert that is already `acknowledged` or `resolved` is returned unchanged; the first owner stays. Tell the user who has it.
- From the alert email: its acknowledge link opens a page in the rFabric app with one Acknowledge button (sign-in first when needed). The link works once, for the person it was sent to, for 24 hours; the timeline then shows `acknowledged` with source `email`. An expired or used link changes nothing and links to the alert.
- Notes do not go here. Use `alerts.annotate` (step 4).

### 4. Record what was found

| Finding | Operation | Effect |
| --- | --- | --- |
| Something worth recording | `alerts.annotate` with `note` | adds the note with author and time to `annotations` and the timeline; status unchanged; a note cannot be edited or removed |
| The alert was wrong | `alerts.false-positive` | sets `outcomeLabel` to `falsePositive`; status unchanged; counted in step 6; no operation removes the label |

- Annotate what was checked and what was found as you go: the next person reads the timeline, not this conversation.
- Show the user the note's text before you store it.
- Before labelling, say that the label is permanent and counts in the false positive rate of step 6. Label only on the user's word.
- A false positive still needs step 5: the label does not close the alert.

### 5. Resolve

`alerts.resolve`. Before the call say: "This closes the alert for everyone. It cannot be reopened."

- It sets `status` `resolved` with the user as `resolvedBy` and adds a timeline entry.
- Resolve when the cause is fixed, or right after labelling a false positive. Add the closing note with `alerts.annotate` first, so the reason sits next to the resolution.
- If the condition comes back, rFabric raises a new alert.
- An alert about a storage connection: prefer letting rFabric close it. After the fix, verify the connection (`storage-connection`); a passed verification closes the alert, which confirms that the fix worked.
- An alert about a shift in the data or a training run stays open until a person resolves it.

Done when: `alerts.get` shows `resolved`, and `annotations` holds what was found.

### 6. Review how alerts were handled

`alerts.analytics-summary` with `workspaceId` and `since` (an ISO instant). It covers the alerts fired since then, up to now:

| Field | Tells the user |
| --- | --- |
| `volumeBySeverity`, `volumeByRule` | how many alerts, by severity and by rule |
| `topNoisyRules` | the five rules behind the most alerts |
| `falsePositiveRate` | share of alerts labelled `falsePositive`, 0 to 1 |
| `medianAckLatencySeconds` | typical time from firing to acknowledgement; null when none was acknowledged |
| `medianResolveLatencySeconds` | typical time from firing to resolution; null when none was resolved |

- Name rules with `alert-rules.get`. Give times in minutes or hours.
- State the period with every number: "since <date>, <n> alerts".
- With no alerts in the period every number is empty or zero: say there were none, not that response was fast.

## Who gets an alert

Every alert goes to the targets of the workspace's alert routing rule for its severity (`alert-routing-rules.list` with `workspaceId`), or without one to the workspace's admins; an alert about a training run also goes to the person who started the run (for a sweep member, who started the sweep). Each recipient gets an in-app notification and, for `warning`, `error` and `critical`, an email with the evidence and an acknowledge link (step 3). A failed email is retried up to 5 attempts; a recipient without a verified email address gets none. Chat posts follow the chat routing rules (below).

## Alerts on training runs

A MetricAlertRule watches one metric series of every run of one Experiment, after each metric batch.

1. Agree with the user the series, the condition and the severity. `predicate` by `kind`:

| `kind` | Fires when | Fields |
| --- | --- | --- |
| `threshold` | the `average`, `minimum` or `maximum` of the latest `window` values is `above` or `below` `value` | `series`, `aggregate`, `window` (1 to 1000), `operator`, `value` |
| `change` | the change from the mean of the `window` values before to the mean of the latest `window` is `above` or `below` `value`: `absolute` the difference, `relative` the difference over the absolute earlier mean (-0.5 is a 50% drop), never firing while the earlier mean is 0; the `predicate` description of `metric-alert-rules.create` states it exactly | `series`, `window`, `mode`, `operator`, `value` |
| `stall` | the latest two values of the series are equal | `series` |

2. Say who will be notified (Who gets an alert), then `metric-alert-rules.create` with `experimentId`, `name` (the alert's title), `predicate` and `severity` (`warning` unless set). Fewer values than the window (twice the window for `change`) never fire.
3. Read back with `metric-alert-rules.list` (query `experimentId`). Change or pause one with `metric-alert-rules.update` (`enabled` false); remove it with `metric-alert-rules.delete`.

Training code can raise an alert itself: `alert(title, text, severity)` of the training library `rfabric-training` on rFabric compute (`training-run`), or `training-runs.alerts` for a run trained elsewhere (`external-training-run`).

## Alerts in a Slack channel

1. **Find a chat connection**: `integration-connections.list` with `workspaceId`; keep `category` `chat`, `provider` `slack`, `status` `verified` and `healthStatus` `healthy`. None: create one with `integration-connections.create` (`organizationId`, `workspaceId`, `ownerScope` `workspace`, `category` `chat`, `provider` `slack`, `displayName`), then the user gives it a bot token:

```text
Your turn - Slack, then your own terminal
Why: rFabric posts as a Slack app you own; its bot token is a secret and never enters this conversation.
Who: a Slack workspace admin (or someone allowed to install apps), and an rFabric organization owner or admin.

1. At https://api.slack.com/apps create an app, add the bot token scope chat:write, and install it to your Slack workspace.
   Copy the Bot User OAuth Token (starts with xoxb-).
2. In the channel the alerts should go to, invite the app: /invite @<app name>.
   Copy the channel ID: channel name > About, at the bottom.
3. In your terminal: rfabric integration-connection install <connection id> --data -
   and paste {"accessToken": "<the xoxb- token>"} on standard input.

Creates: a Slack app in your Slack workspace. Undo: remove the app in Slack.
Bring back: the channel ID.
Then I: check the connection is verified, create the rule and send a test message.
```

2. **Create the rule**: `chat-routing-rules.create` with `organizationId`, `workspaceId`, `integrationConnectionId`, `displayName`, `eventSelectors` (`["alert.*"]` for alerts), optional `severityFilter` (for example `["error", "critical"]`) and `fleetIds`, and `channelTarget` `{"channelId": "<channel ID>"}`. Each matching alert is posted once, with its title, severity, evidence summary and link; a failed post is retried.
3. **Test it**: `chat-routing-rules.test` posts a `[TEST] integration.test` message to the channel. Before the call say that it posts to the channel for real. `delivered` true: the user sees it in Slack. Otherwise `diagnostics` holds one `code` with a `hint`:

| `code` | Means | Do |
| --- | --- | --- |
| `invalid_auth` | Slack refused the bot token | give the connection a new token (step 1, part 3) |
| `channel_not_found` | no channel with that ID | correct `channelTarget.channelId` |
| `not_in_channel` | the app is not in the channel | `/invite @<app name>` in the channel |
| `egress_denied` | the organization's egress allowlist leaves out slack.com | add slack.com to the allowlist (`data-governance`) |
| `connection_inactive` | the connection is disabled or revoked | use an active connection |
| `provider_unavailable`, `provider_error` | Slack did not answer, or failed | test again later |

The app lists the workspace's chat routing rules, each with Send test, under Integrations (from the Alerts page).

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `NOT_FOUND` (404) on an alert | the id is wrong or the alert is not in a workspace the user can reach | find it again with `alerts.list` |
| 403 `permission_denied` on acknowledging or resolving | the user lacks `alert:acknowledge` or `alert:resolve` in that workspace | name the permission; `member-access` finds why it is missing and what can add it |
| The alert is still `firing` after the fix | nobody resolved it | resolve it (step 5) |
| A new alert with the same title right after resolving | the condition still holds | the cause is not fixed: go back to step 2 with the new alert |
| `VALIDATION_ERROR` (422), `field` in `details` naming a `predicate` field | an unknown `kind`, a `window` outside 1 to 1000, or a field the kind needs is missing | correct that field |
| `chat_provider_unsupported` (422) | the connection's provider is not Slack | use a Slack chat connection |
| `VALIDATION_ERROR` (422), `field` in `details`, on a chat routing rule | not a chat connection, or `channelTarget` without `channelId` | correct the field |
| no email arrived | an `info` alert sends none; the recipient has no verified email address; or the send is still being retried | check the severity and the recipient; the in-app notification is there either way |

## Done when

- [ ] Every alert the user asked about is `acknowledged` or `resolved` (`alerts.get`), or the user chose to leave it and knows its state.
- [ ] Each handled alert has an annotation saying what was found.
- [ ] A false positive carries the label `falsePositive` and is resolved.
- [ ] A review names its period and the number of alerts it covers.
- [ ] A new metric alert rule shows in `metric-alert-rules.list` with the condition the user agreed to.
- [ ] A new chat routing rule answered its test with `delivered` true.

## Next

- `storage-connection`: repair the connection a storage alert names.
- `enrichment`: look into the data behind a drift alert.
- `training-run`, `experiment`: act on the run a training alert names.
- `audit-review`: who acknowledged or resolved which alert, from the audit log.

## The rfabric CLI

They need a signed-in CLI with the workspace set; `--output json` prints what the API returned.

| Step | CLI |
| --- | --- |
| Firing alerts | `rfabric alert ls -f status=firing --sort firedAt:desc` |
| Read an alert | `rfabric alert get <alert-id>` |
| Read its rule | `rfabric alert-rule get <rule-id>`, `rfabric metric-alert-rule get <rule-id>` |
| Acknowledge, resolve | `rfabric api post /api/alerts/<alert-id>/ack`, `rfabric api post /api/alerts/<alert-id>/resolve` |
| Add a note | `rfabric api post /api/alerts/<alert-id>/annotate --data '{"note":"..."}'` |
| Mark as false positive | `rfabric api post /api/alerts/<alert-id>/false-positive` |
| Analytics | `rfabric api get "/api/alerts/analytics/summary?workspaceId=<workspace-id>&since=<iso-time>"` |
| Metric alert rule | `rfabric metric-alert-rule create --experiment <experiment-id> --name "Loss diverging" --kind threshold --series loss --aggregate average --window 5 --operator above --value 2.0 --severity error`, `rfabric metric-alert-rule ls`, `rfabric metric-alert-rule update <rule-id> --enabled=false` |
| Chat routing rules | `rfabric chat-routing-rule ls`, `rfabric api post /api/chat-routing-rules/<rule-id>/test` |
| Slack bot token (user's own terminal) | `rfabric integration-connection install <connection-id> --data -` with `{"accessToken": "xoxb-..."}` on standard input |
