# AEGIS Version 2 — Release Validation Record

## Source package validation

The clean release source folder was freshly dependency-installed with `pnpm install --ignore-scripts` and then validated locally using the following commands:

| Command | Result |
|---|---|
| `pnpm check` | Passed — strict TypeScript compilation produced no errors. |
| `pnpm test` | Passed — **35 tests** across **8 test files**. |
| `pnpm build` | Passed — Vite client build and Node server bundle completed successfully. |
| `pnpm desktop:build` | Passed for the Linux `--dir` Electron package used to inspect desktop packaging structure. |
| Production server test | Passed — compiled server successfully rendered the full Version 2 UI at `NODE_ENV=production`. |
| Browser proof | Passed — verified hazard reroute, camera cutoff to zero coverage, durable alert acknowledgement after reload, and stale AIR-07 stream isolation. |

The build emits a Vite advisory that the client JavaScript chunk exceeds 500 kB after minification. This is a performance optimisation advisory, **not** a build failure.

## Windows packaging note

The source-based Windows desktop workflow is the supported handoff method:

```powershell
pnpm install
pnpm approve-builds
pnpm rebuild
pnpm desktop
```

The Electron launch script contains a Windows-specific `cmd.exe` path to avoid the previously observed `spawn EINVAL` problem. A cross-platform attempt to package a Windows executable from this Linux sandbox could not complete because the sandbox lacks **Wine**, which the packaging tool requires for Windows resource/signing steps. This does not affect source validation, production-server validation, or the intended PowerShell launcher workflow.

## Scope boundary

The implemented system is an **offline decision-support prototype**. Its test controls are labelled; the pathfinding map and local sensor stream are simulated command inputs. It must not be represented as live RTSP/fire-panel integration, certified hardware telemetry, autonomous dispatch, or a guaranteed-safe evacuation system.
