# CI integration: GitHub Actions

The repository side of `ci-integration` on GitHub: the CI file, the rFabric GitHub App, the protection the Train and Deploy grants need, and the required check. The step numbers are those of the main file.

| Step | On GitHub | Who |
| --- | --- | --- |
| 2 | the CI file `.github/workflows/rfabric.yml` | anyone who can push a branch |
| 5 | install the rFabric GitHub App on the repository | a repository administrator |
| 6 | the first pull request: the jobs `plan`, `build`, `submit`, then the check `rFabric` | the user watches, the agent follows the execution |
| 7 | require the check on the default branch | a repository administrator |
| Grants | the environments `rfabric-training` and `rfabric-deployment`, and a tag ruleset | a repository administrator |

## The CI file

`rfabric init` writes it once; it never changes and holds no project facts, inputs, client id or secret. Write exactly this when the user has no shell:

```yaml
on:
  pull_request:
  push:
    branches: [main]
    tags: ['**']
permissions:
  contents: read
  id-token: write
  packages: write
jobs:
  rfabric:
    uses: rfabric/cli/.github/workflows/ci.yml@v0.1
```

A default branch other than `main` goes under `branches:`. The jobs act on production; a repository connected in another rFabric environment needs the repository variable `RFABRIC_PROFILE` set to that environment's profile (`dev`, `staging`) under Settings > Secrets and variables > Actions > Variables, which `rfabric init` names when it ran on such a profile. The file calls rFabric's reusable workflow at job level, and that is what proves the builds: GitHub names the workflow that defined a job in its identity token, and rFabric gives an identity only to jobs of rFabric's workflow. A job with any other steps gets none, so never add steps to this file; steps of the user's own go in another workflow file (main file, CI jobs of the user's own).

Inside rFabric's workflow, `plan` and `submit` request identity tokens for audience `rfabric` and run no repository code. The `build` job requests one only for the registry sign-ins of rFabric's distribution registry: to pull the platform images, and to push to rFabric's registry. It builds each needed folder and pushes it with the `buildTag` the plan answers for that build (main file, Decisions, Build tag): with the job's package token to GitHub Container Registry, with that sign-in to rFabric's registry. `submit` recomputes each recipe from the commit, compares the reported digests with the registry and submits each build with its `buildTag`; a 409 `build_tag_superseded` stops it, and the workflow is run again (Build tag). Then the workflow ends.

## Your turn: install the rFabric GitHub App (step 5)

Get `installationUrl` from `integration-connections.get` (it is valid one hour; read it again for a fresh one). Hand over:

```text
Your turn - GitHub, repository <owner>/<repo>
Why: the rFabric GitHub App writes the check rFabric on your pull requests, confirms the protection of tags,
     and tells rFabric the repository's id, which its CI jobs then sign in with. No secret is stored anywhere.
Who: an administrator of <owner>/<repo>.

1. Open: <installationUrl>
2. Choose the account <owner>, then "Only select repositories", select <repo>, and install.
   GitHub returns you to rFabric, which shows "Installed on <owner>/<repo>: the connection is verified".

Creates: the rFabric GitHub App installation on that repository. To revoke the rFabric connection, use
Revoke in rFabric (main file, Problems).
Bring back: nothing, tell me when rFabric shows it is installed.
Then I: confirm the connection is verified and help you open the first pull request.
```

An organization that limits which actions may run blocks the call of `rfabric/cli`: an organization owner allows it under Settings > Actions > General.

## Registry

The `repository` field of `registry` is a GitHub Container Registry prefix such as `ghcr.io/<owner>/<repo>`; each build folder is pushed to `<prefix>/<folder>:<buildTag>` (main file, Decisions, Build tag). A package pushed from a private repository starts private; pools without registry access can only pull public images.

The reusable workflow pushes only to GitHub Container Registry, with the job's package token, and to rFabric's registry, with a registry sign-in it requests from rFabric; enabling the rFabric builder is not offered on GitHub. See [Registry decisions](SKILL.md#decisions) if the repository also needs to push to another registry.

```text
Your turn - GitHub, package <repo>/<folder>, once after its first push
Why: rFabric's pools pull this image without signing in, so the package must be public.
Who: an owner of the account or organization that owns the package.

1. On the repository's main page, under "Packages", open <repo>/<folder>.
2. "Package settings" > "Danger Zone" > "Change visibility" > "Public", and confirm.

Cannot be undone: a public package cannot be made private again.
Bring back: nothing, tell me when it is public.
Then I: run the evaluation again (Resume, or a new push).
```

An image that must stay private runs on a self-hosted pool whose worker is given access to that registry (`compute-setup`, Private images on a self-hosted pool), or goes to rFabric's registry (main file, Decisions).

## The first pull request (step 6)

| Where | What it shows |
| --- | --- |
| The workflow run "rFabric" | `plan`, then one `build` per changed folder (a Dockerfile error stops here), then `submit`; then it ends |
| The check `rFabric` | written by the rFabric GitHub App as the work runs; its title is the verdict (main file, Reading the check). "Details" opens the result |

A new push to the pull request cancels the previous push's jobs and its execution. "Re-run jobs" submits the same commit again and answers the same execution.

## Your turn: require the check (step 7)

```text
Your turn - GitHub, repository <owner>/<repo>
Why: until the check is required, a pull request that does not pass can still be merged.
Who: a repository administrator. A private repository needs a paid GitHub plan for protected branches.

1. Settings > Branches > add or edit the branch protection rule for <default branch>.
2. Tick "Require status checks to pass before merging".
3. Search for the check "rFabric" and select it. It is listed once it has run.
4. Save.

Effect: no pull request merges into <default branch> unless rFabric passes on it. Undo: untick the check.
Bring back: nothing, tell me when it is saved.
Then I: confirm on the next pull request that the check blocks the merge until it passes.
```

## Your turn: protect what a tag starts (Train and Deploy grants)

Train and Deploy both require the submit job to use the matching environment with required reviewers (`rfabric-training` or `rfabric-deployment`) and active tag rulesets restricting creation of matching tags. A wait timer alone does not count. The rules must cover the Train grant's `tagPattern` or every deployment tag pattern published for the Deploy grant's fleet.

```text
Your turn - GitHub, repository <owner>/<repo>
Why: a tag starts training (or requests a deployment) only when GitHub protects it; otherwise anyone who can
     push a tag could spend the GPU budget or move robots.
Who: a repository administrator.

1. Settings > Environments > New environment: rfabric-training. Under "Deployment protection rules" tick
   "Required reviewers" and add who approves training. (For deployments, the same with rfabric-deployment.)
2. Settings > Rules > Rulesets > New ruleset > New tag ruleset. Enforcement status: Active. Target tags:
   include the training or deployment patterns you intend to use (for example train/* or v*). Rules:
   tick "Restrict creations", and put who may create those tags in the bypass list. Create.

Creates: the environment and the ruleset. Undo: delete them (the grant then reads not protected and admits no tag).
Bring back: nothing, tell me when both are saved.
Then I: read the protection again in rFabric.
```

Then `repository-grants.refresh-protection` for the grant: `protection` `protected`. A job waiting for the environment's reviewers waits in GitHub before it reaches rFabric.
