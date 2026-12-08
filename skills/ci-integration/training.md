# Train and release from Git

Read this when a repository connected with `ci-integration` should train from a protected tag, on new data or on a schedule, or request a deployment from a tag. rFabric runs the whole chain itself: the pipeline builds the training image and ends; rFabric trains, takes the weights a policy names from the best checkpoint, packages and evaluates that policy, and, for a release, requests the deployment. The `training` entry itself (build, command, datasets, config, resources, `limit`, `check`) is `training-run`; the file's rules are `rfabric-yaml.md`.

```yaml rfabric.yaml
policy:
  put-away:
    build: ./policy
    weights: act              # the best checkpoint of the training act
training:
  act:
    build: ./training
    command: python /home/rfabric/train.py
    datasets: [put-away-demos]
    config: {steps: 100000, batchSize: 8}
    gpu: 1
    limit: 8h
    when: tag train/*
    check: {config: {steps: 200}, gpu: 0, limit: 15m}   # the short run on pull requests
deployments:
  warehouse-eu:
    policy: put-away
    fleet: warehouse-eu
    requires: [put-away]
    rollout: canary
    when: tag v*
```

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Turn the Train grant on, with its bounds | agent, for an owner or admin | `repository-grants.list`, `repository-grants.update` | - |
| 2 | Protect the tag | user, at the CI provider (provider file) | `repository-grants.refresh-protection` | until `protected` |
| 3 | Merge the `training` entry | user | `workflow-executions.list` | the merge's execution |
| 4 | Push the protected tag, or Run | user; agent can Run | `workflow-submissions.create` | - |
| 5 | Follow the chain | agent | `workflow-executions.get`, `workflow-steps.list`, `training-runs.get` | the training's `limit`, then packaging and evaluations |
| 6 | Resume when partly done | agent | `workflow-executions.resume` | as step 5 |

## Decisions

**What starts a full training run.** A pull request never does: it builds the training image and runs `check`, the short run, from the pull request budget.

| Option | Choose when | Consequence |
| --- | --- | --- |
| `when: tag train/*` (recommended) | training follows a reviewed state of the default branch | a protected tag on a commit of the default branch trains under the Train grant |
| `manual` (the default) | someone decides each run | Run in the app, `rfabric run training <name>`, or `workflow-submissions.create` with `run` |
| `when: new data` | each new frozen version of a dataset the entry names should train | runs under the Train grant and its budget; without it, nothing starts and the execution says so |
| `nightly`, `weekly` | a fixed rhythm | the same grant and budget |

**Budget.** The Train grant's `monthlyGpuHours` caps repository training per calendar month (UTC). A finished run counts measured GPU time. An admitted run holds its cap (`gpu` times `limit`) even before it starts; a step that ends without a run releases that hold. A trigger whose runs would exceed what is left starts nothing.

## Steps

### 1. Turn the Train grant on

Say first: anyone who can create a tag matching the pattern can then start training up to the budget. `repository-grants.list` with `integrationConnectionId` and `kind` `train`, then `repository-grants.update` with `enabled` true, `monthlyGpuHours` and `tagPattern` (both required to turn it on). It needs `credential:create` (an owner or admin); in the app: the repository's page in Integrations > CI/CD, Grants, Set bounds.

### 2. Protect the tag

The provider file's "protect what a tag starts" block (GitHub: the environment `rfabric-training` with required reviewers and a tag ruleset; GitLab: a protected tag Maintainers create; Bitbucket: the deployment environment `rfabric-training`, admins only). Done when `repository-grants.refresh-protection` returns `protection` `protected`. Until then the grant shows "Not protected" and admits no tag.

### 3. Merge the training entry

Merging publishes the training (a launch template and an experiment of its name) and starts no run. A training with `check` runs its short run on every pull request that touches it.

### 4. Push the tag, or Run

The tag must point at a commit of the default branch and uses the entries from each definition directory's latest proven publish. Run from the app (Run, Run again) or `workflow-submissions.create` with `integrationConnectionId`, `workspaceId` and `run` `{"section": "training", "name": "act"}`: rFabric answers the identical finished run (same training build, datasets and config) with `reused` true; `again` true starts a new one under a new budget decision. Say which before the call.

### 5. Follow the chain

`workflow-executions.get`: `trainingRuns` (each with `status` and `bestCheckpoint`), `artifacts` (the packaged model), `deployments` and `waiting`. If nothing started, read `refusal` in `inputs`. `workflow-steps.list` with `executionId` shows `build`, `train`, `package`, `evaluate`, `deploy`. Follow the run with `training-run`. Look for the tag's own check (`rFabric (<tag>)` on GitHub).

- **Weights**: a policy whose `weights` names the training gets the best checkpoint (or the folder `path` names). With `package`, rFabric runs that command in the policy image, confirms the policy loads from the result with no network, then registers the artifact for the Model of the policy's name.
- **A model that is not approved yet** is packaged only when the workspace setting `artifact.preApprovalPackaging` is true (`workspaces-settings.get-effective`); otherwise the packaging fails and names the setting. Turning it on is an owner's or admin's choice for the whole workspace (`artifact-build`).
- **Missing weights:** if no finished run matches the training build, packaging and evaluations that need those weights are skipped. A deployment that needs the policy fails.

### 6. Resume when partly done

`Training act completed. Evaluation blocked: <cause>.` means the run finished and what follows it failed. Fix the cause (the policy's code, `package`, the setting), then `workflow-executions.resume`: completed steps stay, the training run among them; packaging and evaluation run again. Say that it uses compute for those steps only.

## Releases from a tag

A `deployments` entry with `when: tag v*` requests a deployment when that protected tag is pushed, under the Deploy grant of the entry's fleet (`repository-grants.create` with `kind` `deploy`, then the environment `rfabric-deployment` protected in the provider). rFabric resolves the policy built at the tagged commit, runs each evaluation in `requires` that has not passed on that exact artifact (never one on robots: that waits for an operator), and requests the deployment under the rollout named. The tag is a request, never an approval: a model that is not approved waits for its approval (`waiting` `approves` `model`), then the deployment waits for its own approval and start gates (`deployment-rollout`). Deleting the tag, reverting the commit or removing the entry changes no robot; rollback is an action on the deployment.

A tag starts training or requests a deployment, never both: give training and deployments tag patterns no tag matches together.

## Refusals: "Nothing started."

When a grant does not admit a trigger, the execution is `failed` with `inputs` `refusal` (`code`, `message`), the check says "could not run. Nothing started." and Resume is refused (`trigger_refused`): push the tag again once fixed.

| `code` | Meaning | Who fixes it |
| --- | --- | --- |
| `not_published` | no training or deployment the default branch published names this tag (or new data, or a schedule) in its `when` | the author: merge the entry first |
| `tag_matches_both` | the tag matches a training and a deployment | the author: separate the tag patterns in rfabric.yaml |
| `grant_off` | the Train grant, or the fleet's Deploy grant, is off | an owner or admin turns it on (step 1) |
| `tag_not_granted` | the tag does not match the Train grant's `tagPattern` | an owner or admin changes the pattern, or push a matching tag |
| `trigger_not_protected` | the provider does not prove the tag protected; the message names why | a repository administrator protects it (step 2) |
| `commit_not_on_default_branch` | the tagged commit is not on the default branch | tag a commit of the default branch |
| `gpu_budget_exceeded` | the runs may take more GPU hours than the month has left | an owner or admin raises `monthlyGpuHours`, or wait for the next month |

Other stops: `Deployment <name> needs weights from training <training>. No finished run matches this training build. Run it: rfabric run training <training>` (a release needs a finished run of the current training build); "the weights do not load in policy <name>" (fix the policy or `package`, then Resume).

## Done when

- [ ] `repository-grants.list` shows Train `enabled` with `monthlyGpuHours`, `tagPattern` and `protection` `protected`.
- [ ] `workflow-executions.get` of the tag's execution is `completed`, with a training run whose `bestCheckpoint` is set and, for a policy, an artifact `ready`.
- [ ] The user saw the check on the tag's commit and, for a release, the deployment and who must approve it.
