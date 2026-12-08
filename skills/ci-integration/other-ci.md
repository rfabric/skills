# CI integration: any other CI system

Read this for Jenkins, CircleCI, Buildkite, Azure Pipelines or any CI other than GitHub Actions, GitLab CI and Bitbucket Pipelines. Only a repository on GitHub, GitLab or Bitbucket can be connected, and only those providers' pipelines get the check `rFabric` with proof. Elsewhere the pipeline calls the `rfabric` CLI as an ordinary job: its results are real, but unproven, so they set no baseline and are no release evidence, and gating the merge is the pipeline's own exit code.

## Decide what the pipeline runs

| Option | Choose when | Consequence |
| --- | --- | --- |
| `rfabric run <section> <name>` on rfabric.yaml | the repository is on GitHub, GitLab or Bitbucket and connected (main file, steps 1 to 5), with CI elsewhere | the job sends the working tree, builds what rFabric holds no proven build of, pushes (to rFabric's registry with a registry sign-in the CLI requests, to any other registry with the job's own registry login), and runs the entry; `--wait --output json` gives the result |
| `rfabric sim run` and `rfabric training run` on published definitions | the repository is hosted elsewhere | the job launches a published suite or launch template on the image it built; definitions are kept in rFabric (`simulation-suite`, `training-run`) |

## How it signs in

The job signs in as a service credential an owner or admin creates for it (main file, CI jobs of the user's own), with the permissions of what it starts.

| Option | Choose when | Consequence |
| --- | --- | --- |
| Client secret (usual here) | the CI's identity tokens carry none of `repository_id`, `project_id`, `repositoryUuid`, or the CI is not reachable from the internet | RFABRIC_CLIENT_SECRET in the CI's secret store; rotated by hand |
| Trust | the CI issues OpenID Connect tokens that carry one of those claims, for the trust's `audience`, from a public https issuer | no secret; the pipeline exports the token as RFABRIC_ID_TOKEN |

A client secret is shown once: the user creates the credential in the rFabric app (Settings > Service credentials) or with `rfabric credential create` in their own terminal, so the secret goes from there into the CI's secret store and never through this conversation.

## Your turn: secret and pipeline steps

```text
Your turn - your CI system, repository <repository>
Why: the pipeline signs in as the service credential; the client id is public, the secret is not.
Who: whoever may edit the pipeline and its secrets.

1. Store in the CI's secret or variable store:
   RFABRIC_CLIENT_ID = <client id>             (plain variable)
   RFABRIC_CLIENT_SECRET = <the client secret> (secret; shown once when the credential was created)
2. Add the steps below to the pipeline, after the step that builds and pushes the image (option 2 only).
3. Run the pipeline on a branch.

Creates: one variable, one secret and the pipeline steps. Undo: delete them, and revoke the credential in rFabric.
Bring back: the commit the pipeline built.
Then I: find what it started and follow it.
```

```bash
# install a pinned CLI (or run the steps in the image ghcr.io/rfabric/cli:0.1)
curl -fsSL https://get.rfabric.io/cli.sh | RFABRIC_VERSION=v<version> RFABRIC_INSTALL_DIR="$PWD/.rfabric" sh
export PATH="$PWD/.rfabric:$PATH"

# option 1: one entry of rfabric.yaml, as a pull request would run it
rfabric run evaluation <name> --integration-connection <intconn_...> --wait --output json

# option 2: a published suite on the image the pipeline pushed
rfabric sim run <suite slug> --image "<registry>/<repository>@$DIGEST" --wall-deadline 7200 --preflight
rfabric sim run <suite slug> --image "<registry>/<repository>@$DIGEST" --wall-deadline 7200 \
  --wait --wait-timeout 2h5m --junit report.xml --markdown scorecard.md
```

- Commands use the credential's workspace. Run the CLI as the step's main process, so the CI's cancel signal reaches it and it cancels the job.
- `rfabric run --wait` exits 0 when the run completes or waits for a person. Exit 9 (`gate_failed`) means it failed or was cancelled; the error carries the execution's check summary, or its ID and status if the check is not available.
- `rfabric sim run --wait` exits with the report's classification: 0 `complete_pass`, 10 `behavioral_failure`, 20 `inconclusive`, 30 `infrastructure_failure`, 40 cancelled or the wait ran out. Every other code carries no verdict (`rfabric help exit-codes`). Never advise turning a non-zero code into a pass.
- `--wall-deadline` stops the job on rFabric even when the pipeline is gone; `--wait-timeout` only ends the wait. The CLI records the repository, commit, build and pull request it detects on Jenkins, CircleCI, Buildkite and Azure Pipelines; elsewhere pass `--ci-repository`, `--ci-commit` and `--ci-build-id` together. A retried step of the same build returns what the first try started.

Requiring a passing build is a setting of the code host: the user makes the pipeline's status a required check on the default branch after one pipeline has passed there.
