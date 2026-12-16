---
name: training-run
description: >-
  A policy trained on rFabric compute - a TrainingRun with metrics, system metrics, media, outputs and checkpoints, launched from a LaunchTemplate that pins your training image. Use when asked to train, fine-tune or launch training (imitation learning on a dataset version, reinforcement learning in simulation), build a training image, create a launch template or a training entry of rfabric.yaml, preview a launch's cost, log or mirror runs to Weights & Biases, follow a run, download a checkpoint or a run output, continue a finished run from a checkpoint, or cancel, retry, resume or diagnose a run. Not for runs trained elsewhere (`external-training-run`), comparing runs or sweeps (`experiment`) or training from a protected tag (`ci-integration`).
---

# Train a policy on rFabric compute

The user ends up with a completed TrainingRun (`run_...`): one training job with its metrics, logs, Checkpoints (`ckpt_...`, saved weights that can become a Model) and run outputs (`tro_...`, the files the training command left as its result). rFabric runs the user's own training image on a ComputePool (`cpol_...`, machines of one size). A LaunchTemplate (`ltpl_...`, the app calls it Configuration, named by a `slug` unique in its workspace) is the reusable recipe: image, command, parameters, compute size and limits. Every run belongs to an Experiment (`exp_...`, runs pursuing one hypothesis) and, for imitation learning, reads one or more DatasetVersions (`dsv_...`, frozen data).

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Pick the pool | agent | `compute-pools.list`, `compute-targets.get` | none |
| 2 | Build and push the training image | agent with a shell; otherwise user, in a terminal with Docker | `launch-templates.list`, `platform-images.list` | the image build and push |
| 3 | Create the LaunchTemplate | agent | `launch-templates.list`, `launch-templates.create` | none |
| 4 | Preview the launch | agent | `training-orchestration.launch-templates-launch-preview`, `workspaces.compute-quota-usage` | none |
| 5 | Launch | agent | `experiments.list`, `training-orchestration.launch-templates-launch` | none |
| 6 | Follow the run | agent | `training-runs.get`, `training-runs.chart-metrics`, `compute-attempts.list`, `compute-attempts.logs`, `compute-attempts.system-metrics` | until `completed`, `failed` or `cancelled`; at most the runtime cap (24 hours unless the template sets one) |
| 7 | Take the checkpoint and the outputs | agent | `checkpoints.list`, `checkpoints.files`, `training-runs.list-outputs`, `training-runs.outputs-download-url` | none |

Steps 1 to 3 happen once per training command. A user who already has a LaunchTemplate starts at step 4. Training kept in a repository is a `training` entry of its rfabric.yaml instead of steps 2 and 3: read `rfabric-yaml.md` in this skill's directory.

## Before you start

- **Permissions**:

| To | Permission | Built-in roles |
| --- | --- | --- |
| preview and launch | `training:launch` | member, operator, admin, owner |
| read runs, metrics, checkpoints | `training:read` | member, operator, admin, owner |
| create or edit a LaunchTemplate | `training:configure` | admin, owner |
| cancel, retry | `training:cancel`, `training:retry` | operator, admin, owner |
| read pools, attempt logs, quota | `compute:read` | member, operator, admin, owner |
| attach an experiment tracker connection | `training:attachTracker` | member, operator, admin, owner |

  A member or operator launches from an existing LaunchTemplate; creating or editing one needs an admin or owner. Say so in the plan. A 403 names the missing permission as a training action, for example "run.launch" for `training:launch`.
- **Needs**:
  - a pool that runs training: `compute-setup`. A pool in the user's own cloud account pulls rFabric's handler image through the grant rFabric adds when that account's compute target is verified;
  - for a build by hand: the `rfabric` CLI signed in, so Docker can pull the platform training image (`rfabric-basics`, Images the user builds);
  - imitation learning: a DatasetVersion whose `exportStatus` is `completed` (`dataset-versions.get`): `dataset-version`;
  - reinforcement learning with staged scenes or robots: published SimAssetVersions (`smav_...`) qualified at `interaction_eval`: `sim-asset-build`;
  - an Experiment: `experiment`, or create one in step 5.
- **Ask the user** (after reading what exists):

| Input | Why | How to find it or default |
| --- | --- | --- |
| Training code and its command | the training image holds the code, the run starts the command in it | their repository; default command `["python", "/home/rfabric/train.py"]` |
| Registry repository for the image | the pool pulls the image from it | one the chosen pool can pull from: the table in `training-image.md` |
| Parameters and their default values | `defaultConfig` of the template | the training command's own flags |
| Which parameters and compute settings a launch may change | `allowedOverrideKeys` | default: the parameters only |
| Runtime cap and GPU-hour limit | a hard stop on cost | recommend both; without a cap a run may hold a machine for 24 hours |
| Which DatasetVersions | the data of an imitation learning run | `dataset-versions.list` in the workspace |
| Whether runs reach Weights & Biases | the training command logs there itself (tracker attachment), or rFabric copies runs, checkpoints, evaluations and model versions there (mirror rule) | read `experiment-tracker.md` in this skill's directory |

## Decisions

| Option | Choose when | Consequence |
| --- | --- | --- |
| Imitation learning on DatasetVersions | the policy learns from recorded episodes | template `datasetFormat` names the format the training command reads (for example `lerobot_v3`); every launch names at least one DatasetVersion in that format |
| Reinforcement learning in simulation | the training command generates its own experience | template `datasetFormat` is `null`; a launch with any DatasetVersion is refused; scenes and robots are staged through `simAssetVersionIds` |

The compute a launch uses is the user's call when the preview offers more than one option (step 4): show each option's estimate and let them pick.

## Steps

### 1. Pick the pool

`compute-pools.list` with query `status` `active`; read every page. Keep the pools whose `taskTypes` contains the string "training.run". None: go to `compute-setup`.

- Show the user each candidate's `name`, whether it is rFabric's (`scope` `platform`) or their own, its machine size in `capabilities` (`vcpu`, `memoryMiB`, `gpuClass`, `gpuCount`, `diskGiB`, `maxNodes`, `maxRuntimeS`) and its prices in `pricing` `rates[]`: one per machine type the pool may run on, `instanceType` with that machine's `vcpu`, `memoryMiB` and `gpuCount` (all null on a rate for any machine of the pool), and the whole machine's price per hour, `onDemandHourMicros` and `spotHourMicros` (micro-units of `currency`: divide by 1,000,000). A run pays its machine's rate x wall time x the share of the machine it reserved (a run that takes a whole machine, the full rate); estimates use the first rate.
- rFabric's managed training GPU pools offer one GPU per machine, by `gpuClass`: `gpu-l4` (`l4`, NVIDIA L4 24 GiB), `gpu-l4-small` (`l4`, 8 vCPU / 30 GiB host resources available to the run, for light jobs such as ACT), `gpu-rtx-pro-6000` (`rtx-pro-6000`, NVIDIA RTX PRO 6000 96 GiB) and `gpu-h100` (`h100`, NVIDIA H100 80 GiB). Read `pricing` for what each costs; on the Free plan they refuse GPU work (Problems).
- The pool's target must be `verified`: `compute-targets.get` with the pool's `computeTargetId`. Its `placement` decides where the training image may live (step 2).
- One node of the run must fit one machine: `vcpu`, `memoryMiB`, `diskGiB` and `gpuCount` at most the pool's; `nodes` at most `maxNodes`; the runtime cap at most `maxRuntimeS`. A `gpuClass` in the template must equal the pool's byte for byte, or be left out.
- `diskGiB` must hold the run's inputs twice (the DatasetVersions, staged sim assets, resume checkpoint and base model: once in the machine's content cache, once in the training container's inputs), what the training command writes (its checkpoint, cache and outputs), and one more copy of the outputs.

### 2. Build and push the training image

Skip when `launch-templates.list` (query `workspaceId`) already shows a template with the wanted image.

1. Read `training-image.md` in this skill's directory. A training image is any container image that contains the training command; build it `FROM` the platform training image `rfabric-training`, whose reference `platform-images.list` with `query` `{"kind": "training"}` gives as `imageDigest`. Check the user's code against the calls the file lists, choose the registry from its table, and say before the build when the pool requires a publicly readable image.
2. Fill its block in with the platform training image and the user's repository. With a shell, run its commands yourself after the user approves: Docker pulls the platform image through the `rfabric` credential helper and pushes with the user's registry logins. Without one, hand it over as a "Your turn" block.

Done when: you hold `<registry>/<repository>@sha256:<64 hex>`. Nothing has pulled the image yet: on rFabric's pools and connected pools the preview (step 4) reads it through the container registry; on self-hosted and local Docker pools the first run proves it, so keep that run small.

### 3. Create the LaunchTemplate

`launch-templates.create`:

```json
{
  "workspaceId": "wks_...",
  "name": "ACT pick and place",
  "slug": "act-pick-and-place",
  "computePoolId": "cpol_...",
  "datasetFormat": "lerobot_v3",
  "architecture": "act",
  "defaultConfig": { "command": ["python", "/home/rfabric/train.py"], "steps": 20000, "batchSize": 8 },
  "defaultComputeConfig": {
    "image": "<repository>@sha256:<64 hex>",
    "vcpu": 4, "memoryMiB": 16384, "gpuCount": 1, "diskGiB": 50, "nodes": 1,
    "checkpointEveryS": 600
  },
  "codeVersion": "<commit the image was built from>",
  "guardrails": { "allowedOverrideKeys": ["steps", "batchSize"], "maxRuntimeS": 14400, "maxGpuHours": 4 },
  "requiredTags": []
}
```

- `slug` (required, 1 to 128 characters): unique in the workspace; the CLI and pipelines name the template by it, and a `training` entry of rfabric.yaml publishes the template whose slug is the entry's name. A taken slug is refused with `launch_template_slug_taken` (409).
- `codeVersion` (optional): the commit the image was built from, so every run on this image records it. Accepted only with `defaultComputeConfig.image`; an update that changes the image without stating `codeVersion` clears it.
- `defaultConfig`: `command` (required, a non-empty array of strings), optional `env` (string values). Every other top-level key is a parameter of the run.
- Name the step count `steps` when the training command has one: estimates are computed from it (step 4).
- `defaultComputeConfig` is per node. Left out: `vcpu` 4, `memoryMiB` 16384, `gpuCount` 0, `diskGiB` 50, `nodes` 1, `checkpointEveryS` 600. `nodes` above 1 runs one training container per node with the rendezvous variables of PyTorch distributed training; every node pulls the training image itself, and the nodes share the worker's network.
- `guardrails`: `allowedOverrideKeys` is one list for parameters and compute settings alike (add `image` to let a launch run another training image, as a pipeline does); `maxRuntimeS` caps a run (24 hours without it); `maxGpuHours` is the GPU-hour budget of one run; `maxGpuCount` caps `gpuCount`; `maxInfraRetries` (3 without it) is how often a lost machine is replaced.
- `requiredTags`: tags every launch must carry. `architecture`: the model architecture this code trains and can continue; Models promoted from the runs inherit it. `metricDirections` (optional): per metric series `higher_is_better` or `lower_is_better`, for series whose name misleads (by default a series ending in `loss` is lower-is-better, every other higher-is-better); an Experiment's own entry wins (`experiment`).
- Reinforcement learning: `"datasetFormat": null`, and `simAssetVersionIds` for what every launch stages unless it names its own list.
- `experimentTrackerConnectionId` (optional): a verified Weights & Biases connection every run of the template logs to; connecting W&B and what the training command receives are in `experiment-tracker.md`.
- Leave out `computePoolId` and `computeTargetId` to place runs on the workspace's default compute target.
- Change it later with `launch-templates.update`; launched runs keep the config they started with. A template with a non-null `ci` is managed from a repository: `launch-templates.update` and `launch-templates.delete` refuse it with `definition_repository_managed` (409), and the change goes into its file. `launch-templates.delete` refuses a template an improvement program uses with `launch_template_in_use` (409, `details.improvementProgramIds`).
- Keep the training in the repository instead: a `training` entry of rfabric.yaml is the training folder, its command, data, compute and `limit`; merging publishes it as a launch template, and its training image is built from the folder at each commit. Read `rfabric-yaml.md` in this skill's directory when the user wants that, runs `rfabric run training`, or a template is refused with `definition_repository_managed`.

### 4. Preview the launch

`training-orchestration.launch-templates-launch-preview` takes the launch body of step 5 (`experimentId` optional) and creates nothing. A body refused for its inputs (guardrails, data, assets, base model, target) fails here with the launch's own error; pool placement, the GPU-hour budget and the quota are enforced only by the launch.

| Field | Tell the user |
| --- | --- |
| `computeOptions[]` | per option: `gpuClass`, `gpuCount`, `vcpu`, `memoryMiB`, `estimateDurationMinutes`, `estimateGpuHours`, `estimateCostUsd` (the compute cost before the plan's markup; `billing-usage`, step 6, turns it into the bill); `isSelected` marks what this body would use; `exceedsMaxRuntime` true means the run would be cut off before it finishes |
| `estimateBasisRuns` | how many completed runs of this template the estimates rest on |
| `maxRuntimeS` | the hard stop of this run |
| `checks[]` | `validationSplit` `failed`: no episode in a `val` or `validation` split; `dataMatchesModel` `failed`: cameras, joint count or rate differ from the data the base model was trained on; `gpuBudget` `failed`: `gpuHoursNeeded` above `gpuHoursLeft` this month; `trainingImage` (only when the launch runs an image): rFabric reads the image through the container registry and compares its platform with the pool's machines. `failed`: `code` (`container_registry_not_connected`, `image_access_denied`, `image_not_found`, `image_platform_mismatch`) and `reason` say why; `not_checked`: self-hosted and local Docker pools, which pull with their own registry access (`compute-setup`, Container registry access). `unknown`: nothing to compare with (no estimate yet, or a base model that records no training data), or the image check could not complete |

- Estimates are `null` until a run of the template has completed with its steps reported, and whenever the launch has no numeric `steps` parameter. Say so, and give the worst case instead: GPU hours = `maxRuntimeS` / 3600 x `gpuCount` x `nodes`; cost = `maxRuntimeS` / 3600 x the hourly price of the pool's first rate x `nodes`, at most (less when the run reserves only part of that machine). Admission counts that whole worst case against the monthly quota and `maxGpuHours` when there is no estimate.
- A `failed` check does not block the preview. Report it and let the user decide; a `failed` `trainingImage` check means the launch will be refused (Problems).
- Reinforcement learning: no DatasetVersion, so only `gpuBudget` is checked; the estimate still needs `steps`.
- More than one option appears only when `allowedOverrideKeys` holds `gpuClass` or `gpuCount`. Select one with `computeOverrides` and preview again.
- `workspaces.compute-quota-usage` shows the month so far (`gpuSeconds`) against `gpuHoursPerMonth`; `hardStop` true means a launch over the quota is refused.

### 5. Launch

Find the Experiment with `experiments.list` (query `workspaceId`), or create one with `experiments.create` (`workspaceId`, `name`, `hypothesis`). Before the call, tell the user the pool, the estimated duration, GPU hours and cost from the preview (or the worst case) and the cap: a launch spends compute.

`training-orchestration.launch-templates-launch`, `pathParameters` `id` the template:

| Field | Imitation learning | Reinforcement learning |
| --- | --- | --- |
| `experimentId` | required | required |
| `datasetVersionIds` | one or more, all in the template's `datasetFormat` | leave out |
| `simAssetVersionIds` | leave out | leave out to stage the template's list; any list, also `[]`, replaces it |
| `configOverrides` | parameters, for example `{"steps": 5000}` | for a first run a short one, for example fewer iterations and environments |
| `computeOverrides` | compute settings, for example `{"gpuCount": 1}`; `image` runs another training image (`<repository>@sha256:<64 hex>`, the template must allow the `image` override) | the same |
| `codeVersion` | with an `image` override only: the commit that image was built from; left out, the run records none. Without an `image` override the run records the template's `codeVersion` | the same |
| `baseModelId` | a Model (`mdl_...`) to fine-tune from | the same |
| `resumeFromCheckpointId` | continue from a Checkpoint of an ended run (Continue from a checkpoint, below) | the same |
| `inputTrainingRunOutputIds` | run outputs (`tro_...`) of other runs the training command reads, at most 32, each `stored` (`training-runs.list-outputs`) | the same |
| `tags` | must include every `requiredTags` entry | the same |
| `name` | optional; left out, the run gets the name the preview suggests | the same |
| `experimentTrackerConnectionId` | left out: the template's tracker attachment; an id: another verified tracker connection (needs `training:attachTracker`); `null`: none for this run (`experiment-tracker.md`) | the same |

The run comes back `queued` with `estimateDurationMinutes`, `estimateCostUsd`, `operationId`, `computeTaskId` and `appUrl` (its page in the app). After a timeout repeat the call with the same `idempotencyKey`. A run launched by a pipeline also carries `ci`, the build that launched it (`ci-integration`).

A run's Mission and Task links are copied from its Experiment; read them with `training-run-missions.list` and `training-run-tasks.list` (query `trainingRunId`), add one with `training-run-missions.create` or `training-run-tasks.create`.

### 6. Follow the run

Poll `training-runs.get` every 30 seconds.

| `status` | Meaning for the user |
| --- | --- |
| `queued` | admitted; waiting for a machine of the pool |
| `provisioning` | a machine took the run: image pull, data and asset download |
| `running` | the training command is training; `progress` holds `currentStep`, `totalSteps`, `currentEpoch` |
| `completed` | the training command exited cleanly |
| `failed` | see "Read a failure" |
| `cancelled` | stopped on request |

- Metrics: `training-runs.chart-metrics` with query `tier` `overview` (500 points per series) and optionally `series`. `metricSummaries` on the run holds per series `last`, `min`, `max`, `mean` and the `direction` it is judged by. Say whether the main metric moves in that direction, with numbers.
- Training output: the run's attempts are `compute-attempts.list` with query `computeTaskId`; the highest `attemptNumber` is the current one; `compute-attempts.logs` (query `tail`, up to 5000) returns its last lines. More than one attempt means a machine was lost and the training command resumed from its latest checkpoint: no action.
- Machine load: `compute-attempts.system-metrics` on the attempt returns per node (`nodeIndex`) the CPU, memory, disk, network and per-GPU (`gpuIndex`) series sampled every 15 seconds; `nodes` is empty before the first sample. Use it for "is the GPU busy" and out-of-memory questions.
- Media the training command logs (images, video, audio, histograms, point clouds, plots): `training-runs.list-media` by `series`, and by step with `stepFrom` and `stepTo` (inclusive; one step is `stepFrom` = `stepTo` = that step); a `stored` item downloads through `training-runs.media-download-url`. The run page in the app shows them in a gallery with a step slider.
- `trackerRunUrl` is the run's Weights & Biases page ("Open in tracker" in the app) when the run has a tracker attachment, came from a W&B import or was copied by a mirror rule; null otherwise. The run page's Tracker mirror section shows each mirror rule's copy of the run: its state, last copy, error and W&B link (`experiment-tracker.md`, step 8).
- `gpuHours` on the run is what it has consumed so far; `staleFlag` true means it has been silent longer than the workspace's stale interval (15 minutes by default). A multi-node run reports metrics from its first node only. `ingestionLimits` shows the run's limits on metric points per minute, metric series and report value size, with what it used.
- To be told when a metric breaks a threshold, or when the training command raises an alert itself: `alerting`, Alerts on training runs.
- Stop following after 15 minutes, or once the run is `running` with a first metric: report the status, the step, the estimate and that "check run `<id>`" picks it up.

### 7. Take the checkpoint and the outputs

`checkpoints.list` with query `trainingRunId` (`sort` `step:desc`). `bestCheckpoint` on the run (`id`, `step`, `rule`, `value`) is the Checkpoint with the best `val_loss` by its direction (`rule` `best_val_loss`), else the best `loss` (`best_loss`), else the last one (`final`, `value` null); a tie keeps the earlier step.

To get the files: `checkpoints.files` lists each file (`relativePath`, `sizeBytes`, `sha256`, where it is stored, and `downloadUrl`, a signed download valid for about an hour; null when rFabric cannot hand the file out). A Checkpoint stored by an rFabric run is one tar archive in the workspace's data storage. Tell the user the size, download, and compare the SHA-256. `training-runs.files` lists every file the run owns the same way: checkpoints, outputs and media.

Run outputs are the files the training command wrote to its output directory, listed when the run ends: `training-runs.list-outputs` gives each `name`, `typeLabel` (declared by the training command, null when not), `sizeBytes`, `contentHash` and `status`; a `stored` one downloads through `training-runs.outputs-download-url`, and its SHA-256 must equal `contentHash`. A workspace may expire outputs after `training.runOutputRetentionDays`: an `expired` output keeps its record, not its bytes. Another run reads an output through `inputTrainingRunOutputIds` at launch.

## Cancel

`training-runs.cancel` with body `{"reason": "..."}`. Say first that it cannot be undone and that the compute used so far stays consumed. The run is `cancelled` at once; a waiting run never starts, a running training command is told to stop and saves a last checkpoint when it can. A cancelled run can be retried.

## Retry, resume or continue

`training-runs.retry` works on a `failed` or `cancelled` run and creates another `queued` run with the same image, config, data, assets, template and tracker attachment, linked through `retryOfTrainingRunId`. It is a launch: quota and budget are checked again, and it spends compute again. Say so before the call.

- Resume: body `{"resumeFromCheckpointId": "ckpt_..."}`, a Checkpoint of the run or of a run it was retried from. Without it the retry starts at step 0.
- `training-runs.retry-chain` returns `ancestors` (oldest first) and `descendants`: use it to find the original run and the latest attempt.
- Retry repeats the same inputs. Use it after a cause outside the training command was fixed (quota, data access, a cancel by mistake), or with a resume after the runtime cap. A bug in the training code needs a rebuilt image (step 2), the template updated, and a launch. To change one parameter and compare: `experiment`.

**Continue from a checkpoint**: to train a `completed`, `failed` or `cancelled` run further, or branch it with another setting, launch its template (step 5) with `resumeFromCheckpointId` a Checkpoint of that run with stored bytes, and the overrides the user wants (guardrails apply as to any launch). The new run starts from that checkpoint and records `resumeFromCheckpointId`; it is no retry. Preview it first: the preview reports the same refusals.

## Read a failure

1. `training-runs.get`: `errorMessage`.
2. `compute-tasks.get` with the run's `computeTaskId`: `classification`, `attemptCount`, `infraFailureCount`, `canonicalAttemptId`.
3. `compute-attempts.get` with that attempt: `error` (`code`, `message`); then `compute-attempts.logs`.

| `classification` | What it means | Do |
| --- | --- | --- |
| `product_failure`, code `training_failed` | the training command exited with an error; not retried | read the log tail; exit code -9 is out of memory: raise `memoryMiB`, lower the batch size, or use a GPU pool |
| `product_failure`, code `final_checkpoint_rejected` | the training command exited cleanly but its last checkpoint was refused | read the log for the refusal; fix what the training command writes |
| `product_failure`, code `dataset_files_unavailable` | the files of a DatasetVersion could not be listed | check the dataset's storage: `storage-connection` |
| `timeout` | the run hit `maxRuntimeS`; not retried | retry with `resumeFromCheckpointId`, or raise the cap in the template and launch |
| `infra_error`, `preempted` | machines kept failing until the retry budget ran out. Code `input_unavailable`: an input (data, sim assets, a run output of `inputTrainingRunOutputIds`) could not be fetched; `input_digest_mismatch`: its bytes did not match their SHA-256 | retry with `resumeFromCheckpointId`; repeated: `compute-setup`; for a run output, check it is still `stored` |
| `invalid` | an input the worker could not use, or failures on several machines in a row. Code `container_registry_not_connected`, `image_access_denied` or `image_not_found`: before every run, also when the image is already on the machine, rFabric checks that the container registry can still read the exact image, and a container registry revoked or narrowed since the launch stops the run. Code `command_not_executable`: the training image cannot start the template's `command`. Code `image_user_not_found`: the training image's `USER` names a user or group the image does not define | read `error` and the task's `findings`; restore the container registry (`compute-setup`, Container registry access) or fix the command or the image, then retry |

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `image_not_pinned` (422) | the image is given by tag | use `<repository>@sha256:<64 hex>` |
| `VALIDATION_ERROR` (422) with `violations` in `details` | a guardrail: `allowedOverrideKeys` (a key the template does not open, `image` included), `maxGpuCount`, `requiredTags` (tags missing) | drop the override or add the tags; opening a key is a template edit by an admin |
| `VALIDATION_ERROR` (422), `details` `field` `codeVersion` | `codeVersion` without an image: on a launch without an `image` override, on a template without `defaultComputeConfig.image` | state `codeVersion` only with the image it describes |
| `launch_template_slug_taken` (409) | another template of the workspace holds the slug; `details.launchTemplateId` names it | pick another slug, or update that template |
| `definition_repository_managed` (409) on update or delete | the template is managed from a repository; `details` name the `repository`, `directoryPath` and `commit` | change its entry in that rfabric.yaml (`rfabric-yaml.md`) |
| `launch_template_in_use` (409) on delete | an improvement program launches from it; `details.improvementProgramIds` | `improvement-program`: point the program at another template first |
| `container_registry_not_connected`, `image_access_denied`, `image_not_found`, `image_platform_mismatch` (422) at the launch | on rFabric's pools and connected pools the training image check refused the launch: no connected container registry of the workspace or its organization serves the image's AWS account or Google Cloud project; the registry refuses the read; the image does not exist; or it is built for another platform than the pool's machines. The message names the image, the pool and the cause. Nothing was started | `training-image.md`, Where to push it; `compute-setup`, Container registry access; build for the platform the message names |
| `UPSTREAM_ERROR` (502) at the launch | the image check could not complete | launch again: it is retryable; repeated: check the registry is reachable |
| `VALIDATION_ERROR` (422), `reason` `target_unavailable` in `details` | the template's compute target is `disabled` or `failed` | `compute-setup` |
| `training_image_required` (422) at the launch or preview | the template comes from an rfabric.yaml training and no published merge of its repository's default branch has built the training yet: such a launch runs the image of the newest one | merge the rfabric.yaml so CI builds it, then launch again |
| `launch_template_dataset_required`, `launch_template_reads_no_dataset` (422) | DatasetVersions missing, or given to a template that reads none | match the launch to the template's `datasetFormat` |
| `dataset_format_mismatch` (422) | a DatasetVersion holds datasets in another format; `details` lists them | pick a version in the template's format |
| `CONFLICT` (409), `reason` `dataset_version_not_ready` in `details` | the version's files are still being written | wait for `exportStatus` `completed` |
| `asset_qualification_insufficient` (422) | a staged SimAssetVersion or a dependency is below `interaction_eval`; `details` lists the ids | qualify them: `sim-asset-build` |
| `base_model_weights_unavailable` (422) | the base Model has no stored weights a machine can download | start from a Model whose Checkpoint bytes rFabric stores |
| `permission_denied` (403) with `details` `action` `attachTracker`, or `VALIDATION_ERROR` (422) with `details` `field` `experimentTrackerConnectionId` | the user cannot attach a tracker connection, or the connection is not a verified tracker connection of the workspace or its organization | `experiment-tracker.md`, Problems |
| `no_capable_pool` (422) | no reachable active pool runs training at the size in `details` | shrink the compute config to a pool's `capabilities`, pin a pool, or `compute-setup` |
| `target_not_verified` (422) | the target is not `verified` | `compute-setup` |
| `data_storage_unavailable` (409), `reason` in `details` | the workspace keeps its results in its own bucket (data storage), and that connection cannot be written now: `revoked`, `not_verified`, `read_only`, `degraded` or `region_mismatch`. Nothing was started | `storage-connection`: fix the connection, or set the workspace back to rFabric storage; then launch again |
| `budget_exceeded` (422) | the estimate, or the whole cap when there is none, is above the template's `maxGpuHours`; with `billingBudgetId` in `details`, a billing budget stopped new compute for the period | lower `steps`, set a tighter `maxRuntimeS`, or raise `maxGpuHours`; for a billing budget (`billing-usage`, step 5) |
| `quota_exceeded` (422) | month so far plus this run is above the workspace's monthly quota (`details`) | reduce the run, wait for the next month, or ask an organization admin to raise the quota |
| 429 `quota_exceeded` with `details.metricCode` `compute.gpu_seconds` and `limit` `"0"` | the organization's plan (Free) includes no GPU compute on rFabric's pools; nothing was started | change the plan (`billing-usage`, step 10), or run on the user's own GPU pool (`compute-setup`) |
| `checkpoint_not_resumable` (422) | the Checkpoint has no stored location and SHA-256 (`details.hasLocation`, `details.hasSha256`) | pick a Checkpoint stored by an rFabric run |
| the attempt log names `training_run_series_limit_exceeded` or `training_run_value_too_large` | a metrics report went over the run's `ingestionLimits` (distinct series, or the size of one value) and was refused whole; a report over the points per minute is sent again later by itself | report fewer series or smaller values; the limits are workspace settings an admin owns |
| `CONFLICT` (409) or `NOT_FOUND` (404) on a launch with `resumeFromCheckpointId` | the Checkpoint's run has not ended yet, or the Checkpoint is not in this workspace | wait for the run to end (or cancel it); pick a Checkpoint of the workspace |
| `run_output_unavailable` (422) | an id in `inputTrainingRunOutputIds` is not `stored`: `status` in `details` is `uploading`, `failed`, `expired` or `not_found` (unknown, or another workspace) | drop it, or pick a `stored` output |
| `run_output_expired` (409) on a download | retention deleted the output's bytes | nothing to download; the run must produce it again |
| `checkpoints.files` lists a file with `downloadUrl` null, or `rfabric checkpoint files --download` refuses the download | rFabric holds no bytes for this Checkpoint it can hand out | pick a Checkpoint with `storageState` `verified`, or one stored by an rFabric run |
| `CONFLICT` (409) on cancel or retry | the run is already finished (cancel), or is not `failed` or `cancelled` (retry) | read the run's `status` |
| `queued` for 15 minutes | no machine has taken the run | report it; check the pool and its target in `compute-setup` |
| attempts fail before `running` with a pull error in the log, on a self-hosted pool | the worker cannot pull the training image from a registry other than rFabric's: a worker in a container has no plain `auths` entry for it in the Docker configuration mounted with `DOCKER_CONFIG` (a `docker login` on the host does not reach it); a worker run as a process: the Docker configuration of the user it runs as does not cover it | container: the user adds that entry and mounts it read-only; process: the user runs `docker login <registry>` as that user (`compute-setup`, Private images on a self-hosted pool); retry the run |
| attempts fail before `running` with a pull error in the log, on a local Docker pool | the host's own `docker login` does not cover that registry | the user runs `docker login <registry>` on that host as the user the worker runs as (`training-image.md`, Where to push it); retry the run |

## Done when

- [ ] `launch-templates.get` shows the image by digest, the command, the pool and the limits the user agreed to.
- [ ] The user heard the estimate or the worst case before the launch.
- [ ] `training-runs.get` shows `completed`, or the user knows the current status and how to pick the run up.
- [ ] `training-runs.chart-metrics` returned the main metric and the user saw its first and last value.
- [ ] `checkpoints.list` shows at least one Checkpoint; the final report names the run, the best Checkpoint and the GPU hours used.

## Next

- `experiment`: a follow-up run with one change, and the comparison.
- `model-release`: promote the Checkpoint to a Model.
- `evaluation-job`: evaluate the Checkpoint or the Model on a real robot or as replay; in simulation the launch is `simulation-suite`.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Pools | `rfabric compute-pool ls -f status=active` |
| Platform training image, Docker sign-in | `rfabric platform-image ls --kind training` (`imageDigest`), `rfabric auth configure-docker` |
| Create the template | `rfabric launch-template create --slug <slug> --data @template.json [--code-version <commit>] [--experiment-tracker-connection <connection id>]` |
| Preview | `rfabric training run <template slug or id> --preview --experiment <experiment-id> [--dataset-version <id>]` |
| Launch | `rfabric training run <template slug or id> --experiment <experiment-id> [--dataset-version <id>] [--config-overrides 'steps: 5000'] [--compute-overrides 'gpuCount: 1'] [--image <repository>@sha256:<digest> --code-version <commit>] [--base-model <id>] [--tag <tag>] [--experiment-tracker-connection <connection id> \| --no-experiment-tracker-connection] [--idempotency-key <key>] [--wait]`; each override flag takes a JSON or YAML object, inline, `@file` or `-` for stdin; it prints the run and `App: <the run's page>`, and `--idempotency-key` keys only the launch |
| A training entry of rfabric.yaml | `rfabric init --train ...`, `rfabric check`, `rfabric run training <name> [--again]` (`rfabric-yaml.md`) |
| Follow | `rfabric training-run wait <run-id>`, `rfabric training-run get <run-id>` (also prints `trackerRunUrl` when the run has one, `metricSummaries` and `ingestionLimits`); a wait exits 0 completed, 40 cancelled, 50 failed, 60 when `--wait-timeout` ran out (the run goes on) |
| Metrics | `rfabric training-run chart-metrics <run-id> --tier overview [--series <name>]` |
| Training output, machine load | `rfabric compute-attempt ls -f computeTaskId=<task-id>`, `rfabric compute-attempt logs <attempt-id> --tail 200`, `rfabric compute-attempt system-metrics <attempt-id> [--node <n>] [--tier chart]` |
| Checkpoints | `rfabric checkpoint ls -f trainingRunId=<run-id>`, `rfabric checkpoint files <checkpoint-id> [--download <dir>] [--resume]`; `--download` writes each file to `<dir>/<relativePath>` and checks its size and SHA-256 |
| Every file of a run | `rfabric training-run files <run-id> [--download <dir>]` |
| Run outputs, media | `rfabric training-run outputs ls <run-id>`, `rfabric training-run outputs download <run-id> --dir <dir>`; `rfabric training-run media ls <run-id> [--series <name>] [--step-from <step> --step-to <step>]`, `rfabric training-run media download <run-id> <media-id> [--dest <file>]`; a download whose SHA-256 does not match is deleted and exits 1 |
| Cancel | `rfabric training-run cancel <run-id> --reason "..."` |
| Retry, resume | `rfabric training-run retry <run-id> [--resume-from <checkpoint-id>]` |
| Continue, read outputs | `rfabric training run <template slug or id> --experiment <experiment-id> --resume-from <checkpoint-id>`, `--input-run-output <tro-id>` (repeatable) |
