# CI integration: GitLab CI

The project side of `ci-integration` on GitLab: the CI file, how builds are proven, the access token rFabric acts through, the protection the Train and Deploy grants need, and the required check. The step numbers are those of the main file.

| Step | On GitLab | Who |
| --- | --- | --- |
| 2 | the include in `.gitlab-ci.yml`, or rFabric's template as the project's CI/CD configuration file | a Maintainer |
| 5 | a project access token, given to rFabric | a Maintainer |
| 6 | the first merge request: the jobs `rfabric-plan`, `rfabric-build`, `rfabric-submit`, then the commit status `rFabric` and one note | the user watches, the agent follows the execution |
| 7 | "Pipelines must succeed" | a Maintainer |
| Grants | a protected tag (or a protected environment `rfabric-training`, `rfabric-deployment`) | a Maintainer |

## The CI file

`rfabric init` writes it once, or adds the include to an existing `.gitlab-ci.yml` and shows the diff. It holds no project facts, inputs, client id or secret:

```yaml
include:
  - remote: https://raw.githubusercontent.com/rfabric/cli/v0.1/templates/rfabric.yml
```

The three jobs run in merge request pipelines and in push pipelines of the default branch and of tags, on the stage `test` (a project whose `stages:` omits `test` adds it), and take nothing from the project's `default:` or top-level `variables:`. They need GitLab 16.10 or newer, and for `rfabric-build` a runner that allows privileged Docker-in-Docker services (GitLab.com's hosted runners do). Turn on auto-cancel redundant pipelines so a newer merge request pipeline cancels the older one. The jobs act on production; a project connected in another rFabric environment needs the CI/CD variable `RFABRIC_PROFILE` set to that environment's profile (`dev`, `staging`) under Settings > CI/CD > Variables.

## Decide how builds are proven

| Option | Choose when | Consequence |
| --- | --- | --- |
| rFabric's template as the project's CI/CD configuration file (Settings > CI/CD > General pipelines > CI/CD configuration file: `templates/rfabric.yml@rfabric/cli`) | the project's pipeline is only rFabric | GitLab names that file in the identity token, so rFabric proves the builds. The project's own `.gitlab-ci.yml` no longer runs |
| The include above, with the rFabric builder on (`rfabricBuilder` true) | the project keeps other jobs | rFabric builds the changed folders and pushes to Amazon ECR or Google Artifact Registry through the workspace's container registry connection |
| The include, builder off | trying it out | every result is unproven: the check stays "pending, trusted run required" |

## Your turn: give rFabric an access token (step 5)

The token is a secret: it never enters this conversation. The user creates it in GitLab and enters it in rFabric themselves.

```text
Your turn - GitLab, project <group>/<project>, then rFabric
Why: rFabric acts on the project through this token: it writes the status rFabric and one note on merge
     requests, reads which tags are protected, confirms what a pipeline states, and opens the setup merge
     request when allowed. Your pipeline holds no token.
Who: a Maintainer of <group>/<project>.

1. In GitLab: Settings > Access tokens > Add new token. Role: Maintainer. Scope: api. Pick an expiry date.
   Create it and copy the token.
2. Give it to rFabric, either:
   - in the rFabric app: Integrations > CI/CD > GitLab > <group>/<project> > Access token; or
   - in your own terminal: rfabric integration-connection install <connection id> --data -
     and paste {"accessToken": "<token>"} on standard input.

Creates: a project access token (shown under Settings > Access tokens) and a webhook rFabric registers with it.
Undo: revoke the token in GitLab.
Bring back: nothing, tell me when rFabric accepted it.
Then I: confirm the connection is verified.
```

rFabric keeps the token in its vault and never returns it. When it expires, rFabric can no longer write the status: give it a new one the same way.

## Registry

With the include, the connection's `registry` `repository` is a GitLab Container Registry prefix such as `registry.gitlab.com/<group>/<project>`; `rfabric-build` pushes `<prefix>/<folder>:<buildTag>` with the job's own registry credentials, and a 409 `build_tag_superseded` at `rfabric-submit` means the pipeline is run again (main file, Decisions, Build tag). rFabric's pools pull public images only; a private one runs on a self-hosted pool whose worker is given access to that registry (`compute-setup`, Private images on a self-hosted pool).

## The first merge request (step 6)

The pipeline shows `rfabric-plan`, `rfabric-build` (one image per changed folder; a Dockerfile error stops here) and `rfabric-submit`, then ends. rFabric then writes the commit status `rFabric` and one note on the merge request, edited as the work runs (main file, Reading the check).

## Your turn: require the check (step 7)

```text
Your turn - GitLab, project <group>/<project>
Why: until pipelines must succeed, a merge request that does not pass can still be merged.
Who: a Maintainer.

1. Settings > Merge requests.
2. Under "Merge checks", select "Pipelines must succeed".
3. Save changes.

Undo: clear the same option.
Bring back: nothing, tell me when it is saved.
Then I: confirm on the next merge request that the check blocks the merge until it passes.
```

## Your turn: protect what a tag starts (Train and Deploy grants)

rFabric admits a tag when GitLab proves it is protected or the job runs in a protected environment (`rfabric-training` or `rfabric-deployment`). For tag-based protection, restrict creation for the Train grant's `tagPattern` or every deployment tag pattern published for the Deploy grant's fleet. Rules that allow Developers to create matching tags do not count.

```text
Your turn - GitLab, project <group>/<project>
Why: a tag starts training (or requests a deployment) only when GitLab protects it; otherwise anyone who can
     push a tag could spend the GPU budget or move robots.
Who: a Maintainer.

1. Settings > Repository > Protected tags > Add new.
2. Tag: the Train grant's pattern (for example train/*) or each published deployment pattern for the fleet. Allowed to create: Maintainers. Protect.

Undo: unprotect the tag (the grant then reads not protected and admits no tag).
Bring back: nothing, tell me when it is saved.
Then I: read the protection again in rFabric.
```

Then `repository-grants.refresh-protection` for the grant: `protection` `protected`.
