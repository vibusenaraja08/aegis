# AEGIS Model Mapping

The supplied archive contains the canonical Python implementation under `reference/python_aegis/`. The runnable demo backend uses a TypeScript port under `server/aegis/` so the React dashboard, local development server, and production build run from one Node process. The Python modules are preserved unchanged as an auditable reference; they are not silently discarded.

| Supplied Python contract | New local runtime | Demo behavior |
|---|---|---|
| `reasoning/fusion.py` | `server/aegis/engine.ts` effective weight calculation | Base weights are Vision 0.40, Audio 0.15, Environment 0.30, Temporal 0.15; unavailable inputs are excluded and remaining weights renormalize |
| `decision/risk.py` | `server/aegis/engine.ts` risk calculation | `R = 100 × Σ(w_eff × E)` with LOW 0–24, MODERATE 25–49, HIGH 50–74, CRITICAL 75–100, UNKNOWN for total sensing loss |
| `reasoning/temporal.py` | `phaseAt`, `phaseProgress`, and temporal evidence in `engine.ts` | Three deterministic time windows expose baseline, cross-modal escalation, and critical escalation |
| `decision/priority.py` | `priorities` builder in `engine.ts` | Three tracked entities use hazard proximity, exposure/observation context, and current confidence to present P1/P2/P3 decision-support rows |
| `decision/routing.py` | `route` builder in `engine.ts` | Normal route, critical-zone bypass, and no-claim UNKNOWN behavior are shown in the dashboard |
| `sensors/health.py` | `SensorInput.healthState`, `modalities.inputs`, and toggle mutations | Disabled sensors become OFFLINE with reliability 0 and are excluded from fusion |
| `perception/vision.py` + `perception/tracking.py` | Camera replay evidence in `engine.ts` | Multiple cameras emit time-varying fire/smoke confidence and tracked-person counts; selected local clips are previewed in the browser |
| `scenarios/escalation.py` | Replay phases plus `demo.advance` | The judge-facing UI uses one coherent escalation story rather than five benchmark buttons |
| `scenarios/modality_failure.py` | Camera/sensor toggle controls | Individual cutoffs demonstrate coverage gaps and degraded fusion; all cutoffs produce UNKNOWN |
| `backend/api.py` | `server/routers.ts` | Typed procedures expose decision, replay transport, per-input toggles, and local media metadata operations |

## Formula boundaries

The TypeScript engine intentionally ports the **decision semantics**, not the original Python model runtime or heavyweight optional model dependencies. It uses deterministic replay profiles to make the hackathon demo reproducible. A real YOLO/ByteTrack/YAMNet inference adapter can be connected later by replacing the camera and audio evidence providers while retaining the same fusion and decision interfaces.

The supplied Python API’s original scenario endpoints remain available in `reference/python_aegis/backend/api.py` for comparison. They are not exposed in the judge-facing dashboard so the demo has one narrative and does not force a judge to understand five disconnected scenarios.

Parity is executable, not only descriptive. `reference/capture_python_contract.py` runs the preserved Python fusion, priority, routing, and scenario implementations and writes `reference/python_reference_outputs.json`. `server/aegis/parity.test.ts` consumes that captured file and compares the TypeScript helpers against the real reference outputs for locked fusion values, missing-data renormalization, priority scores and bands, route safety states, ordering, network autonomy, and escalation progression. The deterministic replay’s phase values are intentionally different from the Python scenario’s raw model values, but the tested observable contracts are preserved.

## Local ownership and safety

The TypeScript controller is in-memory by design. It never uploads CCTV bytes. The browser holds a selected local video as an object URL and sends only safe metadata to the local backend. When an input is disabled, the engine does not treat it as zero evidence; it removes the input from effective fusion and surfaces the loss explicitly. When every input is disabled, the engine emits UNKNOWN / NO DATA and the route panel refuses to claim safety.
