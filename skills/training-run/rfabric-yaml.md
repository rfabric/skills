# Training in rfabric.yaml

Read this when the user keeps their training in their repository's rfabric.yaml, wants a `training` entry written or changed, runs `rfabric run training`, or a launch template is refused with `definition_repository_managed`. One entry is the training folder, its command, its data and its compute; it expands into a LaunchTemplate and an Experiment of the entry's name, and each run is a TrainingRun. The file's rules, `when` and how merging publishes are in `ci-integration` (its rfabric.yaml page); training from a protected tag, the Train grant and the chain to a packaged, evaluated model are in `ci-integration` (its training page). `SKILL.md` beside this file covers following a run and taking its checkpoint.

```yaml rfabric.yaml
training:
  act:
    build: ./training
    command: python /home/rfabric/train.py
    datasets: [put-away-demos]
    config: {steps: 100000, batchSize: 8}
    gpu: 1
    limit: 8h
    check: {config: {steps: 200}, gpu: 0, limit: 15m}
```

Read aloud: `act` trains on the put-away demonstrations with one GPU for at most eight hours whenever someone runs it, and proves itself on pull requests with a 200-step run.

## The keys

| Key | Meaning | Becomes |
| --- | --- | --- |
| `build` | the training folder with its Dockerfile, built `FROM` the platform training image: rFabric passes it as the build argument `RFABRIC_TRAINING_IMAGE` (`rfabric-basics`, Images the user builds); the pipeline builds it, so no image, digest or registry is written | the template's training image, from the proven build |
| `command` | the command the training image runs: one string, split as a shell would without running one, or a list of words | `defaultConfig` `command` |
| `datasets` | dataset versions it trains on, by name (the newest active version, recorded on the run) or `name@1.2.0` | the run's dataset versions |
| `config` | the run's parameters, handed to the command; `command` and `env` are rFabric's | `defaultConfig`; its keys are the only ones a launch may override |
| `gpu`, `cpu`, `memory`, `disk` | per node; `memory` and `disk` as `16Gi`. Left out: the launch template defaults (`SKILL.md`, step 3) | `defaultComputeConfig` |
| `limit` (required) | real time one run may take, which bounds its cost (`8h`) | `maxRuntimeS`; the guardrails |
| `pool` | a compute pool of the workspace by name; default the one admission picks | the template's pool |
| `baseModel` | a Model of the workspace the run starts from: name (newest version) or `name@version` | the run's base model |
| `scene` | a scene staged for simulation-native training: `./` a file or folder, or a published scene | the staged sim asset version |
| `check` | the pull request's short run: `config` overrides of declared keys, and resources and `limit` no larger than the entry's | a test run on every pull request that touches the training |
| `when` | default manual; `tag <pattern>`, `new data`, `nightly`, `weekly` need the Train grant (`ci-integration`) | - |

The guardrails are derived, never written: a launch may override only the `config` keys, the GPU count and the runtime; at most `gpu` GPUs and `limit`; at most `gpu` times `limit` GPU hours per run.

## Steps

1. **Write the entry.** In an empty folder, `rfabric init --starter training` writes a working training folder (Dockerfile on the platform training image, a training command on `rfabric_training`), its entry and the CI file. For existing code, `rfabric init --train --build ./training --command "python /home/rfabric/train.py" --datasets <name> --gpu 1 --limit 8h` writes the entry; a dataset name the workspace does not hold is refused with the ones it holds. Without a shell, write it with the user from the table, and show the guardrails it implies. `definition-directories.export` brings the workspace's trainings into the file when rfabric.yaml states them whole.
2. **Check it.** `definition-directories.create` with `action` `preview` and `expand` true (body in `ci-integration`, step 3): the entry's launch template and experiment with every default. `triggers` shows what a pull request runs (the build and `check`) and what can start a full run.
3. **Publish it.** Merging publishes the launch template and the experiment and starts no run.
4. **Run it.** Run in the app, `rfabric run training <name>`, or `workflow-submissions.create` with `integrationConnectionId`, `workspaceId` and `run` `{"section": "training", "name": "<name>"}`. An identical request (same training build, dataset versions and config) answers the finished or running run (`reused` true); `again` true (`--again`, Run again) starts a new one under a new budget decision: say which before the call. `rfabric run` from a working tree builds the training image itself, pulling the platform training image with a registry sign-in it requests, and its run is unproven.
5. **Follow it.** `workflow-executions.get`: `trainingRuns` with `trainingRunId`, `status` and `bestCheckpoint`; then `SKILL.md` steps 6 and 7 on the run.

## Who owns the template

A merged training entry's launch template carries the repository in `ci` and the definition directory path in `directoryPath`. `launch-templates.update` and `launch-templates.delete` refuse changes with `definition_repository_managed` (409; `details` names `repository`, `directoryPath` and `commit`): edit the owning rfabric.yaml and merge. A definition directory can adopt an unmanaged template by declaring it unchanged. Merge deprecates a removed entry unless an improvement program still launches from it (`entry_in_use`).

## Problems

The problem codes of rfabric.yaml are in `ci-integration` (its rfabric.yaml page). Specific to training:

| Signal | What it means | Do |
| --- | --- | --- |
| `invalid_type` on `limit` | the entry has no `limit`: every training states how long one run may take | add `limit` |
| `config_key_reserved` | `config` sets `command` or `env` | state the command as `command` |
| `override_not_allowed` | `check` overrides a `config` key the entry does not declare | declare it in `config`, or drop it |
| `override_exceeds_declared` | `check` asks for more GPUs, CPUs, memory, disk or time than the entry | lower it |
| `reference_unresolved` on `datasets`, `pool` or `baseModel` | no such dataset version, pool or model in the workspace | correct the name; `dataset-version` freezes a version |
| `definition_repository_managed` (409) | a definition directory owns the template | change it in the rfabric.yaml the error names |

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Write the entry | `rfabric init --starter training` (a new repository), `rfabric init --train --build <folder> --command "<command>" --datasets <name> --gpu <n> --limit <duration>` |
| Check it | `rfabric check --expand` |
| Run it | `rfabric run training <name> [--again] [--wait] [--output json]`; `--output json` prints the execution with its training runs and best checkpoints |
