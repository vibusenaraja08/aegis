# AEGIS Version 2 — Handoff Status

## Completed implementation

| Version 2 capability | Delivered implementation |
|---|---|
| Four camera slots | `CAM-01` through `CAM-04`, each mapped to a named building zone and supported by one-at-a-time local clip attachment plus simultaneous muted wall previews for attached clips. |
| Location-aware command | Six-zone topology (`ENTRY`, `LOBBY`, `CORRIDOR_A`, `KITCHEN`, `STAIRWELL_B`, `EXIT`), interactive zone map, camera association, risk/coverage/people display, and dynamic route costs. |
| Risk-aware routing | Critical zones are excluded; uncertainty/coverage gaps increase route cost and produce `PARTIAL`; blocked topology returns `NO_SAFE_ROUTE`. |
| Local vision resilience | Preferred local YOLO11n plus tracking/canonicalization; browser-local MediaPipe EfficientDet-Lite2 resilience path; confirmation-only stable person registry and last-seen retention. |
| Persistent local incidents | Atomic JSON incident store records snapshots, durable alerts, acknowledgements, lifecycle changes, audit entries, and self-contained evidence exports. |
| Reliability proof | Camera cutoff drives a 0% coverage gap. A controlled AIR-07 stream pause marks it `STALE`, excludes it from fusion, and degrades confidence explicitly. |
| Desktop support | Windows-safe Electron development launcher plus packaged-mode server startup with writable user-data runtime root and unpacked worker/model asset paths. |
| Documentation | Version 2 README includes PowerShell start commands, reproducible judge demo, architecture, evidence locations, reset steps, and limitations. |

## Verified locally

| Gate | Result |
|---|---|
| `pnpm check` | Passed |
| `pnpm test` | Passed — **35 tests** in **8 test files** |
| `pnpm build` | Passed |
| `pnpm desktop:build` | Passed for Linux unpacked Electron output |
| Production local server | Passed at a compiled `NODE_ENV=production` server on port 3181 |
| Browser proof | Verified controlled Corridor A reroute, camera-cutoff coverage alert, durable acknowledgement across page reload, and AIR-07 stale-stream isolation |

## Handoff boundary

The source project is the Windows deliverable. Use `pnpm install`, `pnpm approve-builds`, `pnpm rebuild`, and `pnpm desktop` from PowerShell. A Linux sandbox can validate source, production server, and Linux Electron packaging, but cannot finish a Windows executable packaging pass because its environment does not include Wine. This does not affect the verified Windows-safe source launcher.

The project remains a local demonstration and decision-support prototype. Do not describe it as connected to real RTSP/DVR/fire-panel hardware, dispatch systems, certified sensors, or guaranteed-safe evacuation routing.
