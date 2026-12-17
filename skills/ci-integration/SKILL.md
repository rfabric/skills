---
name: ci-integration
description: >-
  A Git repository run by rFabric from one rfabric.yaml: a constant CI file builds what changed, and rFabric answers every pull request with the check rFabric. Use when the user wants rFabric in GitHub Actions, GitLab CI or Bitbucket Pipelines, to write or check rfabric.yaml, connect a repository, read or require the check, train or deploy from a protected tag, start, resume or cancel a run, or add CI jobs of their own. Not for defining a suite in rFabric by hand (`simulation-suite`).
---

# Run rFabric from a repository

A definition directory holds one rfabric.yaml declaring its policies, training, evaluations, simulations, enrichment, datasets and deployments. The constant CI file builds what changed and hands the event to rFabric. rFabric tracks each definition directory separately and combines the results into one `rFabric` check per pull request or merge commit. Each tag gets its own check. The pipeline ends after submission and does not wait for training or evaluation.

| Entity | Id | What it is |
| --- | --- | --- |
| connected repository (`IntegrationConnection` of category `repository`) | `intconn_...` | one GitHub, GitLab or Bitbucket repository, the workspaces its CI acts in and the registry its images go to. Its CI uses the provider's identity token with audience `rfabric`: no client ID, no secret |
| repository grant (`RepositoryGrant`) | `rgrt_...` | what the repository's CI may start: Check and Publish (on from the start), Train, Deploy and Robot evaluation (off until an owner or admin turns them on) |
| image build (`ImageBuild`) | `imgb_...` | one build folder built at one commit, with its digest. It is proven only when rFabric's workflow or the rFabric builder built it |
| workflow execution (`WorkflowExecution`) | `wfe_...` | the work of one event for one definition directory, with one workflow step (`wfs_...`) per operation: build, publish, freeze, enrich, train, package, evaluate, deploy |

What the file holds, its rules and what each section becomes: read `rfabric-yaml.md` in this skill's directory before you write or change rfabric.yaml. Training and releases from a protected tag: `training.md`.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Check where the user stands | agent | `introspect.whoami`, `workspaces.list`, `integration-connections.list`, `workspaces-settings.get-effective` | - |
| 2 | Write rfabric.yaml and the CI file | agent with a shell (`rfabric init`); otherwise agent writes the files | `definition-directories.export` | - |
| 3 | Check the file | agent | `definition-directories.create` (`preview`) | - |
| 4 | Connect the repository | agent | `integration-connections.repositories` | - |
| 5 | Install rFabric on the repository | user, at the CI provider; agent verifies | `integration-connections.get` | until `verified` |
| 6 | First pull request, and its check | user pushes (or agent: setup pull request); agent follows | `integration-connections.setup-pull-request`, `workflows.list`, `workflow-executions.list`, `workflow-executions.get`, `workflow-steps.list` | the execution |
| 7 | Merge, then require the check | user, at the CI provider; agent follows | `workflow-executions.list` | the merge's execution |

Steps 5 and 7 and the CI file differ per provider. Read the one file for the user's CI, in this skill's directory:

| CI system | File |
| --- | --- |
| GitHub Actions | `github-actions.md` |
| GitLab CI | `gitlab-ci.md` |
| Bitbucket Pipelines | `bitbucket-pipelines.md` |
| Jenkins, CircleCI, Buildkite, Azure Pipelines, any other | `other-ci.md` |

## Before you start

- **Permissions**: connecting a repository, turning grants on and opening the setup pull request need `credential:create` (built-in roles `owner`, `admin`) and write access to every workspace the repository acts in. Checking the file needs `simSuite:launch`. Starting a run needs the permission of what it starts: `training:launch` (a training), `simSuite:launch` (an evaluation), `dataset:finalize` (a dataset), `deployment:create` (a deployment). Read them with `introspect.whoami`.
- **Needs**: a workspace with compute that runs simulation, and for training a GPU pool (`compute-setup`); a registry the CI can push to and rFabric's pools can pull from (Decisions); for a model's evaluations, a robot model and a scene (rfabric.yaml names them; `sim-asset-build` builds a scene from a prompt).
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| Provider, repository path, default branch | the connection | `owner/name`, `group/project` or `workspace/repo`; use the repository's actual default branch |
| Workspaces the repository acts in | a CI job acts only there | `workspaces.list`; the first is the connection's own |
| What they want first | the first entry of rfabric.yaml | check a policy in simulation on every pull request (recommended), train on their data, publish an enrichment method, or bring existing definitions into Git |

## Decisions

**Registry.** Images stay in a registry rFabric's pools pull them from to run them. The platform images the builds start `FROM` are not part of this choice: every build job pulls them with a registry sign-in it requests from rFabric. rFabric issues registry sign-ins for its own registry only; any other registry takes the job's own registry login (`rfabric-basics`, Images the user builds).

| Option | Choose when | Consequence |
| --- | --- | --- |
| The provider's registry (GitHub Container Registry, GitLab Container Registry) | GitHub or GitLab, images may be public | the build job pushes with its own job token. rFabric's pools pull public images only; a private one needs a self-hosted pool whose worker is given access to that registry (`compute-setup`, Private images on a self-hosted pool) |
| Amazon Elastic Container Registry (ECR) or Google Artifact Registry (GAR) | GitLab or Bitbucket, with the rFabric builder enabled | the rFabric builder pushes through the workspace's container registry connection (`compute-setup`), which needs push as well as pull |
| rFabric's registry: `<host>/ws/<workspace id in lower case>`, on the host of the platform images (`imageDigest` of `platform-images.list`) | images that must stay private without a registry of the user's own | the build job pushes with a registry sign-in it requests from rFabric, in the workspaces the connection serves and only under the grant of the event's trigger: Check for a pull request, Publish for a merge, Train or Deploy for a protected tag. A trigger whose grant is off still builds, but its push is refused (403 naming `artifact:build`) |

On GitHub, use GitHub Container Registry or rFabric's registry for the required check. The reusable workflow does not sign in to ECR or GAR, so a build that needs to push there fails, and the API refuses `rfabricBuilder: true`. A separate job can push with its own registry credentials, but that push does not count as build proof.

**Build tag.** The `repository` field of `registry` is the image repository prefix. Each build folder is pushed to `<prefix>/<folder>:<buildTag>`, with the `buildTag` the build plan answers for that build: the digest of the build's identity, its platform, its platform images (the build arguments rFabric passes) and its recipe hash, so two identities never share a tag. Builders push it as answered and never compute it, and each pushed build is submitted with its `buildTag`. A proven build is reused only under the same build tag. When the platform images or the target platform changed after the plan, also for a build the plan reused, rFabric refuses the submission with 409 `build_tag_superseded`: `rfabric run` and `rfabric ci` plan again and build against them; a split pipeline's `rfabric ci submit` stops, and the pipeline is run again.

**Who builds.** A required check, a baseline or a release counts only a build rFabric holds proof for: the commit, the recipe hash and digest from a builder the change cannot edit. Reuse requires the same build tag (Build tag). The submit job sends each build's `buildTag`, `builtDigest` from the build job and `digest` from the registry; a mismatch of the digests is `unproven` with `digest_mismatch`, and a missing build output stops submission.

| Provider | Proven by | Consequence |
| --- | --- | --- |
| GitHub | rFabric's reusable workflow, which the CI file calls | nothing to decide |
| GitLab | rFabric's template, when it is the project's CI/CD configuration file; otherwise the rFabric builder | `gitlab-ci.md` |
| Bitbucket | the rFabric builder (`rfabricBuilder` true): rFabric reads the repository through its provider app and builds the changed folders on its own compute | off: every result is unproven and no check can pass |

**Pull request budget.** `pullRequestBudget` `wallDeadlineS` (60 to 86400; the app says "Minutes per evaluation job") caps the real time each pull request evaluation job may take. Pull request work never touches baselines, release evidence or search.

**Setup pull request.** `setupPullRequest` true lets rFabric open the pull request that adds rfabric.yaml and the CI file (step 6); default off.

## Steps

### 1. Check where the user stands

1. `introspect.whoami`: note `org`; connecting needs `credential` `create`.
2. `workspaces.list`: the workspaces the repository will act in.
3. `integration-connections.list` with `organizationId` and `category` `repository`: a connection whose `config` `repository` is this repository already exists (reuse it); `status` says whether it is installed.
4. `workspaces-settings.get-effective` for `artifact.preApprovalPackaging`: every build of a model is registered as an Artifact of a Model that is not approved yet, which only that setting allows. When `value` is false, put the choice to the user before the first push (`artifact-build` owns it: it applies to everyone in the workspace; rollouts still need an approved Model); on their yes, an owner or admin calls `workspaces-settings.replace` with that key and body `{"value": true}`.

### 2. Write rfabric.yaml and the CI file

With a shell, in a clone of the repository, run `rfabric init` after the user approves it. In an empty folder, or with `--starter <kind>`, it writes the starter of one kind: `policy` (a `Policy` class with the robot's embodiment, a scene for `--adapter` `mujoco`, `gazebo` or `isaac-sim`, and its simulation evaluation), `simulation` (the same, plus a simulation program the evaluation runs on), `training` (a training command) or `enrichment` (an enrichment method); each Dockerfile builds `FROM` the platform image of its kind (`rfabric-basics`, Images the user builds). In a folder with files it lists what it finds (folders with a Dockerfile, robot descriptions, scenes), asks what the user wants first, writes rfabric.yaml and the provider's CI file for the repository's default branch, and prints the Connect repository link. It never picks between two candidates: it asks, or without a terminal names the flag that chooses (`--build`, `--robot-description`). An existing GitLab or Bitbucket pipeline file is never replaced: it adds the include (and the `test` stage if the GitLab stage list omits it) or the step and its triggers, and shows the diff. `rfabric init --from-workspace` brings the workspace's existing definitions into Git as rfabric.yaml with their embodiment files and asset content.

Without a shell, write the files yourself: rfabric.yaml from `rfabric-yaml.md`, the CI file exactly as the provider's file gives it. Existing definitions: `definition-directories.export` with `workspaceId` (optionally `evaluation`, a protocol slug) returns rfabric.yaml, the embodiment files, per asset path the sim asset version to download its content from, and in `omitted` what rfabric.yaml cannot state, with the reason. Show the user each file before writing it.

### 3. Check the file

`definition-directories.create` with `action` `preview` writes nothing. Body: `workspaceId`, `path` (the definition directory path, `""` at the root), `files` (rfabric.yaml and each YAML file it names as `{"path", "content"}`), `assetContents` (per asset path: `contentHash`, `contentSize`, `crc32c`; for an asset folder, `rootPath`), and `expand` true to see every entity with its defaults. For a connected repository preview, send `integrationConnectionId` with `ci` so ownership and proven builds are resolved as that repository. `rfabric check` does this when the checkout identifies a single matching connection. It also packs asset folders, and exits 0 when valid or 3 with problems.

Tell the user:

| Field | Say |
| --- | --- |
| `problems` | each as `<path>:<line>  <field>: <message>`; nothing runs until they are fixed |
| `entries` | per entry: `create`, `version` or `unchanged`, and what it becomes |
| `removed` | entries the file no longer holds, and `usedBy` |
| `triggers` | what each event would run: each step's `operatorType`, `policy` (the policy entry an evaluate or deploy step runs on or ships; null for the other steps), cases, episodes, compute and limit. Each step has a nullable `refusal`: preview leaves it null because it does not read repository grants |
| `unchecked` | checks that need asset content rFabric receives with the first push |

Done when `problems` is empty and the user agrees with what the triggers would run.

### 4. Connect the repository

Say before the call: rFabric creates the connection for this repository and, once installed, a credential its CI jobs sign in with (no secret anywhere), with the grants Check and Publish on and Train off. `integration-connections.repositories` with `organizationId`, `provider`, `repository`, `defaultBranch`, `workspaceIds`, `registry`, `pullRequestBudget` and, as decided, `rfabricBuilder` and `setupPullRequest`. The connection starts `pending`, with `installationUrl` on GitHub (valid one hour; `integration-connections.get` returns a fresh one).

To edit a connected repository, `integration-connections.update` takes only changed `RepositoryConnectionSettings` in `config`: `workspaceIds`, `registry`, `pullRequestBudget`, `rfabricBuilder` and `setupPullRequest`. Do not send provider-owned fields from the read response.

The same flow is in the rFabric app: Integrations > CI/CD > the provider > Connect repository. `rfabric init` prints its link with the repository filled in.

### 5. Install rFabric on the repository

The provider file's first "Your turn": GitHub installs the rFabric GitHub App from `installationUrl`; GitLab and Bitbucket give rFabric an access token. A token is a secret: the user enters it on the repository's page in the app (Access token) or with `rfabric integration-connection install <id>` in their own terminal, never in this conversation. Through the installation rFabric writes the check, reads the protection of the Train and Deploy grants, confirms what a pipeline states about its event and, when allowed, opens the setup pull request and builds.

Done when `integration-connections.get` shows `status` `verified` and `config` `repositoryId` set.

### 6. First pull request, and its check

Get the files onto a branch with a pull request: the user pushes them (with a shell, do it yourself after they approve), or, with `setupPullRequest` on, `integration-connections.setup-pull-request` with `files` (rfabric.yaml, the CI file and the YAML files rfabric.yaml names; at most 20 text files) opens it from the branch `rfabric/setup-...`. Asset files (scenes, robot descriptions) are not carried: they go in a commit of their own.

Follow it:

1. `workflows.list` with `integrationConnectionId` and `workspaceId`: the repository's one Workflow.
2. `workflow-executions.list` with `workflowId`, newest first: match the pull request and commit in `inputs`, then read the definition directory's `path` from the same object. If there are no executions after the pipeline ends, read the check or the pipeline's output.
3. `workflow-executions.get`: `status` (`running`, `waiting`, `completed`, `failed`, `cancelled`), `proven`, `trainingRuns`, `artifacts`, `deployments`, `waiting`, and in `inputs` the `problems` of rfabric.yaml and the `refusal` of a trigger.
4. `workflow-steps.list` with `executionId`: each step's `status`, `error`, and in `outputs` the evaluation job, training run or artifact it started (`evaluation-job` reads a report).

The first pull request has no published evaluation to be judged by: the check says "nothing is required yet", and the proposed evaluation runs as a test run shown separately.

### 7. Merge, then require the check

A merge publishes a definition directory once its proven builds and publish step succeed. A proven merge with only `when` changes publishes even with neither step. Evaluations may still be running; a failure does not undo the publish. Passing evaluations of proven model builds can set the standing baseline. Follow each definition directory's merge execution as in step 6.

Then the provider file's last "Your turn": require the check on the default branch. Do it once an evaluation has passed on the default branch, so the check exists and can pass.

## Reading the check

The provider app writes one `rFabric` check for a pull request or merge commit. When it combines several definition directories, it labels each result by its file path: rfabric.yaml at the root and `<path>/rfabric.yaml` elsewhere. A separate check for each tag is `rFabric (<tag>)` on GitHub or a distinct status on GitLab and Bitbucket. Running work or a wait for a person stays `in_progress`; an unsubmitted definition directory stays `queued`. Both have no conclusion. Once all directory results settle, the first available conclusion decides: failure, cancelled, success, neutral.

| Title | Meaning | Who acts |
| --- | --- | --- |
| passed | every required evaluation passed on this build | nobody; it says what merging does |
| did not pass | a gate failed; the first failed case, its replay and the command that reproduces it | the author: fix the policy, or run it with `rfabric run evaluation <name>` |
| `<successful>/<valid> succeeded, no gate` | a required evaluation without an acceptance gate fails the check if any valid case did not succeed | the author reads the cases and grades in the evaluation report |
| inconclusive | too few valid cases | read which cases are missing or invalid; a crashed simulation counts as neither success nor failure |
| could not run | rfabric.yaml has problems (path and line when known), a build failed, an asset does not load, no compute, or a trigger was refused | the owner the text names |
| nothing is required yet | no evaluation has passed on the default branch | merge |
| waiting for its CI run | the commit has a definition directory whose submission has not reached rFabric | check its pipeline output |
| removed | neutral on a pull request that deletes a published definition directory with no required evaluations; success when a merge publishes the removal | on a pull request, review the entries the merge will deprecate |
| pending, trusted run required | no proof: a fork, an edited CI file, an image not built from this commit, a builder that is off | the text names what is missing and who supplies it |
| still running | progress | wait; Cancel in the app stops it |
| waiting for approval, waiting at the robot, waiting for grades | a person is next | the roles, robots and link the text names |
| partly done | something finished, something did not, for example `Training act completed. Evaluation blocked: <cause>.` | fix the cause, then Resume, unless the trigger was refused |
| cancelled | a new push replaced it, or someone cancelled | nothing |

| Summary line | What it means |
| --- | --- |
| `Removed <section word> <name>` | The merge published and deprecated the listed entries. |
| `Training did not start. <reason>` | The Train grant refused scheduled training. Evaluations that do not need that training still run; the execution cannot be resumed. The settled title is `partly done` if an evaluation completes, otherwise `could not run`. If nothing starts, read `Nothing started. <reason>`. |
| `Evaluation <evaluation>, policy <policy> from this pull request` (or `from this commit`; `policy from this pull request` when the evaluation runs on one policy) | One evaluation runs on several policies; report each policy's result separately. Test runs likewise name the policy (`on policy <policy>`) on the `Test run under the proposed definition` or `Test run under the proposed gate` line. |
| `On merge: publish <entries>, then run <evaluation> on policy <policy> and set the baseline.` | What the merge will publish and run. `Refused on merge: <evaluation> on policy <policy>: <reason>.` names an evaluation a grant will refuse. |
| `Deployment <deployment>: requested policy <policy> to fleet <fleet> (<n> robots, <strategy>), deployment <deployment id>.` | A tag requested a deployment of the policy built at that commit; its approval and start gates still decide (`training.md`). |

The latest proven publish of each definition directory on the default branch selects required evaluations and their `when` rules. Required evaluations still count if their job cannot start or if the pull request deletes the definition directory that published them. Proposed definitions run as separate test runs. An evaluation with restricted results shows only the verdict. Inspect the check's **On merge** line for a robot evaluation the fleet's grant will refuse.

## Grants: what Git may start

`repository-grants.list` with `integrationConnectionId`. Check, Publish and Train exist from the connection on; Deploy and Robot evaluation are added per fleet with `repository-grants.create` (`integrationConnectionId`, `kind` `deploy` or `robot_evaluation`, `fleetId`, `enabled`). Turn one on or off with `repository-grants.update` (`enabled`; Train also `monthlyGpuHours` and `tagPattern`). Say first what the grant lets anyone who can push a matching tag start, and the budget.

| Grant | Lets the repository |
| --- | --- |
| Check | run pull request work within the pull request budget |
| Publish | publish on merge and set baselines |
| Train | start training from a protected tag, `new data` or a schedule, within a monthly GPU-hour budget (`training.md`) |
| Deploy | request a deployment of a fleet from a protected tag; its approval and start gates still decide (`training.md`) |
| Robot evaluation | request evaluations with `where: robot` on a fleet; publishing those definitions needs no grant. rFabric dispatches every run to a free robot of the fleet; a person grades each run from its recording |

Only Train and Deploy have `protection`: `protected`, `not_protected` or `unknown`. A repository administrator sets it in the provider (the provider file); `repository-grants.refresh-protection` reads it again. Train uses `tagPattern`; Deploy checks the tags of every deployment published for the grant's fleet on GitHub and GitLab. GitLab can prove protection through the deployment environment instead.

## Run, resume, cancel

- **Run a published entry** (Run in the app): `workflow-submissions.create` with `integrationConnectionId`, `workspaceId` and `run` (`section` `training`, `evaluations`, `datasets` or `deployments`, `name`, `again`). It uses the definition directory's latest proven publish and builds. Omit `definitionDirectoryPaths` for a run; that field applies only to CI events that submit definitions. A training identical to a finished run (same training build, datasets and config) answers that run (`reused` true); `again` true starts a new run under a new budget decision: say so first. An enrichment method runs through `enrichment`.
- **From the working tree**: `rfabric run <section> <name>` in the repository (shell) builds what rFabric holds no proven build of, pulling the platform images with a registry sign-in it requests from rFabric, pushes (to rFabric's registry with a registry sign-in it requests from rFabric, to any other registry with the user's own registry login) and starts the run. Its results are unproven: they satisfy no check, set no baseline and are no release evidence.
- **Resume**: `workflow-executions.resume` (`evaluationJob:launch` and workspace write access) continues a `failed` execution from what finished; a finished training run is kept. Refused for an execution that lacks proof, whose rfabric.yaml has problems, or that a grant refused (push the tag again once fixed).
- **Cancel**: `workflow-executions.cancel` (`evaluationJob:cancel` and workspace write access) stops an open execution. It stops jobs, runs and definition directory operations it started, not evaluation jobs or training runs it reused. A requested deployment stays subject to its own gates. A new pull request push cancels superseded open executions for the same definition directory.

## CI jobs of the user's own

Steps rFabric does not offer are ordinary CI jobs that call the CLI with `--output json` (for example `rfabric run training <name> --wait --output json`). Such a job is not rFabric's workflow, so it holds none of the repository's grants: it signs in as a service credential an owner or admin creates for it, with its own permissions and a trust that admits the provider's identity tokens. `credentials.create-clients` with `organizationId`, `workspaceId`, `permissions` and `trusts` (`issuer`, `conditions` with the exact repository identifier, which is the connection's `config` `repositoryId`, and the ref); the job sets RFABRIC_CLIENT_ID to the `clientId`, which is not a secret, and asks its provider for an identity token for the trust's `audience`. A credential has a fixed lifetime (`expiresAt`): tell the user the date. Its results are unproven and never satisfy the check. A job that runs `docker build` itself on a Dockerfile built `FROM` a platform image runs `rfabric auth configure-docker` first: Docker then pulls the platform image with a registry sign-in for the credential's workspace. rfabric.yaml gets no shell steps, expressions or loops for these cases.

| Provider | `issuer` | Repository condition | Ref condition |
| --- | --- | --- | --- |
| GitHub | `https://token.actions.githubusercontent.com` | `repository_id` | `ref`: `refs/heads/<branch>` |
| GitLab | `https://gitlab.com` | `project_id` | `ref_path`: `refs/heads/<branch>` |
| Bitbucket | `https://api.bitbucket.org/2.0/workspaces/<workspace>/pipelines-config/identity/oidc` | `repositoryUuid` | `branchName`: `<branch>` |

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `repository_already_connected` (409) | the organization has this repository connected | `integration-connections.list`; reuse it |
| `repository_not_verified` (409) | the connection is not verified, for example because it is disabled or revoked | read its `status`; if it is still pending, follow step 5 |
| `repository_in_use` (409) | `details.evaluationJobs` counts jobs that retain the connection's executions as provenance | in the app, Disconnect leads to Revoke; or call `integration-connections.revoke` with the integration `read` and `revoke` permissions and workspace write access. Revoking stops exchanges and new triggers on every provider and retains the executions and jobs. |
| `installation_state_invalid` (422) | the GitHub install link expired, belongs to another connection, or was used | `integration-connections.get` for a fresh `installationUrl`; install again |
| `provider_access_token_invalid` (422) | the provider refused the token or the installing person: `details` `status` | GitHub: a repository administrator installs; GitLab, Bitbucket: a token with the scopes in the provider file |
| `setup_pull_request_off` | the connection does not let rFabric open pull requests | push the files, or an owner or admin turns `setupPullRequest` on (`integration-connections.update`) |
| `repository_grant_bounds_required` (422) | Train turned on without `monthlyGpuHours` and `tagPattern` | send both |
| `repository_grant_exists` (409), `repository_grant_not_removable` (409) | the fleet has that grant already; Check, Publish and Train live as long as the connection | update the existing grant; turn it off instead |
| `workflow_not_published` (409), `workflow_run_unknown` (422) | the default branch published nothing yet, or no such entry | merge rfabric.yaml first; check the section and name |
| `workflow_run_empty` (422), `details` `section`, `name`, `reason` | the run would run nothing, so nothing was created; `details` `reason` says why: the entry selects no step; no policy names the evaluation; the evaluation runs on a pull request and no policy a pull request builds names it; the evaluation is neither published in the workspace nor changed by the working tree; or (Run of a published evaluation) the default branch holds no artifact of any policy it evaluates | act on the `reason`: check the entry's section, name and rfabric.yaml; name the evaluation in a policy's `evaluations`; make a policy a pull request builds name it; merge the evaluation, or change it in the working tree; for a policy no merge packages, run it from a working tree (`rfabric run evaluation <name>`), which builds and packages it |
| `build_tag_superseded` (409), `details` `recipeHash`, `buildTag` | the platform images or the target platform changed after the plan, so a build's `buildTag` (pushed or reused) is no longer its identity | none for `rfabric run` and `rfabric ci`: they plan again, up to three plans; a split pipeline (`rfabric ci submit`): run the pipeline again (Decisions, Build tag) |
| `workspace_not_connected` (422) | rfabric.yaml's `workspace` or the run's workspace is not one the repository acts in | an owner or admin adds it to `workspaceIds` |
| `workflow_execution_not_resumable` (409) | `details` `reason`: `proof_missing`, `file_invalid`, `operation_missing`, `trigger_refused`, or `status` not failed | a trusted run of the commit; fix rfabric.yaml and push; push the tag again once the grant admits it |
| `token_exchange_refused` (CLI exit 5) | auth refused the token exchange or client secret; the CLI prints auth's explanation and code | for `workflow_not_trusted`, use the unchanged CI file from `rfabric init`; for `repository_not_connected`, connect the repository; for `repository_revoked`, the repository was revoked: connect it again; for `audience_mismatch`, use `rfabric` for a connected repository; for `invalid_client`, check the credential or have an administrator rotate the secret |
| `UNAUTHORIZED` (CLI exit 5) | no CLI session, or the session expired | run `rfabric auth login` |
| `definition_directory_invalid` (CLI exit 3) | `rfabric ci`, `rfabric ci plan`, `rfabric ci submit` or `rfabric run` found a problem on disk, or the preview for `rfabric run dataset` found a problem | fix the reported file and field before trying again |
| Log: the job stops with no identity | a pull request from a fork: the provider gives it no token | a maintainer pushes the branch to the repository |
| `permission_denied` (403) | a permission of Before you start is missing | name it and who holds it |
| A build step fails with `artifact_model_not_approved` | the workspace does not package models before approval | step 1, item 4 |

Refusals of a tag (`Nothing started.`): `training.md`.

## Done when

- [ ] `integration-connections.get` shows the repository `verified`.
- [ ] A preview of rfabric.yaml reports no `problems`, and after the merge every entry `unchanged`.
- [ ] Each definition directory's merge execution shows `outputs.published: true`, and the user saw the published definitions and the commit check.
- [ ] The user confirmed the check `rFabric` is required on the default branch.
- [ ] `repository-grants.list` shows the grants the user chose. Enabled Train and Deploy use provider protection for tags.

## Next

- `evaluation-definitions`: what an evaluation entry states, the gates and the test runs.
- `training-run`: the `training` entry, and following a run.
- `evaluation-job`: read a report a step started.
- `deployment-rollout`: a deployment requested from a tag.
- `audit-review`: what the repository's CI did.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Write the files | `rfabric init [dir]`; `--starter policy\|simulation\|training\|enrichment [--adapter mujoco\|gazebo\|isaac-sim]`, `--from-workspace [--evaluation <protocol slug>]`, `--train`, `--enrichment`, `--ci github\|gitlab\|bitbucket` |
| Check | `rfabric check [--expand] [--path <folder>]`; exit 0 valid, 3 problems |
| Run an entry | `rfabric run <section> <name> [--again] [--wait] [--output json]`; section `evaluation`, `training`, `dataset`, `deployment`, `enrichment` |
| The CI step | `rfabric ci` (plan, build, submit) |
| Connect, install, setup pull request | `rfabric integration-connection connect-repository --data @repository.json`, `rfabric integration-connection install <id>` (user's own terminal: it takes a token), `rfabric integration-connection setup-pull-request <id> --data @setup.json` |
| Grants | `rfabric repository-grant ls`, `rfabric repository-grant create --data ...`, `rfabric repository-grant refresh-protection <id>` |
| Executions | `rfabric workflow-execution ls`, `rfabric workflow-execution get <id>`, `rfabric workflow-execution resume <id>`, `rfabric workflow-execution cancel <id>` |
| A service credential for a job of the user's own | `rfabric credential create --name <name> --workspace-id <id> --permission <resource>:<actions> --trust-issuer <issuer> --trust-condition <claim>=<pattern>` |
