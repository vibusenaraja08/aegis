# AEGIS Edge Responder Command — Version 2

**AEGIS Version 2** is an offline, local-first incident-command demonstration application for a hackathon presentation. It combines up to four locally attached CCTV clips, simulated local sensor telemetry, zone-level risk interpretation, risk-aware pathfinding, a durable on-device incident log, and an Electron desktop shell. It is **decision support**, not an autonomous safety system: it does not claim to predict fire spread precisely, guarantee an evacuation route, dispatch emergency services, connect to RTSP cameras, or replace trained emergency personnel.

> **Local-only design:** video bytes, vision analysis, replay state, alerts, audit events, and exported evidence remain on the laptop. The normal demonstration workflow does not need an API key, database server, login, cloud inference, or Internet connection after the project files and dependencies have been installed.

## Fast Windows start

Open **PowerShell** in the extracted `aegis_v2` folder. The first three commands are needed only after a fresh extraction or dependency change. The final command opens a dedicated Electron window instead of a browser tab.

```powershell
pnpm install
pnpm approve-builds
pnpm rebuild
pnpm desktop
```

Use **F11** or **Ctrl+Shift+F** for native fullscreen. The visible **FULLSCREEN** control requests the same expanded presentation mode. If the desktop window reports that its local engine could not start, close older AEGIS terminals/windows, then run the four commands above again from the project folder.

For browser-based development, use the following command. The terminal prints the local address; the default is usually `http://localhost:3000`.

```powershell
pnpm dev
```

To validate a fresh source copy before a presentation, run:

```powershell
pnpm check
pnpm test
pnpm build
```

## What Version 2 proves

| Capability | What actually happens locally | How to demonstrate it |
|---|---|---|
| **Four camera sources** | `CAM-01` through `CAM-04` are mapped to North Lobby, Corridor A, Kitchen, and Stairwell B. A selected local clip can be attached to each slot; attached clips render as simultaneous muted previews in the camera wall for the current app session. | Select a wall tile, choose **Attach clip**, and repeat for the remaining slots. |
| **On-device person tracking** | The preferred worker is Python/OpenCV/Ultralytics **YOLO11n** with ByteTrack-style tracking and canonical local identities. If that path fails, browser-local MediaPipe EfficientDet-Lite2 remains the resilience path. | Attach a video containing people and use the selected-feed controls. Person rows use stable first-seen IDs and retain last-known danger after people leave frame. |
| **Zone intelligence** | `zoneCommand.ts` converts camera evidence, obstruction, people, and environmental contribution into six named building zones. It explicitly associates each mapped camera with its zone. | Select zones on the building map and show camera, risk, coverage, people, and evidence. |
| **Dynamic pathfinding** | The route engine evaluates a fixed building graph and penalizes risk and uncertainty. Critical zones are excluded; degraded coverage creates a **PARTIAL** recommendation rather than a false-safe result. | Choose **Inject Corridor A hazard**. The Corridor A zone becomes critical and the entry-to-kitchen route bypasses it through Stairwell B and Exit. |
| **Coverage failure proof** | A camera cutoff changes its zone to `UNKNOWN` and `0%` coverage, degrades the route when needed, and creates a durable coverage alert. | Select a mapped zone and press **Test cutoff**. Then acknowledge the created coverage alert. |
| **Sensor freshness proof** | The deterministic local sensor simulator can mark `AIR-07` as `STALE`. A stale stream is excluded from fusion, confidence decreases, and the explanation names the stale source. | Choose **Pause AIR-07 stream**, then point out `AIR-07 (STALE)` in the risk explanation and the proven validation row. |
| **Durable incident evidence** | `server/aegis/incidentStore.ts` atomically writes incident snapshots, alerts, acknowledgements, lifecycle changes, and audit events to `data/aegis-v2-incidents.json`. | Acknowledge a real coverage alert, reload the app, and show its acknowledged state remains. Use **Export evidence** to download the self-contained JSON evidence package. |
| **Health visibility** | The Version 2 validation panel reads local-server health facts for the evidence store, camera states, sensor states, and preferred/fallback vision state. | Show the **Validation & health** card while running each controlled proof. |

## Demonstration script

Start from a clean, stable baseline. This sequence takes about four minutes and is deliberately reproducible.

| Step | Operator action | What the judges should observe | Suggested explanation |
|---:|---|---|---|
| 1 | Open `pnpm desktop`. | Electron command window; `LOCAL MODE / NO CLOUD / NO INTERNET`; four camera tiles. | “The command surface is a local desktop application. It does not require a remote dashboard during this demonstration.” |
| 2 | Select each `CAM-01`–`CAM-04` tile and use **Attach clip** to load local clips. | Each attached file appears in its mapped wall preview; the selected feed is still available below. | “Each camera has a fixed operational zone. The wall is not four copies of a mock feed: each preview is the clip attached to that slot.” |
| 3 | Show **Zone safety map** and select several zones. | Named zones show risk, camera association, coverage, and people. | “The map translates camera evidence into location-aware context rather than treating all signals as one building-wide score.” |
| 4 | Set start to Response entry, target to Kitchen, then press **Inject Corridor A hazard**. | Corridor A changes to critical; the route bypasses it through Stairwell B and Exit. | “This is a clearly labeled synthetic fault injection. It proves the graph reroutes around a known critical zone; it is not presented as a live physical emergency.” |
| 5 | Press **Test cutoff** for a mapped camera. | Zone coverage reaches 0%; the route can become partial; a durable coverage alert appears. | “Missing coverage is never declared safe. The recommendation is downgraded and the gap is recorded.” |
| 6 | Press **ACK** on the real coverage alert and reload the app. | Alert remains visible as acknowledged; the persistent-action check is proven. | “The alert acknowledgement is written to the on-device JSON audit store, not retained only in page memory.” |
| 7 | Press **Pause AIR-07 stream**. | Risk explanation names `AIR-07 (STALE)`; confidence decreases; stale-stream proof is proven. | “A stale sensor value is excluded from fusion. The application continues with remaining evidence but explicitly signals degraded confidence.” |
| 8 | Choose **Export evidence**. | A JSON file downloads, including local-server evidence, map/route calculation, and currently displayed alerts. | “This makes the test reproducible after the live demonstration without claiming the file is a certified incident record.” |

## Architecture

| Layer | Technology and responsibility |
|---|---|
| Desktop shell | Electron 36 launches the local engine and creates the browser-free AEGIS command window. |
| Client | React 19, TypeScript, Vite, Tailwind/custom CSS, TanStack Query, and tRPC React bindings. |
| Local API | Node.js, Express 4, tRPC 11, Zod validation, and TypeScript. |
| Replay and fusion | Deterministic 40-second local replay with reliability-aware vision, environmental, audio, and temporal contributions. Missing or stale inputs are excluded and weights are renormalized. |
| Vision | Preferred Python worker: OpenCV + Ultralytics YOLO11n with local tracking/canonicalisation. Resilience path: browser-local MediaPipe Tasks Vision EfficientDet-Lite2 with GPU preference and CPU fallback. |
| Zone routing | A typed offline graph (`ENTRY`, `LOBBY`, `CORRIDOR_A`, `KITCHEN`, `STAIRWELL_B`, `EXIT`) evaluated with a Dijkstra-like risk-and-coverage cost. |
| Incident persistence | Dependency-free atomic JSON store at `data/aegis-v2-incidents.json`; this avoids requiring a running MySQL/SQLite service for a portable Windows hackathon demonstration. |
| Evidence media | Local clip upload endpoint saves user-selected clips below `local-media/runtime/`. These runtime assets are intentionally excluded from the source handoff archive. |

## Local data and privacy

| Location | Content | Keep or remove? |
|---|---|---|
| `local-media/runtime/` | Copies of local clips attached during the session, for the preferred local worker. | Remove before sharing a project copy if source clips are sensitive. |
| `data/aegis-v2-incidents.json` | Current incident snapshots, alert acknowledgement timestamps, lifecycle actions, and audit events. | Keep for a demonstration audit trail; delete it to begin a fresh local evidence record. |
| Browser memory | Current page’s selected file URLs for the simultaneous camera wall. | It is intentionally temporary. Reattach clips after a browser page refresh if previews are required again. |

## Main backend procedures

The local typed API is mounted below `/api/trpc`. These endpoints are used internally by the dashboard; teams do not need to call them manually.

```text
# Existing replay controls
demo.decision                 demo.start                  demo.pause
demo.resume                   demo.stop                   demo.reset
demo.restart                  demo.seek                   demo.setRate
demo.advance                  demo.toggleCamera           demo.toggleSensor
demo.toggleSensorStale        demo.loadMedia              demo.retryVision

# Version 2 persistent incident workflows
incident.summary              incident.alerts              incident.audit
incident.health               incident.acknowledgeAlert    incident.transition
incident.addNote              incident.exportEvidence
```

## Validation status

The repository contains automated coverage for replay phases, four-camera topology, camera cutoff behavior, stale sensor-stream isolation, local incident persistence and acknowledgement, route rerouting around critical Corridor A, partial routing through degraded coverage, no-safe-route behavior, browser-local tracking rules, and existing UI helper logic.

```powershell
pnpm check     # strict TypeScript validation
pnpm test      # Vitest regression suite
pnpm build     # production client and server bundle
```

At the Version 2 handoff, these commands pass with **35 tests** across **8 test files**. Build output may show a client chunk-size advisory; it is a performance optimisation notice, not a test or build failure.

## Accurate limitations

AEGIS is a laptop-scale incident-command **prototype**. It does not connect to physical RTSP cameras, CCTV DVRs, fire panels, emergency dispatch systems, or certified sensor hardware. Its sensor values are deterministic local simulation data; the **Pause AIR-07 stream** button is a controlled freshness failure, not a real sensor disconnection. The supplied camera clips and object URLs are local session inputs, not a persistent video management system.

Person detection quality depends on the clip, camera angle, lighting, occlusion, codecs, local Python packages, and available compute. The local browser fallback keeps the interface usable if the preferred YOLO worker fails, but it is not a guarantee of correct detection in every video. The risk score and route are decision-support calculations for the declared test map; they must not be interpreted as verified physical fire propagation, live evacuation clearance, or a guaranteed safe route.

## Important files

| File | Purpose |
|---|---|
| `client/src/pages/Home.tsx` | Main dashboard, selected-feed video ingestion, local browser vision, and replay controls. |
| `client/src/components/CommandCenterV2.tsx` | Four-camera wall, building map, route planner, persistent alert UI, lifecycle controls, health proof, and evidence export. |
| `client/src/lib/zoneCommand.ts` | Offline zone model, camera-to-zone mapping, risk state derivation, and route calculation. |
| `server/aegis/engine.ts` | Typed evidence model, sensor simulator, fusion, risk bands, and stale-stream exclusion. |
| `server/aegis/controller.ts` | Replay control, local person tracking lifecycle, camera/sensor fault controls, and local media analysis orchestration. |
| `server/aegis/incidentStore.ts` | Atomic JSON incident/audit/alert persistence and health summary. |
| `server/routers.ts` | Typed API procedures for replay and Version 2 incident workflows. |
| `desktop/main.cjs` | Windows-safe Electron desktop launcher and fullscreen shortcuts. |
| `client/src/lib/zoneCommand.test.ts` | Route and camera-zone mapping verification. |
| `server/aegis/incidentStore.test.ts` | Persistent local incident workflow verification. |

## Resetting a demo

To begin a new clean demonstration, close AEGIS and delete these two local runtime locations from PowerShell:

```powershell
Remove-Item -Recurse -Force .\local-media\runtime -ErrorAction SilentlyContinue
Remove-Item -Force .\data\aegis-v2-incidents.json -ErrorAction SilentlyContinue
```

Then launch `pnpm desktop` again. The project will recreate required local folders on demand.
