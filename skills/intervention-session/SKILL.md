---
name: intervention-session
description: >-
  A person in remote control of a robot, or watching one, in an intervention session that ends with an outcome; videos of its cameras; the operator team and analytics. Use when the user wants to teleoperate, take over, drive, recover or watch a robot remotely, record a video of it, hand control to another operator, decide a proposed action, release an abandoned session, review a session's timeline or correction segments, set up operator pools, routing or availability, or see intervention rates. Not for repairs: `robot-maintenance`. Not for recording datasets: `robot-recording`.
---

# Intervention sessions

The user ends up with a robot recovered or driven by a person, and a session that records who controlled it, what happened and how it ended.

- **InterventionSession** (`ivs_...`): one request for a person to take over or watch one Robot (`rbt_...`), from request to outcome.
- **Operator in control**: the one person who drives, `claimedOperatorId` on the session.
- **Participant** (`ivsp_...`): a person in a session, as `primary` (the operator in control) or `observer`.
- **InterventionEvent** (`iev_...`): the durable record written when a session ends.
- **Correction segment** (`ivsg_...`): a span of operator control kept as training data.
- **Proposal** (`ivpr_...`): an action one participant proposes and another approves or rejects.
- **InteractiveMediaSession** (`ims_...`): the robot's room (cameras, control, videos). Starting an intervention attaches it to the robot's open session, or starts one; `interactiveMediaSessionId` on the intervention names it. One session can hold several interventions and the models driving the robot (`remote-inference`).

You prepare and follow the session. The person drives, in Live control: the page of the robot in the rFabric app with its cameras, signals and controls. You never send motion, and you do not see the video. Someone who only wants to watch needs no intervention session, only `interactiveMediaSession:view`: Live control on the robot's page, or Robots, view Live, for all robots. Opening Live control opens the robot's session when none is open: the cameras go on, nobody controls the robot and nothing moves. A session nobody uses closes after 60 seconds. When a conversation opened the session (`robot-conversation`), Live control shows "Private conversation" and no camera until an operator or a model joins, or the conversation ends.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Check the robot is ready | agent | `robots.get`, `robots.presence`, `robots.maintenance-exclusion-state`, `intervention-sessions.list` | none |
| 2 | Prepare the robot, once per robot | user, on the robot | none | the user's work |
| 3 | Request the session | agent | `intervention-sessions.create` | none |
| 4 | Claim it for the operator | agent | `intervention-sessions.claim` | none |
| 5 | Check readiness and start | agent | `intervention-sessions.preflight`, `intervention-sessions.context`, `intervention-sessions.start` | the robot joins: `live`, within the 5-minute invite |
| 6 | Drive | user, Live control in the rFabric app | none | the person's work |
| 7 | Follow, hand off, release, decide proposals | agent | `intervention-sessions.get`, `intervention-operations.sessions-participants`, `intervention-sessions.handoff-candidates`, `intervention-sessions.handoff`, `intervention-sessions.handoff-withdraw`, `intervention-sessions.handoff-decision`, `intervention-sessions.force-release`, `intervention-operations.sessions-proposals`, `intervention-operations.proposals-decision` | status changes |
| 8 | End with an outcome | the operator in control, in Live control or through their agent | `intervention-sessions.end` | none |
| 9 | Review: timeline, videos, corrections | agent | `intervention-sessions.transitions`, `interactive-media-sessions.get`, `intervention-operations.sessions-correction-segments`, `intervention-operations.segments`, `intervention-events.get` | none |

Operator pools, routing rules, SLA configs, availability and auto-assignment: read `team-setup.md` in this skill's directory when the user sets up or tunes the operator team, or a request sits unrouted. Videos of the robot's cameras, for one session or for every session by itself: read `session-video.md`.

## Before you start

- **Permissions** (as a refusal names them): `interventionSession:control` to request, start, offer control, end and cancel; with `robot:intervene` and `interventionSession:view` to claim and to accept control; `interventionSession:view` alone to read, observe, withdraw an offer and decline one; `interactiveMediaSession:view` to read the robot's session and its videos. The built-in roles `operator`, `admin` and `owner` carry all of them; `member` only views. `interventionStaffing:forceRelease`, to take control away from an operator, is for `admin` and `owner` only.
- **Only the operator in control** starts, runs the readiness checks, offers control, ends the session, and cancels it once it is claimed. You call as the user: when somebody else is in control, each of these is refused (403, `reason` `not_in_control`).
- **People only**: control calls need a signed-in person. A service identity is refused, with one exception: a robot's open conversation may request a session for that robot (`robot-conversation`). The organization's gate policy for robot intervention can add rules to claiming, for example that the requester may not claim their own request.
- **Needs**: the Robot enrolled and online (`robot-enrollment`), `active` and not in maintenance mode (`robot-maintenance`), and prepared for remote control (step 2).
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| Which robot | a session is for one robot | `robots.list` with `search`; ask only when several match |
| Who drives | that person must claim and open Live control | default the user; another operator claims in their own session |
| Why | `reason` on the request and in the closing record | the user's words |
| Is someone at the robot, with an emergency stop | remote control moves hardware near people | no default: ask before starting |

## Who controls the robot

These calls change who controls the robot. Before each one, in every step below, tell the user its line from this table; then make the call. The stop test sends the robot a stop and waits up to 5 seconds until its follower confirms it.

| Call | After it | Tell the user |
| --- | --- | --- |
| `intervention-sessions.claim` | the caller is the operator in control: nobody else can drive, others can only watch. What drives the robot now goes on until the start | "You now control this robot. Nobody else can drive it until you end, hand off or are released." |
| `intervention-sessions.start` | the operator joins the robot's open session as its highest-priority control source, or a session starts and the robot is invited; it streams its cameras and accepts the operator's commands. Every model in the session goes to standby and stops driving at once; only an evaluation run in its rollout goes on, until the operator's first command to an arm takes that arm | "From now the robot can move under remote control. Someone at the robot should have the emergency stop." Add, with a model in the session: "The model stops driving and stays off until you switch it on." |
| `intervention-sessions.handoff` | nothing yet: the person asked gets a notification in the app and decides | "You keep control until the other operator accepts." |
| `intervention-sessions.handoff-withdraw`, `intervention-sessions.handoff-decision` with `accept: false` | the offer is gone; nothing moved | "Control stays where it is." |
| `intervention-sessions.handoff-decision` with `accept: true` | the stop test runs first. When the robot confirms, the caller is in control, the operator before them stays as an `observer` and leaves the robot's session, and every model in it goes to standby. When it does not, nothing moves and the offer stays open | "The robot stops, then control moves to you. A model in the session stays off until you switch it on." |
| `intervention-sessions.force-release` | the robot is told to stop, then the operator loses control, whether or not it confirmed. The session, `claimed` or `live`, is `requested` again with nobody in control; the robot's session stays open with every model on standby; the operator is told, with your reason | "The robot stops and <operator> loses control. They see your reason. Nobody drives until someone claims it." |
| `intervention-operations.staffing-sessions-auto-assign` | the session is claimed for the first available qualifying operator, who did not ask for it | "An operator is assigned and must open Live control." |
| `intervention-operations.sweep` | every claim past its release time returns to `requested` with nobody in control; `live` sessions are untouched | "Operators whose claim is past its release time lose that session." |
| `intervention-sessions.end` | the session is `completed` and the operator leaves the robot's session; an arm holds its present position: it does not return home or power down. With nobody else in that session (someone watching, a model, a conversation) and no video running that a person started, it ends too: the robot stops streaming. A model still in the session goes to standby and moves nothing until somebody switches it on (`remote-inference`, step 8); an evaluation run in it ends and waits for review, and its job starts no further run until somebody continues it (`evaluation-job`, Problems) | "Your remote control ends now." Add, with a model in the session: "The model stays off until you switch it on." |
| `intervention-sessions.cancel` | a session that never went live is withdrawn. If the operator had claimed it and already joined the robot's session, every model in it goes to standby, and an evaluation run in it ends and waits for review, and its job starts no further run until somebody continues it (`evaluation-job`, Problems) | "The request is withdrawn." Add, when the operator had joined and a model is in the session: "The model stays off until you switch it on." When no operator had joined: "This does not stop a model that is driving the robot now." |
| "Teleoperate" in Live control | the app requests the session, or takes the one that waits, then claims and starts it: the user controls the robot, and it can move once it joins | the lines for claim and start, inside the "Your turn" block of step 6 |

If the robot loses its connection mid-session, the robot's session becomes `failed` (`robot_disconnected`), the intervention fails with it, and the follower holds position once commands stop arriving. An evaluation on that robot starts no further run until somebody continues it (`evaluation-job`, Problems). Remote control is not a safety system: the emergency stop at the robot is.

## Steps

**Shortest path.** When the user drives now, do steps 1 and 2, then hand over with step 6: "Teleoperate" in Live control requests, claims and starts the session by itself, so nobody controls the robot before the person is seated. Follow from step 7. When the request needs context (`priorityLevel`, `deploymentId`, `skillTags`, a `type` other than `teleoperation`) or another operator takes it from the queue, request it first (step 3): the app takes that waiting request instead of making a second one. Claim and start yourself (steps 4 and 5) only when the user asks you to and says they have Live control open.

Responses: `intervention-sessions.list` returns `{"data", "pagination"}`; the other session calls return the session itself as `body`, without a `data` wrapper.

### 1. Check the robot is ready

1. `robots.get`: `lifecycleState` must not be `maintenance` or `retired`. For `maintenance`, `robots.maintenance-exclusion-state` names the record that holds the robot: that is `robot-maintenance`.
2. `robots.presence`: must be `online`.
3. `intervention-sessions.list` with `robotId` and `activeOnly: true`: a session in `claimed` or `live` means someone controls the robot (`claimedOperatorId`). If it is the user, resume it (step 6). If it is someone else, see handoff and force release in step 7.

Tell the user the four conditions and which one fails: enrolled, not in maintenance mode, online, free.

### 2. Prepare the robot (once per robot)

Skip when an earlier session on this robot reached `live` and its stop test passed (`preflightResults` has `stopPathVerified` true). Before handing over, check that nothing runs on the robot (`intervention-sessions.list` with `robotId` and `activeOnly: true`, and `robot-recording` for a recording session): the restart in this block ends it.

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
     width = 800
     height = 600
     framerate = 30
   Width and height are even numbers the camera offers. Add  rotation = 180  for a camera mounted
   upside down (90 or 270 for a quarter turn). rfabricd opens each camera once and shares it with the
   live view and with dataset recording, so no other program on the robot may open it.
3. Control bridge, in the same file: under [lerobot_bridge] set
     enabled = true
     socket_path = "/run/rfabric/control.sock"
4. Follower. Copy the template the package ships, /etc/rfabric/arms.env.example, to /etc/rfabric/arms.env
   (mode 0600, owned by rfabric:rfabric) and edit it for your arms: robot type, serial ports, calibration id,
   and in --robot.cameras the name (camera), size and rate (fps) of each camera from action 2: dataset
   recordings take their pictures from there. It runs rfabric-follower and documents a bimanual and a
   single-arm SO-101. Install the follower into the Python environment the file names (the rfabric user
   must be able to read it); without "dataset" it drives the arms but cannot record:
     uv pip install --python /opt/rfabric/arms/.venv/bin/python 'lerobot[feetech,dataset]' lerobot-teleoperator-rfabricd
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
Then I: confirm the robot is online again. The first session proves the follower: its stop test must pass
before Live control lets you move.
```

Another follower, such as `rfabric-yam-bridge` for i2rt YAM arms (home pose: `--home`, or `--left-home` and `--right-home`), goes into the same `/etc/rfabric/arms.env` in place of the LeRobot command.

When the robot has an `embodiment` in rFabric (`robots.get`; `remote-inference` declares it), it must name the follower's arms and joints in the follower's order, or the robot never attaches the follower: Live control shows the cameras and says "Arm driver not connected" (its name for the follower), and a session with a model is refused (`embodiment_fingerprint_mismatch`). Its `maxRate` per arm also caps how fast the operator's joint targets, joint jogs and Home move the arm. Gripper tip control (moving the gripper in space with the gamepad sticks or the gripper keys) is offered whenever the follower accepts it, and `maxRate` does not cap it: the follower's own speeds and joint ranges apply. Without it the operator drives each joint, and the gamepad's left stick drives the first two. A robot without an embodiment keeps tip control, with no limits.

### 3. Request the session

`intervention-sessions.create` with `workspaceId`, `robotId`, `type`, and when known `reason`, `priorityLevel`, `deploymentId`, `skillTags`.

- `type`: `teleoperation` to drive, `correction` to fix a running policy's mistake, `override`, `assistance`, `demonstration`. Analytics count `teleoperation` and `correction` as takeovers.
- `priorityLevel` (`critical`, `high`, `normal`, `low`) and `skillTags` feed routing. `routingStatus` on the response says where it went: `routed` (to `operatorPoolId`), `unassigned` (no rule matched: anyone allowed can claim it), `pending`, `escalated`.
- A robot runs one live session at a time. A request made while another is live waits; its `meta.queuedBehindSessionId` names the session it is queued behind.
- A robot can ask for one itself: when its persona holds `intervention-sessions.create`, a person talking to it can ask for help, and the request arrives with `requestedById` `conversation:cnv_...` (`robot-conversation`). Claim and start it as any other; the operator joins the session the conversation runs in.

The session starts as `requested`.

| `status` | Meaning for the user |
| --- | --- |
| `requested` | waiting for an operator, at first or after one was released |
| `claimed` | an operator is in control; the robot has not joined |
| `live` | the robot joined: video streams, the operator can drive |
| `completed` | ended with an outcome; final |
| `failed` | the robot's session failed: the robot refused it, never joined, or left (`meta.failureReason`); final |
| `cancelled` | withdrawn before it went live, or the robot's session ended first; final |

### 4. Claim it for the operator

Say first (Who controls the robot): the user controls this robot and nobody else can drive it. Then `intervention-sessions.claim` with an empty body. You call as the user, so claim only when the user is the one who will drive. Another operator claims in their own session (their agent, or the queue at `https://app.rfabric.io/<org-slug>/<workspace-slug>/operate/live`; slugs from `organizations.get` and `workspaces.list`).

To leave a claimed session before it is live: say that the request is withdrawn, then `intervention-sessions.cancel` with `reason`. A session nobody has claimed can be cancelled by anyone with `interventionSession:control`.

### 5. Check readiness and start

1. `intervention-sessions.preflight` with an empty body. It stores `preflightResults` on the session (`overall`: `pass`, `warn` or `fail`, and `checks`) and changes nothing else.

| `check` | Passes when | If it fails |
| --- | --- | --- |
| `robot_online` | the robot's presence is `online` | bring the robot online |
| `media_capable` | the robot's rfabricd build carries live video | the robot runs `rfabricd-core`, which cannot join a session: stop and say so (`robot-enrollment`, Decisions) |
| `session_claimed` | the session is `claimed` or `live` with an operator in control | claim first (step 4) |
| `stop_path` | the follower acknowledged a stop sent to the robot | `skip` before the session is live: Live control runs it once the follower answers |

2. `intervention-sessions.context`: the limits for this robot. Tell the user before they drive: `deadmanRequired` (hold Space or the "Hold to drive" button to drive, or keep the hold on with Shift+Space or by sliding the button to its right end, until Space or the button is pressed; leader arms need no hold), `speedCapPercent`, `lockoutThresholdMs` and `lockoutReenableThresholdMs` (control locks when the round trip is slower than the first and returns below the second), `requireVerifiedStopPath` (no motion until the stop test passed).
3. Confirm with the user that they have Live control open and that someone at the robot has the emergency stop. Say first: from now the robot can move under remote control, and a model that drives it stops. Then `intervention-sessions.start` with an empty body. It runs the checks again and refuses on a failed one (422, the report is `preflight` in `details`), then invites the robot. Do not send `skipPreflight`.
4. The response carries `interactiveMediaSessionId`: keep it. When the robot already is in that session (someone watches it, a model drives it, or another intervention runs), the intervention is `live` at once. Otherwise it stays `claimed` until the robot joins: poll `intervention-sessions.get` every 5 seconds for `live`, and tell the user you wait for the robot to join. The invite is valid for 5 minutes; then the robot's session fails (`invite_expired`) and the intervention with it: see Problems.

No video is made by itself unless the robot's session has `recordingPolicy` `full` (`interactive-media-sessions.get`). When the user wants one, start it once the session is `live` (`session-video.md`), or they choose "Record" in step 6. When the robot is in a conversation (`robot-conversation`), the operator and a video get the cameras, never the conversation's audio.

### 6. Drive

```text
Your turn - rFabric app in your browser, Live control of the robot
Why: you drive. I cannot send motion or see the video; I follow the session and keep the record.

1. Open https://app.rfabric.io/open/<robotId> and choose "Live control". The cameras open; nobody controls the robot yet.
2. First make sure that the emergency stop at the robot is in reach: yours, or of a person there who watches the
   robot for you. Then open "Nobody drives" at the top and choose "Teleoperate". From that click you control this robot: nobody else can drive it, and
   a model that drove it is paused. If you do not get control, a message at the button says why and what to do.
3. Wait while the robot proves by itself that it stops on command ("Checking the stop" in the bottom bar); when the
   workspace requires that test, you cannot move before it passes. If it says "The robot did not confirm the stop":
   "Check again".
4. When the bottom bar shows "Hold to drive", hold it or Space to drive and let go to stop (Shift+Space, or sliding the held button to its right end, keeps the hold on until Space or the button is pressed or nothing has driven the robot for 30 seconds); when it shows "Ready",
   the keys and gamepad drive directly; with leader arms it shows "Waiting for the leader arms" until one matches the pose. Press Esc or "Stop" to request a stop.
   - "Your controls are locked" does not mean the robot has stopped. A model or evaluation may still move it.
     "Not known who drives" means Live control cannot confirm what is driving it.
   - Choose "Stop again" when available. If the robot does not stop or anyone is at risk, use the robot's own emergency stop immediately.
   - "Release stop" appears with "Motion stopped" only once nothing else can drive the robot. Check that the area is clear before driving again.
   "Controls" has two tabs: "Manual" (speed, joints, gripper, home) and "Leader arms". The "..." menu,
   "Keyboard shortcuts", lists the keys and the gamepad.
5. To keep a video: "Record" in the middle of the bottom bar (its arrow chooses "Video"). The same button stops it.
6. Somebody else should drive: "Controls", "Hand off control", "Offer control". You keep control until they accept.
7. When you are finished: "You drive" at the top, then "Supervise", or "End session" at the top right, which also ends the live
   view for everyone. The arm stops and you are asked "How did it go?": Success, Partial, Failed or Re-record.
   That answer releases control; closing the question keeps it. Once the session has ended or was cancelled, by whomever,
   the app returns to the robot's page and says so, with "View session" to open its record and videos. A session that
   failed stays on screen with the reason and "Try again".

Limits for this session: keys, gamepad and on-screen controls capped at <speedCapPercent> % speed, control locks above <lockoutThresholdMs> ms round trip.
Bring back: tell me when you ended it, or the exact message on screen if something blocks you.
Then I: confirm the session is completed and report how it ended and which videos there are.
```

Fill the limits from step 5; on the shortest path leave that line out. When you already claimed and started the session (steps 4 and 5), the top of Live control reads "You drive · In another window": in action 2, open that instead of "Nobody drives" and choose "Teleoperate", which moves control to this window. SO-101 leader arms at the user's machine: hand over the block in `leader-arms.md` in this skill's directory first. Live control gets its own join token from `interactive-media-sessions.connect-token` for the intervention's `interactiveMediaSessionId`: a credential for the robot's room, valid 5 minutes and issued only to a member who is in that session as an operator, a viewer or a listener of its conversation; one who is several names which with `participantId`. Do not call that operation yourself, since the token would land in this conversation.

### 7. Follow, hand off, release, decide proposals

- **Follow**: `intervention-sessions.get` every 15 to 30 seconds while `live`; report status changes, not polls. `intervention-operations.sessions-participants` lists who is in the session with `role`, `status` and `handoffStatus`.
- **Observe**: `intervention-sessions.observe` adds the user as an `observer` without control. Call it once: each call adds a participant record. An observer follows the session's state, timeline and proposals; the live video is in Live control on the robot's page.
- **Hand off** a `live` session the user controls:
  1. `intervention-sessions.handoff-candidates` lists who may take over (`userId`, `name`). Let the user choose; anyone else is refused.
  2. Say that they keep control until the other operator accepts, then `intervention-sessions.handoff` with `targetUserId`. One offer at a time.
  3. Follow that person's `handoffStatus` in `intervention-operations.sessions-participants`: `requested`, then `accepted` or `rejected`. `intervention-sessions.handoff-withdraw` takes the offer back. It also ends when the session ends or the operator loses control.
- **Answer an offer** made to the user: only they decide, in their own session. Ask whether the emergency stop at the robot is in reach, say the line from the table, then `intervention-sessions.handoff-decision` with `accept: true` (it can take 5 seconds: the stop test) and hand over step 6 with "Drive here" in place of action 2. Or in the app: the notification opens Live control, where "Answer" leads to "Accept control" or "Decline".
- **Force release** an operator who does not respond, `claimed` or `live` (`admin`, `owner`): name them to the user, say the line from the table, then `intervention-sessions.force-release` with `operatorId` (the current `claimedOperatorId`) and `reason`, which that operator reads. In the app: Live control, the "..." menu, "Release control of <operator>", then "Release control".
- **Models after a person had control**: each non-evaluation model stays on standby, also after a handoff, a force release or the end of the intervention. When the user wants one to drive again, say that it will move the robot, then `interactive-media-sessions.update-participants` with `standby` false (`remote-inference`, step 8).
- A source added during a started intervention joins with `standby: true` even if requested otherwise. Check the returned participant before describing what can move.
- Read the session participant's `evaluationRun` to identify an evaluation source. It is null if the participant serves no run. Session viewers can see `id`, `status`, `dispatchedAt`, `abortRequestedAt` and `missingCameras` without seeing results or subject. The run controls that source. Changing `standby` returns 409 `interactive_media_participant_evaluation_run` with `details.evaluationRunId`. To stop it, explain the effect and use `evaluation-runs.abort` with `evaluationRun.id`. Within scope, `evaluationJob:cancel` alone suffices even for restricted results. The answer omits information hidden by restricted or blind protocols.
- Live control says "An evaluation drives" and names a missing camera as "Waiting for camera <name>". "Open the run" under "Who drives" shows the run without stopping it. With `evaluationJob:cancel`, "Stop" or Esc aborts the run. "Release stop" does not resume it. Each job that can use the robot waits (`run_aborted`) until a person chooses "Continue" on that evaluation (`evaluation-job`, Problems).
- **Proposals**: a participant proposes an action with `intervention-operations.sessions-proposals` (`description`, optional `parameters` and `preview`, `expiresInSeconds` from 30 to 3600, 120 when omitted). Keep the returned `ivpr_...` id: there is no list. Another participant decides with `intervention-operations.proposals-decision` (`approve`, optional `reason`). rFabric records the decision and does not execute anything: the operator acts on an approved proposal. Statuses: `pending`, `approved`, `rejected`, `expired`, `escalated`.
- **Notes on the timeline**: `intervention-sessions.timeline` with `kind` and `detail` records what the operator reports, for example an incident.

### 8. End with an outcome

Only the operator in control can end it, in Live control. End it yourself with `intervention-sessions.end` when the user is that operator and asks, or cannot open Live control. Say first: remote control ends now; an arm holds its present position.

**Abandoned by its operator** (somebody else, who does not answer): force release it (step 7). It is then `requested`: another operator claims it, or `intervention-sessions.cancel` with `reason` closes it, so nothing is left waiting.

- `outcome`: `success`, `partial`, `failure`, `rerecord` (the take must be recorded again), or `terminate` (stopped without a result).
- Optional `reason`, `episodeId` (the Episode captured during the session) and `duration` in seconds; without `duration` the time since the session went live is used.
- It ends a `claimed` or `live` session, writes the InterventionEvent (`interventionEventId` on the session) and tells the robot to leave. Calling it on a final session changes nothing.

Done when `intervention-sessions.get` shows `completed` with the `outcome`.

### 9. Review: timeline, videos, corrections

- **Timeline**: `timeline` on the session lists what happened with `at`, `kind` and the actor (`requested`, `claimed`, `start_invited`, `robot_joined`, `e_stop`, `re_arm`, `ended`, `cancelled`). `intervention-sessions.transitions` lists each status change with who caused it. Who controlled the robot from when to when, across handoffs: `workspaces.telemetry-timeline` with signal `activity` (`fleet-monitoring`).
- **Videos**: they belong to the robot's session, which can be longer than the intervention. `interactive-media-sessions.get` with the intervention's `interactiveMediaSessionId` lists them as `videos`, oldest first, each with its `status`; empty: none was made. Report them with the session; the download is in `session-video.md`.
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
| `CONFLICT` (409) on claim | the session is already claimed or final | read it: `claimedOperatorId` says who controls the robot |
| 403 `not_in_control` | somebody else is the operator in control | read `claimedOperatorId`; they do it, hand off to the user, or an admin force releases (step 7) |
| `FORBIDDEN` (403) on claim, `details` has `reason` `gate_policy` | the organization's gate policy refuses this person, for example the requester claiming their own request | another operator claims; an organization admin owns the policy |
| `CONFLICT` (409) on claim, `details` has `reason` `approvals_pending` | the approval was recorded and more approvers are required | report `partialApprovals`; the next approver claims |
| 403 naming `robot:intervene`, `interventionSession:control` or `interventionSession:view` | the user lacks the permission | name the permission; `member-access` finds why it is missing and what can add it |
| `VALIDATION_ERROR` (422) on start, `preflight` in `details` | a readiness check failed | read each failed `check` and its `reason`; fix per the table in step 5 |
| `stop_path` is `fail` or `warn` with a `reason` | `timeout` or "follower did not acknowledge stop": the follower is not answering. "no follower bridge active": the bridge is off or the session is not live. "the operator who gives up control is not in the control roster" or "the interactive media session of the position hold is not active": control changed on the robot while the offer was accepted; read the session again. | on the robot check `rfabric-arms` and the `[lerobot_bridge]` section (step 2), then "Check again" in Live control |
| `failed`, `meta.failureReason` `invite_expired` or `invite_undeliverable` | the robot never joined: it runs `rfabricd-core`, a camera failed, or it is offline | `robots.presence`; on the robot `sudo journalctl -u rfabricd -f` and ask for what it prints; request a new session |
| `failed`, `meta.failureReason` `robot_disconnected` | the robot left mid-session; the follower holds position | check the robot and its network, then request a new session |
| Live control shows the cameras and "Arm driver not connected" | the follower is not running, or its arms and joints do not match the robot's `embodiment` (the robot's log says "follower not attached") | on the robot check `rfabric-arms` and `[lerobot_bridge]` (step 2); the controls appear as soon as the follower connects, the session keeps running |
| `failed`, `meta.failureReason` `follower_unavailable` | the session holds a model and the follower did not connect to rfabricd within 5 seconds | on the robot check `rfabric-arms` and `[lerobot_bridge]` (step 2) |
| `failed`, `meta.failureReason` `embodiment_fingerprint_mismatch`, `embodiment_unsupported` or `invalid_payload` | the robot's `embodiment` in rFabric does not describe its follower | correct the embodiment (`remote-inference`, step 3) or set it to `null` with `robots.update` |
| `failed`, `meta.failureReason` `session_busy`, `join_failed` or `expired_credentials` | the robot is still in an earlier session, or could not join the room in time | wait a minute and request a new session; on repeat, the robot's log as above |
| `failed`, `meta.failureReason` `capability_unsupported` | the robot runs `rfabricd-core` | `robot-enrollment`, Decisions |
| `failed`, `meta.failureReason` `follower_position_hold_missing`, `stop_path_unverified` or `embodiment_motion_limit_missing` | the session also holds a model, and the robot is not ready to run one | `remote-inference`, Problems |
| `failed`, `meta.failureReason` `roster_update_failed` | an operator or source joining or leaving did not reach the robot (publish failed, refused, or unanswered for 60 seconds); the robot's session was ended so nobody keeps control they should not have | check the robot (`robots.presence`, its network), then request a new session |
| 409 `interactive_media_roster_exhausted` on claim or start | the robot's open session has given out every roster index (0 to 254) | end that session (`interactive-media-sessions.end`), then claim or start again |
| "Teleoperate" answers "In maintenance" or "Robot offline", or Live control says that somebody is driving | out of service, offline, or controlled by the person named | `robot-maintenance`, step 1; bring it online; or step 7 |
| handoff 422 or 403 `target_not_eligible`, 403 `gate_policy` | that person lacks a permission or access to the workspace, or the gate policy refuses them | choose from `intervention-sessions.handoff-candidates` |
| handoff 409 `session_not_live`, `handoff_pending` or `no_pending_handoff` | not `live`; another offer is open; the offer is gone | wait for `live`; withdraw the open offer; ask the operator for a new one |
| accept 409 `stop_test_failed` | the robot did not confirm the stop; control stayed and the offer is open | check `rfabric-arms` (step 2), then accept again |
| 409 `not_in_control` on `intervention-sessions.force-release` | `operatorId` is not the operator in control | read `claimedOperatorId`; release only if the user still wants it |
| 409 on cancel | the session is `live` or final | its operator ends a live session (step 8) |
| 409 on a proposal decision | already decided or expired | propose again |

## Done when

- [ ] `intervention-sessions.get` shows the session `completed` with an `outcome`, or `cancelled` with its `cancelReason`, and no session of the robot is left `claimed` or `live` (`intervention-sessions.list` with `activeOnly: true`).
- [ ] The user knows who controlled the robot, and from when to when.
- [ ] You reported the session id, the `interventionEventId` and the videos of the robot's session.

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
| Robot's session, videos | `rfabric interactive-media-session get <ims-id>`; the video commands: `session-video.md` |
| Hand off | `rfabric intervention-session handoff-candidates <session-id>`, `rfabric intervention-session handoff <session-id> --target-user-id <user-id>`, `rfabric intervention-session handoff-withdraw <session-id>` |
| Answer an offer | `rfabric intervention-session handoff-decision <session-id> --accept` or `--decline` |
| Force release | `rfabric intervention-session force-release <session-id> --operator-id <user-id> --reason "..."` |
| End, cancel | `rfabric intervention-session end <session-id> --outcome success [--reason "..."]`, `rfabric intervention-session cancel <session-id> --reason "..."` |
| Correction segments | `rfabric intervention-segments query [--session-id <session-id>]` |
| Analytics | `rfabric intervention-analytics summary\|model-delta\|workload\|funnel --since <RFC3339>` |
