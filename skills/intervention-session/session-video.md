# Videos of a robot's session

Read this when the user wants to keep what a robot's cameras show as a video, or wants a robot's sessions recorded without anybody pressing Record. It builds on `SKILL.md` in this directory and holds for every session of a robot: only watched, driven by a person, or run by a model.

An **InteractiveMediaVideo** (`imsv_...`) is one MP4 of the cameras of a live InteractiveMediaSession (`ims_...`), kept in the workspace's data storage. Each start makes its own video, and a session makes one at a time. It never holds a conversation's audio.

It is not training data: demonstrations for a Dataset are recorded on the robot (`robot-recording`). An evaluation run on a robot always records its own camera videos, whatever is set here (`evaluation-job`).

**Permissions**: `interactiveMediaSession:record` to start and stop a video (`operator`, `admin`, `owner`); `interactiveMediaSession:view` to list and download them; the role `admin` or `owner` to change the setting below.

## Start and stop a video

1. `interactive-media-sessions.get`: `status` must be `live` and `voiceOnly` false, and no entry of `videos` may be `starting` or `recording`. The robot has no open session (`interactive-media-sessions.list` with `robotId`): say that its cameras go on and nothing moves, then `interactive-media-sessions.create` with `workspaceId` and `robotId` alone, and wait for `live`.
2. Say first: "The robot's cameras are recorded from now on, with everyone in view. The recording runs until you stop it or the session ends." Then `interactive-media-sessions.create-videos` with `{}`. It answers with the video `starting`.
3. Read the session every 2 seconds until the video is `recording` or `failed`, and tell the user which.
4. Agree when to stop: a video a person started keeps the session open, and the cameras on, even with nobody watching. `interactive-media-sessions.videos-stop` with `pathParameters` `id` and `videoId` stops it; the session goes on. The end of the session stops it too, and the video is kept.
5. Once it is `completed`, `interactive-media-sessions.videos-download-url` with the same `pathParameters` returns a download link valid 15 minutes.

| `status` of a video | Meaning for the user |
| --- | --- |
| `starting` | asked for; nothing is recorded yet |
| `recording` | recorded since `recordingAt` |
| `finalizing` | stopped; the file is being written. The next video can start already |
| `completed` | ready to download; `sizeBytes` is its size |
| `failed` | there is no file; `failureReason` says why (below). The session goes on |

In the app: "Record" in the middle of the bottom bar of Live control starts what was chosen last, and the same button, now "Stop" with the running time, stops it. The arrow beside it chooses what the next press records: "Video", "Dataset" or "Video + dataset"; the two with a dataset need a recording setup that records during a live session (`robot-recording`). Videos of a session that ended: the robot's page, Activity, the session, "Videos".

## Record every session by itself

The setting `interactiveMediaSession.recordingPolicy` is `none` (the default: only a person starts a video) or `full`: each session of the robot starts one video by itself, when it goes live, or, when a conversation opened it, once an operator or a model joins. It is set for the workspace; a robot's own value wins over it.

Say first: "From the next session on, everyone in view of these robots' cameras is recorded whenever somebody opens Live control, drives or runs a model. A session that is open now does not change." Then `workspaces-settings.replace` with `pathParameters` `{"id": "wks_...", "key": "interactiveMediaSession.recordingPolicy"}` and body `{"value": "full"}`, or `robots-settings.replace` with the robot's id. `robots-settings.list-effective` shows the value a robot uses and where it comes from. Undo with `{"value": "none"}`.

- The automatic video has `createdBy` `system`. Stopping it stops it for good in that session; a person can start further ones.
- It does not keep a session open: the session closes 60 seconds after its last user left, and the video is kept.
- One session otherwise: `recordingPolicy` on `interactive-media-sessions.create`.

In the app: Settings of the workspace, Robots, or on the robot's page Settings, then "Settings" under "Management": "Record live sessions".

## Refusals and failed videos

| Signal | What it means | Do |
| --- | --- | --- |
| `interactive_media_session_not_live` (409), `details` `status` | the robot has not joined yet, or the session ended | wait for `live`, or open a session (step 1) |
| `interactive_media_video_active` (409), `details.interactiveMediaVideoId` | the session already makes that video, perhaps the automatic one | tell the user it is recorded already; stop it first only when they want a separate file |
| `interactive_media_session_voice_only` (409) | a conversation opened the session and the robot sends no camera | wait until an operator or a model joins, or the conversation ends |
| `interactive_media_unavailable` (503) | live video is not available on this deployment now | try again later |
| 404 on the download link | the video is not `completed` | read its `status` |
| `failureReason` `egress_start_failed` or `no_file_written` | the recorder did not start, or wrote nothing | start another video; on repeat report it with the video's id |
| `failureReason` `storage_connection_unsupported` | the workspace's data storage cannot take videos: a Google Cloud bucket reached through workload identity | another data storage (`storage-connection`, Use a bucket as data storage) |
| `failureReason` `session_ended_before_start` | the session ended before the recorder ran | record again in the next session |

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Start, stop | `rfabric interactive-media-session video start <ims-id>`, `rfabric interactive-media-session video stop <ims-id> <video-id>` |
| List, download | `rfabric interactive-media-session video ls <ims-id>`, `rfabric interactive-media-session video download <ims-id> <video-id> [--dest <file>]` |
| Record every session by itself | `rfabric settings set interactiveMediaSession.recordingPolicy='"full"' --scope-type workspace --scope-id <workspace-id>`, `rfabric robot settings set <robot-id> interactiveMediaSession.recordingPolicy='"full"'` |
