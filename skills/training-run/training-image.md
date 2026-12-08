# Training image

Read this for step 2 of `SKILL.md`, when no LaunchTemplate with the wanted image exists yet. It carries what a training image is, what the training command must do, where the image goes, and the block that builds and pushes it.

## What a training image is

A training image is any container image that contains the training command, pinned by digest (`<repository>@sha256:<64 hex>`). It contains no rFabric worker. Build it `FROM` the platform training image `rfabric-training`, which holds the training library (`rfabric-basics`, Images the user builds); an image on another base works too, with or without the library.

| Part | What it is | Who provides it |
| --- | --- | --- |
| Handler image | the image the compute machine starts. Its worker downloads the DatasetVersions, staged sim assets and base weights, pulls the training image, runs the template's `command` in it as a separate container, reports progress and metrics, stores checkpoints, and resumes the training command after a machine is lost | rFabric. Nothing of it is in the training image |
| Training image | the user's training code and its framework | the user |
| Training library `rfabric-training` (Python module `rfabric_training`) | run config, datasets, progress and metrics, checkpoint requests, outputs: the training protocol `training/1` | rFabric, in the platform training image `rfabric-training`. Optional: a training command may speak the training protocol itself |

The training container gets no credentials, no worker token and no access to the cloud metadata endpoint; it has internet access. The one exception: node 0 of a run with a tracker attachment gets the Weights & Biases settings and API key (`experiment-tracker.md`). Data, sim assets and base weights reach it at launch, read-only: none of them belongs in the image. The directories the training command writes to (checkpoint, output and cache) belong to the user the training container runs as, the image's `USER`. In a multi-node run every node pulls the training image itself, and the nodes share the worker's network.

## Check the training command against the library

A training command that uses the library imports it as `import rfabric_training as training`. Check the user's code against it before the build:

| The training command must | Call |
| --- | --- |
| read its parameters | `parameter(key, default, cast)`: the environment variable `TRAIN_<KEY>` (`TRAIN_BATCH_SIZE` for `batchSize`) wins over the run's parameter, which wins over the default |
| read the data (imitation learning) | `dataset_versions()`, or `lerobot_frames(columns, split="train")` for LeRobot v3 numeric columns (the image must hold `numpy` and `pyarrow` for it); a version with split labels yields only the asked split |
| read staged simulation assets (reinforcement learning) | `sim_assets_dir()` |
| report progress and metrics | `report_progress(step, total_steps=..., epoch=..., metrics=...)`: the numeric metrics become the run's metric series, and the steps feed the estimates of later launches |
| save a checkpoint when asked | create `CheckpointRequests()` before the first progress report; when `take()` is true, write the files to `checkpoint_dir()`, then `checkpoint_done(step, ...)` |
| continue after an interruption | load from `resume_dir()` when it is not `None` |
| start from a model (fine-tune) | load weights from `base_model_dir()` when `resume_dir()` is `None` |
| leave its result | write the final model to `output_dir()`, and one last checkpoint with `checkpoint_done` before exit so the run ends with a promotable Checkpoint; every file left in `output_dir()` becomes a run output, typed with `declare_output(path, type_label)` (for example `declare_output("policy.onnx", "onnx")`) |
| show rollouts and plots (optional) | `log_media(series, step, path)` for a PNG, JPEG, WebP, MP4, WAV, MP3 or OGG file; a histogram, point cloud or plot JSON document needs `media_type=` (`HISTOGRAM_MEDIA_TYPE`, `POINT_CLOUD_MEDIA_TYPE`, `PLOT_MEDIA_TYPE`) |
| tell the team about a problem (optional) | `alert(title, text, severity)`, severity `info`, `warning`, `error` or `critical`; at most 10 per run in any 60 minutes are sent |
| read run outputs of other runs (optional) | `input_run_outputs()`: each with `name`, `type_label`, `sha256` and `path`, for the ids the launch names in `inputTrainingRunOutputIds` |

A training command that misses one of these still builds; the gap shows in the run (no metrics, no checkpoint, a restart from step 0). Tell the user which rows their code lacks and let them decide.

A training command without the library does the same through the training protocol `training/1` (environment variables, progress lines on standard output, a checkpoint marker file). The README of `rfabric-training` states it; `rfabric-training describe` in the platform training image prints the protocol version.

## Where to push it

The pool's compute target decides (`compute-targets.get` with the pool's `computeTargetId`: `placement`):

| Target | Push the image to |
| --- | --- |
| `managed` (rFabric's pools) and `connected` (the user's AWS account or Google Cloud project) | Amazon ECR or Google Artifact Registry, with that account or project connected as a container registry the workspace can use (`compute-setup`, Container registry access). The image is pulled straight from that registry with a short-lived registry sign-in rFabric issues for that one run; nothing is copied. The registry's cloud and the pool's cloud do not need to match. An image on any other registry host must be publicly readable |
| `self_hosted` | rFabric's registry (`ws/<workspace id in lower case>/`), where rFabric signs the attempt in, or any other registry, which rFabric issues no sign-in for: a worker in a container pulls with a plain `auths` entry in the Docker configuration mounted read-only into it with `DOCKER_CONFIG` (a `docker login` on the host does not reach it); a worker run as a process on the host pulls with the Docker configuration of the user it runs as (`compute-setup`, Private images on a self-hosted pool) |
| local Docker | any registry Docker on that host can pull from: the host's own `docker login` decides, so the user runs `docker login <registry>` once as the user the worker runs as |

The image holds the user's training code. When that code must not be publicly readable on `managed` or `connected` pools, push it to Amazon ECR or Google Artifact Registry and connect that account or project as a container registry; say so before the build.

## Build and push the image

Fill in every value first. `<platform training image>` is `imageDigest` of `platform-images.list` with `query` `{"kind": "training"}`. `<registry>/<repository>` is the user's repository from the table above. With a shell, run the commands of the block yourself after the user approves; without one, hand the block over. Before the registry sign-in of step 3, show which account the cloud CLI is signed in to (`aws sts get-caller-identity`, `gcloud config list account project`) and let the user confirm it is the right one.

```text
Your turn - a terminal with Docker, in the directory of your training code
Why: rFabric runs your training code as a container image you own. It pins the image by digest, so every run uses exactly these bytes.
Who: someone with Docker (buildx), the rfabric CLI signed in to rFabric, and push rights on the registry.

1. Let Docker pull rFabric's platform images (once per machine):
     rfabric auth configure-docker

2. Put this Dockerfile beside your training code (train.py):

   ARG RFABRIC_TRAINING_IMAGE
   FROM ${RFABRIC_TRAINING_IMAGE}
   RUN pip install --no-cache-dir <your framework>==<version>
   COPY --chown=10001:10001 train.py /home/rfabric/train.py

3. Sign in to your registry.
   Amazon ECR:
     aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
   Google Artifact Registry:
     gcloud auth configure-docker <location>-docker.pkg.dev

4. Build for the pool's machines and push:
     docker buildx build --platform linux/amd64 --push \
       --build-arg RFABRIC_TRAINING_IMAGE=<platform training image> \
       -t <registry>/<repository>:<tag> .

5. Read the digest:
     docker buildx imagetools inspect <registry>/<repository>:<tag>
   Copy the line "Digest: sha256:...".

Creates: one image in your registry, and the Docker credential helper docker-credential-rfabric on your machine. Nothing changes in rFabric, and rFabric gets no access from this step: a private registry is connected separately.
Undo: delete the image tag in your registry. Do that only when no training configuration uses its digest.
Bring back: <registry>/<repository>@sha256:<digest>
Then I: create the training configuration with it and preview a launch, which checks that rFabric can read the image.
```

Notes for filling it in:

- The first element of the LaunchTemplate's `command` is the program the training container starts, the rest are its arguments, so the command must match the `COPY` line: `["python", "/home/rfabric/train.py"]` for this Dockerfile.
- The platform training image runs as user `10001`, which owns the virtual environment, so `pip install` needs no `USER root`. An image whose `USER` names a user or group it does not define fails the run as `invalid` with code `image_user_not_found`.
- The platform training image has no default command: the LaunchTemplate's `command` starts the training.
- A GPU pool needs the GPU build of the framework (for PyTorch, its CUDA wheels); a CPU pool the CPU build.
- `--platform`: build for the pool's machines; the platform training image has `linux/amd64` and `linux/arm64`. An image without a variant for their platform is refused at the launch with `image_platform_mismatch`.
- A training image on another base: copy `/opt/rfabric/wheels` from the platform training image and install the wheel for its Python (`pip install --no-index --find-links <directory> rfabric-training`); or leave the library out and speak the training protocol directly. Leave out step 1 and the build argument when nothing is built `FROM` the platform image.
- The ECR repository must exist before the push (`aws ecr create-repository --repository-name <repository> --region <region>`).
- For another registry, step 3 is that registry's own `docker login`. It asks for a password, so it stays with the user on every host.

## After the push

1. Check the reference has the form `<registry>/<repository>@sha256:<64 hex>`. A tag is refused with `image_not_pinned` when the LaunchTemplate is created.
2. Continue with step 3 of `SKILL.md`.
3. Nothing has pulled the image yet. On rFabric's pools and connected pools the preview's `trainingImage` check (step 4 of `SKILL.md`) reads it through the container registry and compares its platform with the pool's machines. On self-hosted and local Docker pools the check is `not_checked` and the first run proves the pull. Keep the first run small (a few steps), and tell the user so.

## Problems

| Signal | What it means | Do |
| --- | --- | --- |
| step 4 fails pulling the platform training image (`denied`, `unauthorized`, or the helper's message `rFabric registry sign-in: ...`) | Docker has no rFabric sign-in for the distribution registry: step 1 not run, the CLI not signed in or without a workspace, or the helper not on `PATH`; or the reference is not a platform image, which the sign-in never covers | run `rfabric auth status`, set a workspace when none is configured (`rfabric config set workspace <workspace>`: the helper signs in for it), then step 1 again: it prints the helper it linked and the Docker config it changed. Use `imageDigest` of `platform-images.list` exactly |
