---
name: experiment
description: >-
  Training work organized and compared - an Experiment that groups TrainingRuns around one hypothesis, follow-up runs that change one parameter, a parameter sweep rFabric runs for you, a ranked comparison, and a recorded conclusion. Use when asked to create an experiment (or one from a template), launch a follow-up or ablation run, run, pause or cancel a parameter sweep (grid, random, list or Bayesian), compare, diff, filter or group runs by a parameter or metric, rank runs by a metric, see which parameters matter, review the workspace's training portfolio, or conclude or archive an experiment. Not for the first launch of a training command - that is `training-run`.
---

# Organize and compare training work

The user ends up with an Experiment (`exp_...`): the TrainingRuns (`run_...`) that test one hypothesis, a comparison that says which run is better and why, and a recorded conclusion. Other entities: ExperimentTemplate (`extpl_...`, a starting point with required tags and a hypothesis outline), ComparisonGroup (`cmpg_...`, a named set of runs inside one Experiment), LaunchTemplate (`ltpl_...`, the recipe runs are launched from), SweepDefinition (`swpd_...`, a parameter sweep: rFabric launches its member runs from one LaunchTemplate).

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Create the Experiment | agent | `experiments.list`, `experiments.create` or `experiments.from-template` | none |
| 2 | Launch a follow-up run with one change | agent | `training-runs.get`, `launch-templates.get`, `training-orchestration.launch-templates-launch`, `training-runs.diff` | the run itself: follow it with `training-run` |
| 3 | Group runs (optional) | agent | `experiments.comparison-groups`, `training-orchestration.training-runs-assign-group` | none |
| 4 | Compare | agent | `training-runs.list`, `experiments.leaderboard`, `experiments.compare`, `training-runs.diff`, `experiments.parallel-coordinates` | none |
| 5 | Conclude | user decides, agent records | `experiments.conclude` | the user's decision |
| 6 | Archive | agent | `experiments.archive` | none |

Each step stands alone: a user who only wants a comparison starts at step 4. A parameter sweep has its own section (Sweep, below).

## Before you start

- **Permissions**: reading and every comparison need `training:read`. Creating, concluding, archiving, grouping, defining and starting a sweep, and launching need `training:launch` and write access to the workspace. The built-in roles member, operator, admin and owner carry both. Cancelling a sweep also needs `training:cancel` (operator, admin, owner).
- **Needs**: a LaunchTemplate and at least one run to follow up on or compare: `training-run`. Runs trained outside rFabric join an Experiment through `external-training-run`.
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| The hypothesis, in one sentence | it says what a comparison must show | propose one from their request |
| The metric that decides | the comparison ranks by it | list the series names of one run with `training-runs.chart-metrics` and propose the main one |
| Whether higher or lower is better for it | ranking, the best checkpoint and sweeps follow it | read the run's `metricSummaries` (`training-runs.get`): each series shows the `direction` in force; ask only when it looks wrong |
| The one thing a follow-up changes | one change keeps the comparison readable | from their request |
| Winner and decision (step 5) | the conclusion is theirs | propose both from the comparison |

## Decisions

How runs are ranked (step 4). Every ranking follows the metric's direction, resolved per series: the Experiment's `metricDirections` entry, else the one direction the LaunchTemplates of its runs declare, else `lower_is_better` for a series whose name ends in `loss` and `higher_is_better` for any other.

| Option | Choose when | Consequence |
| --- | --- | --- |
| `experiments.leaderboard`, `mode` `best` (recommended) | the best point of training counts (lowest validation loss, highest success rate) | each run's minimum or maximum by direction, best first |
| `experiments.leaderboard`, `mode` `final` | the value at the end of training counts | each run's last value, best first |

A direction that is wrong for the user's metric (a series named `loss` where higher is better) is set once on the Experiment: `experiments.update` with `metricDirections`, for example `{"success_rate": "higher_is_better"}`; the values are `higher_is_better` and `lower_is_better`, and the map replaces the previous one. Say before the call that the best checkpoint of every run in the Experiment follows it.

## Steps

### 1. Create the Experiment

Look first: `experiments.list` with query `workspaceId` and `q` (full text over name, description and hypothesis). Archived Experiments appear only with `includeArchived` true.

- **Plain**: `experiments.create` with `workspaceId`, `name`, `hypothesis`, and optionally `description`, `tags`, `projectId`, `missionIds`, `taskIds`, `metricDirections`. Runs created in the Experiment copy its Mission and Task links.
- **From a template**: pick one from `experiment-templates.list` (query `workspaceId`), then `experiments.from-template` with `workspaceId`, `templateId`, `name` and optionally `hypothesis`, `description`, `tags`. The Experiment gets your tags plus the template's default tags and its promotion criteria; without `hypothesis` it gets the template's hypothesis outline. Every tag in the template's `requiredTags` must be among the result.
- **A template for the team**: `experiment-templates.create` with `workspaceId`, `name`, `requiredTags`, `defaultTags`, `hypothesisStructure`, `defaultPromotionCriteria`.

**Done when** `experiments.get` returns the Experiment with `status` `active`.

### 2. Launch a follow-up run with one change

A follow-up is a launch from the same LaunchTemplate, in the same Experiment, on the same data, with one parameter changed.

1. Read the parent: `training-runs.get` gives `launchTemplateId`, `experimentId`, `config`, `computeConfig`, `datasetVersionIds`, `simAssetVersionIds`, `inputTrainingRunOutputIds`, `baseModelId`, `codeVersion`, `experimentTrackerConnectionId` (its Weights & Biases attachment, null without one) and, for a run a pipeline launched, `ci`.
2. Read the template: `launch-templates.get` gives `defaultConfig`, `defaultComputeConfig`, `guardrails` and `requiredTags`. The parent's overrides are the keys whose value in `config` (or `computeConfig`) differs from the template's defaults. A parent that ran a pipeline's training image has `computeConfig.image` among them.
3. Launch with `training-orchestration.launch-templates-launch`: the parent's `experimentId`, `datasetVersionIds`, `simAssetVersionIds`, `inputTrainingRunOutputIds` and `baseModelId`, the parent's overrides plus the one change in `configOverrides`, and `tags` holding the template's `requiredTags`. When the parent's overrides hold `image`, also send the parent's `codeVersion` as `codeVersion`; without it the follow-up records no code version. When the parent's `experimentTrackerConnectionId` differs from the template's, send the parent's (`null` included) so both runs log to the same place; an id needs `training:attachTracker` (`training-run`, its experiment tracker file). When an evaluation motivated the change, add the tag `evaluationJob=<evaluation job id>`. Preview the cost and tell the user before the call, as in `training-run`.
4. Prove the isolation: `training-runs.diff` with `leftRunId` the parent and `rightRunId` the follow-up must return exactly one entry in `changedParameters` (`key`, `left`, `right`), empty `datasetVersionDelta`, `simAssetVersionDelta` and `inputTrainingRunOutputDelta`, and the same `left` and `right` in `image` and `codeVersion`. More than one difference: say which, and ask whether to keep the run. `ci` differs when only one of the two was launched by a pipeline; that is no difference in what was trained.

- The changed parameter must be in the template's `allowedOverrideKeys`. Otherwise the launch is refused, and opening the key is a template edit by an admin (`training-run`).
- To train further from where the parent stopped, add `resumeFromCheckpointId` (a Checkpoint of the parent): `training-run`, Continue from a checkpoint.
- A parent without `launchTemplateId` was not launched from a template: its follow-up is recorded through `external-training-run`.
- Find the follow-ups of an evaluation later: `training-runs.list` with query `experimentId` and `tag` `evaluationJob=<evaluation job id>`.

### 3. Group runs

Use a ComparisonGroup to compare set against set: baseline against variant, or the seeds of one configuration.

1. `experiments.comparison-groups` with `pathParameters` `id` the Experiment and body `name`, optional `description` and `color`.
2. `training-orchestration.training-runs-assign-group` with `pathParameters` `id` the run and body `comparisonGroupId`. A run is in one group at a time: assigning replaces the previous group. The group must belong to the run's own Experiment.
3. Read back: `comparison-groups.list` with query `experimentId`; the runs of a group are `training-runs.list` with query `comparisonGroupId`.

### 4. Compare

Runs are compared by run field references: `config.<path>` (dot-separated keys into a run's `config`, for example `config.batchSize`), `metricSummaries.<series>.<statistic>` (statistic `last`, `min`, `max` or `mean`, for example `metricSummaries.val_loss.min`), `comparisonGroupId`, and `tags` (a run's tags sorted and joined with `,`). Every run read carries `metricSummaries`: per series `last`, `min`, `max`, `mean` and `direction`.

| Question | Operation | What it returns |
| --- | --- | --- |
| Which runs match, in which order | `training-runs.list`, query `experimentId`, `match` (repeatable, `<reference>:<operator>:<value>`, operator `eq`, `ne`, `gt`, `gte`, `lt`, `lte`; `<reference>:missing` for runs without a value), `sort` (`<reference>:asc` or `:desc`) | the runs, runs without the value last in both directions; read every page |
| How many runs per value, and how they did | `training-runs.list`, query `count` true, `groupBy` (`comparisonGroupId`, `tags` or `config.<path>`), optional `aggregate` (`metricSummaries.<series>.<statistic>`) | `count` and `groups` (`value`, null for runs without one, `count`, `aggregate` `mean`, `min`, `max`); list a group with `match` `<groupBy>:eq:<value>` |
| Which run is best on one metric | `experiments.leaderboard`, query `metric` (the exact series name), `mode` (`best` unless set), `limit` (100 unless set, at most 500) | rows with `rank`, `runId`, `name`, `status`, `metricValue`, `direction`, `datasetVersionIds`, `config`; best first, runs without the metric last |
| How the curves relate | `experiments.compare`, body `runIds` (1 to 100, any Experiment of this one's workspace), optional `series`, `tier` (`overview` 500 points per run and series unless set, `chart` 2000), `groupBy` (a run field reference) | `series`: per metric name the points of all runs (`runId`, `step`, `observedAt`, `relativeS`, `value`); `runs`: per run `finalMetrics`, `bestMetrics` (best by direction), `config`, `datasetVersionIds`, `codeVersion`, `baseModelId`; with `groupBy`, `groups`: per value its `runIds` and per series step buckets with `mean`, `min`, `max` and `runCount` |
| What differs between two runs | `training-runs.diff`, body `leftRunId`, `rightRunId` | `changedParameters`, `datasetVersionDelta`, `simAssetVersionDelta`, `inputTrainingRunOutputDelta` (`added` and `removed`, relative to the left run), and `left` and `right` of `codeVersion`, `baseModelId`, `image` (the training image, by digest) and `ci` (the build that launched the run, null when none did) |
| How parameters relate to outcomes across many runs | `experiments.parallel-coordinates`, body `runIds` (1 to 500, any Experiment), optional `parameters` (`config.<path>` references) and `metrics` (`metricSummaries.<series>.<statistic>` references) | `axes` and one row per run (`runId`, `name`, `status`, `comparisonGroupId`, `values` keyed by axis, `null` where the run has none); without `parameters` every scalar config value, without `metrics` the `last` of every series |

- Compare `completed` runs; a run still training ranks on its values so far, so name it as unfinished.
- A `metricValue` of `null` on every row means the metric name matches no series: copy the name from `training-runs.chart-metrics`.
- Give the user a table, not raw rows: run name, the changed parameter and its value, the metric with its direction, the difference to the baseline. Say how many runs were compared and which were left out and why. Two runs that differ in more than the tested parameter (check with `training-runs.diff`) do not prove the hypothesis: say so.
- For people, the app shows the same: the runs table at `https://app.rfabric.io/<organization slug>/<workspace slug>/training/runs?experiment=<experiment id>`, which takes `column`, `match` (each repeatable) and `groupBy` in its URL and saves a table as a view to share; and up to 100 runs overlaid at `.../training/runs/compare?runs=<run id>,<run id>&groupBy=<reference>`.
- Runs also land in Weights & Biases, grouped by the Experiment's name: a run with a W&B attachment in the project named after the workspace slug, a run a mirror rule copies in the rule's project (`training-run`, its experiment tracker file); each run's `trackerRunUrl` opens its W&B page. W&B compares only runs of one project. rFabric's comparison is the record: W&B holds a copy, and for an attached run only what its training command logged.

Where the workspace stands as a whole: `training-orchestration.portfolio` with `pathParameters` `workspaceId` returns `activeRuns`, `failedRuns`, `staleRuns`, `gpuHours`, `idleExperiments` (active Experiments untouched for over 30 days), `promotionThroughput`, `totalRuns`, `totalExperiments`. Idle Experiments are candidates for steps 5 and 6.

### 5. Conclude

The conclusion belongs to the user. Show the comparison, propose the winner and the decision in one sentence each, and wait for their answer.

`experiments.conclude` with `pathParameters` `id` and body:

```json
{
  "outcomeSummary": "Chunk size 20 lowered final validation loss from 0.041 to 0.033 on the same data.",
  "decision": "Adopt chunk size 20 as the template default; promote the checkpoint of the winning run.",
  "winningRunId": "run_...",
  "links": [{ "label": "Evaluation report", "url": "https://app.rfabric.io/open/evj_..." }]
}
```

- `outcomeSummary` and `decision` are required. `winningRunId` must be a run of this Experiment; `winningModelId` names the Model promoted from it, when there is one.
- The Experiment becomes `completed`. Concluding again overwrites the earlier conclusion: say so before a second call.

### 6. Archive

Before archiving, list what is still going: runs with `training-runs.list` (query `experimentId` and `status` `queued`, `provisioning`, `running`, `checkpointing`) and sweeps with `experiments.sweeps-list` (`status` `running` or `paused`). Archiving stops neither and they keep consuming compute: ask whether to cancel them first (`training-run`, and Sweep step 5).

`experiments.archive` sets `status` `archived`. The response carries `warning` beside `data`: the count of runs still active, also stored as `archiveWarning`. Runs, Checkpoints and Models are kept; the Experiment leaves the default list. Bring it back with `experiments.update` and `status` `active`.

## Sweep: search a parameter space

rFabric runs the sweep: it launches each member run from one LaunchTemplate with that member's values merged into `configOverrides`, keeps `maxConcurrentMembers` in flight, starts the next member when one ends, and stops at `memberLimit`. Every member is a launch: the template's guardrails, the GPU-hour budget and the workspace quota apply to each.

| Strategy | Choose when | Members |
| --- | --- | --- |
| `grid` | few parameters with few values each | every combination of the value arrays; more than `memberLimit` is refused |
| `random` | many parameters or wide ranges | `memberLimit` draws from `seed`; a parameter may be a range `{"min", "max", "scale"}` (`linear` or `log`) |
| `bayes` | the runs are expensive and the outcome metric is clear | members are drawn at random until 5 members have completed with an outcome; after that each member is proposed from the completed members' outcomes |
| `list` | the user names the exact combinations | the value arrays zipped, all of equal length; more than `memberLimit` is refused |

1. **Define**: `experiments.sweeps-create` with `pathParameters` `id` the Experiment and body `name`, `strategy`, `launchTemplateId` (a template of the Experiment's workspace), `parameterSpace` (each swept config key mapped to a value array or a range, for example `{"lr": {"min": 0.00001, "max": 0.01, "scale": "log"}, "chunkSize": [10, 20]}`; every key must be in the template's `allowedOverrideKeys`), `outcomeMetric` (the series a member is judged by, in its direction), `maxConcurrentMembers` (1 to 64), `memberLimit` (1 to 500), and optionally `sharedInputs` (the launch body without `experimentId`: `datasetVersionIds`, `configOverrides`, `computeOverrides`, `tags` with the template's `requiredTags`, and the rest), `seed`, and `earlyStop` (`afterStep`, `margin`: from that step on, a live member whose outcome trails the best member's value at the same step by more than `margin` is cancelled). The sweep is `draft` and launches nothing; give the user its id (`swpd_...`) and `outcomeDirection`.
2. **Tell the user the cost, then start**: preview one member's launch (`training-run`, step 4, with `sharedInputs` and one point of the space). The worst case is `memberLimit` x the member estimate (or the template's runtime cap x GPUs per member); at most `maxConcurrentMembers` x that per member at a time. Say both and wait for a yes. Then `experiments.sweeps-start`, only on a `draft` sweep: `running`, and the first members are launched at once.
3. **Follow**: `experiments.sweeps-get` for `status` and `refusedMembers` (`memberIndex`, `parameters`, `code`, `message`: a member whose own launch was refused, for example `budget_exceeded`; it counts against `memberLimit`); the members are `training-runs.list` with query `sweepDefinitionId`, each with `sweepMemberIndex` and, for `bayes`, `sweepProposalBasis` (the member indexes its proposal used). A member cancelled by `earlyStop` was cancelled by `sweepDefinition:<id>`, its reason naming the series, step, best value and margin. Report progress as members ended of `memberLimit` and the best outcome so far; the sweep is `completed` when the last member ended.
4. **Rank the parameters**: `experiments.parameter-importance` with query `sweepDefinitionId` and `outcomeMetric` returns `method`, `rankings` (`parameter`, `importance`), most influential first: how much the mean outcome (each member's `last` value) moves across the parameter's values; ranges are split into 4 bins. `tooSmall` true means fewer than 3 members are `completed`. Then compare the members as in step 4, `runIds` their ids.
5. **Pause, resume, cancel** (say first what each does): `experiments.sweeps-pause` (a `running` sweep) starts no new member and leaves running ones alone; `experiments.sweeps-resume`, only on a `paused` sweep, launches up to `maxConcurrentMembers` at once (a `draft` sweep is started, never resumed); `experiments.sweeps-cancel` cannot be undone, starts nothing more and cancels every member still going, as the user (`failedMemberCancels` lists a member whose cancel failed; rFabric retries it).

The app shows a sweep's members, parallel coordinates and parameter importance at `https://app.rfabric.io/<organization slug>/<workspace slug>/training/sweeps/<sweep id>?experiment=<experiment id>`.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `VALIDATION_ERROR` (422) with `requiredTags` in `details`, on `experiments.from-template` | a tag the template requires is missing | add the listed tags to `tags` |
| `VALIDATION_ERROR` (422) with `violations` in `details`, on the launch or `experiments.sweeps-create` | an override or a swept key the template does not open, or required tags missing | use an allowed key, add the tags, or have an admin open the key in the template |
| `sweep_member_limit_exceeded` (422) | a `grid` sweep has more combinations, or a `list` sweep more members, than `memberLimit` | raise `memberLimit` (at most 500) or drop values |
| `VALIDATION_ERROR` (422), `reason` `target_unavailable` in `details`, on `experiments.sweeps-start` | the template's compute target is disabled or failed; the sweep stays `draft` and nothing launched | `compute-setup`, then start again |
| `CONFLICT` (409) on start, pause, resume or cancel | the sweep's status does not allow it (start on a paused sweep, resume on a draft or running sweep, pause on a sweep that is not running, anything on a completed or cancelled one); start on a running sweep returns it unchanged | read `status` with `experiments.sweeps-get`; start a `draft` sweep, resume a `paused` one |
| `BAD_REQUEST` (400) naming a reference, statistic or operator | `match`, `sort` or `aggregate` uses one the run list does not know; `details` list the allowed values | use one of them |
| `UNKNOWN_GROUP_BY_FIELD` (400) | `groupBy` is not `comparisonGroupId`, `tags` or `config.<path>` | use one of those |
| `VALIDATION_ERROR` (422), message names the winning run | `winningRunId` is not a run of this Experiment | pick a run from `training-runs.list` with this `experimentId` |
| `VALIDATION_ERROR` (422), message names the comparison group | the group belongs to another Experiment | create the group in the run's Experiment |
| 422 on compare, parallel coordinates or diff | a run id does not exist, is in a workspace out of reach, or there are too many ids | re-read the ids with `training-runs.list`; stay within the limit |
| every `metricValue` is `null` | the metric name matches no series | take the exact name from `training-runs.chart-metrics` |
| `tooSmall` true | fewer than 3 members are `completed` | wait for more members |
| `IDEMPOTENCY_KEY_IN_FLIGHT` or `IDEMPOTENCY_KEY_REUSED` (409) on conclude | the same key is still running, or was used with another body | wait and read the Experiment, or send the changed body with another key |
| `warning` not `null` after archive | runs of the archived Experiment are still active | tell the user the count; cancel them or let them finish |
| 403 | `training:launch`, `training:read` or `training:cancel` is missing | an organization admin grants it |

## Done when

- [ ] `experiments.get` shows the Experiment with the hypothesis the user agreed to.
- [ ] For a follow-up: `training-runs.diff` against its parent shows exactly one changed parameter.
- [ ] The comparison names the metric, its direction, the mode, the runs compared and the runs left out.
- [ ] For a sweep: `experiments.sweeps-get` shows `completed` or the status the user chose, and the user has the parameter ranking or knows why there is none.
- [ ] For a conclusion: `experiments.get` shows `status` `completed` and `conclusion` with the summary, the decision and the winner the user confirmed.
- [ ] For an archive: `status` `archived`, and the user knows about every run and sweep still active.

## Next

- `model-release`: promote the winning run's Checkpoint to a Model.
- `evaluation-job`: evaluate the winner before it ships.
- `training-run`: change a template default the Experiment settled, or launch the next run.
- `alerting`: be told when a metric of a run in the Experiment breaks a threshold.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| List, create | `rfabric experiment ls [--search <text>] [--tag <tag>]`, `rfabric experiment create --field name=<name> --field hypothesis=<text>` |
| From a template | `rfabric experiment-template ls`, `rfabric experiment from-template --template <template-id> --name <name> [--hypothesis <text>] [--tag <tag>]` |
| Metric direction | `rfabric experiment update <experiment-id> --metric-direction success_rate=higher_is_better` (repeatable) |
| Follow-up run | `rfabric training run <template slug or id> --experiment <experiment-id> --config-overrides 'chunkSize: 20' --tag evaluationJob=<job-id>` (`--config-overrides` takes a JSON or YAML object; a parent on a pipeline's image: add `--image <image> --code-version <commit>`; a parent whose tracker attachment differs from the template's: `--experiment-tracker-connection <connection id>` or `--no-experiment-tracker-connection`) |
| Find follow-ups | `rfabric training-run ls -f experimentId=<experiment-id> -f tag=evaluationJob=<job-id>` |
| Filter, sort, columns | `rfabric training-run ls -f experimentId=<experiment-id> --match config.optimizer.lr:gte:0.003 --sort metricSummaries.val_loss.min:asc --column metricSummaries.val_loss.min` (`--match` and `--column` repeatable) |
| Count per value | `rfabric training-run count-by config.optimizer.lr -f experimentId=<experiment-id> [--aggregate metricSummaries.val_loss.min]` |
| Diff two runs | `rfabric training-run diff --left <run-id> --right <run-id>` |
| Leaderboard | `rfabric experiment leaderboard <experiment-id> --metric <series> [--mode final] [--limit 500]` |
| Compare curves | `rfabric experiment compare <experiment-id> --run <run-id> --run <run-id>` |
| Parallel coordinates | `rfabric experiment parallel-coordinates --run <run-id>,<run-id> [--parameter config.optimizer.lr] [--metric metricSummaries.val_loss.min]` |
| Group runs | `rfabric api post /api/experiments/<experiment-id>/comparison-groups --data '{"name":"baseline"}'`, `rfabric api post /api/training-orchestration/training-runs/<run-id>/assign-group --data '{"comparisonGroupId":"cmpg_..."}'` |
| Portfolio | `rfabric training-orchestration portfolio <workspace-id>` |
| Conclude | `rfabric experiment conclude <experiment-id> --outcome-summary "..." --decision "..." [--winning-run <run-id>] [--winning-model <model-id>]` |
| Archive | `rfabric experiment archive <experiment-id>` |
| Define a sweep | `rfabric sweep create <template slug or id> --experiment <experiment-id> --name <name> --strategy random --outcome-metric val_loss --max-concurrent-members 8 --member-limit 32 --range lr=0.00001:0.01:log --param chunkSize=10,20 [--shared-inputs @inputs.yaml] [--seed <n>] [--early-stop-after-step <step> --early-stop-margin <margin>]` |
| Run a sweep | `rfabric sweep start <sweep-id> --experiment <experiment-id>`, also `pause`, `resume`, `cancel` |
| Follow a sweep | `rfabric sweep ls --experiment <experiment-id>`, `rfabric sweep get <sweep-id> --experiment <experiment-id>` (the sweep, then one row per member with its outcome) |
| Parameter importance | `rfabric experiment parameter-importance --sweep <sweep-id> --outcome-metric <series>` |
