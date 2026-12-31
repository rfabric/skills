# Robot models for a sim asset build

Read this when the workspace has no published `robot_description` sim asset version in a target format of the build. Read it too when the user wants to add, change or update the simulation model of a robot. The model is a copy of a robot in rFabric's asset catalog, an import from a public GitHub or Hugging Face repository, or local files. Permissions are those of `SKILL.md`.

A **catalog copy** is a published version from the start: it was validated and got its previews in the catalog, and it holds the licence and the `source` of the version it was copied from, whose id is its `catalogSimAssetVersionId`. Its `qualification` is what that validation granted: a review at `interaction_eval` is a decision of the user's workspace (step 5 of `SKILL.md`), and each new version needs its own.

An imported version is a draft that records its `source` (`library`, `repository`, the `revision` asked for, the `commit` it resolved to, `path`) and holds the root document with every file it references. A conversion is a draft version with `provenance` `converted` and `conversion` (`sourceAssetVersionId`, `sourceContentHash`, `converter`).

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Choose where the model comes from | user decides | `sim-assets.catalog`, `sim-assets.sources-resolve` | none |
| 2 | Copy it from the catalog, import it, or upload it | agent | `sim-assets.catalog-import`, `sim-assets.imports`, or `sim-assets.create`, `sim-assets.create-versions`, `sim-assets.versions-upload`, `sim-assets.versions-upload-sessions`, `sim-assets.versions-upload-sessions-grant`, `sim-assets.versions-upload-sessions-complete` | a catalog copy: none; otherwise `operations.get` until `succeeded` |
| 3 | Convert to a missing format | agent | `sim-assets.versions-convert` | `operations.get` until `succeeded` |
| 4 | Check validation and previews, publish (a catalog copy skips this) | agent, or rFabric by itself (Decisions) | `sim-assets.list-versions`, `sim-assets.versions-publish` | until validation and previews settle |

## Decisions

| Source | Choose when | Consequence |
| --- | --- | --- |
| Asset catalog (recommended) | the robot is in the catalog | the workspace gets its own finished copy, published in the same call: nothing to wait for or to check first. Needs `simAsset:publish` beside `evaluationDefinition:author` |
| Repository | the model is in a public GitHub or Hugging Face repository | pinned to the commit the revision resolves to |
| Local files | the model exists only on the user's machine | a version accepts content once: other bytes need another version |

Who publishes a version from a repository or local files:

| Option | Choose when | Consequence |
| --- | --- | --- |
| You, after the user saw the checks and previews (recommended) | the content is new to the user | the version waits as a draft until step 4 |
| rFabric, once its validation passes: `publishWhenValid` true on `sim-assets.imports` or `sim-assets.create-versions` | the user already knows the content | nobody waits for it, and nobody looks at it first: a published version is immutable. Needs `simAsset:publish` at the call |

## Steps

### 1. Choose the source

- **Catalog**: `sim-assets.catalog` lists the robots (`query` `search`, `maker`, `robotType`, `format`). An entry has `formats`, and each format its `versions`, newest first; a copy takes the newest. Show the user the matches for their robot: maker, robot type and formats of the entry, and from the newest version its `license`, the repository and commit in its `source` (null for a model uploaded to the catalog: then show the `sourceUrl` of its `license` and of each of its `references`, when recorded), and its picture, `previews.thumbnailUrl`. The user picks before you copy, because the copy is published at once.
- **Repository**: the URL has the form `https://github.com/<owner>/<name>[/tree/<revision>/<dir> | /blob/<revision>/<path>]` or `https://huggingface.co/[datasets/|spaces/]<repository id>[...]`. `sim-assets.sources-resolve` with body `workspaceId`, `url` and, for a revision containing `/`, `revision` returns the `commit` and the `files` under the URL's directory; a file with a non-null `format` is a root document. Show the user the root documents found and which one you will import. The repository must be public.
- **Local files**: a root document, or a `.zip`, `.tar` or `.tar.gz` archive that holds it and every file it references.

### 2. Copy, import or upload

**Catalog**: `sim-assets.catalog-import` with `pathParameters` `key`, the entry's `key`, and body:

- `workspaceId`;
- `formats`, the target formats of the build that the entry has; left out, every format is copied;
- `robotId`, when the model is for one robot: the copy belongs to that robot, and the first of `formats` becomes the model it is drawn with, for everyone. Say before the call which robot will look different. Call once per robot: each gets its own copy, so a change to one leaves the others as they are.

It answers with one `{asset, version}` per format, each version `published` with its validation results and previews: there is no Operation to follow, and step 4 does not apply. Each copy is in that format's sibling `robot_description` asset; the operation's description says how that asset is named and found. An asset that already holds the version answers it, so a repeated call copies nothing twice. When every target format is there, continue with step 1 of `SKILL.md`; a format the entry lacks is step 3.

**Repository**: `sim-assets.imports` with `workspaceId`, `source` `{"library", "repository", "revision", "path"}` (the first three as resolve returned them, `path` a root document), and either `asset` `{"name", "slug", "kind": "robot_description"}` for a new asset or `simAssetId` to add a version to an existing one.

**Local files**:

1. `sim-assets.create` (`workspaceId`, `name`, `slug`, `kind` `robot_description`) unless the asset exists.
2. `sim-assets.create-versions` for a draft version with its `format` and, for an archive, `rootPath`, the root document inside it.
3. `sim-assets.versions-upload` with the file's `sizeBytes`, `sha256`, `crc32c` and `fileName` (its name: the stored content keeps its extension): it returns the upload session (`sessionId`, `status`, `grant`). `status` `completed` means the content is already stored: send nothing.
4. Send the bytes as the `grant` says (`rfabric-basics`, Bytes): a `single` grant in one request, a `multipart` grant part by part, keeping each part's `etag`. Grant URLs expire after about an hour: `sim-assets.versions-upload-sessions-grant` returns a fresh grant; after an interruption `sim-assets.versions-upload-sessions` gives the `acknowledgedParts`.
5. A `multipart` grant: `sim-assets.versions-upload-sessions-parts-acknowledge` with the `{"partNumber", "etag"}` of each part you sent; a part not acknowledged fails completion with `part_not_acknowledged`.
6. `sim-assets.versions-upload-sessions-complete`: with every `{"partNumber", "etag"}` for a `multipart` grant, without parts for a `single` one.

A version accepts content once: create another version to upload other bytes.

An import from a repository returns `{asset, version, operation}`, a completed upload an `operationId`. Follow the Operation with `operations.get` until `succeeded`. A `failed` one carries an `error` whose `code` is `sim_asset_import_failed` or `sim_asset_conversion_failed` and whose message names the file.

### 3. Convert to a missing format

`sim-assets.versions-convert` with body `format` converts `urdf` or `xacro` to `mjcf` or `openusd`, and `mjcf` to `openusd`; the version needs content. The result lands in the source asset's format sibling; the operation's description says how it is named and found. It returns `{asset, version, operation}`: follow the Operation as in step 2.

### 4. Check and publish

Validation runs after the import, upload or conversion succeeds, and the previews are built once it passes. Read the version with `sim-assets.list-versions` until it has validation results and previews (the settling rules are in step 4 of `SKILL.md`). Show the user the validation result, the previews (step 4 of `SKILL.md` says how they look at them) and the licence.

Before the call, tell the user a published version is immutable: other content is another version. Then `sim-assets.versions-publish`. A build accepts only published versions.

With `publishWhenValid`, make no publish call: read the version until `status` is `published`. `status` `draft` with `publishWhenValid` false means it will not publish itself: a check failed (`validationResults.checks` says which), the import failed, or something it depends on is not published. Fix that and publish it yourself, or add another version.

A version without an SPDX licence needs a `License: <license>` line in the notes when it is later qualified: ask the user for the licence now.

Done when: `sim-assets.list-versions` shows the version `published` in each target format of the build. Continue with step 1 of `SKILL.md`.

## Show a robot with the model

A robot's `simAssetId` names the `robot_description` sim asset it is drawn with, for everyone, in Robots and in the episode player. Publishing a version of an asset whose `robotId` names the robot sets it, and so does a catalog copy made with that `robotId` (step 2). For a model several robots share, leave `robotId` out of the asset and set it on each robot: `robots.update` with `{"simAssetId": "sma_..."}`; `null` removes it. It needs `robot:update` in the workspace, beside the permissions of `SKILL.md`; a publish that sets it does not. Say first which robots will look different to everyone.

## Updates

### A catalog copy

`sim-assets.list` and `sim-assets.get` return `catalogUpdate` on an asset copied from the catalog: the `simAssetVersionId` and `version` of a newer catalog version, or null when there is none. The app shows it as **Update available** on the asset and on the robot. Nothing changes until the user takes it.

1. Find the entry: the one of `sim-assets.catalog` with a version whose `id` is that `simAssetVersionId`. Show the user its picture, licence and, when it has a `source`, the commit.
2. Before the call, tell the user that the catalog version becomes the asset's next version, published at once, and that a robot using the asset is drawn with it from then on. Earlier versions stay, and whatever pins one keeps it. When the asset's newest published version is the user's own (`catalogSimAssetVersionId` null), say that the catalog version takes its place for the robot, and ask whether they want that.
3. `sim-assets.catalog-import` with the entry's `key` and body `workspaceId` and `simAssetId`, the asset, and nothing else: the asset keeps its format, name and robot.

### The user's own version of a catalog copy

It is an ordinary version of the copy's asset: `sim-assets.create-versions` for local files, or `sim-assets.imports` with `simAssetId` for a repository, then steps 2 and 4. Only that version is validated and gets previews; copies of other robots stay as they are, and `catalogUpdate` still reports newer catalog versions.

### A model imported from a repository

`sim-assets.versions-source-update` compares the commit the version's `revision` names now (`latestCommit`) with its `commit` and answers `updateAvailable`; it changes nothing. Import an update as the next version of the same asset: `sim-assets.imports` with the response's `simAssetId` and the version's `source` without `commit`.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `sim_asset_source_invalid` (422) | not a GitHub or Hugging Face URL in the forms above (`url` or `repository` in `details`) | ask the user for the repository URL |
| `sim_asset_source_not_found` (422) | the host does not serve the `repository` in `details` at its `revision` (or the directory) | check the URL and revision with the user; the repository must be public |
| `sim_asset_source_path_invalid` (422) | the `path` in `details` is not a sim asset file at its `commit` | pick a root document from the `files` that resolve returned |
| `sim_asset_conversion_unsupported` (422) | no converter from the `sourceFormat` in `details` to its `format` | convert through a supported pair, or import the model in the target format |
| `sim_asset_version_content_missing` (409) | the version has no content yet | wait for its import or upload, then convert |
| `sim_asset_version_not_imported` (409) | the version has no `source` | only imported versions can be checked for updates |
| `permission_denied` (403) naming `simAsset` `publish` on `sim-assets.imports` or a new version | `publishWhenValid` was true and the user may not publish; nothing was created | repeat without it; a member with `simAsset:publish` publishes later |
| `permission_denied` (403) on `sim-assets.catalog-import` | the user may not publish (a copy is always published), or their access is confined to a fleet and the copy is for no robot of it; nothing was copied | a member with `simAsset:publish` makes the copy; for a fleet, name one of its robots as `robotId` |
| `CONFLICT` (409) on `sim-assets.catalog-import`, `reason` `sim_asset_catalog_copy_failed` in `details` | a file could not be copied; nothing was left in the workspace | call again; when `copy` in `details` is `source_missing` or `source_mismatch` again, the catalog's own file is damaged: tell your rFabric contact, and when the version has a `source`, take the model from that repository meanwhile |
| `data_storage_unavailable` (409) on `sim-assets.catalog-import` | the workspace keeps its results in its own bucket, and that connection cannot be written now; nothing was copied | `storage-connection` |
| `definition_repository_managed` (409) | the asset is published from a repository's rfabric.yaml | change the entry there (`ci-integration`) |
| `VALIDATION_ERROR` (422) at `simAssetId` on `sim-assets.catalog-import` | the asset is no copy of that entry | take the entry that holds the `simAssetVersionId` of its `catalogUpdate` |
| `asset_scope_invalid` (422) on `robots.update` | the robot cannot use the asset: it is in another workspace, no `robot_description`, or belongs to a dataset or another robot | choose another asset, or import the model again without `robotId` |
| `asset_validation_incomplete` (409) on publish | the latest validation has not completed | wait for it (step 4) |
| `asset_validation_failed` (422) on publish | a `fail` check; `details` lists the checks | fix the files and add them as another version |

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Browse the asset catalog | `rfabric sim-asset catalog ls [--search go2] [--maker <maker>] [--robot-type <type>] [--format mjcf]` |
| Show one catalog robot with its versions, licence and source | `rfabric sim-asset catalog get <key>` |
| Copy a catalog robot | `rfabric sim-asset catalog import <key> [--format <format>]... [--robot <robot-id>]`; the copy is ready when it returns |
| See whether a copy has an update | `rfabric sim-asset get <asset-id>`; it prints the command that takes the update |
| Update a copy | `rfabric sim-asset catalog import <key> --asset <asset-id>` |
| Resolve a repository URL | `rfabric sim-asset resolve <url> [--revision <revision>]` |
| Import from a repository | `rfabric sim-asset import <url> [--revision <revision>] [--path <path>] (--asset <asset-id> \| --name <n> --slug <s>) --wait`; it resolves for you, `--path` is needed when the URL names no file |
| Upload local files | `rfabric sim-asset create-version <asset-id> --format <format> [--root-path <path>] [--embodiment <file>]`, then `rfabric sim-asset upload <version-id> <file or folder>`. Pass the robot's JSON or YAML embodiment to define its interface on the version |
| Convert to MJCF or OpenUSD | `rfabric sim-asset convert <version-id> --format mjcf\|openusd --wait` |
| Check its source for an update | `rfabric sim-asset source-update <version-id>`; it prints the `rfabric sim-asset import` command of the update |
| Publish a version | `rfabric sim-asset publish <version-id>` |
| Show a robot with a published model | `rfabric robot update <robot-id> --sim-asset <asset-id\|none>` |
