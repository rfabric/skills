# The robot's microphone, speaker, wake phrase and button

Read this for step 2 of `robot-conversation`: the robot hears and speaks through `rfabricd`, configured on the robot. The minimal build `rfabricd-core` has no microphone or speaker: such a robot cannot hold conversations (`robot-enrollment`, Decisions).

## Hand over

Fill in the user's values. Leave out action 4 when nobody starts conversations by voice, and action 5 when there is no button or light.

```text
Your turn - a terminal on the robot (its own keyboard, or SSH), with sudo. Linux, installed from the rFabric package.
Who: whoever administers the robot's computer.
Why: the robot hears and speaks through rfabricd. Its microphone is closed outside a conversation;
with a wake phrase, listening for it happens on the robot and no audio leaves it before the phrase.

1. Check the build:
     rfabricd version --output json
   "variant" must be "media". If it is "core" (rfabricd-core), stop and tell me: that build has no audio.
2. Find the microphone and the speaker (GStreamer's device monitor):
     gst-device-monitor-1.0 Audio/Source
     gst-device-monitor-1.0 Audio/Sink
3. In /etc/rfabric/rfabricd.toml (edit with sudo), add:
     [media_bridge.audio]
     input_device = "default"
     output_device = "default"
   "default" is the system's default microphone or speaker; otherwise a GStreamer element,
   for example "alsasrc device=hw:2". Echo cancellation, noise suppression and automatic gain
   are on (echo_cancellation, noise_suppression, auto_gain_control); leave them on.
4. Wake phrase (optional): copy your wake phrase model to /etc/rfabric/wake/, readable by the
   rfabric user, and add:
     [media_bridge.audio.wake_phrase]
     model = "/etc/rfabric/wake/<model file>.onnx"
     threshold = 0.5
   A higher threshold (up to 1) starts fewer conversations by mistake and misses more real ones.
5. Button or light (optional): your software talks to /run/rfabric/conversation.sock (I give you
   the protocol). Run it as a user in the group rfabric: sudo usermod -aG rfabric <user>, then log in again.
6. Apply and check (Ctrl+C leaves the log):
     sudo systemctl try-restart rfabricd
     sudo journalctl -u rfabricd -f

Creates on the robot: the audio section of the config. The service reaches the sound devices
through the group audio, which the package's service unit adds.
Undo: remove the section and restart rfabricd: the robot has no audio again.
Bring back: tell me when it runs, or any line of the log that names the microphone, the speaker or the wake phrase.
Then I: check that the robot reports its microphone and speaker.
```

Per-user install (Homebrew, binary only): the config is `~/.config/rfabric/rfabricd.toml`, no sudo, and restarting means stopping `rfabricd run` with Ctrl+C and running it again. The conversation socket is `/tmp/rfabric/conversation.sock` on macOS.

Optional replacements of the three sounds the robot plays (start, end, error): `[media_bridge.audio.sounds]` with `start`, `end` and `error`, each the path of a 16-bit PCM WAV file, 48 kHz, mono. Without them the packaged sounds play.

## The wake phrase model

rFabric ships no wake phrase model. The robot loads a streaming model exported by `livekit-wakeword train` (the LiveKit wake word toolkit: https://docs.livekit.io/agents/multimodality/audio/wakeword.md), trained by the user's team for the phrase they choose. Say so when the user asks for a wake phrase: training it is their work outside rFabric.

## Verify

The robot opens both devices once, when `rfabricd` starts, and reports the result. `robots.get`: `meta`, `rfabricdCapabilities`, must report `microphone` and `speaker` true. False:

| Log line | Meaning | Do |
| --- | --- | --- |
| "the microphone did not open; this robot has no conversation audio" | the input device is wrong or busy | another `input_device` from the device monitor |
| "the speaker did not open; this robot has no conversation audio" | the output device is wrong or busy | another `output_device` |
| "the wake phrase model did not load; no wake phrase detection" | the file is missing, unreadable or no streaming model | the path and its permissions; conversations still start from rFabric and the button |

A config error stops `rfabricd` at start with a message naming the key, for example a `threshold` outside 0 to 1.

## How a conversation sounds at the robot

- The start sound plays as soon as the wake phrase is heard or the button pressed; then the robot asks rFabric to start. A refusal, or no answer within 5 seconds, plays the error sound; the robot's log then says "conversation start refused or unanswered" with the reason (the codes are in `robot-conversation`, Problems).
- Words spoken from 1 second before the trigger reach the conversation: the person does not have to wait for the robot.
- The end sound plays when a conversation closes. The error sound plays when the robot loses its connection or a device fails; a failed device ends the conversation `robot_audio_failed`.
- While a conversation runs the robot does not listen for the wake phrase.

## The conversation socket

A button, a key, a light ring or a display is the user's own software on the robot; `rfabricd` ships none. It speaks the Unix socket `/run/rfabric/conversation.sock` (mode 0660, owner and group `rfabric`), which exists while `[media_bridge.audio]` is set. Each frame, both ways, is a 4-byte little-endian length followed by that many bytes of JSON (at most 4096).

| Direction | Frame | Effect |
| --- | --- | --- |
| to the robot | `{"action":"start"}` | starts a conversation, trigger `button` |
| to the robot | `{"action":"end"}` | ends the open conversation, `ended_by_robot` |
| to the robot | `{"action":"mute","muted":true}` | mutes the microphone entirely, wake phrase included, until `"muted":false` |
| from the robot | `{"state":"listening","conversationId":"cnv_...","listeners":0,"muted":false}` | on connect and on every change |

`state` is `idle`, `starting`, or the voice participant's own state: `initializing`, `listening`, `thinking`, `speaking`. `conversationId` is null when idle. `listeners` counts the members listening from the app: show it, so people near the robot know someone remote hears them.

A minimal client in Python, for the user to adapt:

```python
import json, socket, struct

def send(sock, frame):
    data = json.dumps(frame).encode()
    sock.sendall(struct.pack("<I", len(data)) + data)

def receive(sock):
    header = sock.recv(4, socket.MSG_WAITALL)
    if len(header) < 4:
        return None
    (length,) = struct.unpack("<I", header)
    return json.loads(sock.recv(length, socket.MSG_WAITALL))

with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
    sock.connect("/run/rfabric/conversation.sock")
    print(receive(sock))             # the state, sent on connect
    send(sock, {"action": "start"})  # what a button press sends
    while (state := receive(sock)) is not None:
        print(state)                 # a light shows state, and listeners above 0
```
