---
name: intervention-session
description: >-
  A person in remote control of a robot, or supervising one, in a recorded intervention session that ends with an outcome, plus the operator team and analytics behind it. Use when the user wants to teleoperate, take over, drive, recover or watch a robot remotely, hand control to another operator, decide a proposed action, release a stuck session, review a session's timeline or correction segments, set up operator pools, routing or availability, or see intervention rates. Not for repairing the robot: that is `robot-maintenance`. Not for recording datasets: `robot-recording`.
---

# Intervention sessions

The user ends up with a robot recovered or driven by a person, and a session that records who held it, what happened and how it ended.

- **InterventionSession** (`ivs_...`): one request for a person to take over or watch one Robot (`rbt_...`), from request to outcome.
- **Participant** (`ivsp_...`): a person in a session, as `primary` (holds control) or `observer`.
- **InterventionEvent** (`iev_...`): the durable record written when a session ends.
- **Correction segment** (`ivsg_...`): a span of operator control kept as training data.
- **Proposal** (`ivpr_...`): an action one participant proposes and another approves or rejects.
- **InteractiveMediaSession** (`ims_...`): the robot's room (video, control, recording). Starting an intervention attaches it to the robot's open session, or starts one; `interactiveMediaSessionId` on the intervention names it. One session can hold several interventions and the models driving the robot (`remote-inference`).

You prepare and follow the session. The person drives, in the operator console of the rFabric app. You never send motion, and you do not join the video. Someone who only wants to watch the cameras needs no intervention session: Robots, view Live, in the app, with `interactiveMediaSession:view`. It shows robots whose cameras are on, which is while an operator or a model is in the robot's session.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Check the robot is ready | agent | `robots.get`, `robots.presence`, `robots.maintenance-exclusion-state`, `intervention-sessions.list` | none |
| 2 | Prepare the robot, once per robot | user, on the robot | none | the user's work |
| 3 | Request the session | agent | `intervention-sessions.create` | none |
| 4 | Claim it for the operator | agent | `intervention-sessions.claim` | none |
| 5 | Check readiness and start | agent | `intervention-sessions.preflight`, `intervention-sessions.context`, `intervention-sessions.start` | the robot joins: `live`, within the 5-minute invite |
| 6 | Drive | user, operator console in the rFabric app | none | the person's work |
| 7 | Follow, hand off, decide proposals | agent | `intervention-sessions.get`, `intervention-operations.sessions-participants`, `intervention-sessions.handoff`, `intervention-sessions.handoff-decision`, `intervention-operations.sessions-proposals`, `intervention-operations.proposals-decision` | status changes |
| 8 | End with an outcome | user in the console, or agent | `intervention-sessions.end` | none |
| 9 | Review: timeline, recording status, corrections | agent | `intervention-sessions.transitions`, `intervention-operations.sessions-correction-segments`, `intervention-operations.segments`, `intervention-events.get` | none |

Operator pools, routing rules, SLA configs, availability and auto-assignment: read `team-setup.md` in this skill's directory when the user sets up or tunes the operator team, or a request sits unrouted.

## Before you start

- **Permissions** (as a refusal names them): `interventionSession:control` to request, claim, start, hand off, end, cancel and force release; `robot:intervene` in addition to claim; `interventionSession:view` to read and observe; `interactiveMediaSession:view` to read the robot's session and its recording. The built-in role `operator` carries all of them, as do `admin` and `owner`; `member` only views. Control calls need a signed-in person: a service identity is refused, with one exception: a robot's open conversation may request a session for that robot (`robot-conversation`). The organization's gate policy for robot intervention can add rules to claiming, for example that the requester may not claim their own request.
- **Needs**: the Robot enrolled and online (`robot-enrollment`), `active` and not in maintenance mode (`robot-maintenance`), and prepared for remote control (step 2).
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| Which robot | a session is for one robot | `robots.list` with `search`; ask only when several match |
| Who drives | that person must claim and open the console | default the user; another operator claims in their own session |
| Why | `reason` on the request and in the closing record | the user's words |
| Is someone at the robot, with an emergency stop | remote control moves hardware near people | no default: ask before starting |

## Who controls the robot

These calls change who controls the robot. Before each one, in every step below, tell the user its line from this table; then make the call.

| Call | After it | Tell the user |
| --- | --- | --- |
| `intervention-sessions.claim` | the caller holds the session (`claimedOperatorId`): only they get a join token. The robot shows as teleoperated and the console refuses other operators. | "You now hold this robot. Nobody else can drive it until you end, hand off or are released." |
| `intervention-sessions.start` | the holder joins the robot's open session as its highest-priority control source, or a session starts and the robot is invited; it streams its cameras and accepts the holder's commands. When a model drives the robot, the holder's first command to an arm takes that arm over | "From now the robot can move under remote control. Someone at the robot should have the emergency stop." |
| `intervention-sessions.handoff` | nothing yet: both people are `handoff_pending` until the target decides | "You keep control until the other operator accepts." |
| `intervention-sessions.handoff-decision` with `accept: true` | the caller becomes the holder and `primary`; the previous operator becomes an `observer` and their console stops driving | "Control moves to you. The previous operator should stop the robot first." |
| `intervention-sessions.force-release` | a `claimed` session returns to `requested` with no holder; anyone allowed can claim it. It does not work on a `live` session. | "The operator loses the session before it went live." |
| `intervention-operations.staffing-sessions-auto-assign` | the session is claimed for the first available qualifying operator, who did not ask for it | "An operator is assigned and must open the console." |
| `intervention-operations.sweep` | every claim past its release time returns to `requested` with no holder; `live` sessions are untouched | "Operators whose claim is past its release time lose that session." |
| `intervention-sessions.end` | the session is `completed` and the holder leaves the robot's session. With no other control source left, that session ends too: the robot stops streaming and taking commands, and an arm holds its present position: it does not return home or power down. With a model still in the session (`remote-inference`), the model drives the arms again | "Remote control ends now for whoever is driving." Add, with a model in the session: "The model takes the robot back." |
| `intervention-sessions.cancel` | a session that never went live is withdrawn; nobody had control | "The request is withdrawn. Nothing moves." |
| "Teleoperate" in the operator console | the console requests, claims and starts in one go: the user holds the robot, and it can move once it joins | the lines for claim and start, inside the "Your turn" block of step 6 |

If the robot loses its connection mid-session, the robot's session becomes `failed` (`robot_disconnected`), the intervention fails with it, and the follower holds position once commands stop arriving. Remote control is not a safety system: the emergency stop at the robot is.

## Steps

**Shortest path.** When the user drives now and the request needs no context (`reason`, `priorityLevel`, `deploymentId`, `skillTags`, a `type` other than `teleoperation`), do steps 1 and 2, then hand over with step 6: in the console **Teleoperate** requests, claims and starts the session by itself once the robot is ready, so nothing holds the robot before the person is seated. Follow from step 7. Do steps 3 to 5 yourself when the request needs that context or another operator takes it from the queue; then claim and start only once the operator says they are at the console.

Responses: `intervention-sessions.list` returns `{"data", "pagination"}`; the other session calls return the session itself as `body`, without a `data` wrapper.

### 1. Check the robot is ready

1. `robots.get`: `lifecycleState` must not be `maintenance` or `retired`. For `maintenance`, `robots.maintenance-exclusion-state` names the record that holds the robot: that is `robot-maintenance`.
2. `robots.presence`: must be `online`.
3. `intervention-sessions.list` with `robotId` and `activeOnly: true`: a session in `claimed` or `live` means someone holds the robot (`claimedOperatorId`). If it is the user, resume it (step 6). If it is someone else, see handoff and force release in step 7.

Tell the user the four conditions and which one fails: enrolled, not in maintenance mode, online, free.

### 2. Prepare the robot (once per robot)

Skip when an earlier session on this robot reached `live` and its stop check passed (`preflightResults` has `stopPathVerified` true). Before handing over, check that nothing runs on the robot (`intervention-sessions.list` with `robotId` and `activeOnly: true`, and `robot-recording` for a recording session): the restart in this block ends it.

```text
Your turn - a terminal on the robot (its own keyboard, or SSH), with sudo. Linux, installed from the rFabric package.
Who: whoever administers the robot's computer.
Why: the robot needs the rfabricd build that carries live video, and a follower process that turns the
operator's input into motor commands. Without the follower the operator sees video and nothing moves.

1. Check the build:
     rfabricd version --output json
   "variant" must be "media". If it is "core", or the command is not found, stop and tell me:
   the robot runs the minimal build (rfabricd-core), which has no live video and cannot join a session.
2. Cameras, in /etc/rfabric/rfabricd.toml (edit with sudo): one block per camera the operator should see
   (with none, one default camera is published):
     [[media_bridge.cameras]]
     track_name = "head"
     device = "/dev/video0"
   Add  rotation = 180  for a camera mounted upside down (0 and 180 only).
3. Control bridge, in the same file: under [lerobot_bridge] set
     enabled = true
     socket_path = "/run/rfabric/control.sock"
4. Follower. Copy the template the package ships, /etc/rfabric/arms.env.example, to /etc/rfabric/arms.env
   (mode 0600, owned by rfabric:rfabric) and edit it for your arms: robot type, serial ports, calibration id.
   It documents a bimanual and a single-arm SO-101 on stock LeRobot. Install the follower into the
   Python environment the file names (the rfabric user must be able to read it), with the command it gives:
     uv pip install --python /opt/rfabric/arms/.venv/bin/python 'lerobot[feetech]' lerobot-teleoperator-rfabricd
   Optional: add --teleop.home_pose='{<joint>: <position>, ...}' to RFABRIC_ARMS_ARGS, the pose Home
   drives the arms to; a joint left out goes to 0.
5. Apply: restart rfabricd so it reads the config, then start the follower now and at every boot:
     sudo systemctl try-restart rfabricd
     sudo systemctl enable --now rfabric-arms
6. Check both run without errors (Ctrl+C leaves the log):
     sudo journalctl -u rfabricd -u rfabric-arms -f
7. Put a hardware emergency stop within reach of a person at the robot, and clear the workspace.

Creates on the robot: the two config sections, /etc/rfabric/arms.env and the running rfabric-arms service.
Undo: sudo systemctl disable --now rfabric-arms, set enabled = false under [lerobot_bridge], and restart rfabricd as in action 5.
Bring back: tell me when it is done, and the camera names you set.
Then I: confirm the robot is online again. The first session proves the follower: its stop check must pass
before the console lets you move.
```

Another follower, such as `rfabric-yam-bridge` for i2rt YAM arms (home pose: `--home`, or `--left-home` and `--right-home`), goes into the same `/etc/rfabric/arms.env` in place of the LeRobot command.

When the robot has an `embodiment` in rFabric (`robots.get`; `remote-inference` declares it), it must name the follower's arms and joints in the follower's order, or the robot never attaches the follower: the console shows the cameras but stays at "Waiting for the robot's controls", and a session with a model is refused (`embodiment_fingerprint_mismatch`). Its `maxRate` per arm also caps how fast the console's joint targets, joint jogs and Home move the arm. Such a robot does not offer gripper tip control (moving the gripper in space with the gamepad sticks or the gripper keys), because tip control would bypass `maxRate`: the operator drives each joint, and the gamepad's left stick drives the first two joints. A robot without an embodiment keeps tip control, with no limits.

### 3. Request the session

`intervention-sessions.create` with `workspaceId`, `robotId`, `type`, and when known `reason`, `priorityLevel`, `deploymentId`, `skillTags`.

- `type`: `teleoperation` to drive, `correction` to fix a running policy's mistake, `override`, `assistance`, `demonstration`. Analytics count `teleoperation` and `correction` as takeovers.
- `priorityLevel` (`critical`, `high`, `normal`, `low`) and `skillTags` feed routing. `routingStatus` on the response says where it went: `routed` (to `operatorPoolId`), `unassigned` (no rule matched: anyone allowed can claim it), `pending`, `escalated`.
- A robot runs one live session at a time. A request made while another is live waits; its `meta.queuedBehindSessionId` names the session it is queued behind.
- A robot can ask for one itself: when its persona holds `intervention-sessions.create`, a person talking to it can ask for help, and the request arrives with `requestedById` `conversation:cnv_...` (`robot-conversation`). Claim and start it as any other; the operator joins the session the conversation runs in.

The session starts as `requested`.

| `status` | Meaning for the user |
| --- | --- |
| `requested` | waiting for an operator |
| `claimed` | an operator holds it; the robot has not joined |
| `live` | the robot joined: video streams, the holder can drive, the recording runs |
| `completed` | ended with an outcome; final |
| `failed` | the robot's session failed: the robot refused it, never joined, or left (`meta.failureReason`); final |
| `cancelled` | withdrawn before it went live, or the robot's session ended first; final |

### 4. Claim it for the operator

Say first (Who controls the robot): the user becomes the holder and nobody else can drive this robot. Then `intervention-sessions.claim` with an empty body. You call as the user, so claim only when the user is the one who will drive. Another operator claims in their own session (their agent, or the queue at `https://app.rfabric.io/<org-slug>/<workspace-slug>/operate/live`; slugs from `organizations.get` and `workspaces.list`).

To leave a claimed session before it is live: say that the request is withdrawn, then `intervention-sessions.cancel` with `reason`.

### 5. Check readiness and start

1. `intervention-sessions.preflight` with an empty body. It stores `preflightResults` on the session (`overall`: `pass`, `warn` or `fail`, and `checks`) and changes nothing else.

| `check` | Passes when | If it fails |
| --- | --- | --- |
| `robot_online` | the robot's presence is `online` | bring the robot online |
| `media_capable` | the robot's rfabricd build carries live video | the robot runs `rfabricd-core`, which cannot join a session: stop and say so (`robot-enrollment`, Decisions) |
| `session_claimed` | the session is `claimed` or `live` with a holder | claim first (step 4) |
| `stop_path` | the follower acknowledged a stop sent to the robot | `skip` before the session is live: the console runs it once the follower answers |

2. `intervention-sessions.context`: the limits for this robot. Tell the user before they drive: `deadmanRequired` (hold a key to drive), `speedCapPercent`, `lockoutThresholdMs` and `lockoutReenableThresholdMs` (control locks when the round trip is slower than the first and returns below the second), `requireVerifiedStopPath` (no motion until the stop check passed).
3. Confirm with the user that they are at the console and that someone at the robot has the emergency stop. Say first: from now the robot can move under remote control. Then `intervention-sessions.start` with an empty body. It runs the checks again and refuses on a failed one (422, the report is `preflight` in `details`), then invites the robot. Do not send `skipPreflight`.
4. The response carries `interactiveMediaSessionId`: keep it. When the robot already is in that session (a model drives it, or another intervention runs), the intervention is `live` at once. Otherwise it stays `claimed` until the robot joins: poll `intervention-sessions.get` every 5 seconds for `live`, and tell the user you wait for the robot to join. The invite is valid for 5 minutes; then the robot's session fails (`invite_expired`) and the intervention with it: see Problems.

From `live` the robot's session records (its `recordingPolicy`; `full` unless whoever started it chose otherwise; `none` records nothing). Recording starts once the session has a control source, the operator or a model, and runs to the session's end. When the robot is in a conversation (`robot-conversation`), the operator and the recording get the cameras, never the conversation's audio.

### 6. Drive

```text
Your turn - rFabric app in your browser, operator console
Why: you drive. I cannot send motion or see the video; I follow the session and keep the record.

1. Open https://app.rfabric.io/open/<robotId> and choose "Teleoperate". From that click you hold this robot:
   nobody else can drive it, and once it joins it can move under your control. Have someone at the robot
   with the emergency stop. (The button reads "Open console" when you already hold a session on this robot.)
2. Wait for the video. The console checks that the robot stops on command; when the workspace requires it, you cannot move before it passes.
   When a model drives this robot, your first key, stick or jog command to an arm takes that arm over; the model keeps the arms you do not touch. Leader arms never take an arm over: take it first that way, then match the pose.
3. When the workspace requires a deadman (`teleop.deadmanRequired`, on by default), hold Space to drive and release to stop; otherwise the keys and gamepad drive directly. Esc is the emergency stop: motion then stays off until you re-arm it.
   The keyboard icon lists the keys this robot accepts; a connected gamepad works too.
   With SO-101 leader arms at your machine and the leader relay running (below), pair under "Leader arms" in the
   console's controls with the address and token the relay printed. Pose each leader like its follower: an arm follows
   once every joint is within 20 degrees (the gripper within 20 of its 0..100), and after any stop it waits for that match
   again. With the deadman required, both hands are on the leaders: use a foot pedal that sends Space.
4. When you are finished choose "End session" and pick how it went: Success, Partial, Failed or Re-record.

Limits for this session: keys, gamepad and on-screen controls capped at <speedCapPercent> % speed, control locks above <lockoutThresholdMs> ms round trip.
Bring back: tell me when you ended it, or the exact message on screen if something blocks you.
Then I: confirm the session is completed and report how it ended and whether it was recorded.
```

Fill the limits from step 5; on the shortest path leave that line out. When you already claimed and started the session (steps 4 and 5), the button reads "Open console": replace action 1 with "choose Open console" and drop the sentence about the click. The console gets its own join token from `interactive-media-sessions.connect-token` for the intervention's `interactiveMediaSessionId`: a credential for the robot's room, valid 5 minutes and issued only to an operator in that session, or to a listener of a conversation in it; a member who is both names which one with `participantId`. Do not call that operation yourself, since the token would land in this conversation.

**Leader arms** (one SO-101 leader driving a robot with one arm, or two driving a bimanual robot): the leader relay `rfabric-leader-relay` reads the leaders on the user's own machine and serves them to the console; it only reads them. Hand over before step 6:

```text
Your turn - a terminal on your machine, where the leader arms are plugged in, about 5 minutes
Why: the console drives the robot from your leaders through the leader relay; only the console talks to the robot.

1. Install: uv pip install 'lerobot_teleoperator_rfabricd[feetech]'
   Calibrate each leader once with lerobot-calibrate if you have not.
2. Start the relay. One leader:
   rfabric-leader-relay --teleop.type=so101_leader --teleop.port=<leader port> --teleop.id=<leader id> --origins='[https://app.rfabric.io]'
   Two leaders:
   rfabric-leader-relay --teleop.type=bi_so_leader --teleop.id=<id> --teleop.left_arm_config.port=<port> --teleop.right_arm_config.port=<port> --arms='[left,right]' --origins='[https://app.rfabric.io]'
3. It prints an address and a token. First time in this browser: open https://127.0.0.1:8791/ and accept its certificate.

Bring back: tell me when the relay runs (keep its token to yourself), or the error it prints.
Then I: hand you the console (step 6), where you pair under "Leader arms".
```

The console refuses a leader that does not match the robot (one leader on a bimanual robot, a joint name that differs) and names the mismatch. Deadman, Esc, the latency lock and the stop check apply to leader input as to every input; the speed setting does not: the robot embodiment's `maxRate` bounds it.

### 7. Follow, hand off, decide proposals

- **Follow**: `intervention-sessions.get` every 15 to 30 seconds while `live`; report status changes, not polls. `intervention-operations.sessions-participants` lists who is in the session with `role`, `status` and `handoffStatus`.
- **Observe**: `intervention-sessions.observe` adds the user as an `observer` without control. Call it once: each call adds a participant record. An observer follows the session's state, timeline and proposals; the live video is in the holder's console.
- **Hand off** to another operator: say first that the user keeps control until the other operator accepts. The holder calls `intervention-sessions.handoff` with `targetUserId` (`membership.members` finds it). The target accepts in their own session with `intervention-sessions.handoff-decision` and `accept: true`, then opens the console as in step 6: before that call their agent says that control moves to them and the previous operator's console stops driving. Ask the current operator to stop the robot before the target accepts. `accept: false` leaves control where it was.
- **Force release** a holder who does not respond, before the session is live: say first that this operator loses the session and anyone allowed can claim it. Then `intervention-sessions.force-release` with `operatorId`, the session's current `claimedOperatorId`. A `live` session cannot be released: end it.
- **Proposals**: a participant proposes an action with `intervention-operations.sessions-proposals` (`description`, optional `parameters` and `preview`, `expiresInSeconds` from 30 to 3600, 120 when omitted). Keep the returned `ivpr_...` id: there is no list. Another participant decides with `intervention-operations.proposals-decision` (`approve`, optional `reason`). rFabric records the decision and does not execute anything: the operator acts on an approved proposal. Statuses: `pending`, `approved`, `rejected`, `expired`, `escalated`.
- **Notes on the timeline**: `intervention-sessions.timeline` with `kind` and `detail` records what the operator reports, for example an incident.

### 8. End with an outcome

The operator ends in the console. End it yourself with `intervention-sessions.end` when the user asks, or when the console is gone and the session still holds the robot. Say first: remote control ends now for whoever is driving; an arm holds its present position.

- `outcome`: `success`, `partial`, `failure`, `rerecord` (the take must be recorded again), or `terminate` (stopped without a result).
- Optional `reason`, `episodeId` (the Episode captured during the session) and `duration` in seconds; without `duration` the time since the session went live is used.
- It ends any session that is not final, writes the InterventionEvent (`interventionEventId` on the session) and tells the robot to leave. Calling it on a final session changes nothing.

Done when `intervention-sessions.get` shows `completed` with the `outcome`.

### 9. Review: timeline, recording, corrections

- **Timeline**: `timeline` on the session lists what happened with `at`, `kind` and the actor (`requested`, `claimed`, `start_invited`, `robot_joined`, `e_stop`, `re_arm`, `ended`, `cancelled`). `intervention-sessions.transitions` lists each status change with who caused it.
- **Recording**: it belongs to the robot's session and covers all of it, which can be longer than the intervention. `interactive-media-sessions.get` with the intervention's `interactiveMediaSessionId`: `recordingStatus` is `pending`, `recording`, `recorded`, `partial` (cut short) or `unrecorded` (the session never recorded, or `recordingFailureReason` says why its recording failed to start). Report it with the session. `interactive-media-sessions.recording-url` returns a download link valid 15 minutes, 404 when there is none.
- **Correction segments**: `intervention-operations.sessions-correction-segments` records a span of operator control (`startedAt`, `endedAt`, `frameCount`) on the session's robot and episode. `intervention-operations.segments` lists them, newest first, with `query` `workspaceId` and optional `sessionId`, `robotId`, `since`, `until`, `page`, `limit` (up to 200); each carries its `controlStreamRef` and `episodeId`.
- **Closing record**: `intervention-events.get` with the session's `interventionEventId`; `intervention-events.list` filters by `robotId`, `deploymentId`, `type`, `outcome`. An intervention that happened without a session (a person corrected the robot by hand) is logged with `intervention-events.create`.

## Analytics

All four take `workspaceId` and `since`, optional `until`, and the filters `robotId`, `fleetId`, `modelVersionId`, `taskId`, `deploymentId`, `operatorId`. They count sessions by request time.

| Question | Operation | Reading |
| --- | --- | --- |
| Which robots, fleets, models or tasks need the most help | `intervention-analytics.summary` with `groupBy` (`robot`, `fleet`, `modelVersion`, `task`, `deployment`) | per group: `sessionCount`, `interventionRate`, `timeToClaim` and `timeToResolution`, `outcomeMix` |
| Did a model version make autonomy better or worse | `intervention-analytics.model-delta` | per model version, deployment and task: `interventionRate`, `baselineRate`, `delta` |
| How loaded are the operators | `intervention-analytics.workload` | per operator: `sessionCount`, `controlHours`, `outcomeMix`, `rerecordRate` |
| How much intervention becomes training data | `intervention-analytics.funnel` | `takeovers`, `correctionEpisodesCaptured`, `curatedDatasetInclusions`, `conversionRate` |

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| `CONFLICT` (409) on claim | the session is already claimed or final | read it: `claimedOperatorId` says who holds it |
| `FORBIDDEN` (403) on claim, `details` has `reason` `gate_policy` | the organization's gate policy refuses this person, for example the requester claiming their own request | another operator claims; an organization admin owns the policy |
| `CONFLICT` (409) on claim, `details` has `reason` `approvals_pending` | the approval was recorded and more approvers are required | report `partialApprovals`; the next approver claims |
| 403 naming `robot:intervene` or `interventionSession:control` | the user lacks the permission | name the permission; `member-access` finds why it is missing and what can add it |
| `VALIDATION_ERROR` (422) on start, `preflight` in `details` | a readiness check failed | read each failed `check` and its `reason`; fix per the table in step 5 |
| `stop_path` is `fail` or `warn` with a `reason` | `timeout` or "follower did not acknowledge stop": the follower is not answering. "no follower bridge active": the bridge is off or the session is not live. | on the robot check `rfabric-arms` and the `[lerobot_bridge]` section (step 2); the console retries the check |
| `failed`, `meta.failureReason` `invite_expired` or `invite_undeliverable` | the robot never joined: it runs `rfabricd-core`, a camera failed, or it is offline | `robots.presence`; on the robot `sudo journalctl -u rfabricd -f` and ask for what it prints; request a new session |
| `failed`, `meta.failureReason` `robot_disconnected` | the robot left mid-session; the follower holds position | check the robot and its network, then request a new session |
| console shows the cameras but stays at "Waiting for the robot's controls" | the follower is not running, or its arms and joints do not match the robot's `embodiment` (the robot's log says "follower not attached") | on the robot check `rfabric-arms` and `[lerobot_bridge]` (step 2); the controls appear as soon as the follower connects, the session keeps running |
| `failed`, `meta.failureReason` `follower_unavailable` | the session holds a model and the follower did not connect to rfabricd within 5 seconds | on the robot check `rfabric-arms` and `[lerobot_bridge]` (step 2) |
| `failed`, `meta.failureReason` `embodiment_fingerprint_mismatch`, `embodiment_unsupported` or `invalid_payload` | the robot's `embodiment` in rFabric does not describe its follower | correct the embodiment (`remote-inference`, step 3) or set it to `null` with `robots.update` |
| `failed`, `meta.failureReason` `session_busy`, `join_failed` or `expired_credentials` | the robot is still in an earlier session, or could not join the room in time | wait a minute and request a new session; on repeat, the robot's log as above |
| `failed`, `meta.failureReason` `capability_unsupported` | the robot runs `rfabricd-core` | `robot-enrollment`, Decisions |
| `failed`, `meta.failureReason` `follower_position_hold_missing`, `stop_path_unverified` or `embodiment_motion_limit_missing` | the session also holds a model, and the robot is not ready to run one | `remote-inference`, Problems |
| `failed`, `meta.failureReason` `roster_update_failed` | an operator or source joining or leaving did not reach the robot (publish failed, refused, or unanswered for 60 seconds); the robot's session was ended so nobody keeps control they should not have | check the robot (`robots.presence`, its network), then request a new session |
| 409 `interactive_media_roster_exhausted` on claim or start | the robot's open session has given out every roster index (0 to 254) | end that session (`interactive-media-sessions.end`), then claim or start again |
| console says "Another operator holds this session." | the user is not `claimedOperatorId` | hand off or force release (step 7) |
| console says "Out of service", "Robot is not online" or "Another operator is driving" | the robot is in maintenance mode, offline, or held | `robot-maintenance`, step 1, or step 7 |
| 404 on `intervention-sessions.handoff` | the caller is not an active participant | only the current holder hands off |
| 409 on `intervention-sessions.force-release` | the session is not `claimed` by that operator, or it is `live` | use the current `claimedOperatorId`; end a live session |
| 409 on cancel | the session is `live` or final | end a live session instead |
| 409 on a proposal decision | already decided or expired | propose again |

## Done when

- [ ] `intervention-sessions.get` shows the session `completed` with an `outcome`, or `cancelled` with its `cancelReason`, and no session of the robot is left `claimed` or `live` (`intervention-sessions.list` with `activeOnly: true`).
- [ ] The user knows who held the robot and for how long (`liveAt` to `endedAt`).
- [ ] You reported the session id, the `interventionEventId` and the `recordingStatus` of the robot's session.

## Next

- `dataset-curation`: turn correction episodes into training data.
- `robot-maintenance`: open a record when the intervention found a hardware fault.
- `fleet-monitoring`: watch the robot after it returns to autonomy.
- `remote-inference`: let a model drive the robot from rFabric compute, with an operator ready to take over.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Request | `rfabric intervention-session request --robot-id <robot-id> [--type correction] [--priority-level high] [--reason "..."]` |
| Claim, start | `rfabric intervention-session claim <session-id>`, `rfabric intervention-session start <session-id>` |
| Readiness | `rfabric intervention-session preflight <session-id>` |
| Follow | `rfabric intervention-session get <session-id>`, `rfabric intervention-session transitions <session-id>` |
| Robot's session, recording | `rfabric interactive-media-session get <ims-id>`, `rfabric interactive-media-session recording-url <ims-id> --output value --query url` |
| End, cancel | `rfabric intervention-session end <session-id> --outcome success [--reason "..."]`, `rfabric intervention-session cancel <session-id> --reason "..."` |
| Correction segments | `rfabric intervention-segments query [--session-id <session-id>]` |
| Analytics | `rfabric intervention-analytics summary\|model-delta\|workload\|funnel --since <RFC3339>` |
