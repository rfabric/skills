---
name: robot-conversation
description: >-
  A robot that talks with people as its persona, started by a wake phrase, a button or from rFabric, with every turn kept as text. Use when the user wants a robot to speak with people, write or change a persona (instructions, languages, voice, models, tools, vision), turn conversations on, start, follow, type into, listen to or end a conversation, set up a robot's microphone, speaker, wake phrase or button, or find out why a conversation was refused or failed. Not for a person driving the robot: that is `intervention-session`.
---

# Robot conversations

The user ends up with a robot that hears and answers people in its own voice, as a persona they wrote, and with a text record of every conversation. The entities:

- **Persona** (`psn_...`): who a robot is when it talks: its instructions, languages, voice, models, turn handling, limits and tools. It belongs to a Workspace; a Robot talks as the persona its `personaId` names.
- **Conversation** (`cnv_...`): one spoken exchange between people and a robot, as its persona, frozen at the start. A robot has at most one `starting` or `live` conversation.
- **ConversationTurn** (`cnvt_...`): one entry of a conversation, in `seq` order: what a person said (`person`), what the robot said (`robot`), what a member typed (`member`), or a tool the persona called (`tool`).
- **Voice participant**: the platform process that hears the robot's microphone and speaks for it in the robot's session (`remote-inference` describes the session). It never moves the robot.
- **Listener**: a member who hears a conversation from the rFabric app.

Apply `rfabric-basics` throughout: it defines what to tell the user at each moment and how to call rFabric.

## At a glance

| # | Step | Who | Operations | Wait |
| --- | --- | --- | --- | --- |
| 1 | Check the robot and the setting | agent | `robots.get`, `robots.presence`, `fleet-memberships.list`, `fleets-settings.get-effective`, `workspaces-settings.get-effective` | none |
| 2 | Give the robot a microphone and a speaker, once per robot | user, on the robot | none | the user's work |
| 3 | Turn conversations on | agent | `workspaces-settings.replace` | none |
| 4 | Write the persona | agent | `model-call-catalog.list`, `personas.list`, `personas.create`, `personas.update` | none |
| 5 | Assign it to the robot | agent | `robots.update` | none |
| 6 | Start a conversation | agent, or a person at the robot | `conversations.create`, `conversations.get` | `live` once the voice participant joins |
| 7 | Follow, type, listen | agent; the user in the rFabric app to listen | `conversations.list-turns`, `conversations.turns-stream`, `conversations.create-turns` | the people talking |
| 8 | End and review | agent, the person, or the conversation itself | `conversations.end`, `conversations.get`, `conversations.list` | none |

Tools, MCP servers, an own language model endpoint and vision: read `persona-tools.md` in this skill's directory when the persona should do more than talk.

## Before you start

- **Permissions**: `persona:manage` to write personas and `persona:view` to read them; `conversation:start` (start, type), `conversation:end`, `conversation:listen` and `conversation:view`; `robot:update` to assign a persona. The built-in roles `admin`, `operator` and `owner` carry all of them; `member` and `trainer` only view. Turning conversations on is a settings write: an organization `owner` or `admin`. Starting a conversation does not need `robot:intervene`: it moves nothing.
- **Needs**: the Robot enrolled and online (`robot-enrollment`) with the `rfabricd` build, not `rfabricd-core`, and a microphone and a speaker set up in its config (step 2).
- **Ask the user**:

| Input | Why | How to find it or default |
| --- | --- | --- |
| Which robot | a persona is assigned per robot | `robots.list` with `search`; ask only when several match |
| Who the robot is | the persona's `instructions`: role, tone, what it may talk about | the user's words; offer a draft |
| Languages and voice | `languages` (BCP 47, the first is the default) and the voice | `["en"]` and the catalog's default voice |
| How people start it | wake phrase, button, from rFabric | Decisions |
| Members may listen | `listeners` | off |

## Decisions

**Pipeline** (`pipeline`):

| Option | Choose when | Consequence |
| --- | --- | --- |
| `cascaded` (recommended) | a distinct voice per robot, an exact text record, scripted greetings | speech-to-text, a language model and text-to-speech, each a catalog model with fallbacks |
| `realtime` | the most natural back and forth | one speech-to-speech model (`models` needs `realtime`); always interruptible |

**How people start a conversation**, any mix:

| Option | Choose when | Consequence |
| --- | --- | --- |
| From rFabric (this conversation, the app, the CLI) | always available | trigger `member`; `startedBy` is the member |
| Wake phrase | people walk up and speak | a wake phrase model file on the robot (`robot-audio.md`); detection runs on the robot and no audio leaves it before the phrase |
| Button | a key, a touch screen or a physical button | on-robot software that speaks the conversation socket (`robot-audio.md`) |

**Listeners** (`listeners`, off by default): on, members with `conversation:listen` may hear the robot's microphone and its replies from the app, and the robot reports how many listen. Hearing people near a robot is a privacy decision: the user owns it.

**Interruptions** (`interruptible` in `turnHandling`, on by default): off, the robot does not hear people while it speaks. Choose off only for hardware whose echo cancellation is poor, where the robot interrupts itself.

## What is kept, and what never is

Say this to the user before the first conversation:

- **Kept**: the conversation (who started it and how, the persona exactly as it was used, with its instructions filled in for the robot, status and why it ended, the models' usage), the listeners with their join and leave times, and the turns as text. Turns are deleted the persona's `transcriptDays` (under `retention`, 1 to 3650, default 30) after the conversation ended; the conversation itself stays.
- **Never kept**: conversation audio. Neither the microphone nor the robot's speech is stored anywhere; the turns are the record.
- **The session recording**: a robot's session starts recording only once it has a control source (an operator or a model) and its `recordingPolicy` is not `none`; then it records to the session's end. A conversation alone is never recorded: a session that never recorded ends with `recordingStatus` `unrecorded`. When an operator joins during a conversation, the recording holds the cameras, never the conversation's audio, and the operator does not hear it.
- **Earshot**: nobody near the robot is identified. Anyone who can speak to the robot can use what the persona can do.
- **Cost**: each conversation is metered when it ends: its minutes from `live` to the end, and the models' tokens, speech-to-text seconds and text-to-speech characters (`usage`).

## Steps

### 1. Check the robot and the setting

1. `robots.get`: `lifecycleState` `active`; `personaId` (null: none yet); `meta`: `rfabricdVariant` must be `media`, and `rfabricdCapabilities` must report `microphone` and `speaker` true. Either false or missing: step 2. `robots.presence`: `online`, or the robot cannot join a conversation.
2. The setting `voice.enabled` decides whether the robot may hold conversations; it is off by default and resolves from the robot's fleet, else its workspace, else the organization. `fleet-memberships.list` with `robotId`: with a membership whose `leftAt` is null, `fleets-settings.get-effective` with `pathParameters` `{"id": "flt_...", "key": "voice.enabled"}`; without one, `workspaces-settings.get-effective` with the workspace id. `value` true: skip step 3.

Tell the user which of the three conditions fail: audio on the robot, the setting, a persona.

### 2. Your turn: the robot's microphone and speaker (once per robot)

Read `robot-audio.md` in this skill's directory and hand over its block: the audio section of the robot's config, an optional wake phrase model, and the conversation socket for a button or a light. Done when `robots.get` reports `microphone` and `speaker` true.

### 3. Turn conversations on

Say first: robots of the workspace (or the fleet) may then hold conversations, with people near them heard during each. Then `workspaces-settings.replace` with `pathParameters` `{"id": "wks_...", "key": "voice.enabled"}` and body `{"value": true}` (for one fleet: `fleets-settings.replace` with the fleet id). A write refused with `ancestor_locked` means a level above enforces the value (`workspace-setup`). Undo with `{"value": false}`.

Two more settings bound conversations: `voice.maxDurationS` (the longest conversation, 600 seconds unless set; a persona's `maxDurationS` may not exceed it) and `voice.maxConversationsPerHour` (per robot, 30 unless set).

### 4. Write the persona

1. `personas.list` with `workspaceId`: reuse one that fits; names are unique per workspace.
2. `model-call-catalog.list` with `role` `speech_to_text`, `text`, `text_to_speech` or `realtime`: the models in catalog order, with the default `voice` of a speaking model. A persona may name only a model whose `servesConversations` is true. Leave the models out to take the catalog defaults.
3. Show the user the document, then `personas.create`:

```json
{
  "workspaceId": "wks_...",
  "name": "Reception",
  "description": "Greets visitors at the front desk",
  "document": {
    "instructions": "You are {{robot.name}}, a {{robot.model}} at the front desk of Acme. Answer in one or two short sentences.",
    "languages": ["en"],
    "pipeline": "cascaded",
    "greeting": "Hello, how can I help?",
    "idleTimeoutS": 30,
    "maxDurationS": 600,
    "listeners": false
  }
}
```

- `instructions` (1 to 32,000 characters) may use `{{robot.name}}`, `{{robot.model}}`, `{{robot.serialNumber}}`, `{{robot.description}}` and `{{robot.tags}}`, filled from the robot when a conversation starts; any other `{{...}}` is refused.
- `greeting`: spoken first, unless the person already started speaking; null for none. It may use the same `{{robot.*}}` variables as `instructions`.
- `idleTimeoutS` (5 to 300): silence that ends the conversation. `maxDurationS` (at least 30): its longest length.
- `models`: per stage `{model, options}`, `voice` on the text-to-speech and realtime models, and `fallbacks` per stage, tried in order when a model fails.
- `turnHandling`: `detection` `model` (default) or `vad`, `minEndpointingDelayMs` and `maxEndpointingDelayMs` (the pause that ends a person's turn; 500 and 3000), `interruptible`.

The response holds the whole document with every default filled in: read it back to the user. `personas.update` with a `document` replaces the whole document; fields left out take their defaults again, so send the complete document. Editing a persona never changes a conversation already running.

### 5. Assign it to the robot

Say first: from the next conversation the robot speaks as this persona. Then `robots.update` with `{"personaId": "psn_..."}`; `null` removes it. The persona must belong to the robot's workspace. A persona assigned to a robot cannot be deleted.

### 6. Start a conversation

From rFabric: say first that the robot will open its microphone and talk to whoever is near it (its `greeting` first, when it has one). Then `conversations.create` with `{"robotId": "rbt_..."}`. It returns the conversation `starting`; it joins the robot's open session or starts one. Poll `conversations.get` every 2 seconds:

| `status` | Meaning |
| --- | --- |
| `starting` | the voice participant has not joined the robot yet |
| `live` | the robot hears and speaks |
| `completed` | ended normally; `endReason` says how |
| `failed` | `failureReason` says why (Problems) |
| `cancelled` | ended before it went live |

At the robot: the person says the wake phrase or presses the button; the robot plays its start sound at once. `conversations.list` with `robotId` and `sort` `startedAt:desc` finds it (`trigger` `wake_phrase` or `button`).

### 7. Follow, type, listen

- **Read along**: `conversations.list-turns` with `afterSeq` the last `seq` you read (page size `limit`, up to 500), or `conversations.turns-stream` for `streamSeconds` at a time: events `turn`, and `status` on every change. Report the turns; a robot turn with `interrupted` true holds only what it said before the person cut in.
- **Type**: `conversations.create-turns` with `{"text": "..."}` (1 to 2000 characters, `live` only). The robot answers it aloud; it is recorded as the user's `member` turn. Say first that the robot will say the answer aloud to the people near it.
- **Listen**: only in the app, never through you. Hand over:

```text
Your turn - rFabric app in your browser
Why: you hear the robot's microphone and its replies; you see no camera and the robot cannot hear you.

1. Open https://app.rfabric.io/open/<robotId>, the Sessions tab, and under "Conversations" the live one.
2. Choose "Listen". When the browser blocks sound, choose "Play audio".
3. To say something, type into "Type to <robot name>" and choose Send: the robot says its answer aloud.
4. "Stop listening" when done. "End conversation" ends it for everyone.

The robot shows that someone is listening while you are.
Bring back: nothing; tell me if the app shows an error instead of the sound.
```

"Listen" appears only when the persona allows listeners and the user holds `conversation:listen`.

### 8. End and review

A conversation ends by itself: the person says goodbye (`goodbye`), nobody speaks for `idleTimeoutS` (`idle_timeout`), `maxDurationS` passes (`max_duration`), or its session ends (`session_ended`). The person at the robot can end it with the button (`ended_by_robot`). To end it yourself, say first that the robot stops talking now, then `conversations.end` (`ended_by_member`; a `starting` one is `cancelled`). Ending an ended conversation changes nothing.

Review with `conversations.get`: `trigger`, `startedBy`, `liveAt` and `endedAt`, `endReason` or `failureReason`, `persona` as it was used, and `usage` (per model: `stage`, `inputTokens`, `outputTokens`, `audioSeconds`, `characters`). The page is `https://app.rfabric.io/<org-slug>/<workspace-slug>/robots/<robotId>/conversations/<conversationId>` (slugs from `organizations.get` and `workspaces.list`).

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| 403 `voice_disabled` | `voice.enabled` is off for the robot | step 3 |
| 422 `robot_persona_missing` | the robot has no persona | steps 4 and 5 |
| 422 `persona_vision_camera_unknown`, `details` `camera` | the persona's vision names a camera the robot's embodiment lacks | `persona-tools.md`, Vision |
| 422 `robot_audio_unavailable` | the robot reports no microphone or speaker | step 2 |
| 409 `conversation_open`, `details.conversationId` | the robot is already in a conversation | follow or end that one |
| 429 `conversation_rate_limited`, `details` `limit` | the robot started its hourly limit | wait, or raise `voice.maxConversationsPerHour` (the user's call) |
| 503 `interactive_media_unavailable` | live audio is not available on this deployment now; nothing was written | try again later |
| 409 `conversation_not_live` on typing or listening | the conversation is `starting` or ended | `conversations.get` |
| 403 `listeners_not_allowed` | the persona used does not allow listeners | turn `listeners` on; it applies from the next conversation |
| `failed`, `voice_unavailable` or `voice_disconnected` | the voice participant did not join within 15 seconds, or left for more than 30 | start again; on repeat report it with the conversation id |
| `failed`, `model_unavailable` | every model of a stage failed | other models or fallbacks for that stage (step 4) |
| `failed`, `audio_update_failed` | the robot did not confirm its audio change within 60 seconds, or refused it | `robots.presence`, the robot's log (`robot-audio.md`) |
| `failed`, `robot_audio_failed` | the robot's microphone or speaker failed | the robot's log; check the devices |
| `failed`, `audio_unavailable`, `audio_audience_failed` or another session reason | the robot refused or left the session | `audio_unavailable`: step 2. Others: `intervention-session`, Problems, has the session reasons |
| persona write 422 `persona_variable_unknown`, `persona_model_unknown`, `persona_realtime_model_missing`, `persona_turn_handling_invalid` or `persona_max_duration_exceeded` | an unknown `{{...}}`, a model the catalog does not offer for that stage, `realtime` without its model, a minimum pause above the maximum (or a realtime persona not interruptible), or `maxDurationS` above `voice.maxDurationS` | correct the document |
| 409 `persona_name_taken` | the name is used in the workspace | another name, or update that persona |
| 409 `persona_in_use` on delete, `details.robotIds` | robots talk as it | assign them another persona or none first |
| 403 naming a permission | it is missing | `member-access` |

## Done when

- [ ] `robots.get`: `personaId` is the persona; `rfabricdCapabilities` reports `microphone` and `speaker` true.
- [ ] The effective `voice.enabled` for the robot is true (step 1).
- [ ] A conversation reached `live` and has turns (`conversations.list-turns`), or the user started one at the robot and you found it.
- [ ] No conversation of the robot is left `live` by mistake (`conversations.list` with `robotId` and `status` `live`).
- [ ] The user knows what is kept, for how long, and that audio is never stored.

## Next

- `intervention-session`: a person takes over the robot, also when the persona asks for one.
- `fleet-monitoring`: the robot's health around a failed conversation.
- `model-vendor-credential`: an HTTP endpoint credential for a persona's own model or MCP server.

## The rfabric CLI

| Step | CLI |
| --- | --- |
| Turn on | `rfabric settings set voice.enabled=true --scope-type workspace --scope-id <workspace-id>` |
| Models | `rfabric model-call-catalog ls -f role=text_to_speech` |
| Persona | `rfabric persona create --field workspaceId=<workspace-id> --field name=<name> --document persona.yaml`, `rfabric persona update <persona-id> --document persona.yaml` |
| Assign | `rfabric robot update <robot-id> --persona <persona-id>` (`--persona none` clears it) |
| Start, end | `rfabric conversation start <robot-id>`, `rfabric conversation end <conversation-id>` |
| Read | `rfabric conversation ls -f robotId=<robot-id>`, `rfabric conversation get <conversation-id>` |
| Turns | `rfabric conversation turns <conversation-id> --follow` |
| Type | `rfabric conversation say <conversation-id> "<text>"` |
