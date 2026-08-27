# AEGIS Offline Demo — Design Direction

## Three stylistic approaches

### Theme Name: Tactical Observatory
Very dark command-room interface with amber hazard signals, cool cyan telemetry, and disciplined information density. Feels operational, credible, and built for a high-stakes live demo.

**Probability:** 0.07

### Theme Name: Field Manual / Paper Circuit
Warm off-white surfaces, ink typography, red annotation marks, and technical diagram motifs. Feels human, editorial, and more approachable than a typical control room.

**Probability:** 0.03

### Theme Name: Signal Afterglow
Deep navy interface with restrained electric blue, green, and orange signals, combining edge-compute clarity with a subtle night-shift atmosphere. Feels modern without becoming decorative cyberpunk.

**Probability:** 0.08

## Chosen approach: Tactical Observatory

### Design Movement
Contemporary industrial control-room design, influenced by aviation instrument panels, emergency operations centers, and editorial data visualization. It should feel like a real responder tool rather than a generic SaaS dashboard.

### Core Principles
1. **Evidence before ornament.** Every visual emphasis corresponds to a live telemetry state, risk band, confidence value, or operator action.
2. **Asymmetric command composition.** A strong left rail establishes identity and controls while the main canvas prioritizes the risk decision and escalation history.
3. **Warm signals on cool infrastructure.** Hazard colors are reserved for meaningful changes; most of the interface stays quiet and legible.
4. **Operator confidence through explicitness.** Missing data, disabled inputs, coverage gaps, and simulated replay behavior are stated plainly.

### Color Philosophy
The base is ink-black navy with blue-grey panels to echo a dim operations room. AEGIS orange is the signature action color: it marks live incident state, playback actions, and escalation. Cyan represents measured telemetry and active connections. Green is reserved for operational/available status; crimson is reserved for critical hazard. The palette should never use color alone to communicate meaning; pair every state with a label or icon.

### Layout Paradigm
Use a persistent narrow left rail and a wide, asymmetric command canvas. The hero is a split decision surface: a large hazard score on the left and a compact rolling risk history on the right. Inputs and operator controls sit below as a deliberately dense console. Avoid a uniform grid of identical cards; give the risk surface more visual weight than supporting panels.

### Signature Elements
1. A small AEGIS shield mark built from nested chevrons, paired with a live status dot.
2. Thin “instrument tick” lines and micro-labels around gauges and timeline marks.
3. A diagonal orange incident stripe used sparingly on active states and the primary replay control.

### Interaction Philosophy
Controls should feel deliberate and reversible. Start/replay actions are high-contrast and obvious; sensor cutoffs are immediate but visibly acknowledged. Buttons respond with a small physical press, not a flashy animation. The operator always sees what changed and why.

### Animation
Use short transitions under 220ms for toggles, cards, and status changes. Let the risk score count smoothly between values and let the timeline marker glide during playback. Use a restrained pulse for the active incident dot and a brief orange flash when the risk band crosses a threshold. Respect `prefers-reduced-motion` and never animate layout dimensions.

### Typography System
Use **Space Grotesk** for display headings and score numerals, with **IBM Plex Mono** for telemetry, IDs, timestamps, sensor values, and controls. Headings are compact and uppercase with generous tracking; body copy is sentence case and short. Numerical values should be visually dominant but never oversized to the point of hiding context.

### Brand Essence
AEGIS is an offline-first multimodal disaster decision system for responders who need one defensible operational picture when conditions change fast. Personality: **vigilant, grounded, decisive**.

### Brand Voice
Headlines are terse and operational. CTAs describe the action and its consequence. Microcopy distinguishes observed evidence from model interpretation and simulation.

Example lines:
- “RISK IS RISING — CHECK THE CAUSAL SIGNALS.”
- “CUT CAMERA 02 TO TEST COVERAGE-AWARE DEGRADATION.”

### Wordmark & Logo
Use a custom shield mark made from two offset chevrons forming an “A” aperture, with a small offset square representing an edge node. The mark should work without text at favicon size and sit beside the AEGIS wordmark in the rail.

### Signature Brand Color
**AEGIS Orange — `#F36B3B`**, a controlled ember color that reads as decisive action rather than generic warning.

## Implementation reminders

- Keep all runtime behavior client-side and deterministic so the demo works with no internet or backend.
- Local video files are selected through the browser and represented as object URLs; no media files are bundled into the deployment.
- The replay is explicitly labeled as a deterministic evidence adapter, not a real fire-propagation predictor.
- Preserve explicit UNKNOWN / NO DATA behavior when all inputs are disabled.
- Do not expose the five benchmark scenarios in the judge-facing UI.
- Add the chosen design reminder at the top of every custom CSS/component/page file.
- The website must remain usable at projector width and at a narrow laptop width.
