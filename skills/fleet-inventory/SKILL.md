---
name: fleet-inventory
description: >-
  An accurate robot inventory and shared work vocabulary in rFabric - sites, fleets, devices, missions, tasks, capabilities, layouts of the Robots page, robot settings, previewed bulk changes. Use when the user wants to organize, tag, move or audit robots, import or export them as CSV, change many robots at once, set what new robots start with, record a device swap, define missions and tasks, declare what a robot can do, or run a fleet report. Not for bringing a robot online: `robot-enrollment`. Not for live health: `fleet-monitoring`.
---

# Organize the fleet inventory

The user ends up with an inventory that answers "what robots do we have, where are they, and what can they do", and a vocabulary of missions and tasks that datasets, training runs, evaluations and campaigns refer to. Almost everything here is a record. A robot acts on two changes: its own settings, and its fleet, because it takes the settings of the fleet it joined last.

| Entity | Id | What it is |
| --- | --- | --- |
| Site | `site_...` | a physical location: address, coordinates, timezone |
| Fleet | `flt_...` | a named group of robots; the scope of fleet settings and of rollouts |
| FleetMembership | `flm_...` | one robot in one fleet from `joinedAt` until `leftAt`; history is kept |
| Device | `dvc_...` | a sensor, actuator or computer on a robot |
| Mission | `msn_...` | a named job, made of ordered tasks |
| Task | `tsk_...` | one unit of work; tasks nest into a tree |
| MissionTask | `mtk_...` | one task at one position in one mission |
| RobotMissionCapability, RobotTaskCapability | `rmc_...`, `rtc_...` | a statement that a robot can do a mission or a task, with a proficiency |
| CapabilityPromotionProposal | `cpp_...` | proposed promotion or demotion based on one evaluation report |
| ListSavedView | `lsv_...` | with `resourceType` `robot`: a layout of the Robots page (grouping, columns, sort, filters, timeline) |
| FleetBulkOperation | `fbo_...` | one change to every robot of a selection (at most 500), previewed first, with an outcome per robot |
| CalibrationRecord | `cal_...` | camera intrinsics, extrinsics or mounting for a dataset or one episode |

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

Step 1 always. Then only the steps the request needs, in this order (a later step uses ids from earlier ones).

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Take stock | agent | `robots.list`, `sites.list`, `fleets.list` | none |
| 2 | Sites and fleets | agent | `sites.create`, `fleets.create`, `fleets.update`, `robots.placement` | none |
| 3 | Memberships: join, move, leave | agent | `fleet-memberships.create`, `fleet-memberships.end-active` | none |
| 4 | Devices and swaps | agent | `devices.list`, `devices.create`, `devices.replace` | none |
| 5 | Missions and the task tree | agent | `tasks.create`, `tasks.move`, `missions.create`, `mission-tasks.create`, `mission-tasks.reorder` | none |
| 6 | Capabilities | agent | `robot-task-capabilities.create`, `robot-mission-capabilities.create` | none |
| 7 | Layouts of the Robots page | agent | `list-saved-views.list`, `list-saved-views.create`, `list-saved-views.set-default` | none |
| 8 | Bulk change with preview | agent, user confirms the preview | `robots.resolve`, `fleet-bulk-operations.preview`, `fleet-bulk-operations.execute`, `fleet-bulk-operations.items`, `fleet-bulk-operations.retry-failed` | the user's go-ahead; the change is applied within the call |
| 9 | Robot settings, and what new robots start with | agent | `robots-settings.list-effective`, `robots-settings.bulk-update`, `robots.settings-effective`, `workspaces-settings.replace` | none |
| 10 | CSV import and export | agent, user confirms the rows | `robots.import-template`, `robots.import`, `robots.export` | the user's go-ahead |
| 11 | Reports and calibration records | agent | `fleet-reports.run`, `calibration-records.create`, `calibration-records.resolve` | none |

## Before you start

- **Permissions**: reading robots needs `robot:read` and access to the Workspace; every built-in role has it. A `403` `permission_denied` names what is missing in `details` (`resource`, `action`); `action` `access` with a `fleetId` means the credential is confined to that fleet.

  | Change | Permission | Built-in roles |
  | --- | --- | --- |
  | Tags, attributes, site, any field of a robot, its devices | `robot:update`; moving a device to another robot needs it for both robots | `operator`, `admin`, `owner` |
  | Fleet memberships | `fleet:update` | `operator`, `admin`, `owner` |
  | Import robots | `robot:provision`, plus `fleet:update` when a row names a fleet and `robot:update` when one names a site | `operator`, `admin`, `owner` |
  | A bulk operation on more than one robot | the permission of the change (step 8), plus `fleet:bulkOperate` | `admin`, `owner` |
  | Robot settings and new robot defaults | the role itself | `admin`, `owner` |

  An `operator` changes robots one at a time. Say so in the plan when the user is one and asks for many.
- **Needs**: a Workspace (`workspace-setup`). Robots exist as records (`robot-enrollment` step 1); they do not have to be online. Fleets that roll out artifacts need an Environment (`env_...`, the deployment tier): `environments.list` shows them, `workspace-setup` creates them.
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| The grouping they want | a Fleet is a group for settings and rollouts, a Site a place, a tag a free label | Decisions, below; propose a structure from step 1 |
| Names of new sites, fleets, missions, tasks | `name`, and `slug` for missions and tasks | derive `slug` from the name: lowercase, hyphens |
| Which robots a change covers | the selection of a bulk change | resolve it and show the list before any change (step 8) |

## Decisions

How to group robots:

| Option | Choose when | Consequence |
| --- | --- | --- |
| Fleet (recommended for robots that are run alike) | they share settings, upload rules and software rollouts | a robot takes the settings of the fleet it joined last; a rollout targets a fleet |
| Site | they share a place | location and timezone only; no settings |
| Tag | an ad hoc label (a bench, a customer, a hardware batch) | letters, digits, `_`, `-`, `=` and `.`, no spaces; a filter in layouts and a selection in bulk changes; changes nothing else |

## Steps

### 1. Take stock

Read every page before you conclude:

1. `robots.list` with `workspaceId`: name, `type`, `lifecycleState`, `tags`, `siteId` (where it is placed; null: nowhere), `subLocation` (building, floor, zone), `fleetIds` (its current fleets, the one it joined last first), `rfabricdVersion`, `versionPin`.
2. `sites.list` and `fleets.list` with `workspaceId` for the names. A Fleet carries `siteId`, `environmentId`, `stewardId` (the member responsible for it) and `isDynamic` (true: its robots come from a rule, so nobody joins or leaves it by hand).
3. Who was in a fleet before, and when: `fleet-memberships.list` with `fleetId` or `robotId`; a membership with `leftAt` null is current.
4. Retired robots that can still sign in: `robots.list` with `lifecycleState` `retired`; those whose `lifecycleActions` list `decommission` still hold a valid identity. Name them and offer the decommission (`robot-enrollment`).

Show the user one table: fleet, site, environment, robots in it, and the robots in no fleet. Propose changes from it; do not start creating.

On the robot page, open Embodiment for devices or Capabilities for tasks and missions. The `...` menu on Identity holds "Edit robot" (name, type, model, tags and the like), "Move robot" (fleet; "Add to fleet" when it is in none) and "Change placement" (site and area; "Set placement" when it has no site). Region in that dialog only narrows the sites: a robot is in the region of its site. The location on the identity card opens "Placement and fleet", with the placement history. The robot's Settings shows the values the robot uses.

### 2. Sites and fleets

- `sites.create`: `workspaceId`, `name`, and `address`, `coordinates` (`lat`, `lng`), `timezone` (an IANA name such as `Europe/Warsaw`) when known.
- `fleets.create`: `workspaceId`, `name`, and `siteId`, `environmentId`, `stewardId`, `description` when known. `fleets.update` changes them later.
- `robots.placement` with `siteId`, and `subLocationId` when the site defines sub-locations, records where one robot physically is. `robots.placement-history` lists every placement; the current one has `effectiveTo` null. To take a robot off its site, use `placementChange` with `siteId` null (step 8).

Tell the user: a fleet's Environment is its deployment tier (staging before production, for example).

### 3. Memberships: join, move, leave

| Change | Call |
| --- | --- |
| Join | `fleet-memberships.create` with `fleetId`, `robotId` |
| Leave | `fleet-memberships.end-active` with `fleetId`, `robotId`: sets `leftAt`, keeps the history |
| Move | `membershipMove` in step 8, for one robot or many: leaves and joins in one change, and moves all of them or none |

Before a join or a move, say what follows the robot: it takes the settings of the fleet it joined last, and gets an artifact from that fleet's next rollout, not from one already running. `robots-settings.list-effective` with `query` `fleetId` previews the settings the robot would have in the new fleet, its own values kept: compare it with the same call without `fleetId` and show the user the differences.

Prefer leave over `fleet-memberships.delete`: leaving keeps the record that the robot was in the fleet, and when.

### 4. Devices and swaps

- `devices.list` with `robotId`: what is on the robot. `lifecycleState` is `active` or `retired`.
- `devices.create`: `name`, `type` (`camera`, `lidar`, `radar`, `imu`, `gripper`, `force_torque`, `audio`, `compute`, `custom`), `robotId`, and `model`, `serialNumber`, `firmwareVersion` when known.
- A failed or upgraded part: `devices.replace` on the old device. It creates the replacement on the same robot (pass the new `serialNumber`, `model`, `firmwareVersion`; the rest is inherited), retires the old device and links them through `replacedByDeviceId`. Do not delete and recreate: that loses the swap history, and recordings point at the device that produced them.

### 5. Missions and the task tree

**Tasks** and **Missions** are the first two sidebar destinations. They define work, not executions. Each detail page combines editing and evidence.

1. Tasks first. `tasks.create`: `workspaceId`, `name`, `slug`, and `parentTaskId` for a child. `tasks.list` with `parentTaskId` reads one level. Omit `position` to append or pass a zero-based insertion position.
2. `tasks.move` takes the Task id and body `parentTaskId` (null for top level), `position` (zero-based, clamped to the end). Use it for sibling reorder, indent, outdent or moving a subtree. Never send these fields to `tasks.update`.
3. `missions.create`: `workspaceId`, `name`, `slug`.
4. Compose: `mission-tasks.create` with `missionId`, `taskId` per task, then `mission-tasks.reorder` with `missionId` and `orderedIds`, the MissionTask ids (`mtk_...`, not task ids) in order. A Mission can be empty. A repeated Task returns 409. Remove a membership with `mission-tasks.delete`; it leaves the Task intact.

Read `tasks.coverage` and `missions.coverage` with `workspaceId` and optional `projectId` for complete libraries. Show the Task tree using `depth`; `direct` counts only that Task, `inclusive` counts distinct records across the subtree. Never add child counts to inclusive counts.

Open `tasks.evidence` or `missions.evidence` by id. Report gaps, `newestResult` and `nextStep` when present. For either target, `criteria_differs` flags a mismatch. Follow `review_criteria_difference` by reading `criteriaDifferences` before drafting another version. Compare Task names at publication with current names, not stage labels.

Task and Mission coverage, evidence and capability history exclude restricted reports without `evaluationDefinition:publish`. Use the newest visible result; a missing result does not prove no evaluation ran. For Task robot counts, group `rows` under `robots` by `proficiency`. Null stage counts mean no counted stage evidence, not zero successes.

For Mission readiness, use `meets_success_floor`: only a passing recorded blocking gate counts. Never infer it by comparing the displayed rate and threshold. Read `missionResults` on a visible report for per-Task results, retries, recovery and interventions. Use the report's `firstFailedTaskDistribution` and `safetyViolations` for first failures and safety.

### 6. Capabilities

`robot-task-capabilities.create` (`robotId`, `taskId`, `proficiency`) and `robot-mission-capabilities.create` (`robotId`, `missionId`, `proficiency`).

| `proficiency` | Use for |
| --- | --- |
| `experimental` | being tried |
| `validated` | shown to work |
| `certified` | approved for this work |

Ask for proficiency; never infer it. Both create and update accept an optional nonempty `reason`. Use `robot-task-capabilities.update` or `robot-mission-capabilities.update` on the active interval. Changing proficiency closes that interval and opens another. Read back with `active=true` on the corresponding list; `active=false` selects closed intervals.

**Capabilities** (in the app: Robots, the `...` menu, Capabilities):

- `robots.capability-matrix`: send `workspaceId`, optionally `fleetId`, `siteId` (active robot placement, not fleet site), `robotType`, repeated `taskId` or `missionId`. Default columns: top-level Tasks and all Missions. `minProficiency` must hold in every column; `missing=true` finds any missing declaration. Mission cells show `capabilityCoverage`: `coveredTasks`, `totalTasks`, `missingTaskIds`. This calculation never declares Mission proficiency.
- `robots.capability-history`: robot id and exactly one of `taskId`, `missionId`. Show declaration intervals, proposals and up to ten visible results involving that robot.

**Evaluation-backed changes**:

1. `capability-promotion-proposals.create`: `workspaceId`, `robotId`, exactly one of `taskId`, `missionId`, `proposedProficiency` and `evaluationReportId`. The report protocol must target that work. A report alone never creates a proposal or changes proficiency. A 403 with `evaluationJobId` in `details` means the report is restricted. Ask someone with result access to review it.
2. `capability-promotion-proposals.list` with `state=pending`, then `capability-promotion-proposals.get`. Show `currentProficiency`, `direction` and `proposedProficiency`. If `evaluation` is null, say "results restricted"; this also applies to proposals in capability history. Otherwise show `conditions`, including the executed mode in words. Ask for a decision.
3. Only `capability-promotion-proposals.approve` writes proficiency from evaluation evidence (`applied`). `capability-promotion-proposals.dismiss` requires `reason` and leaves proficiency unchanged (`dismissed`).

### 7. Layouts of the Robots page

A layout is a ListSavedView with `resourceType` `robot`: how the Robots page of the app groups, sorts and filters robots, its columns and its timeline. Read `layouts.md` in this skill's directory before you create or change one. `list-saved-views.create` saves it for the user or the whole workspace, `list-saved-views.set-default` makes it the one the page opens with, for the user alone.

### 8. Bulk change with preview

One change for every robot of a selection, at most 500: tags, attributes, site, fleets, lifecycle, or settings with scheduled maintenance. Read `bulk-changes.md` in this skill's directory for the selection, the payload of each kind and what each outcome means. The order never changes:

1. `fleet-bulk-operations.preview` changes nothing and says per robot what would happen: `pending`, `skipped` (already so) or `failure` (blocked, with the reason).
2. Show the user the counts, the before and after, the blocked robots and what cannot be undone. Wait for their go-ahead.
3. `fleet-bulk-operations.execute`, then name every robot that failed and why (`fleet-bulk-operations.items`), and offer `fleet-bulk-operations.retry-failed`.

`fleet-bulk-operations.list` with `workspaceId` is the history, newest first, without previews nobody executed (in the app: Robots, the `...` menu, Bulk operation history).

### 9. Robot settings, and what new robots start with

A robot takes each setting from its own value, then the fleet it joined last, workspace, organization, default; a value enforced above wins. A robot can have its own `telemetry.sampleRateHz` (samples per second), `telemetry.location.latitude`, `telemetry.location.longitude` and `telemetry.location.accuracyM` (the position it reports), the upload rules `rfabricd.datasets.*` (`robot-recording`), except the rate cap a fleet shares, and `interactiveMediaSession.recordingPolicy`, whether its live sessions make a video by themselves (`intervention-session`, Record every session by itself).

- **Read one robot**: `robots-settings.list-effective` with the robot id: `value`, `sourceScopeType` (null: the default), `enforced`, and what the robot itself reported: `appliedValue` per setting (missing: it reported none, as always for `interactiveMediaSession.recordingPolicy`, which rFabric applies itself) and `appliedAt`. An `appliedValue` that differs from `value` has not reached the robot yet; an offline robot takes it when it reconnects.
- **Read one setting on every robot**: `robots.settings-effective` with `key` and `query` `workspaceId`.
- **Write**: `robots-settings.bulk-update` with `set` (`key`, `value`) and `clear` (keys to inherit again), all or nothing. Several robots: `configPatch` in step 8.
- **New robots**: the workspace setting `robot.registrationDefaults` gives every robot registered from now on (app, CLI, CSV) its own values and a maintenance schedule. Existing robots keep theirs. `workspaces-settings.replace` with `key` `robot.registrationDefaults` writes the whole value, so read it first with `workspaces-settings.get-effective`. In the app: Robots, the `...` menu, Robot settings.

```json
{ "value": { "settings": { "telemetry.sampleRateHz": 0.5 }, "maintenanceIntervalDays": 90 } }
```

A setting left out follows the fleet and workspace. `maintenanceIntervalDays` null: no scheduled maintenance.

### 10. CSV import and export

**Import** registers many robots at once, at most 500 rows and 1 MB. In the app: Robots, the `...` menu, Import robots.

1. `robots.import-template` returns the header line. `name` and `type` are required; `tags` and `fleets` separate values with `;`; `fleets` and `site` are given by name and must exist (step 2).
2. `robots.import` with `workspaceId`, `csv` (the file as text) and `mode` `validate-only`: registers nothing. Show the user each row with `errors` (`row` is the line in the file): `taken` names the robot that holds the name, serial number or external key in `robotName`; the others are `required`, `invalid_value`, `duplicate_in_file`, `unknown_fleet`, `unknown_site`, `ambiguous_name`.
3. When every row is valid and the user agrees, the same call with `mode` `apply`: all robots or none. `rows` now carry each `robotId`.

Tell the user: these are records. Each robot still needs its own token and commands to connect (`robot-enrollment`, step 3).

**Export**: `robots.export` with `workspaceId`, `columns` (1 to 200 keys; the body schema lists them, and `attribute:<name>` is one attribute) and optional `robotIds` (left out: every robot). It returns CSV text with the latest values and reads only, although it is a POST. Write it to a file and tell the user the path and the row count. `certificateExpiry` needs `robot:provision`. Vitals are empty for a robot that is not online.

### 11. Reports and calibration records

`fleet-reports.run` with `workspaceId` and `reportKind` reads only, although it is a POST. `format` `csv` returns text instead of JSON.

| `reportKind` | Returns | Extra input |
| --- | --- | --- |
| `composition` | robots by type, lifecycle state and fleet, and a census of devices | `fleetId` narrows it |
| `utilization` | per robot: `activeMs`, `maintenanceMs`, and `offlineMs`, the rest of the window (time in neither state, not connectivity: connection uptime is in `fleet-monitoring`) | `windowStart`, `windowEnd`; default the last 24 hours |
| `lifecycleAge` | enrollment cohorts by month, mean time since enrollment, retired count | none |

Calibration records attach camera calibration to data. `calibration-records.create` takes:

- `workspaceId`, `recordType` (`intrinsics`, `extrinsics`, `mounting`), `scopeType` (`dataset`, `episode`);
- `datasetId`, and `episodeId` for one episode;
- `cameraKey`, and `payload` with the values as the user's calibration tool wrote them.

`calibration-records.resolve` with query `datasetId`, `episodeId` and optionally `cameraKey` returns the records that apply to an episode: an episode record wins over the dataset record of the same type and camera.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `409` on a create | the record exists already: the robot is a current member of that fleet, or the `slug` is taken in the workspace | list first and reuse it |
| `fleet-memberships.end-active` `404` | the robot has no current membership in that fleet | read `fleet-memberships.list` with `robotId` |
| `devices.replace` `409` | the device is already retired, or sits on no robot | read the device; create the new part with `devices.create` and the `robotId` |
| `tasks.move` 422 | cycle or parent in another workspace | select a valid parent outside the subtree |
| `tasks.delete` 409 | `references` in the error details name blockers | show those names and the informational `criteria` list; do not remove links without approval |
| `mission-tasks.reorder` 422 | incomplete or invalid `orderedIds` | read memberships and send every membership id once |
| Declaration 409 `capability_already_declared` or `capability_interval_closed` | wrong interval | read the active declaration before changing it |
| 422 `workspace_mismatch` or `unknown_column` | unrelated targets or invalid matrix columns | check the workspace and ids |
| Proposal 422 `target_required`, `report_target_mismatch` or `proficiency_unchanged` | invalid target, report or level | select one matching target and a different level |
| `capability-promotion-proposals.create` 404 or 403 | 404: the report is not in this workspace; 403 with `details.evaluationJobId`: the report's results are restricted and the user lacks `evaluationDefinition.publish` | pick a report of this workspace; for 403, say "results restricted" and ask someone who publishes evaluation definitions |
| Proposal 409 `proposal_not_pending` or `proposal_stale` | resolved or changed proficiency | read history again; stale approval records `stale`, never retry it |
| `robots.resolve` or a preview `422`, unknown robot ids | the scope names robots outside the workspace | the ids are in `details.robotIds`; remove them |
| A selection is smaller than expected | keys combine with AND, and a selection by anything but `robotIds` takes `active` robots only | drop a key, or list the robots as `robotIds` |
| Preview `422` | the payload does not fit the `kind`, no robot or more than 500 match, a name is unknown, or the target fleet is dynamic | the message and `details` say which |
| `permission_denied` (403) naming `bulkOperate` | the user may change one robot, not several at once | an `admin` or `owner` runs it, or change the robots one at a time |
| `fleet_bulk_operation_not_executable` (409) | it already ran | read its `items`; retry the failed ones |
| `fleet_bulk_operation_running` (409) | it is running now | read `fleet-bulk-operations.get` until it ends. A run that stopped can be retried after 5 minutes |
| `fleet_bulk_operation_nothing_to_retry` (409) | no robot failed | nothing to do |
| `list_saved_view_name_taken` (409) | a layout the user can see has the name | `details.listSavedViewId`: update that one, or pick another name |
| `robot_import_invalid` (422) | a row is invalid; nothing was registered | `rows` in `details` holds the errors, as in step 10 |
| `robot_import_unreadable` (422) | the file is not usable as a whole: `problem` in `details`, and `columns` for a header problem | fix the header or the file, starting from the template |
| `robot_already_registered` (409) on `robots.update` | another robot has the name or serial number | `conflicts` in `details` names it: `robot-enrollment`, Problems |

## Done when

- [ ] Every robot the user named is where they wanted: `robots.list` shows its `siteId` and `fleetIds`.
- [ ] `devices.list` per robot matches the hardware the user described; swapped devices are `retired` with `replacedByDeviceId` set.
- [ ] The task tree and each mission read back in the agreed order (`tasks.list`, `mission-tasks.list`).
- [ ] Capabilities read back with the agreed `proficiency` (`robot-task-capabilities.list`, `robot-mission-capabilities.list`).
- [ ] Each layout reads back from `list-saved-views.list` with the agreed `visibility`.
- [ ] After a bulk change, `fleet-bulk-operations.get` shows no `failure` in `itemCounts`, or you named each failed robot with its reason.
- [ ] After an import, `createdCount` equals the rows of the file.

## Next

- `robot-enrollment`: bring a registered or imported robot online, or replace or decommission one.
- `robot-maintenance`: service robots, one or many, and their schedules.
- `robot-recording`: collection campaigns that count episodes per mission or task.
- `deployment-rollout`: roll an artifact out to a fleet.
- `fleet-monitoring`: live health of the fleets you organized.
- `evaluation-definitions`: scenarios that refer to these missions and tasks.

## The rfabric CLI

`--field key=value` repeats; `--data` takes a JSON or YAML object, inline or `@file`.

| Step | CLI |
| --- | --- |
| Take stock | `rfabric robot ls`, `rfabric site ls`, `rfabric fleet ls`, `rfabric fleet-membership ls` |
| Site, fleet | `rfabric site create --field name=<name>`, `rfabric fleet create --field name=<name> --field siteId=<site-id>` |
| Join, leave | `rfabric fleet-membership create --field fleetId=<fleet-id> --field robotId=<robot-id>`, `rfabric fleet-membership end-active --fleet <fleet-id> --robot <robot-id>` |
| Devices | `rfabric device ls`, `rfabric device create --data @device.json`, `rfabric device replace <device-id> --serial-number <serial>` |
| Tasks, missions | `rfabric task create --field name=<name> --field slug=<slug>`, `rfabric mission create --field name=<name> --field slug=<slug>`, `rfabric mission-task create --field missionId=<mission-id> --field taskId=<task-id>` |
| Capabilities | `rfabric robot-task-capability create --field robotId=<robot-id> --field taskId=<task-id> --field proficiency=validated` |
| Move and review | `rfabric task move <task-id> --parent none --position 0`, `rfabric task coverage`, `rfabric task evidence <task-id>`, `rfabric mission coverage`, `rfabric mission evidence <mission-id>` |
| Review declarations | `rfabric robot capability-matrix --missing`, `rfabric robot capability-history <robot-id> --task-id <task-id>` |
| Decide a proposal | `rfabric capability-promotion-proposal approve <proposal-id>` or `rfabric capability-promotion-proposal dismiss <proposal-id> --reason "Insufficient evidence"` |
| Calibration | `rfabric calibration-record create --data @calibration.json` |
| Layout | `rfabric list-saved-view create --data @layout.json`, `rfabric list-saved-view set-default <view-id>` |
| Bulk change | `rfabric fleet-bulk-operation preview --kind tagAdd --data '{"tags":["bench"]}' --robot <robot-id>` (or `--selection <scope>`), then `rfabric fleet-bulk-operation execute <operation-id>`, `rfabric fleet-bulk-operation items <operation-id> --outcome failure`, `rfabric fleet-bulk-operation retry-failed <operation-id>` |
| Robot settings | `rfabric robot settings effective <robot-id> [--fleet <fleet-id>]` (column APPLIED: what the robot reported), `rfabric robot settings set <robot-id> telemetry.sampleRateHz=0.5`, `rfabric robot settings unset <robot-id> <key>`, `rfabric robot settings effective-all <key>` |
| New robot defaults | `rfabric settings set 'robot.registrationDefaults={"settings":{},"maintenanceIntervalDays":90}' --scope-type workspace --scope-id <workspace-id>` |
| Import, export | `rfabric robot import-template`, `rfabric robot import robots.csv --validate-only`, then without the flag; `rfabric robot export --columns name,site,fleet,status --file robots.csv` |
| Report | `rfabric api post /api/fleet-reports/run --data @report.json` |
