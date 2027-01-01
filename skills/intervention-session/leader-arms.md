# Leader arms

Read this when the operator drives with SO-101 leader arms at their own machine: one leader for a robot with one arm, two for a bimanual robot. It builds on `SKILL.md` in this directory; hand the block below over before step 6 (Drive).

The leader relay `rfabric-leader-relay` reads the leaders on the user's machine and serves them to Live control in the user's browser. It only reads them.

```text
Your turn - a terminal on your machine, where the leader arms are plugged in, about 5 minutes
Why: Live control drives the robot from your leaders through the leader relay; only Live control talks to the robot.

1. Install: uv pip install 'lerobot_teleoperator_rfabricd[feetech]'
   Calibrate each leader once with lerobot-calibrate if you have not.
2. Start the relay. One leader:
   rfabric-leader-relay --teleop.type=so101_leader --teleop.port=<leader port> --teleop.id=<leader id> --origins='[https://app.rfabric.io]'
   Two leaders:
   rfabric-leader-relay --teleop.type=bi_so_leader --teleop.id=<id> --teleop.left_arm_config.port=<port> --teleop.right_arm_config.port=<port> --arms='[left,right]' --origins='[https://app.rfabric.io]'
3. It prints one line with an address and a token. First time in this browser: open https://127.0.0.1:8791/ and
   accept its certificate.
4. In Live control: "Leader arms" in the bottom bar before you drive, or in "Controls" while you drive. Paste that
   line into either field (it fills both) and choose "Pair". When the browser asks whether the page may reach this
   computer, allow it. Then "Teleoperate". The pairing stays when you stop driving and drive again.
5. Pose each leader like its follower: an arm follows once every joint is within 20 degrees (the gripper within 20 of
   its 0..100), and after any stop it waits for that match again. Leader arms move the robot only while the
   "Leader arms" tab is chosen; in "Manual" they stay paired and send nothing. They need no
   hold, also when this robot asks for one: press Esc before you let go of them.

Bring back: tell me when the leaders are paired (keep the token to yourself), or the message on screen.
Then I: follow the session.
```

- When pairing fails, Live control says what to do. "The leader relay did not answer": start it, or choose "Open the relay's page" and accept the certificate. "The browser blocks the leader relay": allow it in the browser's settings for the page. "The leader relay refused": the token changes with each start of the relay, `--origins` must name the page's address, and only one window can be paired.
- Live control refuses a leader that does not match the robot (one leader on a bimanual robot, a joint name that differs) and names the mismatch.
- Taking control puts every model on standby. When somebody switched one on again beside the operator, leader arms never take an arm over from it: take it first with a key, stick or jog command, or "Take over" under "Action groups" in "Controls", then match the pose.
- Esc, the latency lock and the stop test apply to leader input as to every input. Holding Space does not: the pose match starts a leader arm, also when `deadmanRequired` is true. The speed setting does not: the robot embodiment's `maxRate` bounds it.
