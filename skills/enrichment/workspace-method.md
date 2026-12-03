# Register a workspace enrichment method

Read this when the user wants episodes enriched by code of their own. A workspace method is three things: a Python class that turns one episode into records and declares what it is, a container image (rFabric's enrichment handler image with that class installed), and an EnricherRegistration (`enr_...`, `managed` `tenant`) that rFabric creates from what the image declares. The name, version, outputs, settings and How it works text live only in the method's code: rFabric reads them by running the image's `rfabric-enrichment describe`, and nothing about the method is sent by hand.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Check the pool and find the base image | agent | `compute-pools.list`, `compute-handler-images.list` | none |
| 2 | Write the method | agent or user, in the repository | none | none |
| 3 | Register it: from rfabric.yaml, or from a pushed image | user merges; or agent with a shell builds and pushes, then registers | `definition-directories.create`, `enrichment.create-enrichers`, `operations.get` | the build, the describe, the registration |
| 4 | Trial run on a few episodes | agent | `enrichment.runs-preview`, `enrichment.runs`, `enrichment.list-jobs` | as steps 3 to 6 of the main skill |
| 5 | Keep it on; change it later | agent | `enrichment.replace-pass-entries`, `enrichment.update-enrichers`, `enrichment.enrichers-deactivate` | none |

## Before you start

- **Permissions**: `enrichment:register` (built-in roles `admin`, `owner`) to register, update and deactivate; `enrichment:run` to run.
- **Needs**: a compute pool the workspace can use whose machines can pull the image (`compute-setup`); pull access to the rFabric handler image (rFabric grants it to the user's registry account; ask their rFabric contact). From a repository: the repository connected with `ci-integration`. By hand: Docker and push rights to a registry.
- **Ask the user**:

  | Input | Why | How to find it or default |
  | --- | --- | --- |
  | What the method should record per episode | it fixes the record kinds and their keys | the record table in step 2 |
  | The method's name | it is permanent on every record | lowercase with hyphens, prefixed with their organization, for example `acme-episode-length`; a platform method's name is refused |
  | Repository or by hand | where the method lives | a connected repository (recommended): reviewed in pull requests, checked on fixture episodes, registered on merge |

## Steps

### 1. Check the pool and find the base image

1. `compute-pools.list` with `status` `active`: a pool whose `taskTypes` contain `"enrichment.batch"` and whose `capabilities` fit the method's machine (default 1 vCPU, 2048 MiB, 4 GiB disk, 900 s). With none, `compute-setup` first.
2. `compute-handler-images.list` with `query` `{"taskType": "enrichment.batch"}`: `imageDigest` is the handler image reference the method's image is built on, pinned by digest. A build from rfabric.yaml passes it by itself.

### 2. Write the method

The build folder holds the package, pyproject.toml and a `Dockerfile`:

```python
# <package>/method.py
from typing import Any

DECLARATION = {
    "displayName": "Episode length",
    "description": "Tags each episode short, medium or long by duration.",
    "about": {
        "howItWorks": "Reads each episode's recorded duration and tags it short under 10 s, medium under 60 s, long from 60 s.",
        "limits": "Uses only the recorded duration. An episode without one gets no tag.",
    },
    "group": "describe",
    "costClass": "light",
    "outputKinds": ["tag"],
    "modalities": ["mixed"],
    "parametersSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    "batchSize": 100,
}

class Method:
    enricher = "acme-episode-length"
    version = "1.0"
    declaration = DECLARATION

    def produce(self, inputs: Any, parameters: dict[str, Any], backend: Any) -> list[dict[str, Any]]:
        if inputs.duration_ms is None:
            return []
        seconds = inputs.duration_ms / 1000
        value = "short" if seconds < 10 else "medium" if seconds < 60 else "long"
        return [{"kind": "tag", "key": "acme.episode-length", "value": value, "confidence": 1.0}]
```

```toml
# pyproject.toml: the entry point is how rFabric finds the method in the image
[project]
name = "<project>"
version = "1.0.0"
requires-python = ">=3.12"

[project.entry-points."rfabric_enrichment.methods"]
acme-episode-length = "<package>.method:Method"

[build-system]
requires = ["setuptools>=68"]
build-backend = "setuptools.build_meta"
```

```dockerfile
ARG RFABRIC_HANDLER_ENRICHMENT_IMAGE
FROM ${RFABRIC_HANDLER_ENRICHMENT_IMAGE}
USER root
COPY . /src/method
RUN --mount=from=ghcr.io/astral-sh/uv:0.6.16,source=/uv,target=/usr/local/bin/uv \
    uv pip install --python /opt/rfabric-worker/bin/python --no-cache /src/method \
    && rm -rf /src/method \
    && /opt/rfabric-worker/bin/rfabric-enrichment describe > /dev/null
USER 10001:10001
```

The last line fails the build when the handler cannot load and describe the method.

| Declaration key | What it decides |
| --- | --- |
| `enricher`, `version` (on the class) | stamped on every record for good; the entry point name equals `enricher` |
| `displayName`, `group`, `outputKinds`, `modalities` (required) | where the app lists it (`searchAndMap`, `describe`, `segmentAndMeasure`, `sensors`, `audio`, `privacy`) and the only record kinds it may write |
| `description`, `about` (`howItWorks`, `limits`), `costClass` | what users read about it |
| `parametersSchema` | JSON Schema of the run settings; its defaults apply at every run |
| `metrics` | when present, every `metric` record must match a declared `key` and `unit` |
| `declaredSpaces` | embedding spaces it writes; a `textEncoder` must be one rFabric runs (`siglip2-base-patch16-256` 1.0, `cosmos-embed1-224p` 1.0, `marengo-embed` 3.0) |
| `dependsOn`, `batchSize`, `defaultRequired` | methods whose records it reads (run first); episodes per batch; whether the method is required by default |

Never declare `capabilities`: only platform methods have them (`declaration_invalid`).

**What `produce` receives.** `inputs` has `episode_id`, `dataset_id`, `duration_ms` (or `None`), `text` (name, type, review note and source joined) and `streams` (each with `id`, `modality`, `objectUri`, `duration`, `channels`, `meta`, `sha256`, `timeseries`, `deviceType`). `parameters` are the run's settings with the defaults filled in. `backend` is whatever an optional `resolve_backend()` method returned, called once per batch; load a model there.

**What it returns.** A list of records. Times are milliseconds from the start of the episode; confidences are 0 to 1.

| `kind` | Required fields | Optional fields |
| --- | --- | --- |
| `tag` | `key`, `value` (string), `confidence` | `frameRangeMs` (`[startMs, endMs]`), `box` (`[x, y, width, height]`, 0 to 1, top-left origin) |
| `segment` | `type`, `startMs`, `endMs` | `confidence`, `payload` |
| `finding` | `category`, `severity` (`info`, `warning`, `critical`), `explanation` | `channels`, `startMs`, `endMs`, `payload` |
| `metric` | `key`, `value` (number), `unit` | `startMs` and `endMs` together, `payload` |
| `description` | `fields`: `{name: {"value", "confidence"}}` | `checklistId`, `answers` |
| `embedding` | `space`, `granularity` (`episode`, `clip`, `frame`), `vector`, `dims` | `atMs`, `rangeMs`, `sensorStreamId` |

- A tag key becomes a search field: at least two dot-separated parts of the user's own namespace, no whitespace, quotes, parentheses, `:` or `@`, no leading `-`. A tag value must not contain a double quote.
- `[]` means "nothing to write": the episode counts as done. Raising an exception fails that one episode with the message as its reason; the rest of the batch continues.

### 3. Register it

**From rfabric.yaml (recommended).** Add an `enrichment` entry; the image declares the name, so the entry needs only the folder:

```yaml
enrichment:
  acme-episode-length:
    build: ./enrichment/episode-length
    check: {datasets: [fixtures]}   # optional: a pull request runs it on these episodes, storing nothing
```

Optional keys: `cpu`, `memory`, `gpu` and `limit` of one batch, `pool` (by name; required when more than one pool may run it), `when`. Use the definition directory preview as in `ci-integration`, step 3: its `triggers` show the fixture check and compute estimate. A pull request builds and describes the image, then validates fixture records without storing them. Merging registers every method the image declares and processes nothing. `when: new data` runs the method for arriving episodes from the last successful proven publish; `manual` runs it only when requested (Run on episodes in the app, `rfabric run enrichment <name>`, or the main skill's steps 3 to 6).

**By hand, from a pushed image.** With a shell, run the block's commands yourself after the user approves each; without one, hand it over.

```text
Your turn - a terminal with Docker, in the method's folder; allow for the image build and push
Why: rFabric runs your method from an image you build on its enrichment handler image and keep in your registry.
Who: someone who can push to <registry>.

1. docker build --platform linux/amd64 --build-arg RFABRIC_HANDLER_ENRICHMENT_IMAGE=<handler image reference> -t <registry>/<image>:1.0 .
2. docker push <registry>/<image>:1.0
3. docker inspect -f '{{index .RepoDigests 0}}' <registry>/<image>:1.0

Creates on your side: one image in <registry>. Nothing in rFabric changes yet. Undo: delete the image.
Bring back: the last line printed, <registry>/<image>@sha256:<64 hex characters>.
Then I: register every method the image declares.
```

Then `enrichment.create-enrichers` with `workspaceId`, `imageDigest` (that reference), `computePoolId` and, when the defaults do not fit, `resourceClass` (the whole object) and `maxRuntimeS`. Say first that every method the image declares is registered, all or none, and that one version of a method runs per workspace: registering a version deactivates the method's other active versions. It returns the registration's Operation at once; poll `operations.get` until `succeeded` (`result` `enricherRegistrationIds`) or `failed` (Problems). The same image and placement answer the same Operation.

Done when `enrichment.list-enrichers` with `managed` `tenant` shows the method `active`.

### 4. Trial run on a few episodes

Run steps 3 to 6 of the main skill with `scope` `{"episodeIds": [...]}` (three to five episodes) and `enrichers` naming the method. Then check: the job in `enrichment.list-jobs` is `completed` with an empty `failureRoster`; its `recordCounts` are not zero (zero usually means `[]` for every episode); `enrichment.facets` lists the method's keys. Show the user two or three records and how to search by them (`episode-search`).

### 5. Keep it on; change it later

| Change | Do |
| --- | --- |
| run on new data | `when: new data` on the entry; by hand `enrichment.replace-pass-entries` with `enabled` true at the workspace or a dataset |
| new code, same records | a new image: merge the change, or `enrichment.create-enrichers` again with the new image; the same version moves to it |
| another pool, a larger machine, a longer runtime | the entry's `pool`, `cpu`, `memory`, `gpu`, `limit`; by hand `enrichment.update-enrichers` with `computePoolId`, `resourceClass` or `maxRuntimeS` |
| different records (kinds, keys, meaning) | a new `version` on the class and a new image; earlier records keep the version that wrote them |
| retire it | remove the entry and merge, or `enrichment.enrichers-deactivate`; its records stay |

A method registered from rfabric.yaml is managed from that repository: change it there (`definition_repository_managed`). Change the image only by registering the new image (not `enrichment.update-enrichers` `imageDigest`), so rFabric reads what it declares, and never clear `imageDigest` to null: the bare handler image hosts no method.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| the build fails at the `rfabric-enrichment describe` line | the entry point name or class path does not match, or the class has no `declaration` | make the entry point name equal `enricher`, point it at the class, add `declaration` |
| Operation fails `describe_failed` | rFabric could not run the image's describe: it cannot pull it, or describe exited non-zero | make the image pullable by the pool (`compute-setup`); run describe locally |
| `declaration_invalid` | a declaration breaks its schema, or declares `capabilities` | fix the key the message names |
| `enricher_name_reserved` | the name belongs to a platform method | choose another `enricher` |
| `enricher_version_declared` | another image already declares this `enricher` and `version` differently | bump `version` |
| `definition_repository_managed` | a repository's rfabric.yaml registers this method | change it there |
| `pool_not_capable` (422) | the pool does not run enrichment batches, or is smaller than `resourceClass` and `maxRuntimeS` | pick a larger pool, or lower the request |
| `text_encoder_unknown` | a `textEncoder` rFabric does not run | name a listed encoder or drop it |
| 422 on a body with method fields | the methods come from the image; only workspace, image, pool and placement are sent | send only those |
| `declaration_mismatch` in rfabric.yaml | the image declares another kind, or other methods than the entry names | name the entry after the method the image declares |
| every episode fails with `method_not_hosted` | the image on the pool does not contain the method | rebuild; check the image is the one registered |
| episodes fail with "Undeclared record kind" | the method wrote a kind missing from `outputKinds` | declare it in a new version |
| the batch never starts, the image cannot be pulled | the pool's machines have no access to the registry | `compute-setup`, container registry access |

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Find a pool | `rfabric compute-pool ls` |
| Write the entry | `rfabric init --enrichment --build <folder>` (one entry per method the folder's package declares) |
| Register from a pushed image | `rfabric enrichment enrichers register --image <registry>/<image>@sha256:<digest> --pool <pool-id> [--vcpu <n>] [--memory-mib <n>] [--gpu-class <class> --gpu-count <n>] [--max-runtime-s <n>]`; waits and prints the registered methods |
| Run it | `rfabric run enrichment <name> [--dataset <dataset name or id>] [--query '<episode query>']` (from rfabric.yaml; shows the episode count and cost ceiling, then asks), or `rfabric enrichment run --dataset <dataset name or id> --enricher <enricher>` |
| Change pool, image or machine | `rfabric enrichment enrichers update <registration-id> [--pool <pool-id>] [--vcpu <n>] [--memory-mib <n>] [--max-runtime-s <n>]` |
| Deactivate | `rfabric enrichment enrichers deactivate <registration-id>` |
