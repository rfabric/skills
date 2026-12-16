---
name: external-training-run
description: >-
  A training run that ran outside rFabric, recorded as a TrainingRun with its status, metrics, logs, media, run outputs and verified checkpoint bytes, ready to evaluate or promote. Use when asked to record, track, report or import a run trained locally, on a cluster or by a vendor, to import finished runs or a whole Weights & Biases project, to register or upload a checkpoint, to upload rollout videos, plots or result files of such a run, to raise an alert from it, to find out why a checkpoint is not verified, or to export a run's reproducibility record. Not for training on rFabric compute - that is `training-run`.
---

# Record a run trained outside rFabric

The user ends up with a TrainingRun (`run_...`) that rFabric did not execute but knows in full: what it trained on, how it went, and its Checkpoint (`ckpt_...`) with bytes rFabric stores and has verified. A run whose compute config names no image is never started by rFabric: the training code, or you on its behalf, reports to it. The run belongs to an Experiment (`exp_...`); each checkpoint file travels through one UploadSession (`ups_...`). Optionally the run also carries media (images, video, audio, histograms, point clouds, plots at a training step) and run outputs (`tro_...`, result files such as an exported policy).

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Create the TrainingRun | agent | `experiments.list`, `training-runs.create` | none |
| 2 | Report status, metrics and logs | agent, or the user's training code | `training-runs.status`, `training-runs.create-metrics`, `training-runs.create-logs` | the training itself |
| 3 | Close the run | agent | `training-runs.status` | none |
| 4 | Register the Checkpoint | agent | `checkpoints.create` | none |
| 5 | Upload its bytes | agent, from the machine that holds the files | `checkpoints.upload`, `checkpoints.upload-sessions`, `checkpoints.upload-sessions-grant`, `checkpoints.upload-sessions-complete` | per file: assembly and a size and CRC-32C check |
| 6 | Confirm verification | agent | `checkpoints.get`, `checkpoints.files` | rFabric digests every file again; report after 10 minutes |
| 7 | Export the record | agent | `training-runs.reproducibility-export`, `training-runs.export` | none |
| 8 | Media, run outputs and alerts (optional) | agent, or the user's training code | `training-runs.create-media`, `training-runs.create-outputs`, their upload session operations, `training-runs.alerts` | per file: assembly and a size and CRC-32C check |

Order matters in two places: metrics and logs are refused once the run is closed, so step 3 comes after the last metric; run outputs are accepted until 1 hour after the run closed. Checkpoints can be registered from the first in-flight report on, also after the run is closed.

Python training code can do steps 1 to 3 and 8 by itself with `TrainingHarness` of the SDK `rfabric-sdk` (`log_media`, `register_output`, `alert`): then you only read what arrives.

The SDK writes nothing to an experiment tracker. A run recorded here reaches Weights & Biases (W&B) through a mirror rule with training runs and checkpoints, which copies its config, metric history, summary, logs and checkpoints once it is reported (`training-run`, its experiment tracker file, steps 6 to 8).

## Before you start

- **Permissions**:

| To | Permission | Built-in roles |
| --- | --- | --- |
| create or import a run | `training:launch` | member, operator, admin, owner |
| import a W&B project | `training:launch`, `integration:read` and write access to the workspace | member, operator, admin, owner |
| report status, metrics, logs; upload checkpoint bytes | `training:report` | member, operator, admin, owner |
| register a Checkpoint | `training:checkpoint` | operator, admin, owner |
| read and export | `training:read` | member, operator, admin, owner |

- **Needs**: an Experiment (`experiment`, or `experiments.create` with `workspaceId` and `name`); the DatasetVersions (`dsv_...`) the run trained on, when that data is in rFabric (`dataset-version`); the checkpoint files on a disk you or the user can read.
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| Where it trains and who reports | decides whether you report or their training code does | default: you report from what they give you |
| Parameters of the run | `config`, the heart of the record | their training command or config file |
| Data it trains on | binds the run to frozen data | `dataset-versions.list`; none when the data is not in rFabric |
| Code version, seed, base weights | reproducibility; frozen at the first report | their git commit and whether the tree was clean; the seed; a Model id or an external reference with its hash |
| Checkpoint directory and its step | what to register and upload | the training code's output directory |

## Decisions

| Option | Choose when | Consequence |
| --- | --- | --- |
| Create the run and report (recommended) | the run is about to start, is running, or its timings, logs and checkpoints matter | a status history with real start and end times, progress, stale detection |
| Import finished rows ("Import finished runs" below) | many finished runs come from a tracker and their metrics are enough | up to 100 runs per call; each run lands `completed` or `failed` with its real start and end, its summary metrics and its metric history, without logs; importing the same row again updates its run |
| Import a W&B project ("Import a W&B project" below) | the runs are in a W&B project and a tracker connection reaches it | rFabric reads the project itself: every finished run with its full history, its checkpoints as references to where W&B points; no rows to build; importing again updates the runs |

| Option | Choose when | Consequence |
| --- | --- | --- |
| Upload the checkpoint bytes (recommended) | the checkpoint will be evaluated, promoted, downloaded or fine-tuned from | rFabric stores the bytes in the workspace's data storage and verifies them; they are write-once |
| Reference outside storage (`objectUri` at registration) | the bytes must stay where they are | the Checkpoint is `external` for good: never verified, never uploadable, not downloadable through rFabric |

## Steps

### 1. Create the TrainingRun

`training-runs.create`:

```json
{
  "experimentId": "exp_...",
  "name": "act-workstation-01",
  "datasetVersionIds": ["dsv_..."],
  "config": { "steps": 20000, "batchSize": 8, "lr": 0.0001 },
  "computeConfig": { "gpuCount": 1 },
  "codeVersion": "<git commit>",
  "codeVersionDirty": false,
  "randomSeed": 42,
  "environment": { "python": "3.12", "torch": "2.6" },
  "notes": "trained on the lab workstation",
  "tags": ["external"]
}
```

- Keep `image` out of `computeConfig`. With an image rFabric starts the run on its own compute and it costs money: that is `training-run`.
- `config` is required; every top-level key is a parameter of the run. `computeConfig` without an image is a description: `gpuCount` there lets the workspace's training portfolio count the run's GPU hours.
- `datasetVersionIds`: versions of this workspace whose `exportStatus` is `completed`, each once. Leave it out for data rFabric does not hold.
- Base weights: `baseModelId` (a Model, `mdl_...`) or `externalBaseRef` (`identifier`, `weightHash`), not both.
- `inputTrainingRunOutputIds` (optional): run outputs (`tro_...`) of other runs of the workspace this run trains from, at most 32, each `stored`; lineage then links them to this run.
- The run starts `queued`. At its first in-flight report `config`, the data, the input run outputs, `codeVersion`, `randomSeed`, the base and `environment` freeze; afterwards only `name`, `notes`, `tags` and `attributes` change (`training-runs.update`). Read the record back to the user before step 2.

### 2. Report status, metrics and logs

**Status**: `training-runs.status`.

| Field | Rule |
| --- | --- |
| `status` | `provisioning`, `running`, `checkpointing`, `completed` or `failed`. Allowed moves: `queued` to `provisioning` or `running`; `provisioning` to `running`; `running` and `checkpointing` to each other; either of those two to `completed`. `failed` from any open status. A run cannot go from `queued` straight to `completed`. |
| `reportId` | a fresh UUID per report. The same id with the same body is replayed without effect; with another body it is refused. |
| `eventTime` | when it happened, ISO 8601. The first in-flight report's time becomes `startedAt`, the closing report's `completedAt`: report true times and the duration is right even when you report late. |
| `progress` | `currentStep`, and optionally `totalSteps`, `currentEpoch`, `totalEpochs`, `etaSeconds` |
| `metrics`, `environment` | stored only by a report that changes the status. An `environment` that differs from the one declared at creation is recorded on the run as `environmentDrift`. |

The response is `status` and `cancelRequested`. Repeat the current status with fresh `progress` while training runs: a run silent for the workspace's stale interval (15 minutes by default) gets `staleFlag` true, and a workspace may fail silent runs automatically (after 1 hour by default).

A run that already finished is reported the same way, late: `running` with its real start as `eventTime`, its metrics and logs, then the closing report with its real end.

**Metrics**: `training-runs.create-metrics` with a unique `batchId` and `points` (1 to 1000), each `series`, `step`, `timestamp`, `value`, optional `worker` (`rank`, `node`). The result counts `accepted` and `duplicates`; the same `batchId` with the same points is safe to resend.

**Logs**: `training-runs.create-logs` with a unique `batchId` and `lines`, each `timestamp`, `level`, `source`, `text`, optional `worker`; at most 1 MiB per batch. `sensitive` true marks the batch for the shorter retention. Do not send lines that contain secrets.

- Retention, unless the workspace changed it: metric points 365 days, log lines 90 days, sensitive log lines 30 days. A run whose Checkpoint was promoted to a Model keeps all of it.
- Limits per run, read from `ingestionLimits` on `training-runs.get` (`limit` and `used`): metric points per minute (30,000 unless the workspace set another), distinct metric series (10,000), and the size of one log line or one entry of a status report's `metrics` (65,536 bytes). A batch over a limit is refused whole and nothing of it is stored (Problems).
- Distributed training code that puts `worker` on its points and reports a series named `throughput` can be diagnosed with `training-runs.worker-summary`: mean throughput per worker, `stragglers` (below 80% of the mean), `desync` (latest steps more than 10 apart).
- Read back what arrived: `training-runs.get` (with `metricSummaries`: per series `last`, `min`, `max`, `mean` and `direction`), `training-runs.list-metrics`, `training-runs.list-logs`, `training-runs.transitions`.
- Training code that reports by itself runs the CLI commands at the end, in a terminal where the user is signed in.

### 3. Close the run

Send every remaining metric and log batch first. Then one last `training-runs.status`: `completed` with the final `metrics` summary and `progress`, or `failed` with `errorMessage`. Say before the call that it is final: a closed run accepts no status, metric or log.

### 4. Register the Checkpoint

`checkpoints.create` with `trainingRunId`, `step`, and optionally `epoch`, `formatLabel` (for example `safetensors`) and `metrics`. Without `objectUri` the Checkpoint starts with `storageState` `unverified` and waits for its bytes.

- `metrics` with `val_loss` or `loss` decide the run's `bestCheckpoint`: the best `val_loss` by its direction (`rule` `best_val_loss`; lowest unless the Experiment declares otherwise), else the best `loss` (`best_loss`), else the last Checkpoint (`final`).
- The run must have reported an in-flight status, and must not be `cancelled`.

### 5. Upload its bytes

1. **Manifest**: for every file of the checkpoint directory its `relativePath` (letters, digits, `.`, `_`, `-` and `/`; no `.` or `..` segment; each once), `sizeBytes`, lowercase hex `sha256` and `crc32c` (`rfabric-basics`, Bytes). At most 10,000 files. Tell the user the file count and the total size. With many files, prefer `rfabric checkpoint upload` (The rfabric CLI).
2. **Start**: `checkpoints.upload` with body `{"files": [...]}`. It returns `uploadGroupId` and one entry in `sessions` per file: `relativePath`, `sessionId`, where the file is written (`objectUri`, `storageConnectionId`), `status` and `grant`. A session that is already `completed` (`grant` null) holds bytes the workspace stores: send nothing for it.
3. **Send each `inProgress` file** as its `grant` says (`rfabric-basics`, Bytes): a `single` grant in one request, a `multipart` grant part by part. For a `multipart` grant, acknowledge each part after its PUT with `checkpoints.upload-sessions-parts-acknowledge` (`parts`, each `{"partNumber", "etag"}`): completion refuses a part that was not acknowledged (`part_not_acknowledged`). Grant URLs expire after about an hour: `checkpoints.upload-sessions-grant` returns a fresh grant for the same upload. After an interruption, `checkpoints.upload-sessions` gives `acknowledgedParts` (part number to `etag` of the parts already recorded): skip them and reuse those `etag` values.
4. **Finish each file**: `checkpoints.upload-sessions-complete`, with every `{"partNumber", "etag"}` for a `multipart` grant, without parts for a `single` one. It answers 202: rFabric assembles the file and checks its size and CRC-32C in the background. Poll `checkpoints.upload-sessions` until `status` is `completed`. `aborted` with an `abortReason` means the assembled bytes did not match what the manifest declared: the Checkpoint is back to `unverified`; start again at 2.

- Interrupted: call `checkpoints.upload` again with the identical manifest. It returns the same sessions and the upload continues.
- To give up: `checkpoints.upload-sessions-abort` on each open session. The next `checkpoints.upload` starts the upload over.
- The grant, acknowledge, complete and abort calls answer without the `data` wrapper.

### 6. Confirm verification

When the last session is `completed`, rFabric digests every stored file again. Poll `checkpoints.get` until `storageState` leaves `uploading`; after 10 minutes stop and report where it stands, with the Checkpoint id:

| `storageState` | Meaning | Do |
| --- | --- | --- |
| `verified` | the bytes are stored and match; `contentHash`, `size`, `verifiedAt` and `objectUri` (the Checkpoint's folder) are set | prove it with `checkpoints.files`: it lists every file with its `sha256` and a `downloadUrl` |
| `verification_failed` | `verificationFailures` lists each file with a `reason`: `digest_mismatch`, `member_missing`, `member_undeclared` or `verification_error`; the stored bytes were removed | fix the files or the manifest, then step 5 again |
| `unverified` | a session was aborted or expired | step 5 again |
| `uploading`, still, after the wait | a file is not complete, or the check has not finished | `checkpoints.upload` again with the identical manifest: it returns every session with its `status`; finish the open ones, then poll again |

A verified Checkpoint cannot be uploaded again. To replace its bytes, register another Checkpoint.

### 7. Export the record

- `training-runs.reproducibility-export` returns `document` (`config`, `datasetVersionIds`, `simAssetVersionIds`, `codeVersion`, `ci` (the CI build that launched the run, null for this run), `image` (the training image, null without one), `baseModelId`, `randomSeed`, `environment`, `metrics`, `provenanceMix`, `consumedManifestChecksum`, `runId`, `exportedAt`, `schemaVersion`) and `signature`, a base64 HMAC-SHA256 over the document's JSON. Hand both over together and unchanged: any edit to the document breaks the signature.
- `training-runs.export` returns the run's stored fields and every metric point in one answer. It can be large; save it to a file instead of printing it.

### 8. Media, run outputs and alerts

Both kinds of file go up like a checkpoint file (step 5): the create call declares the file and opens an upload session, and returns `upload` (`sessionId`, `status`, `grant`). Send the bytes as the grant says; for a `multipart` grant acknowledge each part right after its PUT with the session's parts-acknowledge operation (below; `parts`, each `{"partNumber", "etag"}`). Then complete the session: with every `{"partNumber", "etag"}` for a `multipart` grant, without parts for a `single` one. Completion without the acknowledgement refuses the part as `part_not_acknowledged`. Poll the session until it is `completed`. The same create again (same content) answers 200 with the existing item and its session handle, so an interrupted upload resumes; the session's grant operation (below) gives fresh URLs.

- **Media**: `training-runs.create-media` with `series`, `step`, `mediaType`, `sizeBytes`, `contentHash` (lowercase hex SHA-256) and `crc32c`. Types and limits: `image/png`, `image/jpeg`, `image/webp` (20 MiB), `video/mp4` (500 MiB), `audio/wav`, `audio/mpeg`, `audio/ogg` (100 MiB), and JSON documents `application/vnd.rfabric.histogram+json`, `application/vnd.rfabric.point-cloud+json`, `application/vnd.rfabric.plot+json` (16 MiB; their shapes are in the operation's description). Session operations: `training-runs.media-upload-sessions`, `training-runs.media-upload-sessions-grant`, `training-runs.media-upload-sessions-parts-acknowledge`, `training-runs.media-upload-sessions-complete`, `training-runs.media-upload-sessions-abort`. The item turns `stored`, or `failed` with `failureReason`; read with `training-runs.list-media`.
- **Run outputs**: `training-runs.create-outputs` with `name` (path relative to the output directory, unique per run), optional `typeLabel` (for example `onnx`), `sizeBytes`, `contentHash` and `crc32c`, while the run is open or within 1 hour after it closed. Session operations: `training-runs.outputs-upload-sessions`, `training-runs.outputs-upload-sessions-grant`, `training-runs.outputs-upload-sessions-parts-acknowledge`, `training-runs.outputs-upload-sessions-complete`, `training-runs.outputs-upload-sessions-abort`. The output turns `stored` or `failed`; read with `training-runs.list-outputs`, and its bytes with `training-runs.files`. Other runs can read it (`inputTrainingRunOutputIds`).
- **Alerts**: `training-runs.alerts` with a fresh `reportId`, `title` (1 to 200 characters), `text` (at most 4,000) and `severity` (`info`, `warning`, `error`, `critical`) fires an Alert on the run that reaches the run's creator and the workspace's alert routing (`alerting`). Say what it sends before the call. `status` `rateLimited`: the run already sent 10 alerts in the last 60 minutes and this one was not sent.

## Import finished runs

`training-runs.import` with `workspaceId`, `sourceTracker` (`wandb` for runs read from Weights & Biases, `generic` for any other source) and `rows` (1 to 100), each:

```json
{
  "sourceId": "acme-robotics/pick-place/3k9x2m1q",
  "experimentName": "ACT chunk size",
  "name": "chunk-20",
  "status": "completed",
  "config": { "chunkSize": 20, "steps": 20000 },
  "startedAt": "2026-03-02T08:00:00Z",
  "completedAt": "2026-03-02T10:15:00Z",
  "metrics": { "val_loss": 0.033 },
  "metricPoints": [{ "series": "val_loss", "step": 20000, "value": 0.033, "observedAt": "2026-03-02T10:15:00Z" }],
  "tags": ["imported"]
}
```

- Required: `sourceId`, `experimentName`, `status` (`completed` or `failed`), `config`, `startedAt` and `completedAt` (not before `startedAt`). Optional: `name` (the `sourceId` when left out), `metrics` (the run's summary values), `metricPoints` (`series`, `step`, `value`, `observedAt`; at most 50,000 across the call), `tags`. Any other key is refused. From W&B: the run's config is `config`, its summary is `metrics`, and each history row gives one point per numeric key, with `_step` as `step` and `_timestamp` (Unix seconds) as `observedAt` in ISO 8601.
- The Experiment is found by its exact name in the workspace, and created when there is none: tell the user which ones the import will create.
- A run is keyed by the workspace, `sourceTracker` and `sourceId`: make every `sourceId` unique to its tracker and project, for example `<entity>/<project>/<run id>`. A row imported before updates its run: every field comes from the row again (a missing `metrics`, `tags` or `name` clears or resets it, and a new `experimentName` moves the run), and points the run already holds (same `series` and `step`) keep their first value. Say so before importing over earlier runs.
- The result is `imported` (runs created), `updated` (runs updated) and `errors` (`sourceId`, `error`), one per failed row: a failed row writes nothing, and the other rows are kept. A body that fails validation writes nothing at all (Problems).
- Optional: `project` in the body (kept on each run as `importProvenance` `project`), and per row `checkpoints` (at most 1,000, each `step`, `objectUri` and optional `epoch`, `contentHash`, `metrics`): registered as external Checkpoints whose bytes stay where `objectUri` points; a repeat updates them by `objectUri`.
- Verify with `training-runs.list` (query `experimentId`) and `training-runs.chart-metrics`. Checkpoints of an imported run follow steps 4 to 6.

## Import a W&B project

1. A `verified` tracker connection that reaches the workspace: `training-run`, its experiment tracker file, steps 1 and 2. It reads the projects of its `entity` only.
2. `integration-connections.projects` with `pathParameters` `id` (the connection) and query `workspaceId` lists the project names. Ask which one.
3. Before the import, say what it does: every finished run of the project becomes a TrainingRun of the workspace. Its W&B group names the Experiment (the project name for a run without a group), created when missing; name, config and tags come along, the summary becomes `metrics`, the full history becomes metric points; finished runs land `completed`; failed, crashed and killed runs land `failed`; runs still going are skipped. Each version of the run's `model` artifacts becomes a Checkpoint with an `objectUri` (the object in the user's own storage, else the W&B address), whose bytes rFabric never copies; a version without `step` in its metadata is skipped. A run imported before, by the W&B run id as `sourceId`, is updated: every field from W&B again.
4. `integration-connections.import` with `pathParameters` `id` and body `workspaceId`, `project` answers 202 with an Operation. Follow `operations.get`: `subject` the project, `progress` `current` of `total` runs, and `progressDetails` `failedRuns`, each run not imported as `key` (the W&B run id, or `<run id>/<artifact name>:v<version>` for a checkpoint) and `reason` (`Run not finished`, `Checkpoint step missing`, or the refused row's message). It ends `succeeded` with `result` `imported`, `updated`, `failed`, or `failed` with `error` (`code`, `message` and the counts so far) when the connection was disabled, egress was refused or W&B stopped answering. Runs written before a failure stay; `operations.cancel` stops it the same way. An import again continues where runs are missing and updates the rest.
5. Report the counts and every run not imported, with its reason. Imported runs carry `trackerRunUrl`, their W&B page.

In the app: Integrations > Experiment tracking > Weights & Biases > the connection > Imports > Import project (Into workspace, W&B project, Start import). Each import is a row: the project, the workspace, its progress in runs, then its counts and each run not imported with its reason.

A W&B project import keys each run by its W&B run id. To bring the same project in through rows as well, use the bare run id as `sourceId`, or each run lands twice.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `CONFLICT` (409), "Transition ... is not allowed" | the report does not follow the allowed moves | read the run's `status`; report `running` before `completed` |
| `CONFLICT` (409), "is terminal" | the run is closed, or someone cancelled it in rFabric | a cancelled run stays cancelled: tell the user to stop their training code, rFabric cannot stop a process it does not run |
| `CONFLICT` (409), `reason` `idempotency_conflict` in `details` | a `reportId` or `batchId` was reused with other content | send it under a fresh id |
| `CONFLICT` (409), `reason` `run_terminal` in `details` | metrics or logs sent to a closed run, or a run output more than 1 hour after it closed | nothing to do; next time send them before step 3 |
| `VALIDATION_ERROR` (422) with `offendingIndexes` in `details` | metric points with a value that is not a finite number | drop or fix those points and resend under another `batchId` |
| `VALIDATION_ERROR` (422) on `training-runs.import`, `details.issues[].path` | the named field is wrong: `rows.<i>.completedAt` before `startedAt`, `rows` over 100 or over 50,000 `metricPoints`, a missing or unknown key; nothing was written | fix the rows, or split them into more calls |
| `connection_not_active` (409), `details` `status` | the tracker connection is not `verified`; nothing was imported | verify it (`training-run`, its experiment tracker file); a disabled or revoked connection cannot be verified: connect again |
| `tracker_unavailable` (503) on `integration-connections.projects` | W&B did not answer, or answered 429 or 5xx | try again in a moment |
| `egress_refused` (403), `details.governingRule` | the organization's allowlist or the workspace's residency rules refuse the connection's host; nothing was called | `data-governance`, step 7 |
| `training_run_metric_rate_exceeded` (429) | the batch would take the run over its metric points per minute; nothing of it was stored | wait the `Retry-After` seconds, then resend the same batch with the same `batchId` |
| `training_run_series_limit_exceeded` (422), `series` in `details` | the batch adds series beyond the run's series limit | send points of existing series only; tell the user which new series were refused |
| `training_run_value_too_large` (422), `index` in `details` | one log line or status `metrics` entry is over the value size limit | shorten it and resend under another id |
| `VALIDATION_ERROR` (422), `field` in `details` `mediaType` or `sizeBytes` (with `details.limitBytes`) on media | a type rFabric does not take, or a file over its type's limit | convert or shrink the file |
| `run_output_exists` (409) | the run already has an output of that `name` with other content | pick another `name` |
| media or output `failed` after completion | its bytes did not match `contentHash`, or a document broke its format (`failureReason` `invalid_document: <field>`) | fix the file, then create it again: a `failed` item is reopened with a new session |
| `CONFLICT` (409), `reason` `dataset_version_not_ready` in `details` | a DatasetVersion's files are still being written | wait for `exportStatus` `completed` |
| `CONFLICT` (409) on `checkpoints.create` | the run has not started, or was cancelled | report `running` first |
| `VALIDATION_ERROR` (422), `code` `external_storage` in `details` | the Checkpoint was registered with `objectUri` | register another Checkpoint without it, and upload to that one |
| `already_verified` (409) | the bytes are verified and write-once | nothing to upload; register another Checkpoint to replace them |
| `manifest_mismatch` (409) | an upload is in progress with a different manifest | resume with the original manifest, or abort its sessions and start again |
| `VALIDATION_ERROR` (422) on an upload session's complete, `part_not_acknowledged` or `etag_mismatch` in the message | a part was not acknowledged after its PUT, or its `etag` differs from the acknowledged one | acknowledge the missing parts with the session's parts-acknowledge operation; send a mismatched part again, acknowledge it, then complete |
| HTTP 403 from a grant URL | the URL expired (about an hour), or a header of the grant was not sent | the session's grant operation, then send with every header |
| `checkpoints.files` lists a file with `downloadUrl` null | rFabric holds no bytes it can hand out for this Checkpoint: not uploaded yet, or `external` | finish steps 5 and 6; an `external` Checkpoint is read where it is |
| `staleFlag` true on the run | no report for the stale interval | report the current status with `progress`; the flag clears |
| 403 on `checkpoints.create` | the user lacks `training:checkpoint` (a member does) | an organization admin grants it, or an operator registers the Checkpoint |

## Done when

- [ ] `training-runs.get` shows the run `completed` or `failed` with `startedAt`, `completedAt` and the summary `metrics`.
- [ ] `training-runs.list-metrics` returns the series the training code produced.
- [ ] `checkpoints.get` shows `storageState` `verified` and a `contentHash`.
- [ ] `checkpoints.files` lists every uploaded file with its `sha256`.
- [ ] The final report names the run, the Checkpoint, its `contentHash`, and where the exported record was saved if the user asked for one.
- [ ] A W&B project import: `operations.get` shows `succeeded`, and the user heard `imported`, `updated`, `failed` and each run not imported.

## Next

- `model-release`: promote the verified Checkpoint to a Model.
- `evaluation-job`: evaluate the Checkpoint or the Model.
- `experiment`: compare this run with the others of its Experiment.
- `training-run`, its experiment tracker file: a mirror rule that copies the recorded runs and checkpoints into W&B.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Create the run | `rfabric training-run create --data @run.json [--dataset-version <id>] [--tag <tag>] [--notes "..."]` |
| Report status | `rfabric training-run report-status <run-id> --status running [--event-time <RFC 3339>]`, `--status completed --metrics @summary.json`, `--status failed --error-message "..."` |
| Report metrics, logs | `rfabric training-run metrics report <run-id> --data @metrics.json`, `rfabric training-run logs <run-id> --data @logs.json` |
| Read metrics, logs | `rfabric training-run metrics fetch <run-id> [--series <name>]`, `rfabric training-run logs <run-id> [--query <text>]` |
| Read media, run outputs | `rfabric training-run media ls <run-id>`, `rfabric training-run outputs ls <run-id>`, `rfabric training-run outputs download <run-id> --dir <dir>` |
| Register a Checkpoint for upload | `rfabric checkpoint create --data '{"trainingRunId":"run_...","step":20000,"formatLabel":"safetensors"}'` |
| Upload and wait for verification | `rfabric checkpoint upload <checkpoint-id> <dir> [--verify-timeout 30m]` |
| List files, download | `rfabric checkpoint files <checkpoint-id> [--download <dir>] [--resume]`; `--download` writes each file to `<dir>/<relativePath>` and checks its size and SHA-256 |
| Reproducibility record | `rfabric training-run reproducibility-export <run-id>` |
| Full export | `rfabric api get /api/training-runs/<run-id>/export` |
| Import finished runs | `rfabric training-run import --source-tracker <wandb or generic> --rows @rows.json [--workspace <workspace slug or id>]`; prints how many runs were imported and updated, and each failed row |
| Projects of a tracker connection | `rfabric integration-connection projects <connection id> [--workspace <workspace slug or id>]` |
| Import a W&B project | `rfabric integration-connection import <connection id> --project <project> [--workspace <workspace slug or id>] [--wait] [--timeout 30m]`; with `--wait` it prints `imported`, `updated`, `failed` and under `failed runs:` one line per run not imported, `<key>: <reason>`; exits 0 started or succeeded, 8 the wait timed out, 9 failed or cancelled, 6 on `connection_not_active` (with the verify command as hint); without `--wait`: `rfabric operation follow <operation id>` |

`rfabric checkpoint upload` hashes every file, uploads, resumes after an interruption and waits for `verified`: one command replaces steps 5 and 6. Prefer it for a checkpoint of many files: the user approves one command instead of several calls per file. With a shell, run it yourself after the user approves; without one, hand it over as a "Your turn" block.
