# Refinement UI Verification

At 1440x900, the header now exposes FULLSCREEN and EXIT together, while the risk/history panels retain the dark navy, cyan, amber, and ember-orange reference language. The camera workspace and live Person triage panel sit beside each other; the sensor bank follows as a full-width evidence band.

At 1024x768, the topbar reflows without clipping: the incident identifier remains readable, FULLSCREEN and EXIT remain visible, and the reference-style shell retains its left navigation. The camera workspace and triage panel continue below the risk summary in the scrollable page. Local video attachment cannot be injected into the automated preview, so person-box motion and the kitchen smoke/fire overlays are validated by pure timestamp tests and remain a manual laptop rehearsal step with the supplied clip.

## Final refinement pass

The final desktop preview shows the FULLSCREEN and EXIT controls in the top-right operator toolbar, the dark reference palette, and the camera workspace with the Kitchen / smoke → fire profile selector beside the Attach clip action. The live Person triage column is adjacent to the camera workspace and contains no diagnosis text.

The 1024px preview keeps the header legible, preserves the profile selector and operator actions, and leaves the camera/triage/sensor sections in the scrollable composition. The engine tests now cover no phantom people from unloaded profiles, stable IDs, moving coordinates, danger thresholds, kitchen smoke-first/fire-later thresholds, and fullscreen label state.

## Active expanded-mode verification

Captured `/?expanded=1&fixture=1` at 1440×1000. The FULLSCREEN control is active as the in-page expanded mode and displays WINDOW; the browser chrome is not controlled by the app, while the AEGIS rail/footer/status band remains visible in the page. The preview fixture populates CAM-01 with a deterministic tracked person row showing only stable ID, priority rank, danger percentage, attention state when applicable, and deployment control. The camera workspace, live notifications, sensor bank, replay console, evidence inventory, and route card remain navigable in one continuous operator surface.
