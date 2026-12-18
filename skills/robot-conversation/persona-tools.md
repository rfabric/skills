# Tools, MCP servers, an own model endpoint and vision

Read this when a persona of `robot-conversation` should do more than talk: read the robot's state, ask for a person, call the user's own systems, run on the user's own language model, or see through a camera. Each is part of the persona's `document`, written with `personas.create` or `personas.update` (the whole document, step 4 of `robot-conversation`), and applies from the next conversation.

Say this before any of them: **everyone within earshot of the robot can use what the persona can do.** Nobody near the robot is identified, so a tool the persona holds is a tool anyone talking to the robot holds.

## Operations

`tools` `operations`: rFabric operations the persona may call, by `operationId`. Only operations of the tool ceiling are accepted, a fixed list that reads and asks but never moves a robot, deletes data or changes access:

| Operations | What the robot can then tell people |
| --- | --- |
| `robots.get`, `robots.presence` | its own record and whether it is online |
| `robots.sensor-latest`, `robots.performance-latest`, `robots.performance-history`, `robots.telemetry-uptime`, `robots.telemetry-markers`, `telemetry-events.list` | its sensors, performance, uptime and telemetry events |
| `alerts.list` | its alerts |
| `deployment-targets.list` | what is deployed on it |
| `evaluation-runs.list` | its evaluation runs |
| `intervention-sessions.create` | it asks for a person to take over or help |

- Each operation is bound to the conversation's robot: rFabric fills in the robot's id (and the workspace), and the model cannot name another robot.
- A tool runs as the conversation, an identity that holds exactly these operations, not as the user who wrote the persona.
- `intervention-sessions.create` lets a person near the robot ask it for an operator: the request reaches the operators' queue with `requestedById` `conversation:cnv_...`, and the operator who claims it joins the robot's session (`intervention-session`). The robot moves only once a person claims and starts it.
- An operation outside the ceiling is refused at write: 422 `tool_operation_not_allowed`, `details.operationId` names it.

## MCP servers

`tools` `mcpServers`: the user's own MCP servers, each `{"name", "url", "credentialId", "allowedTools"}`.

- `name`: 1 to 64 of `a-z`, `0-9`, `_` and `-`, unique in the persona. `url`: https only.
- `allowedTools`: at least one tool name of the server; the model is offered those and no other tool of it.
- `credentialId`: null, or a ProviderCredential with `cloud` `http` and purpose `tools` of the persona's workspace or its organization: its bearer token is sent to the server. The user connects it in the app (`model-vendor-credential`, HTTP endpoint); never ask for the token.
- rFabric calls the server during the conversation; each call is a `tool` turn with `source` `mcp`.
- Refused at write with 422 `persona_mcp_server_invalid`; `details` `field` names the server and the field.

## The user's own language model

`models` `llm` `endpoint`: `{"url", "credentialId", "model"}`, an OpenAI-compatible endpoint the user hosts, used instead of a catalog language model. rFabric keeps the speech, turn taking, turns and tools.

- Only with `pipeline` `cascaded`; `url` https only; `model` as the endpoint names it.
- `credentialId`: null, or an `http` credential with purpose `models` (`model-vendor-credential`, HTTP endpoint).
- The stored `model` of that stage is then null.
- Refused at write with 422 `persona_llm_endpoint_invalid`; `details` `field` names the field.

## Vision

`vision`: `{"mode": "off" | "turn" | "live", "camera": "<name>"}`. The camera's frames go to the persona's model; they are not stored.

| `mode` | The model gets | Needs |
| --- | --- | --- |
| `off` (default) | no camera | nothing |
| `turn` | the newest frame of the camera with each thing a person says | `camera`, and `pipeline` `cascaded` or a `realtime` model whose catalog entry has `video` true; else 422 `persona_vision_unsupported` |
| `live` | live video of the camera | `camera`, `pipeline` `realtime`, and a `realtime` model whose catalog entry has `video` true (`model-call-catalog.list`); else 422 `persona_vision_unsupported` |

No realtime model of the catalog takes video today: a persona that should see uses `pipeline` `cascaded` with `turn`.

The camera name must match on both sides, or the conversation does not start:

1. In rFabric: a camera of the robot's `embodiment` (`cameras` in `robots.get`; `remote-inference` step 3 declares it). Otherwise the start is refused: 422 `persona_vision_camera_unknown`, `details` `camera`.
2. On the robot: the `track_name` of a `[[media_bridge.cameras]]` block in its config (`intervention-session` step 2). Otherwise the robot refuses: the conversation fails with the session reason `embodiment_unsupported`, or `audio_update_failed` when the robot was already in a session.

Only the voice participant receives that camera. Listeners get no camera; in a session without an operator or a model the robot publishes no other camera.

## Tool turns

A tool call is a turn with `role` `tool`, empty `text`, and `tool`: `name`, `arguments`, `status` (`succeeded`; `failed`, the operation or server answered an error, or the call passed the tool call deadline (`tool_call_timeout`), in which case `resultSummary` says the operation did not run, or that it did not answer and may still have taken effect; `refused`, the operation refused the conversation's identity), `resultSummary` (up to 500 characters, or null) and `source` (`operation` or `mcp`). Report them with the turns: what was called, with what, and how it went; never report a call that may still have taken effect as failed. An operation call still running when the conversation ends is recorded too; a customer MCP call still running then is not.
