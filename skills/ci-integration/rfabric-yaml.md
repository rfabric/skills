# rfabric.yaml

Read this before you write, change or explain rfabric.yaml: the file at the root of a definition directory that tells rFabric what it builds, trains, evaluates and deploys. It uses the words a robotics engineer says aloud; rFabric expands each entry into its entities. `rfabric check --expand` (or a preview with `expand` true) shows both side by side. Every section maps the user's names to entries that say what they do and when they run.

The smallest useful file checks a policy on every pull request against an evaluation the workspace already has:

```yaml rfabric.yaml
policy:
  put-away:
    build: ./policy
    evaluations: [put-away]
```

## Five rules that read any file

| Rule | Example |
| --- | --- |
| A value starting with `./` is a file or folder of the repository, relative to the folder holding rfabric.yaml; never `.` or `..` segments | `scene: ./scenes/warehouse.xml` |
| A bare name is an entry of this file, else something published in the workspace | `datasets: [put-away-demos]` |
| `name@version` pins a published version; a bare name takes the newest ready version, recorded on every run | `put-away-demos@1.2.0`, `warehouse@3` |
| `build:` is a folder with a Dockerfile (or a Python project), or the Docker Compose build keys `context`, `dockerfile`, `target`, `args`, `secrets` | `build: ./policy` |
| `when:` says when a thing runs; left out, the safe default applies (When) | `when: tag v*` |

A section, or one entry, may live in its own file with identical content: `evaluations: ./evaluations/` reads one file per entry, named after it. Names are a letter or digit, then letters, digits, `-` or `_` (at most 128). The first line `# yaml-language-server: $schema=https://api.rfabric.io/api/definition-directories/schema.json` gives editors completion and validation.

The file never holds ids, digests, registries, pool ids, client ids, secrets, approvals or robot enrollment: rFabric derives them, takes them from the connected repository, or keeps them out of Git.

## Sections

| Section | The user says | Keys | Becomes |
| --- | --- | --- | --- |
| `workspace` | where this work lives | `organization/workspace` by slugs; needed only when the repository acts in more than one workspace | - |
| `robotModels` | the robot's simulation model and interface | `description` (URDF, xacro, MJCF or OpenUSD; left out when the robot is part of the scene), `embodiment` (a YAML file of its observations and actions); at least one | a sim asset of kind `robot_description` whose version holds the embodiment; the name is the robot model a robot carries |
| `policy` | the code that drives the robot (a `Policy` class in a policy image), with its weights | `build`; `weights`, `package` (Weights); `evaluations` (names; default every evaluation of the file); `gpu`, `cpu`, `memory` of the candidate container; `when` | one Artifact per build (the policy image as its `inference_server` layer, the weights layer), registered for the Model of that name |
| `training` | how a model is trained | `build`, `command`, `limit` (required); `datasets`, `config`, `gpu`, `cpu`, `memory`, `disk`, `pool`, `baseModel`, `scene`, `check`, `when` | a launch template and an experiment of that name; each run a TrainingRun (`training-run`) |
| `evaluations` | what good looks like | `where`, `graded`, `fleet`, `runs`, `datasets`, `robotModel`, `scene`, `objects`, `instruction`, `observers`, `success`, `never`, `variables`, `seeds`, `within`, `limit`, `gates`, `simulation`, `gating`, `when` | criteria and a protocol; in simulation also a scenario, a suite and one advisory cell (`evaluation-definitions`) |
| `simulation` | a simulation program of their own | `build`, `adapter` (`mujoco`, `gazebo`, `isaac-sim`; required), `program`, `cpu`, `memory`, `gpu` | an adapter profile, its capabilities read from the image (`simulation-setup`) |
| `enrichment` | a method that describes or measures episodes | `build`; `cpu`, `memory`, `gpu`, `limit`, `pool`, `check` (`datasets` of fixture episodes), `when`. Name, version, outputs and settings come from the method's code | the method's registration (`enrichment`) |
| `datasets` | a named selection of episodes | `recipe`, `when` | a curated Dataset with its recipe; a DatasetVersion each time a version is frozen |
| `deployments` | which policy goes to which robots | `policy` (a `policy` entry), `fleet` (by name), `requires` (evaluations that must have passed on this exact build), `rollout` (`immediate`, `canary`, `percentage`; required if the fleet has no active deployment), `when` | a Deployment of the tested Artifact (`training.md`, `deployment-rollout`) |

Sizes: `memory` and `disk` are a number then `Mi`, `Gi` or `Ti` (`16Gi`); `gpu` and `cpu` are whole numbers. Durations: a number then `ms`, `s`, `m` or `h` (`30s`, `8h`).

**Builds**: the Dockerfile of a `policy`, `training`, `simulation` or `enrichment` build starts `FROM` the platform image of that kind, which rFabric passes as its build argument: `RFABRIC_POLICY_IMAGE`, `RFABRIC_TRAINING_IMAGE`, `RFABRIC_SIMULATION_<ADAPTER>_IMAGE` for the entry's `adapter` (`RFABRIC_SIMULATION_MUJOCO_IMAGE`), `RFABRIC_ENRICHMENT_IMAGE`. The pipeline and `rfabric run` pull it with a registry sign-in they request themselves; nothing of rFabric is installed from Git and the repository stores no token (`rfabric-basics`, Images the user builds). A Dockerfile that does not use the argument still builds. `rfabric init --starter policy|simulation|training|enrichment` writes a working build of each kind.

**Weights** (`policy` `weights`): `./weights` (a folder of the repository), `hf://organization/model@<40-character commit>` (a pinned Hugging Face repository), `act` (the best checkpoint of the training `act`, whole) or `{training: act, path: pretrained_model/}` (one folder of it). `package` names a command in the policy image that assembles the weights from a checkpoint or a Hugging Face repository; rFabric runs it, confirms the policy loads from the result with no network, and only then registers the model. Without `package` nothing is assembled.

**Datasets recipe**: `from` (1 to 20 sources, in order; each names a `dataset` of the workspace or a frozen `version`, with optional `where` (an episode query, `episode-search`), `take` (`all`, a number, a share such as `10%`, or `top <N>` by quality) and `share`), `size`, `mix` (`as they come`, `equal`), `duplicates` (`first source`, `both`), `splits` (name to share, adding up to 100%), `stratify` (`source`, `robot`), `seed`, `keepMatching`. Merging publishes the recipe and freezes nothing; a version is frozen by Freeze in the app, `rfabric run dataset <name>`, or `when: merge`.

## When

`when` takes one value or a list.

| Value | Fires on |
| --- | --- |
| `pull request` | a pull or merge request is opened or updated |
| `merge` | a push to the default branch |
| `tag <pattern>` | a tag matching the pattern. It starts a training or a deployment only when the tag is protected and the repository holds that grant (`training.md`) |
| `nightly`, `weekly` | rFabric's schedule, on what the default branch last published; no pipeline runs |
| `new data` | episodes arrive (enrichment), or a dataset a training names gets a new frozen version (training) |
| `manual` | someone presses Run in the app, or runs `rfabric run` |

| Section | Default | On a pull request that changes it | Never without an explicit `when` |
| --- | --- | --- | --- |
| `policy` | pull request, merge | build; run the evaluations the default branch published on the build | - |
| `evaluations` | pull request, merge | the published version decides the check; the changed definition also runs as a test run, shown separately | - |
| `evaluations` with `where: robot` | manual | validate; show the fleet and the runs | creating runs on robots |
| `robotModels`, `simulation`, scenes | published on merge | validate; list the evaluations affected | - |
| `training` | manual | build; run `check` (the short run) | a full run |
| `enrichment` | manual | build; run `check` on fixture episodes, storing nothing | writing records to workspace data |
| `datasets` | recipe on merge; freezing manual | show episode counts and splits | freezing a version |
| `deployments` | manual | validate; show the robots targeted | a rollout |

Rules that always hold, worth telling the user:

- Each definition directory uses its latest proven publish on the default branch. See [how the check treats pending or deleted definition directories](SKILL.md#reading-the-check). A tag, schedule, new data or Run in the app uses that publish too.
- A result counts only with build proof; without it the check stays pending.
- A tag or a merge alone starts no training and no deployment; that takes the grant and a protected trigger.
- A trigger runs its own thing and reuses the rest: it never starts upstream paid work whose own `when` does not match, it reuses a finished result or stops with the command that produces it.
- Builds reuse proven results under the same build tag (main file, Decisions, Build tag), training reuses by training build, datasets and config, and evaluations reuse by evaluation version and policy artifact. A repeat is asked for (`--again`, Run again).
- A removed entry is deprecated on merge, never deleted, and refused while something uses it. This includes a merge that only drops entries. A rename is a removal and a new entry.
- A merge that submits another definition directory and omits the removed one applies this rule to every entry the removed definition directory published. Removal waits for proof of every submission of that CI event. On GitLab and Bitbucket the rFabric builder verifies the file is absent. Retrying the submission resumes removal. Once removal publishes, the directory's triggers stop.
- Only a proven submission from the repository's own CI job reserves entity names against another definition directory in the same event.

## Gates

A gate is one sentence of a closed set: `success rate >= 90%`, `success rate lower bound >= 80%` (the lower end of the 95% interval), `mean <observer> <= <value>`, `p95 <observer> <= <value>`, `no worse than baseline by 5%`. A case without valid evidence counts as neither success nor failure; too few valid cases is inconclusive, never passed. 18 of 20 is an observed 90% with a lower bound near 70%: say so when a sample is small. Details: `evaluation-definitions`.

## Problems

A preview lists each problem with the file (`path`), the dotted key (`field`, for example the success of the evaluation put-away), `code`, `message`, and `line` and `column` when the key is written. The author of the change fixes them; a pull request with problems runs nothing ("could not run").

| `code` | Meaning | Do |
| --- | --- | --- |
| `yaml_invalid`, `unrecognized_keys`, `invalid_type`, `field_required`, `field_not_applicable` | the YAML or a key's shape is wrong, or a key does not apply here (the message says why) | correct the key; `rfabric check` names the valid forms |
| `field_required` at `deployments.<name>` | the fleet has no active deployment to supply a rollout policy | add `rollout: immediate`, `rollout: canary` or `rollout: percentage` |
| `reference_unresolved`, `reference_ambiguous`, `name_unknown` | a name is neither in the file nor published, two things carry it, or an expression names an unknown observer | correct the name; the message lists the candidates |
| `file_missing`, `content_missing`, `content_unused` | a `./` path does not exist, or the asset content declared does not match the paths | add the file, or correct the path |
| `asset_format_unknown`, `asset_format_unsupported` | a scene or description is in no format rFabric reads (`.urdf`, `.xacro`, `.mjcf`, `.sdf`, `.world`, `.usd`, `.usda`, `.usdc`, `.usdz`, `.glb`, `.gltf`, or `.xml` with root `mujoco`, `robot` or `sdf`), or one the simulation cannot load | convert it, or choose another engine |
| `asset_validation_failed` | a folder asset holds an absolute symlink or a symlink resolving outside the folder, or an archive check failed during apply | remove or repoint the link inside the asset folder, or fix the failed check named in the message |
| `scene_required`, `scene_robot_conflict` | a simulation evaluation lacks `scene`, `within` or `robotModel`; one scene is given two robots | add them; one robot per scene |
| `gate_form_unknown`, `expression_invalid` | a gate is not one of the forms, or `success` or `never` does not parse | use a form of Gates |
| `override_exceeds_declared`, `limit_out_of_range` | a `check` asks for more than its training declares; a limit is outside what rFabric runs | lower it |
| `declaration_mismatch`, `image_required`, `image_not_described` | the built image declares something else than the entry says (another kind, adapter or method), or no proven image of the build exists yet | fix the image or the entry; push so the build runs |
| `workspace_mismatch` | `workspace` names another workspace than the one checked | correct it |
| `entry_in_use` | a removed entry is still used (`usedBy`: an improvement program, an enabled schedule, a scenario, a running deployment) | remove that use first |
| `definition_repository_managed` | the entity belongs to another definition directory, which can be in the same repository; the pull request and merge report the same problem | change the entry in the rfabric.yaml the message names, or choose another name |
