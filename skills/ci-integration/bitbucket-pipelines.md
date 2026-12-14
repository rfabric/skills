# CI integration: Bitbucket Pipelines

The repository side of `ci-integration` on Bitbucket: the CI file, the rFabric builder that proves builds there, the access token rFabric acts through, the deployment environments the Train and Deploy grants need, and the required check. The step numbers are those of the main file.

| Step | On Bitbucket | Who |
| --- | --- | --- |
| 2 | the CI file bitbucket-pipelines.yml | anyone who can push a branch |
| 4 | the rFabric builder on (`rfabricBuilder` true), with Amazon ECR or Google Artifact Registry | an rFabric owner or admin |
| 5 | a repository access token, given to rFabric | a repository admin |
| 6 | the first pull request: the step "rFabric", then the build status `rFabric` and one comment | the user watches, the agent follows the execution |
| 7 | a merge check on the default branch | a repository admin |
| Grants | the deployment environments `rfabric-training` and `rfabric-deployment`, admins only | a repository admin |

## The CI file

`rfabric init` writes it once, or adds the step and its triggers to an existing bitbucket-pipelines.yml and shows the diff. It holds no project facts, inputs, client id or secret:

```yaml
definitions:
  steps:
    - step: &rfabric
        name: rFabric
        services: [docker]
        oidc:
          audiences: [rfabric]
        script:
          - pipe: docker://ghcr.io/rfabric/cli:0.1
            variables:
              RFABRIC_PROFILE: $RFABRIC_PROFILE
pipelines:
  pull-requests: {'**': [{step: *rfabric}]}
  branches: {main: [{step: *rfabric}]}
  tags:
    '**':
      - step: {<<: *rfabric, name: rFabric training, deployment: rfabric-training}
      - step: {<<: *rfabric, name: rFabric deployment, deployment: rfabric-deployment}
```

A default branch other than `main` goes under `branches:`. The pipe runs `rfabric ci`: it plans, builds what needs building, uploads changed assets and submits, in one step, then ends. A tag runs one step per deployment environment; only the step of the environment the tag needs starts anything. The step passes the repository variable `RFABRIC_PROFILE` to the pipe: unset, it acts on production; a repository connected in another rFabric environment sets it to that environment's profile (`dev`, `staging`) under Repository settings > Pipelines > Repository variables.

## The rFabric builder

Bitbucket cannot prove which steps a pipeline ran, so what the pipe builds is unproven, and no check can pass on it. With the rFabric builder on, rFabric reads the repository through the access token and builds the changed folders at the commit on its own compute; the pipe then builds nothing. The builder pushes to Amazon ECR or Google Artifact Registry through the workspace's container registry connection, which needs push as well as pull (`compute-setup`). Recommend it: without it the repository gets only unproven results.

## Your turn: give rFabric an access token (step 5)

The token is a secret: it never enters this conversation.

```text
Your turn - Bitbucket, repository <workspace>/<repository>, then rFabric
Why: rFabric acts on the repository through this token: it writes the status rFabric and one comment on pull
     requests, reads who may deploy to the environments, confirms what a pipeline states, reads the
     repository to build it, and opens the setup pull request when allowed. Your pipeline holds no token.
Who: a repository admin.

1. In Bitbucket: Repository settings > Security > Access tokens > Create repository access token.
   Scopes: Repositories: Write; Pull requests: Write; Webhooks: Read and write. Create it and copy the token.
2. Give it to rFabric, either:
   - in the rFabric app: Integrations > CI/CD > Bitbucket > <workspace>/<repository> > Access token; or
   - in your own terminal: rfabric integration-connection install <connection id> --data -
     and paste {"accessToken": "<token>"} on standard input.

Creates: a repository access token and a webhook rFabric registers with it. Undo: revoke the token in Bitbucket.
Bring back: nothing, tell me when rFabric accepted it.
Then I: confirm the connection is verified.
```

## The first pull request (step 6)

The pipeline runs the step "rFabric" and ends. rFabric then writes the build status `rFabric` on the commit and one comment on the pull request, as the work runs (main file, Reading the check). With the builder off, the status stays pending and says the rFabric builder is off.

## Your turn: require the check (step 7)

```text
Your turn - Bitbucket, repository <workspace>/<repository>
Why: until a passing build is required, a pull request that does not pass can still be merged.
Who: a repository admin. Blocking the merge (not just warning) needs the Bitbucket Premium plan.

1. Repository settings > Workflow > Branch restrictions > Add a branch restriction.
2. Branch or pattern: <default branch>.
3. Under merge checks, select "Minimum number of successful builds for the last commit with no failed builds
   and no in progress builds" and choose 1.
4. On Premium, also select "Prevent a merge with unresolved merge checks".
5. Save.

Bring back: whether step 4 was available.
Then I: tell you whether a pull request that does not pass is blocked or only warned.
```

## Your turn: protect what a tag starts (Train and Deploy grants)

Bitbucket's identity token names no tag: rFabric admits a tag only from the step that deployed to `rfabric-training` (training) or `rfabric-deployment` (a deployment), when only admins may deploy to that environment.

```text
Your turn - Bitbucket, repository <workspace>/<repository>
Why: a tag starts training (or requests a deployment) only from a deployment environment that only admins may
     deploy to; otherwise anyone who can push a tag could spend the GPU budget or move robots.
Who: a repository admin. Deployment permissions need the Bitbucket Premium plan.

1. Repository settings > Deployments: add the environments rfabric-training and rfabric-deployment.
2. For each, open its settings and allow only admins to deploy to it.

Undo: delete the environments (the grants then read not protected and admit no tag).
Bring back: nothing, tell me when both are saved.
Then I: read the protection again in rFabric.
```

Then `repository-grants.refresh-protection` for the grant: `protection` `protected`.
