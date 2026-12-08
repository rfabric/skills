# Simulation image

Read this when the user chose "Simulation image of their own" in `SKILL.md`: their task needs a simulation program of its own and they register the profile by hand. It carries step 2 (build and push) and the profile body for step 3. In a connected repository a `simulation` entry of rfabric.yaml does all of this instead (`SKILL.md`, Decisions).

## What the image must contain

| Part | What it is | Who provides it |
| --- | --- | --- |
| Simulation runtime | the `rfabric-simulation` library and its command `rfabric-simulation` (`run`, `probe`, `describe`): probes, simulated clock, both transports, evidence (video, recording, replay archive), fault intake | rFabric: in every platform simulation image |
| Simulation program | a Python class of the `SimulationProgram` contract (`rfabric_simulation.program`) with `load`, `reset`, `step`, `truth`, `apply_fault`, `evidence_frame`, `sim_time_ns` and `close`: it loads the world, advances one control step per action and reports ground truth. The default simulation program `rfabric_simulation.default:DefaultProgram` is a base class to extend | the user |
| Engine | MuJoCo, Gazebo or Isaac Sim with its rendering and video tools, and ROS 2 | rFabric: the platform simulation image of that engine, `rfabric-simulation-<adapter>` |

The image is built `FROM` the platform simulation image of the chosen engine, so the Dockerfile only adds the program and its Python dependencies, and names the program in `RFABRIC_SIMULATION_PROGRAM`: `rfabric-simulation run` (the image's default command) and `rfabric-simulation describe` then use it. Each attempt gets the scenario and its case parameters under `/inputs` and the staged sim assets under `/inputs/sim-assets`, so neither the scene nor the model weights belong in the image. Put only code in it; an image that carries anything confidential belongs in a private registry.

## Where to push it

The rule per pool and task type is in `compute-setup` (Container registry access). For a simulation image:

| Pool that runs the attempts | Push the image to |
| --- | --- |
| rFabric's pools and connected pools (the user's AWS account or Google Cloud project) | Amazon ECR or Google Artifact Registry, with that account or project connected as a container registry the workspace can use (`compute-setup`). The registry's cloud and the pool's cloud do not need to match. An image on any other registry host must be publicly readable |
| Self-hosted pools | rFabric's registry (`ws/<workspace id in lower case>/`), where rFabric signs the attempt in, or any other registry, which rFabric issues no sign-in for: a worker in a container pulls with a plain `auths` entry in the Docker configuration mounted read-only into it with `DOCKER_CONFIG` (a `docker login` on the host does not reach it); a worker run as a process on the host pulls with the Docker configuration of the user it runs as (`compute-setup`, Private images on a self-hosted pool) |
| Local Docker | any registry Docker on that host can pull from: the host's own `docker login` decides, so the user runs `docker login <registry>` once as the user the worker runs as |

For a private image on rFabric's pools and connected pools, recommend Amazon ECR or Google Artifact Registry, and connect it through `compute-setup` before the first launch.

## Build and push the image

Fill in every value first. `<platform simulation image>` is the `simulation` `image` of the platform profile chosen in step 1 of `SKILL.md`: it is already pinned by digest. `<ADAPTER>` is the engine in capitals with `-` as `_` (`MUJOCO`, `GAZEBO`, `ISAAC_SIM`). `<module>` and `<Class>` are the user's program file and class. With a shell, run the commands of the block yourself after the user approves; without one, hand the block over. Before the registry sign-in of step 4, show which account the cloud CLI is signed in to (`aws sts get-caller-identity`, `gcloud config list account project`) and let the user confirm it is the right one.

```text
Your turn - your terminal, with Docker, the rfabric CLI signed in, and your container registry
Why: rFabric runs your simulation program from an image you own. It pins the image by digest, so every run uses exactly these bytes.
Who: someone with Docker (buildx) and push rights on the registry.

1. Let Docker pull rFabric's platform images (once per machine), then check the platform simulation image:
     rfabric auth configure-docker
     docker pull --platform linux/amd64 <platform simulation image>

2. Put this Dockerfile beside your program (<module>.py) and its requirements.txt:

   ARG RFABRIC_SIMULATION_<ADAPTER>_IMAGE
   FROM ${RFABRIC_SIMULATION_<ADAPTER>_IMAGE}
   COPY requirements.txt /opt/simulation/requirements.txt
   RUN pip install --no-cache-dir -r /opt/simulation/requirements.txt
   COPY <module>.py /opt/simulation/
   ENV PYTHONPATH=/opt/simulation:${PYTHONPATH} \
       RFABRIC_SIMULATION_PROGRAM=<module>:<Class>
   RUN rfabric-simulation describe

3. Sign in to your registry.
   Amazon ECR:
     aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
   Google Artifact Registry:
     gcloud auth configure-docker <location>-docker.pkg.dev

4. Build for the pool's machines and push:
     docker buildx build --platform linux/amd64 --provenance=false --sbom=false --push \
       --build-arg RFABRIC_SIMULATION_<ADAPTER>_IMAGE=<platform simulation image> \
       -t <registry>/<repository>:<tag> .

5. Read the digest:
     docker buildx imagetools inspect <registry>/<repository>:<tag>
   Copy the line "Digest: sha256:...".

6. Print what the image declares:
     docker run --rm --platform linux/amd64 <registry>/<repository>:<tag> rfabric-simulation describe

Creates: one image in your registry, and the Docker credential helper docker-credential-rfabric on your machine. rFabric gets no access from this step; a private registry is connected separately.
Undo: delete the image tag in your registry. Do that only when no published profile pins its digest.
Bring back: <registry>/<repository>@sha256:<digest> and the JSON that step 6 printed.
Then I: register the adapter profile with that digest and continue with step 3.
```

Notes for filling it in:

- The last `RUN` line loads the program at build time, so a missing dependency or a wrong `RFABRIC_SIMULATION_PROGRAM` fails the build and not the first attempt. The image runs as user 10001, which owns the platform image's virtual environment, so `pip install` needs no `USER root`.
- Isaac Sim: the platform image is `linux/amd64` only, about 30 GB, and its Python is `/isaac-sim/python.sh`: install with `/isaac-sim/python.sh -m pip` under `USER root`, then return to `USER 10001:10001`. It runs only on a machine with an NVIDIA RTX GPU.
- `--platform`: rFabric's simulation pools run `linux/amd64`. For a pool of ARM machines build `linux/arm64` too (Gazebo and MuJoCo only); an image without a variant for the pool's platform is refused at launch with `image_platform_mismatch`.
- The ECR repository must exist before the push (`aws ecr create-repository --repository-name <repository> --region <region>`).
- Leave out the COPY and pip lines for the requirements file when the program needs no package beyond what the platform image carries.
- A pull of the platform simulation image refused with `denied` or `unauthorized`: Docker has no rFabric sign-in. Run `rfabric auth status`, set a workspace when none is configured (`rfabric config set workspace <workspace>`: the helper signs in for it), then step 1 again.
- The exact signatures of the program contract are in the library the image carries: `docker run --rm <platform simulation image> python -c "import rfabric_simulation.program as p; help(p.SimulationProgram)"`.

## After the push

1. Check the reference has the form `<registry>/<repository>@sha256:<64 hex>`. A tag is refused at publish with `image_not_pinned`.
2. Read the declaration step 6 printed: `kind` is `simulation`, and its `simulation` holds `programs`, `adapter` (the engine) and `capabilities`.
   - `capabilities` with empty `programs` and `transports`: the program declares nothing. Leave `capabilities` out of the profile `spec`; rFabric then skips the format, embodiment and mission checks when a scenario is published, and a scenario the program cannot run fails at run time instead.
   - otherwise: use `capabilities` as the profile's `capabilities`. The profile's `transport` must be one of its `transports`, and its `adapter` the declared engine.
3. Register the profile (below), publish it (`SKILL.md` step 4).
4. rFabric first reads the image at a suite preflight: `sim-suites.preflight` lists it in `imageChecks` with `role` `simulation`, or reports a blocker (`container_registry_not_connected`, `image_access_denied`, `image_not_found`, `image_platform_mismatch`). That step is in `simulation-suite`; tell the user the image is unproven until then.

## Profile body

Two ways, same result:

- Clone the platform profile (`sim-adapter-profiles.clone`), then send the whole `spec` back through `sim-adapter-profiles.update` with the `simulation` `image` replaced and `capabilities` set or removed as above. The profile keeps the platform profile's slug.
- For a slug of its own: `sim-adapter-profiles.create` with the body below. Every command under `missionInterface` and every probe is run by rFabric inside the containers; the values shown are the runtime's own commands.

```json
{
  "workspaceId": "wks_...",
  "slug": "warehouse-sim",
  "name": "Warehouse simulation",
  "adapter": "mujoco",
  "adapterVersion": "warehouse-sim-1.0.0",
  "realTimeFactorMax": 2,
  "spec": {
    "scenarioMode": "mission",
    "pollIntervalS": 0.5,
    "clockStallS": 30,
    "statusFailuresMax": 3,
    "deadlines": { "SIMULATION_READY": 180, "AUTONOMY_READY": 60, "WARMED": 60 },
    "preflight": { "minDiskFreeGb": 5, "minMemoryGb": 4 },
    "transport": { "profile": "policy-bridge/1", "actionTimeoutS": 10 },
    "missionInterface": {
      "profile": "exec-json-v1",
      "name": "rfabric-policy",
      "timeoutS": 15,
      "readiness": { "cmd": ["rfabric-policy", "readiness"] },
      "start": { "cmd": ["rfabric-policy", "start", "--mission-id", "{mission_id}"] },
      "status": { "cmd": ["rfabric-policy", "status", "--mission-id", "{mission_id}"] },
      "cancel": { "cmd": ["rfabric-policy", "cancel", "--mission-id", "{mission_id}"] }
    },
    "simulation": {
      "image": "<registry>/<repository>@sha256:<digest>",
      "argv": ["rfabric-simulation", "run"],
      "resources": { "vcpu": 2, "memoryMiB": 4096 },
      "gpus": 0,
      "readyTimeoutS": 120,
      "finalizeTimeoutS": 180,
      "clockProbe": ["rfabric-simulation", "probe", "clock"],
      "readyProbe": ["rfabric-simulation", "probe", "ready"],
      "variationArgv": ["rfabric-simulation", "probe", "variation"],
      "groundTruthProbe": ["rfabric-simulation", "probe", "truth"],
      "finalizeArgv": ["rfabric-simulation", "probe", "finalize"]
    },
    "autonomy": { "resources": { "vcpu": 1, "memoryMiB": 1024 } }
  }
}
```

- `adapter` is the engine the program runs on: `gazebo`, `mujoco` or `isaac-sim`.
- `missionInterface` is how rFabric drives the candidate: four commands that each print one JSON object. `rfabric-policy` implements them for a candidate built on the platform policy image (a `Policy` under the entry point group `rfabric_policy.policies`; `artifact-build` covers packaging it).
- `deadlines` are seconds allowed per stage of an attempt; raise `SIMULATION_READY` for a slow-starting engine.
- `clockStallS` must be greater than `actionTimeoutS`; a candidate that loads a large model needs both raised.
- Size `resources` to what the program measured; `simulation` plus `autonomy` is what one machine must offer.
