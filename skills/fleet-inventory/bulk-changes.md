# Bulk changes

Read this for step 8 of `SKILL.md`: one change for several robots, or a move of one robot between fleets or off its site.

One change for every robot of a selection, at most 500. In the app the same operations are behind the selection bar of the Robots page (Fleet, Site, Tags, More).

## Select the robots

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

- Only `robotIds`: exactly those robots, in any lifecycle state, also never enrolled. Any other key: `active` robots only.
- `robots.resolve` with `workspaceId` and `scope` shows who matches, without changing anything although it is a POST; page with `page` and `limit` (at most 100), and widen it with `filters.lifecycleStates`. To change robots in other states, pass their ids as `robotIds`.
- The preview fixes the selection: a robot that matches later is not included.

## Choose the change

| `kind` | `changePayload` | Effect per robot | Permission |
| --- | --- | --- | --- |
| `tagAdd`, `tagRemove` | `{"tags": ["..."]}` | adds or removes the tags, the others stay | `robot:update` |
| `metadataUpdate` | `{"attributes": {"Team": "Packing"}}` | sets these attributes, null removes one, the others stay | `robot:update` |
| `placementChange` | `{"siteId": "site_...", "subLocationId": null}` | moves it to the site; `siteId` null: at no site | `robot:update` |
| `membershipAssign`, `membershipEnd` | `{"fleetId": "flt_..."}` | joins or leaves this fleet, the others stay | `fleet:update` |
| `membershipMove` | `{"toFleetIds": ["flt_..."]}` | ends up in exactly these fleets (empty: none); `fromFleetIds` limits which ones it leaves; all robots or none | `fleet:update` |
| `lifecycleTransition` | `{"targetState": "active"}` | puts it in service. Only for robots in `enrolled`: one that never enrolled would read `active` without an identity | `robot:activate` |
| `lifecycleTransition` | `{"targetState": "retired", "reason": "..."}` | leaves service for good. Its credentials stay valid; to lock a robot out use Decommission in `robot-enrollment`, which also works on a robot retired this way | `robot:retire` |
| `lifecycleTransition` | `{"targetState": "maintenance", "maintenanceRecord": {"title": "..."}}` | out of service under a maintenance record: `robot-maintenance`, Many robots at once | `robot:maintenance`, `maintenanceRecord:create` |
| `configPatch` | `{"settings": {"telemetry.sampleRateHz": {"action": "set", "value": 0.5}}, "maintenance": {"action": "set", "calendarIntervalDays": 90}}` | its own settings and scheduled maintenance (`SKILL.md`, step 9). `{"action": "inherit"}` drops the robot's own value; leave out what stays | role `admin` or `owner` |

## Preview, decide, execute

1. `fleet-bulk-operations.preview` with `workspaceId`, `kind`, `selectionExpression` and `changePayload`. It changes no robot. It returns the `operation` (`fbo_...`, status `preview`, `itemCounts`) and `items`, one per robot: `robotName`, `changePreview` (`before`, `after`), and `outcome`:

| `outcome` in a preview | Meaning |
| --- | --- |
| `pending` | will change |
| `skipped` | already has the value; stays as it is |
| `failure` | blocked now; `reason` says why. Execution checks it again |

2. Show the user the counts, the before and after, each blocked robot by name with its reason, and what cannot be undone (a retirement). For `configPatch`, say where an inherited value comes from (`sourceScopeType`: the fleet's or the workspace's). A setting that carries the key `robotValue`, also with `null`, is enforced above the robot: the change writes or removes the robot's own stored value while the value that applies stays; say both. Wait for their go-ahead: the preview is the decision.
3. `fleet-bulk-operations.execute` on the operation id. It answers when it is done: `completed` also when some robots failed; a `membershipMove` with one failed robot is `failed` and nobody moved.
4. Report from `itemCounts`; name the failed robots from `fleet-bulk-operations.items` with `outcome` `failure`:

| `reasonCode` | Meaning | Do |
| --- | --- | --- |
| `changed_since_preview` | someone changed the same value after the preview (`reasonDetails`: `expected`, `current`) | show the current value; retry if the user still wants the change |
| `robot_in_use` | a session blocks maintenance (`reasonDetails.blockers`) | end the session, or wait, then retry |
| `lifecycle_transition_refused` | the robot's state does not allow it (`from`, `to`) | bring it to a state that does |
| `setting_enforced` | the level in `enforcingScopeType` enforces another value of `key` | change it there (`workspace-setup`), or leave the robot |
| `invalid_value` | the robot cannot take the value; `reason` says why | correct it in a new preview |
| `not_applied` | another robot stopped the move; `robotIds` names it | clear that robot's cause, retry |
| `permission_denied` | the robot left the fleet your credential is confined to while the operation ran (`fleetId`) | leave it out, or ask someone who reaches it |
| `robot_not_found`, `internal_error` | deleted meanwhile; unexpected | leave it out; retry once, then report it |

5. `fleet-bulk-operations.retry-failed` tries only the failed robots again, from what they are now. Call it when `retryable` of the operation is true. That is also so for an operation still `running` whose run stopped: the retry takes up its failed robots and those it never reached (`pending`). `running` with `retryable` false: it is at work, read it again later.
