---
name: evaluation-definitions
description: >-
  Define what an evaluation measures and check whether its run count can clear a gate. Use to author, clone, version, publish or deprecate metrics, criteria, scenarios and protocols, test grading expressions (CEL), plan sample sizes, write or check rfabric.yaml evaluations, test-run a draft on representative or selected cases, share definitions or set a standing baseline. For simulation scenarios and suites use `simulation-suite`; for published evaluations use `evaluation-job`.
---

# Evaluation definitions

The user ends up with a published EvaluationProtocol version that an evaluation can run, with everything it pins:

| Entity | Id | What it is |
| --- | --- | --- |
| EvaluationMetric | `evm_...` | one measured quantity (a column of the scorecard) |
| EvaluationCriteria | `evc_...` | what counts as success, failure and a safety violation for one run; optional ordered stages |
| EvaluationScenario | `evs_...` | the conditions runs are sampled over, and the setup steps a person does before a run. A scenario that runs in simulation is written in `simulation-suite` |
| EvaluationProtocol | `evp_...` | the runnable composition: one criteria version, an optional scenario version, metric versions, how runs execute and are graded, how many runs, and the acceptance gates |

Every definition is a version of a `slug` with `status` `draft` (editable), `published` (frozen) or `deprecated` (retired). An id names one version.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Find a starting point | agent | `evaluation-protocols.list`, `evaluation-metrics.list`, `evaluation-criteria.list`, `evaluation-scenarios.list` | none |
| 2 | Agree the design | user, in this conversation | none | the user's answers |
| 3 | Create the drafts | agent | `evaluation-protocols.clone`, or `evaluation-metrics.create`, `evaluation-criteria.create`, `evaluation-scenarios.create`, `evaluation-protocols.create` | none |
| 4 | Test the expressions | agent | `evaluation-expressions.test` | none |
| 5 | Size the run count | agent | `evaluation-library.sample-size-guidance` | none |
| 6 | Test-run the protocol draft | agent | `evaluation-protocols.test-run` | the test-run job reaching a terminal status |
| 7 | Publish | agent | `evaluation-metrics.publish`, `evaluation-criteria.publish`, `evaluation-scenarios.publish`, `evaluation-protocols.publish` | none |
| 8 | Maintain, share, set a baseline | agent | see steps 8 to 10 | none |

Evaluations kept in the user's repository are entries of its rfabric.yaml: read [rfabric-yaml.md](rfabric-yaml.md) in this skill's directory.

## Before you start

- **Permissions** (read them from `introspect.whoami`):

  | Action | Permission | Built-in roles |
  | --- | --- | --- |
  | Create, edit, clone, new version, delete a draft, test expressions, set a standing baseline | `evaluationDefinition:author` | `owner`, `admin`, `operator` |
  | Publish, deprecate | `evaluationDefinition:publish` | `owner`, `admin` |
  | Share with the organization | `evaluationDefinition:promoteToOrg` | `owner`, `admin` |
  | Test-run a draft | `evaluationJob:launch` | `owner`, `admin`, `operator`, `member` |

  An `operator` can prepare every draft but cannot publish. Say so in the plan and name who publishes. A workspace can also restrict who publishes a `safety` criteria or a `safety` protocol to the roles in its setting `evaluation.safetyPublishRoles`.
- **Needs**: a Workspace (`workspace-setup`). For a test run: a subject to evaluate, a Checkpoint (`training-run`), Model (`model-release`) or Artifact (`artifact-build`). For a protocol that runs in simulation: its scenario, cells and suite (`simulation-suite`).
- **Ask the user**:

  | Input | Why | How to find it or default |
  | --- | --- | --- |
  | The task, and what a successful run looks like | becomes the criteria | their words; propose predicates and stages back |
  | What must hold for the evaluation to pass | becomes the acceptance gates | default: success rate of the primary metric at or above a value they name |
  | Where runs execute and who grades | fixes `executionMode` and `gradingMode` | Decisions, below |
  | How sure they need to be | fixes the run count | step 5 |

## Decisions

**Route**

| Option | Choose when | Consequence |
| --- | --- | --- |
| Registry: drafts created through operations (recommended to start) | a few definitions, edited in conversation or in the app's Builder | each definition is published on its own, in dependency order |
| rfabric.yaml: an `evaluations` entry in the user's repository | the team reviews changes in pull requests, and the check `rFabric` judges every pull request | one entry becomes criteria, protocol and, in simulation, scenario and suite; merging publishes them, and from then on they change only through the file (`definition_repository_managed`) |

**What the protocol fixes** (frozen at publish; a change means another version)

| Field | Options | Consequence |
| --- | --- | --- |
| `executionMode` | `real_robot`, `manual`, `replay`, `simulation` | `real_robot`: each run serves the subject Artifact's `inference_server` image from rFabric compute to a target robot (`remote-inference`), and a person grades the run later from its recording, one video per robot camera and the robot's joint state (`evaluation-grading`); `evaluation-job` can instead launch it by hand. `manual`: a person runs each rollout on a physical robot and records it (`evaluation-grading`); `replay` scores recorded episodes of a dataset version on compute; `simulation` launches only through a suite (`simulation-suite`) and needs `seeds` in `rolloutPlan` |
| `gradingMode` | `scripted`, `human`, `simulation_oracle`, `hybrid` | `scripted` grades from the recorded state with the criteria expressions (for a by-hand run: from the facts the person reports); `simulation_oracle` grades in simulation; `human` parks every run until a person grades it (`evaluation-grading`); `hybrid` accepts both |
| `protocolType` | one of ten, `smoke` to `deployment_acceptance` | `deployment_acceptance` is the gating type: a rollout's start gate asks for its passing report by default, and that report can approve a pending deployment (`deployment-rollout`); `smoke` and `regression` evidence expires under the retention budget |
| `resultVisibility` | `workspace` (default), `restricted` | `restricted`: only holders of `evaluationDefinition:publish` read runs, evidence and scores; everyone else sees the conclusion only |
| `reviewPolicy` | `blind`, `redundancy`, `redundancySamplePct`, `disagreementTolerance`, `agingThresholdHours` | human grading only: hide the subject from graders, ask several graders per run, send disagreements to an adjudicator |

## Steps

### 1. Find a starting point

List each kind with `query` `{"workspaceId": "wks_..."}`. The lists return the workspace's own definitions and the standard library together:

- Standard library rows have `isSystemManaged` `true` and `workspaceId` `null`. Protocols: one `standard-<type>` per `protocolType`, and robot starters tagged in `meta` (`robotTypes`, `starterTemplate`). Metrics such as `task_success` and `progress_score` are there too: pin them, do not redefine them.
- Library rows are read-only (edit, new version, deprecate: `FORBIDDEN` 403). Clone to change one.
- A row whose `ci` is not `null` is managed from a repository: change it through its rfabric.yaml ([rfabric-yaml.md](rfabric-yaml.md)).

Tell the user what exists and what you propose to start from.

### 2. Agree the design

Put the choices of Decisions and the open inputs of "Ask the user" to the user in one message, each with the default you would take from the starting point. Then state the plan: which definitions you will create or clone, who publishes, and whether a test run comes before publish.

### 3. Create the drafts

**Clone** `evaluation-protocols.clone` with body `{"workspaceId": "wks_..."}` returns a draft protocol in the workspace. It also copies the protocol's criteria, scenario and metrics into the workspace, with the same slug, version and status, and points the draft at the copies. To change a copied criteria, scenario or metric: create a draft version of the copy (step 8), edit it, then set the protocol draft's `criteriaId` and `criteriaVersion` (or `scenarioId` and `scenarioVersion`, or `metricRefs`) to it with `evaluation-protocols.update`.

**Derive criteria** before creating or editing a draft. Filter `evaluation-criteria.list` and `evaluation-protocols.list` by `taskId` or `missionId`. `evaluation-criteria.draft-structure` returns editable `stages` and `graph` without saving:

- `targetType: task`, `taskId` and `stagesFrom`: send `direct_subtasks` for one level, `leaf_subtasks` for leaves, `chosen_subtasks` with `taskIds` for a selection, or `final_outcome` for `stages: []`. For final outcome only, define goal predicates and grade the whole run.
- Generated stages follow tree order, with even weights, `taskRef` (Task id), `description` for the grader and null `successCondition`. Saving rejects duplicate references, non-descendants and selecting an ancestor with its descendant (422). A manual stage can omit `taskRef`.
- `targetType: mission`, `missionId`: required nodes follow the sequence, with a Task id in each `taskRef` and edges connecting consecutive nodes. Publish rejects references to missing or out-of-workspace Tasks (409). Every Mission protocol pins `human_intervention_count`; the service adds the standard metric if omitted. A successful Task can still have a safety violation: each attempt with `safetyPass: false` contributes one. A second pin for that slug returns 422 (`duplicate_metric_pin`). Keep exactly one pin.
- To retain matching stage keys and rules or node keys and required flags, supply `carryFromCriteriaId` for the same target. Match on `taskRef`, never a display name.
- When the structure differs, send the derived `stages` for a Task or `graph` for a Mission in the body of `evaluation-criteria.create-versions` on the published criteria id. Use `stages: []` for final outcome only. Without a body the service copies and validates the published structure; references to deleted or moved-out subtasks fail with 422 before you can edit the draft.

**Preview Mission scoring** with `evaluation-criteria.mission-score-preview`: `graph`, `recoveryPolicy`, `successPolicy`, `failurePolicy` (null for absent policies) and ordered `attempts` with `taskKey` and `success`. Check `chainResults`, `runScore` and `firstFailedTaskKey`. For 422 `details.reason: unknown_task`, use graph node keys, not Task ids. Preview writes no verdict. With `abortOnSafetyViolation` enabled in `failurePolicy`, no retry after an unsafe attempt counts, even with retry budget left.

CLI: `rfabric evaluation-criteria draft-structure --task-id <task-id>` or `rfabric evaluation-criteria draft-structure --mission-id <mission-id>`. Preview with `rfabric evaluation-criteria mission-score-preview --file preview.yaml`. To create a version with replacement `stages` or `graph`, use `rfabric evaluation-criteria versions <id> --file structure.yaml` (JSON or YAML; `-` reads stdin).

**Create** in dependency order: metrics, criteria, scenario, protocol. Every create needs `workspaceId`. A protocol body:

```json
{
  "workspaceId": "wks_...",
  "slug": "bench-pick",
  "name": "Bench pick and place",
  "protocolType": "capability",
  "targetType": "task",
  "criteriaId": "evc_...",
  "criteriaVersion": 1,
  "scenarioId": "evs_...",
  "scenarioVersion": 1,
  "metricRefs": [{ "metricId": "evm_...", "metricVersion": 1 }],
  "primaryMetric": "task_success",
  "executionMode": "real_robot",
  "gradingMode": "human",
  "rolloutPlan": { "minRuns": 45, "maxRuns": 45, "stoppingRule": "fixed", "seedPolicy": "fixed", "timeoutS": 600 },
  "statistics": { "ciMethod": "wilson", "confidenceLevel": 0.95, "paired": false },
  "acceptanceGates": [
    { "id": "success_rate", "name": "Task success rate", "metric": "task_success", "aggregate": "rate", "op": "gte", "value": 0.7, "blocking": true, "severity": "fail" }
  ]
}
```

Rules that are easy to miss:

- `primaryMetric`, `secondaryMetrics` and each gate's `metric` are slugs of metrics listed in `metricRefs`.
- For `rate` or `mean` inequalities, the whole confidence interval must clear the threshold. A passing estimate with an interval that straddles the threshold is `inconclusive`. Do not replace a gate with an equality check to make a smaller run count pass.
- `stoppingRule` `confidence` or `sequential` needs `targetCiHalfWidth`; `fixed` runs every run.
- `tierRuns` names tiers of the pinned scenario and never exceeds `maxRuns`.
- A scenario variable with `sampling` `grid` walks every combination and repeats: make `maxRuns` a multiple of the number of combinations.
- Criteria `stages`: unique `stageKey` and `order`; the `progressWeight` values sum to 1.0. Use `successCondition` `"true"` for a stage a person judges. A null rule is draft-only: publish returns 409 `stage_has_no_rule` with `stageKey`. Supply the actual rule, not a placeholder.
- `criteriaClass` is `performance` or `safety` and cannot change after publish.
- Scenario `setupInstructions` are the steps a person confirms before each by-hand run. Write them so an operator can follow them at the bench.
- A `scripted` protocol run by hand is graded from the facts the person reports after the rollout: keep every `state` path the criteria read answerable by someone who watched (placed or not, a count, a time).
- A `simulation` protocol needs `rolloutPlan` `seeds`: every scenario case runs once per seed (`simulation-suite`).
- `timeoutS` is the budget of one run. The cost estimate and the closing of stuck runs depend on it.

Edit a draft with the kind's update operation (`evaluation-protocols.update` and its siblings); remove one with its delete operation.

### 4. Test the expressions

Criteria predicates, stage conditions, scenario constraints and metric expressions are CEL. Each position reads only its own root:

| `kind` | Reads | Used by |
| --- | --- | --- |
| `runState` (default) | `state` | goal, failure and safety predicates, stage conditions, the metric expression |
| `scenario` | `vars` | scenario `constraints` and `heldOutConditions` |
| `graphEdge` | `state`, `task` | mission graph edges |
| `recoveryRule` | `task` | recovery rules |

`evaluation-expressions.test` runs up to 100 expressions against a sample context, through the evaluator that scores real runs:

```json
{
  "kind": "runState",
  "context": { "state": { "object_placed": true, "contact_events": [{ "force_n": 12.5 }] } },
  "expressions": [
    { "key": "placed", "expression": "state.object_placed == true" },
    { "key": "gentle", "expression": "size(state.contact_events.filter(e, e.force_n > 30.0)) <= 1" }
  ]
}
```

- Each result has `valid`, `errorStage` (`parse`, `roots` or `evaluate`), `error`, `value` and `verdict`. Show the user one line per expression.
- `state` has no fixed shape: it is what a run records (the facts a person reports for a by-hand run, what the replay or the simulation writes otherwise). Ask the user for a real example, or test against a recorded run: send `runId` and no `context` (`runState` only).
- A predicate that reads a path the run did not record counts as not satisfied. Guard optional fields with `has(...)`. A metric follows its `missingValuePolicy`.
- Wrap counts in `double()` before dividing. Limits: 4096 characters, comprehensions nested 4 deep.
- The same checks run when a definition is saved: a syntax error or an unknown root is refused with 422 and the position.

### 5. Size the run count

`evaluation-library.sample-size-guidance` is read-only. Send `confidenceLevel` and `minDetectableEffect` (optional `baselineRate`, `ciMethod`, `tierKeys`). `suggestedRuns` and `tierRuns` size the change the user wants to detect, not the number needed to pass a gate.

For a **Wilson rate gate**, also send `gate` with its exact `op` and `value`, the proposed **candidate** `requestedRuns` (exclude the baseline side), and optionally `targetCiHalfWidth`. Put the expected rate in `baselineRate` outside `gate`; state the assumption (default 0.5). For example:

```json
{
  "confidenceLevel": 0.95, "minDetectableEffect": 0.1, "baselineRate": 0.85,
  "gate": { "op": "gte", "value": 0.7, "requestedRuns": 45, "targetCiHalfWidth": 0.05 }
}
```

Read the returned `gate` separately:

| Field | What it tells the user |
| --- | --- |
| `bestBound`, `feasible` | At this count, can even perfect results clear the threshold? The best lower bound uses all successes for `gte` or `gt`; the best upper bound uses zero successes for `lte` or `lt`. |
| `minimumRuns` | Fewest runs that could clear the threshold with perfect results, not a practical budget. |
| `expectedRuns` | Estimate to clear it at `baselineRate` and meet the requested interval half-width, if given. |

A `null` count means unattainable within the supported run count under those assumptions. If `feasible` is false, flag it before spending compute or robot time. Show the user the floor, estimate and cost trade-off before setting `minRuns` and `maxRuns` or changing simulation seeds. Feasibility is not a prediction or a pass.

### 6. Test-run the protocol draft

`evaluation-protocols.test-run` runs a `draft` before it is frozen. Say before the call what will run and what it will use (a person at the bench, or compute).

| Protocol runs | Body besides `subjectType` and `subjectId` | What runs |
| --- | --- | --- |
| on a real robot, served remotely | an Artifact subject, `executionTargetType` `robot` or `fleet`, `executionTargetId` | one run that drives the robot with the Artifact from `inference-cpu` compute and waits for a grader: `evaluation-grading` |
| on a real robot, by hand | `executionMode` `"manual"` | one run that waits for a person at the robot: `evaluation-grading` |
| as replay | `episodeSelection` | one run on the first selected episode |
| in simulation | `simSuiteId`, `cellId` | one cell of the suite using the draft protocol; needs `simSuite:launch`; follow it as `simulation-suite` describes |

**Simulation only:** choose one scope. A supplied `seed` replaces the draft's seeds, so check that the keys belong to that cell and seed selection.

- For a quick check, `representativeCase: true` runs the first required case in plan order, or the first case if none is required.
- To investigate known cases, send `caseKeys` instead: one or more distinct exact `caseKey` values from the matching plan or prior runs. They run in plan order. Never combine them with `representativeCase: true`.
- Omit both to run every case in that cell. Do not silently use this broader scope if a key is refused.

It returns an EvaluationJob with `testRun` `true`. Follow it and read its report as `evaluation-job` describes. Tell the user: a test-run report is marked `testRun` and is never evidence. It does not advance a model, satisfy a gate, or enter comparisons and baselines. `evaluation-jobs.list` shows test runs only with `testRun` `true` in `query`.

### 7. Publish

Publish in dependency order: every metric, the criteria, the scenario, then the protocol. Before each call tell the user: **cannot be undone**, the version is frozen and any later change is another version.

The protocol publish checks every reference at once and lists all offenders in one refusal (`CONFLICT` 409): an unpublished criteria or scenario, a missing or deprecated metric, a gate or primary metric that is not pinned, an inconsistent run plan.

Done when: `evaluation-protocols.get` shows `status` `published` with `publishedBy` and `publishedAt`, and the same for everything it pins. Close with a table of kind, slug, version, id and status, the gates in plain words, and how the protocol launches (Next, below).

### 8. Change, retire, audit

- **Change a published definition**: the kind's new-version operation (`evaluation-metrics.create-versions`, `evaluation-criteria.create-versions`, `evaluation-scenarios.create-versions`, `evaluation-protocols.create-versions`) returns a draft with the next version. Edit, test, publish. Evaluations already run keep the version they pinned; a schedule picks the newest published version at each launch.
- **Retire**: the kind's deprecate operation (`evaluation-metrics.deprecate`, `evaluation-criteria.deprecate`, `evaluation-scenarios.deprecate`, `evaluation-protocols.deprecate`). Tell the user it cannot be undone: nothing can reference the version afterwards, while existing pins and past reports keep working. Check who depends on it first: `evaluation-library.governance-criteria-usage-chain` (protocols and reports under a criteria version) and `evaluation-library.governance-protocol-usage-chain` (reports under a protocol version).
- **History**: `evaluation-protocols.list-versions` and its siblings (`evaluation-metrics.list-versions`, `evaluation-criteria.list-versions`, `evaluation-scenarios.list-versions`) list every version, oldest first. `evaluation-library.governance-publishers` adds who published each and when.
- **Copy one definition** into a workspace as a draft: `evaluation-metrics.clone`, `evaluation-criteria.clone`, `evaluation-scenarios.clone`.

### 9. Share with the organization

`evaluation-library.governance-promote-to-org` (`pathParameters` `kind`: `metric`, `criteria`, `scenario` or `protocol`, and the version `id`; body `{}`) copies one workspace version into the organization library. Tell the user it becomes visible to every workspace of the organization. The copy is read-only (`workspaceId` `null`, `organizationId` set, `promotedFromId` the source); the source is unchanged. Give the user the id of the copy: another workspace clones it by that id. `evaluation-criteria.list` with `workspaceId` and `organizationId` also lists promoted criteria.

### 10. Set the standing baseline

A standing baseline is the one EvaluationJob a protocol version's later evaluations are compared against in a workspace.

- `evaluation-protocols.replace-standing-baseline` with body `{"workspaceId": "wks_...", "baselineJobId": "evj_..."}`. The job must belong to the same workspace and protocol version. Test runs and jobs launched by an unproven workflow execution cannot be standing baselines. This replaces the existing designation: say which job it replaces.
- `evaluation-protocols.list-standing-baseline` with `query` `workspaceId` returns `baselineJobId`, `baselineReportId`, `designatedAt` and `ageHours`, or `data` `null` when none is set.
- A new protocol version starts without a baseline. A connected repository's merge makes its passing evaluation job the baseline later pull requests are compared with (`ci-integration`), and `rfabric sim run --baseline auto` on its base branch designates each passing job.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `FORBIDDEN` 403 whose message says the actor lacks an evaluation permission | the user may not author, or may not publish | name the permission (Before you start); an organization admin grants it, or an `owner` or `admin` publishes the drafts you prepared |
| `FORBIDDEN` 403 "system-managed" or "organization shared-library" | the row belongs to the standard or organization library | clone it into the workspace and edit the clone |
| `FORBIDDEN` 403 naming `evaluation.safetyPublishRoles` | the workspace limits who publishes safety definitions | someone with a listed role publishes |
| `definition_repository_managed` 409 | the slug is published from a repository; `details` has `repository`, `directoryPath`, `commit` | change the entry in that rfabric.yaml ([rfabric-yaml.md](rfabric-yaml.md)) |
| `CONFLICT` 409 on update: "immutable" | the version is `published` or `deprecated` | create a new version, edit that |
| `CONFLICT` 409 on publish | already published, deprecated, or a publish check failed; the message lists every problem | fix each listed reference or rule, publish again |
| `VALIDATION_ERROR` 422 on save | an expression does not parse or reads an unknown root, or a field is wrong; `details` names it | fix it; test expressions first (step 4) |
| `VALIDATION_ERROR` 422 "status changes only through the publish/deprecate actions" | an update tried to set `status` | use publish or deprecate |
| `protocol_not_draft` 422 | a test run named a published protocol | create a draft version, or launch the published one (`evaluation-job`) |
| `test_run_needs_cell` 422 | a simulation test run without a suite or cell | pass `simSuiteId` and `cellId` (`simulation-suite`) |
| `case_key_not_found`, `case_key_collision` | a selected key is absent or repeated, or the suite produced duplicate keys | check the cell, draft seeds and exact keys (`simulation-suite`, step 6); do not substitute another case |
| 422 with `blockers` in `details` on a test run | the launch preflight failed | each blocker has `code` and `message`; see `evaluation-job` |
| `run_state_unavailable` 422 | the run named by `runId` kept no recorded state | use a sample `context` |
| `run_test_needs_run_state`, `run_test_with_context` 422 | `runId` sent with a `kind` other than `runState`, or with a `context` | send `runId` alone with `runState` |
| 409 on promote | already promoted, or not a workspace version | nothing to do, or promote the workspace copy |

## Done when

- [ ] `evaluation-protocols.get` shows the protocol `published`, and its criteria, scenario and every metric in `metricRefs` read `published` too.
- [ ] Every expression returned `valid` `true` in `evaluation-expressions.test` against a context the user confirmed.
- [ ] The user saw the gates in plain words and the run count before publish.
- [ ] When a test run was made: its job is terminal and the user saw its report, marked as a test run.
- [ ] When asked for: `evaluation-protocols.list-standing-baseline` returns the job the user chose, and the promoted copy's id was reported.

## Next

- `evaluation-job`: evaluate a checkpoint, model or artifact under the protocol, on a real robot by hand or as replay.
- `simulation-suite`: write the simulation scenario, put it with a `simulation` protocol into a suite, and launch it.
- `evaluation-grading`: execute by-hand runs at the robot, and grade the runs of a human-graded protocol.
- `ci-integration`: connect the repository, so every pull request is judged by the published evaluations and merging publishes.

## The rfabric CLI

`<kind>` is `evaluation-metric`, `evaluation-criteria`, `evaluation-scenario` or `evaluation-protocol`.

| Step | CLI |
| --- | --- |
| List the standard protocol templates | `rfabric evaluation-protocol templates` |
| Clone | `rfabric <kind> clone <id> [--workspace <workspace>]` |
| New draft version | `rfabric <kind> versions <id>` |
| Version history | `rfabric <kind> history <id>` |
| Test expressions | `rfabric eval test '<expression>' [--kind <kind>] --context '<json>'`, or `--run <run-id>` |
| Size a rate gate | `rfabric eval sample-size-guidance --confidence-level 0.95 --min-detectable-effect 0.1 --baseline-rate 0.85 --gate-op gte --gate-value 0.7 --requested-runs 45 --target-ci-half-width 0.05` |
| Test-run a protocol draft | `rfabric eval test-run --protocol <id or slug> --subject-type <type> --subject <id> [--execution manual]` |
| Test one representative simulation case | `rfabric eval test-run --protocol <id or slug> --subject-type <type> --subject <id> --sim-suite <id> --cell <id> --representative-case`; for exact cases replace `--representative-case` with `--case-key <exact-key>` once per case |
| Publish | `rfabric <kind> publish <id>` |
| Deprecate | `rfabric <kind> deprecate <id>` |
