---
name: fleet-inventory
description: >-
  An accurate robot inventory and shared work vocabulary in rFabric - sites, fleets and memberships, devices on each robot, missions and task trees, robot capabilities, saved fleet views and previewed bulk changes. Use when the user wants to organize, group, tag, move or audit robots, create a site or fleet, record a device swap, define missions and tasks, declare what a robot can do, change many robots at once, or run a fleet report. Not for bringing a robot online: that is `robot-enrollment`. Not for live health: that is `fleet-monitoring`.
---

# Organize the fleet inventory

The user ends up with an inventory that answers "what robots do we have, where are they, and what can they do", and a vocabulary of missions and tasks that datasets, training runs, evaluations and campaigns refer to. Everything here is a record. The one change a robot acts on is its fleet: it takes the settings of the fleet it joined last.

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
| FleetSavedView | `fsv_...` | a saved robot selection (a scope expression) with its columns |
| FleetBulkOperation | `fbo_...` | one change applied to every robot of a selection, previewed first |
| CalibrationRecord | `cal_...` | camera intrinsics, extrinsics or mounting for a dataset or one episode |

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

Step 1 always. Then only the steps the request needs, in this order (a later step uses ids from earlier ones).

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Take stock | agent | `robots.list`, `sites.list`, `fleets.list`, `fleet-memberships.list` | none |
| 2 | Sites and fleets | agent | `sites.create`, `fleets.create`, `fleets.update`, `robots.placement` | none |
| 3 | Memberships: join, move, leave | agent | `fleet-memberships.create`, `fleet-memberships.end-active` | none |
| 4 | Devices and swaps | agent | `devices.list`, `devices.create`, `devices.replace` | none |
| 5 | Missions and the task tree | agent | `tasks.create`, `tasks.move`, `missions.create`, `mission-tasks.create`, `mission-tasks.reorder` | none |
| 6 | Capabilities | agent | `robot-task-capabilities.create`, `robot-mission-capabilities.create` | none |
| 7 | Saved fleet views | agent | `robots.resolve`, `fleet-saved-views.create` | none |
| 8 | Bulk change with preview | agent, user confirms the preview | `fleet-bulk-operations.preview`, `fleet-bulk-operations.execute` | the user's go-ahead; the change is applied within the call |
| 9 | Reports and calibration records | agent | `fleet-reports.run`, `calibration-records.create`, `calibration-records.resolve` | none |

## Before you start

- **Permissions**: access to the Workspace. These operations name no further permission; a `403` says what is missing.
- **Needs**: a Workspace (`workspace-setup`). Robots exist as records (`robot-enrollment` step 1); they do not have to be online. Fleets that roll out artifacts need an Environment (`env_...`, the deployment tier): `environments.list` shows them, `workspace-setup` creates them.
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| The grouping they want | a Fleet is a group for settings and rollouts, a Site a place, a tag a free label | Decisions, below; propose a structure from step 1 |
| Names of new sites, fleets, missions, tasks | `name`, and `slug` for missions and tasks | derive `slug` from the name: lowercase, hyphens |
| Which robots a change covers | the selection of a view or a bulk change | resolve it and show the list before any change (step 7) |

## Decisions

How to group robots:

| Option | Choose when | Consequence |
| --- | --- | --- |
| Fleet (recommended for robots that are run alike) | they share settings, upload rules and software rollouts | a robot takes the settings of the fleet it joined last; a rollout targets a fleet |
| Site | they share a place | location and timezone only; no settings |
| Tag | an ad hoc label (a bench, a customer, a hardware batch) | free text on the Robot; selectable in views and bulk changes; changes nothing else |

## Steps

### 1. Take stock

Read every page before you conclude:

1. `robots.list` with `workspaceId`: name, `type`, `lifecycleState`, `tags`.
2. `sites.list` and `fleets.list` with `workspaceId`. A Fleet carries `siteId`, `environmentId` and `stewardId` (the member responsible for it).
3. `fleet-memberships.list` with `fleetId` or `robotId`: a membership with `leftAt` null is current.

Show the user one table: fleet, site, environment, robots in it, and the robots in no fleet. Propose changes from it; do not start creating.

### 2. Sites and fleets

- `sites.create`: `workspaceId`, `name`, and `address`, `coordinates` (`lat`, `lng`), `timezone` (an IANA name such as `Europe/Warsaw`) when known.
- `fleets.create`: `workspaceId`, `name`, and `siteId`, `environmentId`, `stewardId`, `description` when known. `fleets.update` changes them later.
- `robots.placement` with `siteId` records where one robot physically is. `robots.placement-history` lists every placement; the current one has `effectiveTo` null.

Tell the user: a fleet's Environment is its deployment tier (staging before production, for example). A robot that is a current member of a fleet whose Environment is named production is protected against decommissioning.

### 3. Memberships: join, move, leave

| Change | Call |
| --- | --- |
| Join | `fleet-memberships.create` with `fleetId`, `robotId` |
| Leave | `fleet-memberships.end-active` with `fleetId`, `robotId`: sets `leftAt`, keeps the history |
| Move | leave, then join; for many robots use `membershipMove` in step 8, which moves all of them or none |

Before a join or a move, say what follows the robot: it takes the settings of the fleet it joined last, and gets an artifact from that fleet's next rollout, not from one already running. `robots.list-datasets-config` with `fleetId` previews the upload rules the robot would have in the new fleet.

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

**Robots > Capabilities**:

- `robots.capability-matrix`: send `workspaceId`, optionally `fleetId`, `siteId` (active robot placement, not fleet site), `robotType`, repeated `taskId` or `missionId`. Default columns: top-level Tasks and all Missions. `minProficiency` must hold in every column; `missing=true` finds any missing declaration. Mission cells show `capabilityCoverage`: `coveredTasks`, `totalTasks`, `missingTaskIds`. This calculation never declares Mission proficiency.
- `robots.capability-history`: robot id and exactly one of `taskId`, `missionId`. Show declaration intervals, proposals and up to ten visible results involving that robot.

**Evaluation-backed changes**:

1. `capability-promotion-proposals.create`: `workspaceId`, `robotId`, exactly one of `taskId`, `missionId`, `proposedProficiency` and `evaluationReportId`. The report protocol must target that work. A report alone never creates a proposal or changes proficiency. A 403 with `evaluationJobId` in `details` means the report is restricted. Ask someone with result access to review it.
2. `capability-promotion-proposals.list` with `state=pending`, then `capability-promotion-proposals.get`. Show `currentProficiency`, `direction` and `proposedProficiency`. If `evaluation` is null, say "results restricted"; this also applies to proposals in capability history. Otherwise show `conditions`, including the executed mode in words. Ask for a decision.
3. Only `capability-promotion-proposals.approve` writes proficiency from evaluation evidence (`applied`). `capability-promotion-proposals.dismiss` requires `reason` and leaves proficiency unchanged (`dismissed`).

### 7. Saved fleet views

A scope expression selects robots. Every key is optional; keys combine with AND:

```json
{
  "fleetIds": ["flt_..."],
  "siteIds": ["site_..."],
  "tagAny": ["bench"],
  "tagAll": ["so-101", "calibrated"],
  "types": ["arm"],
  "capability": { "taskId": "tsk_...", "minProficiency": "validated" },
  "robotIds": ["rbt_..."]
}
```

1. `robots.resolve` with `workspaceId` and `scope`: returns the matching `robots` with `pagination`; page through with `page` and `limit` (at most 100). It reads only, although it is a POST. Without `filters` it returns `active` robots only; pass `filters.lifecycleStates` to include `enrolled`, `maintenance` or `retired`.
2. Show the list and its total. When it is what the user meant, `fleet-saved-views.create` with `workspaceId`, `name`, `scopeExpression` and `columns`.

Tags come from the Robot: `robots.update` with `tags` replaces the whole list, so send the existing tags plus the new one, or add a tag to many robots with step 8.

### 8. Bulk change with preview

One change for every robot of a selection. Bulk changes select `active` robots only, and the selection is fixed at the preview: a robot that matches later is not included.

| `kind` | `changePayload` | Effect per robot |
| --- | --- | --- |
| `tagAdd`, `tagRemove` | `{"tags": ["..."]}` | adds or removes the tags |
| `membershipAssign` | `{"fleetId": "flt_..."}` | joins the fleet |
| `membershipEnd` | `{"fleetId": "flt_..."}` | leaves the fleet |
| `membershipMove` | `{"fromFleetId": "flt_...", "toFleetId": "flt_..."}` | leaves the first fleet and joins the second; all robots or none |
| `lifecycleTransition` | `{"targetState": "retired", "reason": "..."}` | retires the robot: it leaves service for good. Its credentials stay valid; to lock a robot out use Decommission in `robot-enrollment` |

1. `fleet-bulk-operations.preview` with `workspaceId`, `kind`, `selectionExpression` (a scope expression) and `changePayload`. It changes no robot. It returns the `operation` (`fbo_...`, status `preview`) and `items`, one per robot, with `changePreview` (for tags: `tagsBefore`, `tagsAfter`; for a retirement: `lifecycleStateBefore`, `lifecycleStateAfter`).
2. Show the user the count and the before and after per robot, and say what cannot be undone (a retirement). Wait for their go-ahead: the preview is the decision.
3. `fleet-bulk-operations.execute` on the operation id. It applies the change before it answers and returns the operation as `completed`.
4. Verify by reading the robots back (`robots.list`, `fleet-memberships.list`): the response carries no per-robot outcome. `fleet-bulk-operations.retry-failed` applies the change again to every robot that did not succeed.

A `lifecycleTransition` to `maintenance` is refused: a robot enters maintenance through a maintenance record (`robot-maintenance`).

### 9. Reports and calibration records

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
| `devices.replace` `409` | the device is already retired, or sits on no robot | read the device; attach it with `devices.update` and `robotId` first |
| `tasks.move` 422 | cycle or parent in another workspace | select a valid parent outside the subtree |
| `tasks.delete` 409 | `references` in the error details name blockers | show those names and the informational `criteria` list; do not remove links without approval |
| `mission-tasks.reorder` 422 | incomplete or invalid `orderedIds` | read memberships and send every membership id once |
| Declaration 409 `capability_already_declared` or `capability_interval_closed` | wrong interval | read the active declaration before changing it |
| 422 `workspace_mismatch` or `unknown_column` | unrelated targets or invalid matrix columns | check the workspace and ids |
| Proposal 422 `target_required`, `report_target_mismatch` or `proficiency_unchanged` | invalid target, report or level | select one matching target and a different level |
| `capability-promotion-proposals.create` 404 or 403 | 404: the report is not in this workspace; 403 with `details.evaluationJobId`: the report's results are restricted and the user lacks `evaluationDefinition.publish` | pick a report of this workspace; for 403, say "results restricted" and ask someone who publishes evaluation definitions |
| Proposal 409 `proposal_not_pending` or `proposal_stale` | resolved or changed proficiency | read history again; stale approval records `stale`, never retry it |
| `robots.resolve` or a preview `422`, unknown robot ids | the scope names robots outside the workspace | the ids are in `details.robotIds`; remove them |
| A selection is smaller than expected | keys combine with AND, and only `active` robots match by default | drop a key, or pass `filters.lifecycleStates` to `robots.resolve`. A bulk change always takes `active` robots only: change the others one by one (`robots.update` for tags) |
| `fleet-bulk-operations.preview` `409` | a bulk move into `maintenance` | use `robot-maintenance` |
| `fleet-bulk-operations.execute` `409` | the operation is not in `preview` | it already ran: verify the robots, then `fleet-bulk-operations.retry-failed` if some are unchanged |
| `fleet-bulk-operations.execute` `409` on a `membershipMove`, message names a robot already in the fleet | that robot is already a current member of the target fleet, so no robot moved | take it out of the selection, preview again |

## Done when

- [ ] Every robot the user named is where they wanted: `fleet-memberships.list` shows the membership with `leftAt` null, `robots.placement-history` the current Site.
- [ ] `devices.list` per robot matches the hardware the user described; swapped devices are `retired` with `replacedByDeviceId` set.
- [ ] The task tree and each mission read back in the agreed order (`tasks.list`, `mission-tasks.list`).
- [ ] Capabilities read back with the agreed `proficiency` (`robot-task-capabilities.list`, `robot-mission-capabilities.list`).
- [ ] Each saved view resolves to the robots the user expects (`robots.resolve` with its `scopeExpression`).
- [ ] After a bulk change, the robots read back changed, and you reported how many.

## Next

- `robot-enrollment`: bring a registered robot online, or replace or decommission one.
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
| Devices | `rfabric device ls`, `rfabric device create --data @device.json` |
| Tasks, missions | `rfabric task create --field name=<name> --field slug=<slug>`, `rfabric mission create --field name=<name> --field slug=<slug>`, `rfabric mission-task create --field missionId=<mission-id> --field taskId=<task-id>` |
| Capabilities | `rfabric robot-task-capability create --field robotId=<robot-id> --field taskId=<task-id> --field proficiency=validated` |
| Move and review | `rfabric task move <task-id> --parent none --position 0`, `rfabric task coverage`, `rfabric task evidence <task-id>`, `rfabric mission coverage`, `rfabric mission evidence <mission-id>` |
| Review declarations | `rfabric robot capability-matrix --missing`, `rfabric robot capability-history <robot-id> --task-id <task-id>` |
| Decide a proposal | `rfabric capability-promotion-proposal approve <proposal-id>` or `rfabric capability-promotion-proposal dismiss <proposal-id> --reason "Insufficient evidence"` |
| Calibration | `rfabric calibration-record create --data @calibration.json` |
| Saved view, bulk change, report | `rfabric api post /api/fleet-saved-views --data @view.json`, `rfabric api post /api/fleet-bulk-operations/preview --data @change.json`, `rfabric api post /api/fleet-reports/run --data @report.json` |
