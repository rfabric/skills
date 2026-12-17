# Evaluations in rfabric.yaml

Read this when the user keeps evaluations in their repository's rfabric.yaml, wants an evaluation entry written or changed, wants a proposed change test-run before it is merged, or a definition is refused with `definition_repository_managed`. One `evaluations` entry is the whole fact of what good looks like: it expands into the criteria, the protocol and, in simulation, the scenario, the suite and one advisory cell, all named after the entry. The file's rules, `when`, and how merging publishes are in `ci-integration` (its rfabric.yaml page); `SKILL.md` beside this file explains the entities the entry becomes.

```yaml rfabric.yaml
evaluations:
  put-away:
    robotModel: carrier
    scene: ./scenes/warehouse.xml
    instruction: Carry the box to the shelf and release it.
    observers:
      boxError:  {kind: distance, between: [box, shelf_target], reduce: final}
      clearance: {kind: distance, between: [carrier, wall], reduce: min}
    success: boxError <= 0.10
    never: clearance < 0.02
    variables:
      boxMass: [0.5, 1.0, 2.0]
    seeds: 20
    within: 30s
    gates:
      - success rate >= 90%
```

Read aloud: the box ends within 10 cm of the shelf target and the carrier never comes within 2 cm of the wall, over 3 box masses and 20 seeds (60 cases), and 90% must succeed.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Write the entry: five questions, or export what the workspace has | agent; with a shell `rfabric init` | `definition-directories.export` | none |
| 2 | Check it | agent | `definition-directories.create` (`preview`, `expand` true) | none |
| 3 | Test-run it before merging | agent | `definition-directories.create` (`testRun`), `operations.get` | the test-run jobs |
| 4 | Publish: merge, or apply by hand | user merges; agent applies only without a connected repository | `definition-directories.create` (`apply`) | the Operation |

## Before you start

- **Permissions**: preview and test run need `simSuite:launch` (`owner`, `admin`, `operator`); an apply needs `evaluationDefinition:author` and `evaluationDefinition:publish` (`owner`, `admin`), plus `simAsset:publish` when it publishes a scene or robot model version.
- **Needs**: the repository where you can read its files; a robot model (a `robotModels` entry or one published in the workspace) and a scene for simulation; for a test run a subject, usually an Artifact (`artifact-build`).

## Steps

### 1. Write the entry

A new evaluation is five questions; `rfabric init` asks them (flags `--instruction`, `--scene`, `--success`, `--never`, `--vary`, `--seeds`, plus `--within` and `--gate`), shows the cases and the gate, has rFabric check the entry and writes it. Without a shell, ask them yourself and write the entry:

| Question | Key |
| --- | --- |
| What does the robot do? | `instruction` |
| In which scene? | `scene`: `./` a file or folder of the repository, or a scene published in the workspace (`name`, `name@3`) |
| What observable event means success? | `observers`, `success` |
| What is unacceptable even once? | `never` |
| How many cases? | `variables`, `seeds` |

Show the user the case count before writing: the product of the variables' value counts times the seeds. A success the simulation cannot measure is a blocker: say so then.

Existing definitions: `definition-directories.export` with `workspaceId` and `evaluation` (a protocol slug) returns that evaluation and its robot model as rfabric.yaml, its embodiment files, and per asset path the sim asset version to fetch the content from. A definition rfabric.yaml cannot state whole is in `omitted` with the reason and stays in the registry.

### 2. Check it

`definition-directories.create` with `action` `preview` and `expand` true (body in `ci-integration`, step 3). Each entry lists the entities it becomes, each with every default written out: show the user the protocol's run count and gates, the scenario's limits and the suite. `rfabric check --expand` prints the same with the number of cases. For a Wilson rate gate, check feasibility against that candidate case count before spending compute (`evaluation-definitions`, step 5).

### 3. Test-run before merging

`action` `testRun` with `testRun`: `subjectType` and `subjectId` (usually an Artifact), optional `baseline`, `evaluations` (names) or `changedOnly` true, `poolId`, `wallDeadlineS`. It creates draft versions of what changed and launches one test-run evaluation job per selected simulation evaluation; it publishes nothing. Say before the call that it uses compute. It returns an Operation: follow it with `operations.get`; `result` lists `evaluationJobIds`, read as `evaluation-job` describes. Test-run reports are marked `testRun` and never count as evidence. A connected repository does this by itself on every pull request that changes an evaluation.

### 4. Publish

With a connected repository, merging publishes: tell the user to merge, and follow the merge in `ci-integration`. The entities then carry `ci` and change only through the file.

Without one, `action` `apply` publishes every changed entry in one transaction and cannot be undone: say so first, with what the preview showed. Without `ci` in the body the published entities stay editable through the registry. It returns an Operation: `queued` with `uploads` in `result` means the workspace lacks that asset content; upload each to its `simAssetVersionId` (`sim-asset-build`, local files) and it continues. `failed` with `definition_directory_invalid` lists `problems`; nothing was applied. Send `idempotencyKey` so a repeat returns the same Operation.

## The keys

**Where it runs, and who grades.** Two separate facts; neither is derived from another key.

| Key | Values | Default | Becomes |
| --- | --- | --- | --- |
| `where` | `simulation`, `replay` (with `datasets`: the frozen versions whose episodes are replayed), `robot` (with `fleet` and `runs`) | `simulation` | `executionMode` `simulation`, `replay`, `real_robot` |
| `graded` | `simulation`, `rule` (applies `success` and `never` to recorded values), `person` | `simulation` in simulation; required elsewhere | `gradingMode` `simulation_oracle`, `scripted`, `human` |

In simulation, `graded: person` with no `success` sends the finished case to `awaiting_review` even at the `within` limit. Follow `evaluation-grading` to record the verdict.

`where: robot` defaults to `when: manual`. Its definition can publish without a grant. Requesting the evaluation needs the connected repository's Robot evaluation grant for the fleet; a missing grant refuses the evaluate step and is shown on the pull request's **On merge** line. rFabric dispatches each run to a free robot of the fleet; a person grades each run from its recording (`evaluation-grading`). With `graded: person` the result waits for grades.

**What it measures.** `observers` is a map from a name (a letter, then letters, digits or `_`) to one measurement of the default simulation program: `kind` (`distance`, `within`, `contact`, `speed`, `height`, `joint`, `orientation_error`, `path_length`, `effort`) and `reduce` (`min`, `max`, `mean`, `final`, `first_time_s`, `duration_s`, `held_at_end_s`, `count`, `max_force_n`, `integral`), with the points it reads: `between` (two points), `of`, `target`, `joint` and `quantity`, `joints`, `thresholdM`. A point is a body name, three numbers (a world point), `{site: <name>}` or `{body: <name>}`, using the names of the scene's inventory exactly. `success` and `never` are expressions (one, or a list) over the observer names; they become the criteria's goal predicates and safety constraints.

**How many cases.** `variables` is a grid: each name with its values; every combination runs with every seed. `seeds`: a count (`20`, seeds 1 to 20), a list (`[1, 5, 9]`) or a range (`101-110`). To test generalization, use seeds the policy was not trained on.

**Two clocks.**

| Key | Clock | Becomes | Left out |
| --- | --- | --- | --- |
| `within: 30s` | the simulation's: how long the robot has in each case | `limits.missionSimS` | required in simulation |
| `limit: 20m`, or `limit: {total: 20m, case: 5m}` | real time: the whole evaluation, and each case | the job's wall deadline; `limits.wallS` | the budget of what started it (the pull request budget); each case 10 times `within` |
| `limit: {case: 90s}` with `where: robot` | real time: each run on the robot | `rolloutPlan.timeoutS` (the run's `timeoutS`) | a run lasts until the session ends or an abort; a total limit is refused on robots |

A stalled simulation uses real time without advancing its own clock, so `within` is never the cost cap.

**Gates.** One sentence each: `success rate >= 90%`, `success rate lower bound >= 80%`, `mean <observer> <= <value>`, `p95 <observer> <= <value>`, `no worse than baseline by 5%`. A mean or p95 gate adds an EvaluationMetric for that observer. `gating: true` makes the protocol a release gate (`protocolType` `deployment_acceptance`); otherwise it is `capability`.

**Other keys.** `objects` (scene objects as `./` paths), `simulation` (a `simulation` entry, or an adapter profile published in the workspace by its slug, `slug` for one version; one that brings its own world needs no `scene`), `when`.

## Who owns an entry

Every version that apply or merge writes records the repository and definition directory in `ci` and `directoryPath`. Direct edits and edits from another definition directory are refused with `definition_repository_managed` (409; `details` names `repository`, `directoryPath` and `commit`). Edit the rfabric.yaml the message names. A definition directory can adopt an unmanaged published entity by declaring it unchanged. Merge deprecates a removed entry unless something still uses it (`entry_in_use`).

## Problems

The problem codes of rfabric.yaml are in `ci-integration` (its rfabric.yaml page). Specific to evaluations:

| Signal | What it means | Do |
| --- | --- | --- |
| `scene_required` | a simulation evaluation without `scene`, `within` or `robotModel` | add them, or name a `simulation` that brings its own world |
| `name_unknown` | `success`, `never` or a gate names an observer the entry does not define | define the observer, or correct the name |
| `gate_form_unknown` | a gate is not one of the forms | use a form of Gates |
| `test_run_selection_empty` | no simulation evaluation matches `evaluations` or `changedOnly` | widen the selection; replay and robot evaluations have no test run |
| `idempotency_conflict` (409) | the key was used with another request | use a fresh key |
| `VALIDATION_ERROR` (422) on a preview with `idempotencyKey` | a preview writes nothing and takes no key | drop the key |

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Write a new evaluation | `rfabric init --instruction "..." --scene <scene> --success "<thing> <other thing> <metres>" [--never "..."] [--vary name=v1,v2] --seeds <n> --within <duration> --gate <share>` |
| Bring the workspace's evaluation into Git | `rfabric init --from-workspace [--evaluation <protocol slug>]` |
| Check, with every default | `rfabric check --expand` |
| Run it from the working tree | `rfabric run evaluation <name> [--wait]`; results unproven |
| Test-run a registry draft rather than the file | For one representative case or exact case keys use the draft commands in [SKILL.md](SKILL.md), not extra keys in rfabric.yaml |
