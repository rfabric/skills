# Experiment tracker (Weights & Biases)

Read this when the user's training command logs to Weights & Biases (W&B), or they want their runs, checkpoints, evaluations, model versions or dataset versions on rFabric to appear in their W&B team. It carries the tracker connection (connect, verify, replace the key, disable, revoke), the attachment on a LaunchTemplate or a launch, what the training command receives, the link from a run to its W&B page, and the mirror rules through which rFabric copies its own records into W&B. Importing a W&B project into rFabric is `external-training-run`.

- A **tracker connection** is an IntegrationConnection (`intconn_...`) with `category` `experiment_tracker` and `provider` `wandb`, the one provider. Its `config`: `baseUrl`, the W&B API host (`https://api.wandb.ai` for W&B's hosted service, or a dedicated or self-managed host, https only); `entity`, the W&B team (or the key user's own entity) that receives the runs; optional `cloudRegion`, where that host stores data, written as rFabric Regions write theirs (`eu-west-2`). `ownerScope` `organization` lets every workspace of the organization use it; `workspace` only its own.
- The W&B API key is kept in rFabric's secret store. No read returns it, and it is never in a run, its config, a log line or an export.
- A **tracker attachment** is a LaunchTemplate or TrainingRun naming a tracker connection in `experimentTrackerConnectionId`. rFabric hands W&B's settings and the key to the training command of every attempt of such a run; the training command's own W&B calls then write to that run's W&B page while it trains.
- A **mirror rule** (`mirr_...`) makes rFabric itself copy records of one workspace into one W&B project through a tracker connection: training runs, checkpoints, evaluations, model versions, dataset versions, as they change. A **mirror record** (`mrec_...`) is the state of one copied entity under one rule. rFabric stays the record: nothing done in W&B changes rFabric, and a failed copy never fails, delays or changes the run, evaluation or model it copies.
- The SDK `rfabric-sdk` writes nothing to a tracker. A run trained elsewhere and reported to rFabric (`external-training-run`) reaches W&B through a mirror rule with training runs.

## Permissions

| To | Permission | Built-in roles |
| --- | --- | --- |
| read tracker connections | `integration:read` | member, operator, admin, owner |
| connect W&B, verify | `integration:create`, `integration:verify` | operator, admin, owner |
| disable | `integration:disable` | operator, admin, owner |
| change `config` (`integration-connections.update`) | `integration:read` and write access to the connection's workspace | member, operator, admin, owner |
| replace the key, revoke | `integration:rotate`, `integration:revoke` | admin, owner |
| attach a connection to a template, a launch or a run | `training:attachTracker` | member, operator, admin, owner |
| read mirror rules and mirror records | `mirrorRule:read` | member, operator, admin, owner |
| create, change, delete a mirror rule; backfill | `mirrorRule:manage` | operator, admin, owner |

Changing a template also needs `training:configure` (admin, owner). Detaching (`null`) needs no `training:attachTracker`.

## 1. Find or connect W&B

`integration-connections.list` with query `organizationId` and `category` `experiment_tracker`. A connection the workspace can use is `verified` and either `ownerScope` `organization` or `ownerScope` `workspace` with this `workspaceId`: go to step 3.

None: the user connects W&B. The API key is a secret: it never enters this conversation, so you do not call `integration-connections.create` for a tracker connection.

```text
Your turn - W&B, then the rFabric app (about 5 minutes)
Why: rFabric uses a W&B API key for your runs' training commands, to copy records into W&B and to import W&B projects; the key is a secret and never enters this conversation.
Who: an admin of the W&B team, and an rFabric organization owner, admin or operator.

1. In W&B, open the team's settings, create a service account under Service accounts, and copy its API key.
   A team service account uses no seat and keeps working when people leave; a personal key works too.
2. In rFabric: Integrations > Experiment tracking > Weights & Biases > Connect W&B.
   Host: https://api.wandb.ai, or your W&B host. Cloud region: where that host stores data
   (required when the workspace has a residency pin or allowed regions).
   Team: the W&B team. Available to: every workspace, or one.
   API key: paste the key, then Connect.
3. The connection page shows Verified, or Failed with W&B's own message.

Creates: a W&B service account, and in rFabric a tracker connection holding its key.
Undo: Revoke on the connection page, then delete the service account in W&B.
Bring back: the connection id at the end of the page address (intconn_...).
```

From a terminal instead (the user's own, with the key in `WANDB_API_KEY`; the key goes on standard input, never in a flag):

```text
jq -n --arg key "$WANDB_API_KEY" '{organizationId: "<org id>", workspaceId: "<workspace id>", ownerScope: "organization", category: "experiment_tracker", provider: "wandb", displayName: "W&B <team>", config: {baseUrl: "https://api.wandb.ai", entity: "<team>"}, accessToken: $key}' | rfabric integration-connection create --data -
```

It prints the connection, `pending`, and no credential. Then verify it (step 2).

## 2. Verify

`integration-connections.verify` with `pathParameters` `id` (the app's Connect verifies by itself). In this order:

1. The egress check: the host of `baseUrl` must be on the organization's active egress allowlist, when it has one with domains; with a residency pin on the workspace, `cloudRegion` must equal the pinned Region's `cloudRegion`; with allowed Regions on the workspace, one of them must have that `cloudRegion`. A missing `cloudRegion` fails both residency checks. A refusal answers 403 `egress_refused`, calls nothing and leaves the connection as it was (Problems). Rules and audit: `data-governance`, step 7.
2. W&B checks that the key can write to `entity`: `status` `verified`, `healthStatus` `healthy`, `lastVerifiedAt` set; or `failed` with W&B's own message in `verificationError`.

A connection is `pending` after create, after a key replacement and after its `config` changed (`integration-connections.update` takes the whole `config`), until verified again. Done when `integration-connections.get` shows `verified`.

## 3. Attach it

- **On the template**: `launch-templates.update` (or `launch-templates.create`) with `experimentTrackerConnectionId` the connection; `null` detaches. Every run launched from the template is attached unless its launch says otherwise.
- **On one launch**: `training-orchestration.launch-templates-launch` and its preview take `experimentTrackerConnectionId`. Left out: the run takes the template's. An id: another usable connection. `null`: no tracker for this run; send `null` itself, a missing field means the template's. `training-runs.create` takes the field the same way.
- The run keeps the id it started with: `training-runs.update` refuses the field. Read it as `experimentTrackerConnectionId` on `training-runs.get`.
- `training-runs.retry` carries the run's attachment to the new run without checking it again: a connection disabled since then leaves the retried run without W&B, not refused.
- A connection that is not `verified`, of another category, or outside the workspace and its organization is refused at the call (Problems).

## 4. What the training command receives

Right before node 0's training command starts, on every attempt, rFabric reads the connection again, runs the egress check (in the egress audit as operation `attachment`) and reads the key. The variables go on node 0's training container only. They are not in `defaultConfig.env` and are never stored on the run.

| Variable | Value |
| --- | --- |
| `WANDB_API_KEY` | the connection's key, shown as `***` in attempt logs |
| `WANDB_BASE_URL`, `WANDB_ENTITY` | `baseUrl`, `entity` |
| `WANDB_PROJECT` | the workspace's slug |
| `WANDB_RUN_ID` | the TrainingRun id (`run_...`) |
| `WANDB_RESUME` | `allow` |
| `WANDB_RUN_GROUP` | the Experiment's name |
| `WANDB_JOB_TYPE` | `training` |
| `WANDB_NAME` | the run's name, else its id |
| `WANDB_TAGS` | the run's tags, comma-separated; absent when the run has none |

- **One W&B run per TrainingRun.** An attempt rFabric retries after a lost machine, and a run continued from its checkpoint, carry the same run id with resume allowed, so W&B continues the same run. A multi-node run writes from node 0; every other node gets only `WANDB_MODE=disabled`, so its W&B calls do nothing.
- **The training command decides.** `wandb.init()` reads these variables. Check the user's training command: it should turn W&B on when `WANDB_API_KEY` is set and off when it is not, and must not pass its own project, entity, run id or name, or it writes elsewhere. LeRobot's `lerobot-train` needs `--wandb.enable=true` with `--wandb.project`, `--wandb.entity` and `--wandb.run_id` from the variables (its own project default is `lerobot`).
- **No W&B for an attempt.** Connection not `verified` (disabled, revoked, failed), or the egress check refuses: the training command starts without the variables, and the attempt log says `no tracker environment:` with the reason (`connection_not_verified`, `egress_refused`). rFabric unreachable after three tries over 30 seconds: `tracker environment unavailable`. Either way the run trains to its own outcome.

## 5. The run's W&B page

`trackerRunUrl` on `training-runs.get`, the run's W&B page, from the first that applies: the tracker attachment (the workspace slug's project); an import from W&B (`external-training-run`, the project it came from); a mirror record (the project of the rule that mirrored it last). The page is `https://wandb.ai/<entity>/<project>/runs/<run id>` for W&B's hosted service, `<baseUrl>/<entity>/<project>/runs/<run id>` for any other host; null for a run with none of the three. It is derived without calling W&B: it stays after the connection is revoked, and the page is empty when the training command never logged. The app shows "Open in tracker" on the run page; `rfabric training-run get` prints `trackerRunUrl`. It is not in the run's exports.

## 6. Mirror rules

A rule copies from now on what its record kinds name; what exists already arrives by a backfill. The agent can create one (no secret is involved); the user can too, in the app: Integrations > Experiment tracking > Weights & Biases > the connection > Mirror rules > Add rule. Before creating, say what leaves rFabric (the record kinds, the files by file mode, media), to which W&B team (`entity`) and project, and that W&B bills what it stores.

`mirror-rules.create`:

```json
{
  "workspaceId": "wks_...",
  "integrationConnectionId": "intconn_...",
  "displayName": "Humanoid runs",
  "recordKinds": ["trainingRun", "checkpoint", "evaluation", "registry"],
  "scope": {},
  "project": "humanoid-r-d",
  "fileMode": "metadata",
  "mediaEnabled": false,
  "computePoolId": null
}
```

| Field (app label) | Rule |
| --- | --- |
| `integrationConnectionId` | a `verified` tracker connection of the workspace or its organization; it cannot change later (create another rule) |
| `recordKinds` (Records) | at least one, each once: `trainingRun` (Training runs), `checkpoint` (Checkpoints), `evaluation` (Evaluations), `registry` (Model registry), `dataset` (Datasets); what each copies is step 7 |
| `scope` (Experiments, Tags) | `{}`, the default: the whole workspace. `experimentIds` and `tags` narrow by the training run behind the record: its Experiment is listed, it carries one of the tags. Dataset versions are never narrowed; an evaluation or model version with no training run behind it is copied only by a rule with `{}`. An empty list is refused |
| `project` (W&B project) | 1 to 128 characters; default the workspace slug, the project an attached training command writes to. An attached run whose rule uses the same connection and that project is written by its training command while it trains, and the rule adds the rest when it ends; under any other project the rule copies the whole run there as a second W&B run |
| `fileMode` (Files) | how the files of checkpoints, model versions and dataset versions travel (step 7): `metadata` (Metadata only, the default), `reference` (References), `copy` (Copies) |
| `mediaEnabled` (Copy run media) | run media become image and video panels at their step; default false |
| `computePoolId` (Runs on) | null: rFabric's platform pool. A self-hosted pool of the organization or the rule's workspace whose `taskTypes` include `experimentTracker.mirror` (`compute-setup`): for a W&B host only the user's own network reaches |

- On create, and when a `disabled` rule is set `active` again, the connection must be `verified` and the egress check runs (in the egress audit as operation `mirror`); every copy checks it again before it writes. Rules and audit: `data-governance`, step 7.
- **One active rule per W&B project and record kind** in a workspace: no two `active` rules of the workspace copy the same record kind to the same W&B host (of `baseUrl`), `entity` and `project`, whichever connection each uses, so two rules never write the same W&B run. A second answers 409 `CONFLICT` naming the first in `details.mirrorRuleId`, with the kinds both take in `details.recordKinds`, and stores nothing: on create, and on an update that leaves the rule `active` (setting it `active` again, or changing its `project` or `recordKinds`). Rules with different record kinds can share a project. Before creating, read the workspace's active rules (`mirror-rules.list` with query `workspaceId` and `status` `active`).
- Change: `mirror-rules.update` with any field above but `workspaceId` and `integrationConnectionId`, or `status` `disabled` / `active`. A disabled rule copies nothing more: a copy already queued finds it disabled and leaves its record `stopped`.
- Delete: `mirror-rules.delete` removes the rule and its mirror records. What is in W&B stays.

**Backfill**: `mirror-rules.backfill` (rule `active`, connection `verified`) answers 202 with an Operation. It copies every entity the rule covers whose record is not `mirrored`, oldest first, four at a time; a run still waiting to start, or written by its training command and not ended, waits for its own trigger. Before the call, say that it copies everything of those kinds already in the workspace, which can be many records and, under `copy`, many bytes. Follow `operations.get`: `progress` `current` of `total` tasks; it ends `succeeded` with `result` `submitted` and `mirrored`, `failed` with `error` (a copy task that broke, or compute refused the tasks), or `cancelled` (`operations.cancel`). A copy that W&B refused does not fail the backfill: when `mirrored` is below `submitted`, read the `failed` records (step 8). A backfill again copies only what is still missing.

## 7. What a rule copies

| Record kind | Copied when | In W&B |
| --- | --- | --- |
| `trainingRun` | the run reaches `running` and each status change after; every 60 seconds while it trains; a queued run waits | one W&B run, id the TrainingRun id, its name, notes and tags (plus `cancelled` for a cancelled run), group the Experiment's name, job type `training`. Config: the parameters at the top level, rFabric's facts under the key `rfabric` (training image, code version, CI build, template, dataset versions, simulation asset versions, base model, retry and resume links, the run's app page). History: every metric point at its rFabric step, late and out-of-order points included. Summary: `metricSummaries`. State: Finished for `completed`, Failed for `failed` and `cancelled`. The attempt logs as one file, rfabric-attempt.log, once the run ends; media with `mediaEnabled`; dataset versions, simulation asset versions and the base model as input artifacts |
| `checkpoint` | registered, promoted | a version of the artifact named after the run id, type `model`, logged by the run: metadata `step`, `epoch`, `metrics`, `contentHash`, `storageState`; aliases `step-<n>`, `latest` (the highest step) and `best` (the run's `bestCheckpoint`) |
| `evaluation` | the job `completed`; a later report version (a re-evaluation) | one W&B run, id the job id, job type `evaluation`, group the Experiment of the subject's training run, else the protocol slug. Config: protocol id and version, target matrix, episode selection, plan hash. Summary: the report (primary result, metric summaries, gates, conclusion, run counts, safety violations) and each comparison's deltas and significance. The table `evaluationRuns`, one row per run with a link to it; the report as the file evaluation-report.html; the subject as input artifact |
| `registry` | the model promoted, evaluated, approved, superseded, deployed, deprecated or archived; a release published to an artifact channel | the checkpoint's artifact version (a model without one: a version from its weight manifest) linked into the Registry collection named after the model's name, with aliases its version, its status and `channel-<name>` per channel; description the model card; its lineage as the files lineage.json and lineage.md |
| `dataset` | the dataset version finalized | an artifact of type `dataset` named after the version, alias its version label |

Training runs whose training command writes them (step 6, `project`) get no history from the rule: in flight it writes nothing; once the run ends it adds the `rfabric` config, the inputs, the final state and the waiting checkpoints. A simulation asset version a run used becomes an artifact of type `sim-asset` with a manifest only.

Files, by `fileMode`:

| File mode | What reaches W&B | Falls back to the manifest when |
| --- | --- | --- |
| `metadata` | a manifest per version: ids, file names, sizes, SHA-256, link to rFabric. Always possible | - |
| `reference` | a reference to each object in the workspace's own bucket; the bytes stay there | the bytes are not in a storage connection of the workspace (rFabric stores them) |
| `copy` | the bytes, each checked against its SHA-256 on the way; W&B bills their storage; counted in `copiedBytes` | storage refuses the read. A file whose SHA-256 differs fails the record and copies nothing |

A fallback still ends `mirrored`, with the reason in `lastError`.

## 8. Mirror status

`mirror-records.list` with query `mirrorRuleId`, `entityId`, `entityType` or `status`; one record by id with `mirror-records.get`. Per record:

- `status`: `pending` (a copy is queued), `mirroring`, `mirrored`, `failed`, `stopped` (its rule is disabled or its connection is not `verified`).
- `lastMirroredAt`; `lastError` (W&B's message on `failed`, a file fallback reason on `mirrored`); `attemptCount` (failed copies in a row); `ingestSequence` (training runs: how far the history is copied); `copiedBytes`.
- `trackerUrl`, the W&B page: the run page for a training run or an evaluation; the artifact version page for a checkpoint, model version, dataset version or simulation asset version; null until W&B holds a version.

Counts per status for one rule: `mirror-records.list` with query `mirrorRuleId`, `count` `true` and `groupBy` `status`. `copiedBytes` on the rule is the total of its records.

In the app: the connection page's Mirror rules show each rule's counts, bytes copied and last error; a rule's page lists its records by status, with Backfill. The run, evaluation and model pages have a Tracker mirror section, one row per rule: its state, when it last copied, the bytes, the error, and "Open in tracker" (run, evaluation) or "Model version in tracker" (model).

A `failed` record is copied again at the next trigger of its entity or by a backfill. At the fifth failure in a row the rule's creator gets a notification that opens the connection page. Stopped records copy again once their rule is `active` and the connection `verified`: run a backfill.

## 9. Replace the key, disable, revoke

- **Replace the key** (the user's turn): on the connection page, Replace key; or in their own terminal `printf '%s' "$WANDB_API_KEY" | rfabric integration-connection rotate-credential <connection id> --access-token-stdin`. The connection is `pending` until `integration-connections.verify` passes; until then attempts start without W&B, and a copy that comes due stops and leaves its record `stopped`.
- **Disable**: `integration-connections.disable` keeps the key and hands it to no training command, copy or import. A disabled connection cannot be verified or given a new key: to use W&B again, connect again, and create the mirror rules again on the new connection.
- **Revoke**: `integration-connections.revoke` deletes the key for good.
- Before either, say: attached runs keep training, without W&B from attempts that start a minute or more later; a training command already running keeps its variables; every mirror record of the connection's rules turns `stopped`; an import stops at its next batch; what is in W&B stays there.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `egress_refused` (403) on verify, on `mirror-rules.create` or on setting a rule `active`; `details.governingRule` | `egressAllowlist`: the host of `baseUrl` is not on the allowlist. `governance.residencyRegionId`: `cloudRegion` is missing or differs from the pinned Region's (`details.residencyCloudRegion`). `governance.allowedRegionIds`: no allowed Region has that `cloudRegion`. W&B's hosted service stores data in North America | add the host's domain (`data-governance`, step 7), use a W&B host in the required region, or change the workspace rule; then repeat |
| `tracker_unavailable` (503) | W&B did not answer within 10 seconds, or answered 429 or 5xx; the connection is unchanged | verify again in a moment |
| `egress_check_unavailable` (503) | rFabric could not read the allowlist or the residency settings | repeat in a moment |
| `failed`, `verificationError` names W&B's message | W&B refused the key, or the key's user is not `entity` and not in that team | replace the key (step 9), or fix `entity` with `integration-connections.update` |
| `VALIDATION_ERROR` (422) on create, `details` `field` names the field | `config.baseUrl` not https or with a query; the `config` `entity` missing or with spaces; `accessToken` missing or not 8 to 1024 characters | fix the field |
| `VALIDATION_ERROR` (422) on verify or a key replacement | the connection is `disabled` or `revoked` | connect again (step 1) |
| `permission_denied` (403), `details` `action` `attachTracker` | the user cannot attach a connection | an organization admin grants `training:attachTracker`, or launch without an id |
| `VALIDATION_ERROR` (422), `details` `field` `experimentTrackerConnectionId`, `details` `reason` | `connection_not_found` (none of the workspace or its organization), `connection_not_experiment_tracker`, `connection_not_verified` (`details` `status`) | pick a connection from step 1, or verify it |
| attempt log `no tracker environment:` | the connection was disabled, revoked or not verified, or the egress check refused, after the launch | step 2 or 9; retry the run if W&B matters for it |
| `trackerRunUrl` set, W&B page empty | the training command did not log to W&B, or logged to its own project or run id | step 4, The training command decides |
| `VALIDATION_ERROR` (422) on `mirror-rules.create` or `mirror-rules.update`, `details.issues[].path` | `integrationConnectionId`: the connection is not `verified` or not a tracker connection; `recordKinds`: empty, repeated or unknown; `scope.experimentIds`: empty or an Experiment of another workspace; `computePoolId`: not a self-hosted pool of the organization that runs `experimentTracker.mirror`; an empty path: a field that cannot be sent (`integrationConnectionId` on update) | fix the field; verify the connection first (step 2) |
| `NOT_FOUND` (404) on `mirror-rules.create` | the connection does not exist, or belongs to another workspace | pick a connection from step 1 |
| `CONFLICT` (409) on `mirror-rules.create` or `mirror-rules.update`, `details.mirrorRuleId`, `details.recordKinds` | another `active` rule of the workspace already copies those record kinds to the same W&B host, team (`entity`) and project (step 6); nothing was stored | drop those kinds from `recordKinds` (the rule `details.mirrorRuleId` names copies them already), pick another `project`, or disable or change that rule first |
| `INVALID_STATE_TRANSITION` (409) on `mirror-rules.backfill` | the rule is `disabled` | set it `active`, then backfill |
| `CONFLICT` (409) on `mirror-rules.backfill`, `details.operationId` | a backfill of the rule is already queued or running | follow that Operation |
| record `failed`, `lastError` with W&B's message | W&B refused the write (the key lost access to `entity` or the project, a W&B limit) or did not answer | fix the cause (step 9 for the key), then backfill; a rate limit needs no action, the copy waits and retries |
| record `stopped` | the rule is `disabled`, or the connection is not `verified` | set the rule `active` or verify the connection, then backfill |
| record `mirrored` with `lastError` | the files fell back to the manifest (step 7, Files) | under `reference`, keep the bytes in a storage connection; nothing else to do |
| `trackerUrl` null on a checkpoint or model record | W&B holds no version of it yet | wait for its record to be `mirrored` |

## The rfabric CLI

| Step | CLI |
| --- | --- |
| List | `rfabric integration-connection ls -f category=experiment_tracker` |
| Connect (user's own terminal) | the `jq ... \| rfabric integration-connection create --data -` block of step 1 |
| Verify | `rfabric integration-connection verify <connection id>` (exits 1 unless `verified`) |
| Replace the key (user's own terminal) | `printf '%s' "$WANDB_API_KEY" \| rfabric integration-connection rotate-credential <connection id> --access-token-stdin` |
| Disable, revoke | `rfabric integration-connection disable <connection id>`, `rfabric integration-connection revoke <connection id>` |
| Attach to a template | `rfabric launch-template create --slug <slug> --data @template.json --experiment-tracker-connection <connection id>`, `rfabric launch-template update <template id> --experiment-tracker-connection <connection id>` or `--no-experiment-tracker-connection` |
| Attach to one launch | `rfabric training run <template slug or id> --experiment <experiment id> --experiment-tracker-connection <connection id>`, or `--no-experiment-tracker-connection` for none |
| The W&B page | `rfabric training-run get <run id>` prints `trackerRunUrl` |
| Mirror rules | `rfabric mirror-rule ls` (columns `NAME`, `STATUS`, `PROJECT`, `FILE MODE`, `POOL`, `COPIED BYTES`), `rfabric mirror-rule get <mirror rule id>` (`computePoolId` prints `Platform` for rFabric's pool) |
| Create, change | `rfabric mirror-rule create --data @rule.json [--compute-pool <pool id>]`, `rfabric mirror-rule update <mirror rule id> --field status=disabled`, `--compute-pool <pool id>` or `--compute-pool platform` |
| Backfill | `rfabric mirror-rule backfill <mirror rule id> [--wait] [--timeout 30m]`; with `--wait` it prints the progress in tasks, then how many of the submitted entities were mirrored; exits 0 started or succeeded, 8 the wait timed out, 9 failed or cancelled, 6 on a 409; without `--wait`: `rfabric operation follow <operation id>` |
| Mirror records | `rfabric mirror-record ls [--mirror-rule <mirror rule id>] [--entity <entity id>] [--status failed]` (columns `STATUS`, `ENTITY TYPE`, `ENTITY`, `INGEST SEQUENCE`, `LAST MIRRORED`, `COPIED BYTES`, `LAST ERROR`, `TRACKER LINK`), `rfabric mirror-record get <mirror record id>` (prints `trackerUrl`), `rfabric mirror-record count-by status --mirror-rule <mirror rule id>` |
