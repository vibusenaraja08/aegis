/* AEGIS Tactical Observatory — deterministic local decision engine. */

export type RiskBand = "LOW" | "MODERATE" | "HIGH" | "CRITICAL" | "UNKNOWN";
export type HealthState = "AVAILABLE" | "DEGRADED" | "STALE" | "OFFLINE" | "NOT_LOADED";
export type ReplayStatus = "idle" | "playing" | "paused" | "stopped";

export type CameraProfile = "kitchen_flashover" | "living_room_flash" | "generic";
export type TrackStatus = "TRACKED" | "LAST_SEEN";
export type VisionStatus = "NO_VIDEO" | "PROFILE_ONLY" | "QUEUED" | "PROCESSING" | "READY" | "FAILED";
export type TrackBox = { id: string; label: "PERSON"; x: number; y: number; width: number; height: number; confidence: number; status?: TrackStatus; lastSeenAt?: number };

export type CameraInput = {
  id: string;
  label: string;
  zoneId: string;
  fileName: string | null;
  mimeType: string | null;
  size: number | null;
  localPath: string | null;
  loaded: boolean;
  visionStatus: VisionStatus;
  visionMessage: string;
  visionModel: string | null;
  enabled: boolean;
  healthState: HealthState;
  currentTime: number;
  duration: number;
  videoProfile: CameraProfile;
  fireConfidence: number;
  smokeConfidence: number;
  obstructionConfidence: number;
  people: number;
  tracks: TrackBox[];
};

export type SensorCategory = "temperature" | "smoke_gas" | "vibration" | "audio";
export type SensorInput = {
  id: string;
  label: string;
  category: SensorCategory;
  zoneId: string;
  unit: string;
  enabled: boolean;
  /** True when the local simulator intentionally pauses a stream; stale values are excluded from fusion. */
  stale?: boolean;
  healthState: HealthState;
  value: number;
  reliability: number;
  baseline: number;
  escalation: number;
  critical: number;
};

export type ReplayState = {
  incidentId: string;
  zoneId: string;
  status: ReplayStatus;
  currentTime: number;
  duration: number;
  playbackRate: number;
  phase: 1 | 2 | 3;
  phaseLabel: string;
  cameraInputs: CameraInput[];
  sensorInputs: SensorInput[];
  previousScore: number | null;
  lastAction: string;
};

export type DecisionSnapshot = {
  replay: ReplayState;
  risk: {
    score: number | null;
    band: RiskBand;
    confidence: number;
    dataStatus: "SUFFICIENT" | "DEGRADED" | "UNKNOWN";
    explanation: string;
    modalityContributions: Record<string, number>;
    dominantContributors: string[];
    previousScore: number | null;
    delta: number | null;
  };
  modalities: {
    overall: string;
    activeCount: number;
    totalCount: number;
    coverageGap: boolean;
    inputs: Array<{
      id: string;
      label: string;
      category: string;
      zoneId: string;
      value: number | null;
      unit: string;
      healthState: HealthState;
      reliability: number;
      enabled: boolean;
      note: string;
    }>;
  };
  incident: {
    state: string;
    temporalScore: number;
    activeHazards: string[];
    affectedZones: string[];
  };
  priorities: Array<{
    id: string;
    band: "P1" | "P2" | "P3" | "UNKNOWN";
    score: number | null;
    reason: string;
    location: string;
    confidence: number | null;
  }>;
  route: {
    status: "SAFE" | "PARTIAL" | "NO_SAFE_ROUTE" | "UNKNOWN";
    waypoints: string[];
    peakHazard: number | null;
    uncertainty: number;
    explanation: string;
  };
  riskHistory: Array<{ time: number; score: number | null; phase: number }>;
};

const BASE_WEIGHTS: Record<string, number> = { vision: 0.4, audio: 0.15, environment: 0.3, temporal: 0.15 };

function clamp(value: number, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

function phaseAt(seconds: number): 1 | 2 | 3 {
  if (seconds < 12) return 1;
  if (seconds < 24) return 2;
  return 3;
}

function phaseLabel(phase: 1 | 2 | 3) {
  return phase === 1 ? "BASELINE" : phase === 2 ? "ESCALATION" : "CRITICAL";
}

function phaseProgress(seconds: number) {
  if (seconds < 12) return clamp(seconds / 12);
  if (seconds < 24) return clamp((seconds - 12) / 12);
  return clamp((seconds - 24) / 16);
}

function interpolate(seconds: number, baseline: number, escalation: number, critical: number) {
  const phase = phaseAt(seconds);
  const progress = phaseProgress(seconds);
  if (phase === 1) return baseline * (0.88 + 0.12 * progress);
  if (phase === 2) return escalation * (0.8 + 0.2 * progress);
  return critical * (0.9 + 0.1 * progress);
}

export function makeInitialState(): ReplayState {
  return {
    incidentId: "INC-26-0826-A",
    zoneId: "SECTOR-C",
    status: "idle",
    currentTime: 0,
    duration: 40,
    playbackRate: 1,
    phase: 1,
    phaseLabel: "BASELINE",
    previousScore: null,
    lastAction: "System ready. Awaiting local replay input.",
    cameraInputs: [
      { id: "CAM-01", label: "North atrium", zoneId: "SECTOR-C", fileName: null, mimeType: null, size: null, localPath: null, loaded: false, visionStatus: "NO_VIDEO", visionMessage: "Awaiting a local clip.", visionModel: null, enabled: true, healthState: "NOT_LOADED", currentTime: 0, duration: 40, videoProfile: "kitchen_flashover", fireConfidence: 0, smokeConfidence: 0, obstructionConfidence: 0, people: 0, tracks: [] },
      { id: "CAM-02", label: "Service corridor", zoneId: "SECTOR-C", fileName: null, mimeType: null, size: null, localPath: null, loaded: false, visionStatus: "NO_VIDEO", visionMessage: "Awaiting a local clip.", visionModel: null, enabled: true, healthState: "NOT_LOADED", currentTime: 0, duration: 40, videoProfile: "living_room_flash", fireConfidence: 0, smokeConfidence: 0, obstructionConfidence: 0, people: 0, tracks: [] },
      { id: "CAM-03", label: "Kitchen sector", zoneId: "KITCHEN", fileName: null, mimeType: null, size: null, localPath: null, loaded: false, visionStatus: "NO_VIDEO", visionMessage: "Awaiting a local clip.", visionModel: null, enabled: true, healthState: "NOT_LOADED", currentTime: 0, duration: 40, videoProfile: "generic", fireConfidence: 0, smokeConfidence: 0, obstructionConfidence: 0, people: 0, tracks: [] },
      { id: "CAM-04", label: "Stairwell B", zoneId: "STAIRWELL-B", fileName: null, mimeType: null, size: null, localPath: null, loaded: false, visionStatus: "NO_VIDEO", visionMessage: "Awaiting a local clip.", visionModel: null, enabled: true, healthState: "NOT_LOADED", currentTime: 0, duration: 40, videoProfile: "generic", fireConfidence: 0, smokeConfidence: 0, obstructionConfidence: 0, people: 0, tracks: [] },
    ],
    sensorInputs: [
      { id: "THERM-02", label: "Ambient temperature", category: "temperature", zoneId: "SECTOR-C", unit: "°C", enabled: true, healthState: "AVAILABLE", value: 28, reliability: 0.94, baseline: 28, escalation: 58, critical: 102 },
      { id: "THERM-03", label: "Server room temperature", category: "temperature", zoneId: "SECTOR-C", unit: "°C", enabled: true, healthState: "AVAILABLE", value: 29, reliability: 0.91, baseline: 29, escalation: 62, critical: 108 },
      { id: "AIR-07", label: "CO / smoke channel", category: "smoke_gas", zoneId: "SECTOR-C", unit: "ppm CO", enabled: true, healthState: "AVAILABLE", value: 24, reliability: 0.89, baseline: 24, escalation: 142, critical: 294 },
      { id: "AIR-08", label: "Particulate channel", category: "smoke_gas", zoneId: "SECTOR-B", unit: "µg/m³", enabled: true, healthState: "AVAILABLE", value: 18, reliability: 0.86, baseline: 18, escalation: 118, critical: 260 },
      { id: "SEISM-03", label: "Structural vibration", category: "vibration", zoneId: "SECTOR-C", unit: "g RMS", enabled: true, healthState: "AVAILABLE", value: 0.08, reliability: 0.83, baseline: 0.08, escalation: 0.31, critical: 0.68 },
      { id: "MIC-02", label: "Acoustic event channel", category: "audio", zoneId: "SECTOR-C", unit: "confidence", enabled: true, healthState: "AVAILABLE", value: 0.18, reliability: 0.78, baseline: 0.18, escalation: 0.56, critical: 0.81 },
    ],
  };
}

export function videoProfileSignals(profile: CameraProfile, seconds: number) {
  if (profile === "kitchen_flashover") {
    const smoke = seconds < 4 ? interpolate(seconds, 0.08, 0.12, 0.12) : seconds < 14 ? interpolate(seconds, 0.16, 0.48, 0.48) : seconds < 24 ? interpolate(seconds, 0.5, 0.82, 0.82) : clamp(0.92 + (seconds - 24) / 16 * 0.08);
    const fire = seconds < 14 ? interpolate(seconds, 0.01, 0.06, 0.06) : seconds < 24 ? interpolate(seconds, 0.12, 0.82, 0.82) : clamp(0.91 + (seconds - 24) / 16 * 0.09);
    const obstruction = seconds < 24 ? 0 : clamp((seconds - 24) / 4);
    const tracks: TrackBox[] = obstruction > 0.82 ? [] : [
      { id: "P-001", label: "PERSON", x: 18 + Math.min(22, seconds * 0.72), y: 35 + Math.sin(seconds / 3) * 2.5, width: 12, height: 36, confidence: Number((0.93 * (1 - obstruction * 0.55)).toFixed(2)) },
      ...(seconds >= 8 ? [{ id: "P-002", label: "PERSON" as const, x: 43 - Math.min(18, (seconds - 8) * 0.9), y: 49 + Math.cos(seconds / 4) * 2, width: 12, height: 30, confidence: Number((0.9 * (1 - obstruction * 0.55)).toFixed(2)) }] : []),
    ];
    return { fire, smoke, obstruction, tracks };
  }
  if (profile === "living_room_flash") {
    const smoke = seconds < 17 ? 0.03 : clamp(0.16 + (seconds - 17) / 10 * 0.8);
    const fire = seconds < 17 ? 0.02 : clamp(0.38 + (seconds - 17) / 7 * 0.58);
    const obstruction = seconds < 18 ? 0 : clamp((seconds - 18) / 10);
    const tracks: TrackBox[] = obstruction > 0.9 ? [] : [
      { id: "P-101", label: "PERSON", x: 67 - Math.min(24, Math.max(0, seconds - 1) * 0.78), y: 37 + Math.sin(seconds / 2.8) * 2, width: 13, height: 37, confidence: Number((0.94 * (1 - obstruction * 0.65)).toFixed(2)) },
      ...(seconds >= 9 ? [{ id: "P-102", label: "PERSON" as const, x: 53 + Math.min(20, (seconds - 9) * 0.72), y: 35 + Math.cos(seconds / 3.5) * 2.4, width: 13, height: 39, confidence: Number((0.91 * (1 - obstruction * 0.65)).toFixed(2)) }] : []),
    ];
    return { fire, smoke, obstruction, tracks };
  }
  const fire = interpolate(seconds, 0.12, 0.58, 0.94);
  const smoke = interpolate(seconds, 0.15, 0.64, 0.96);
  const obstruction = seconds < 28 ? 0 : clamp((seconds - 28) / 8);
  const tracks: TrackBox[] = obstruction > 0.85 ? [] : [{ id: "P-201", label: "PERSON", x: 45 + Math.sin(seconds / 4) * 8, y: 42 + Math.cos(seconds / 5) * 3, width: 14, height: 33, confidence: Number((0.9 * (1 - obstruction * 0.5)).toFixed(2)) }];
  return { fire, smoke, obstruction, tracks };
}

function profileSignals(camera: CameraInput, seconds: number) {
  return videoProfileSignals(camera.videoProfile, seconds);
}

function updateInputs(state: ReplayState, seconds: number) {
  const phase = phaseAt(seconds);
  state.cameraInputs = state.cameraInputs.map((camera, index) => {
    const signals = camera.loaded ? profileSignals(camera, seconds) : { fire: 0, smoke: 0, obstruction: 0, tracks: [] as TrackBox[] };
    const isRealVision = camera.visionStatus === "QUEUED" || camera.visionStatus === "PROCESSING" || camera.visionStatus === "READY" || camera.visionStatus === "FAILED";
    const tracks = isRealVision
      ? camera.tracks.map(track => ({ ...track, status: track.status ?? "TRACKED" as const }))
      : signals.tracks.map((track) => ({ ...track, status: "TRACKED" as const, x: track.x + index * 2, confidence: Number(clamp(track.confidence - index * 0.03).toFixed(2)) }));
    const visionUnavailable = camera.visionStatus === "FAILED";
    return {
      ...camera,
      currentTime: seconds,
      fireConfidence: clamp(signals.fire - index * 0.035),
      smokeConfidence: clamp(signals.smoke - index * 0.025),
      obstructionConfidence: signals.obstruction,
      people: tracks.filter(track => track.status !== "LAST_SEEN").length,
      tracks,
      healthState: !camera.enabled ? "OFFLINE" : visionUnavailable || signals.obstruction > 0.92 ? "DEGRADED" : camera.loaded ? "AVAILABLE" : "NOT_LOADED",
    };
  });
  state.sensorInputs = state.sensorInputs.map((sensor) => ({
    ...sensor,
    value: interpolate(seconds, sensor.baseline, sensor.escalation, sensor.critical),
    healthState: !sensor.enabled ? "OFFLINE" : sensor.stale ? "STALE" : "AVAILABLE",
  }));
  state.currentTime = seconds;
  state.phase = phase;
  state.phaseLabel = phaseLabel(phase);
}

function normalizedSensor(sensor: SensorInput) {
  if (sensor.category === "temperature") return clamp((sensor.value - 28) / 82);
  if (sensor.category === "smoke_gas") return clamp(sensor.value / 300);
  if (sensor.category === "vibration") return clamp(sensor.value / 0.7);
  return clamp(sensor.value);
}

export function buildDecision(state: ReplayState, history: Array<{ time: number; score: number | null; phase: number }>): DecisionSnapshot {
  updateInputs(state, state.currentTime);
  const activeCameras = state.cameraInputs.filter((camera) => camera.enabled && camera.loaded && camera.visionStatus !== "FAILED");
  const activeSensors = state.sensorInputs.filter((sensor) => sensor.enabled && !sensor.stale);
  const visionAvailable = activeCameras.length > 0;
  const audioSensors = activeSensors.filter((sensor) => sensor.category === "audio");
  const envSensors = activeSensors.filter((sensor) => sensor.category !== "audio");
  const envAvailable = envSensors.length > 0;
  const audioAvailable = audioSensors.length > 0;
  const temporalAvailable = activeSensors.length > 0 || activeCameras.length > 0;
  const effectiveRaw: Record<string, number> = {};
  if (visionAvailable) effectiveRaw.vision = BASE_WEIGHTS.vision * (activeCameras.length / Math.max(1, state.cameraInputs.filter((camera) => camera.loaded).length));
  if (audioAvailable) effectiveRaw.audio = BASE_WEIGHTS.audio;
  if (envAvailable) effectiveRaw.environment = BASE_WEIGHTS.environment * (envSensors.length / state.sensorInputs.filter((s) => s.category !== "audio").length);
  if (temporalAvailable) effectiveRaw.temporal = BASE_WEIGHTS.temporal;
  const rawSum = Object.values(effectiveRaw).reduce((sum, value) => sum + value, 0);
  const weights = rawSum > 0 ? Object.fromEntries(Object.entries(effectiveRaw).map(([key, value]) => [key, value / rawSum])) : {};
  const visionEvidence = visionAvailable ? activeCameras.reduce((sum, camera) => sum + (camera.fireConfidence * 0.65 + camera.smokeConfidence * 0.3 + camera.obstructionConfidence * 0.05), 0) / activeCameras.length : null;
  const audioEvidence = audioAvailable ? audioSensors.reduce((sum, sensor) => sum + normalizedSensor(sensor), 0) / audioSensors.length : null;
  const envEvidence = envAvailable ? envSensors.reduce((sum, sensor) => sum + normalizedSensor(sensor), 0) / envSensors.length : null;
  const temporalEvidence = temporalAvailable ? state.phase === 1 ? 0.18 + phaseProgress(state.currentTime) * 0.08 : state.phase === 2 ? 0.4 + phaseProgress(state.currentTime) * 0.32 : 0.76 + phaseProgress(state.currentTime) * 0.2 : null;
  const evidence: Record<string, number> = { vision: visionEvidence ?? 0, audio: audioEvidence ?? 0, environment: envEvidence ?? 0, temporal: temporalEvidence ?? 0 };
  const activeEvidence = Object.entries(weights).reduce((sum, [key, weight]) => sum + weight * evidence[key], 0);
  const score = rawSum === 0 ? null : Number((activeEvidence * 100).toFixed(1));
  const band: RiskBand = score === null ? "UNKNOWN" : score >= 75 ? "CRITICAL" : score >= 50 ? "HIGH" : score >= 25 ? "MODERATE" : "LOW";
  const contributionEntries = Object.entries(weights).map(([key, weight]) => [key, Number((weight * evidence[key] * 100).toFixed(1))] as const);
  const modalityContributions = Object.fromEntries(contributionEntries);
  const dominantContributors = contributionEntries.filter(([, value]) => value > 4).sort((a, b) => b[1] - a[1]).map(([key]) => key);
  const confidence = rawSum === 0 ? 0 : Number(clamp((activeSensors.length / state.sensorInputs.length) * 0.55 + (activeCameras.length / state.cameraInputs.length) * 0.45).toFixed(2));
  const unavailableInputCount = state.cameraInputs.filter((camera) => !camera.enabled).length + state.sensorInputs.filter((sensor) => !sensor.enabled || sensor.stale).length;
  const dataStatus = rawSum === 0 ? "UNKNOWN" : unavailableInputCount > 0 || confidence < 0.65 ? "DEGRADED" : "SUFFICIENT";
  const delta = state.previousScore === null || score === null ? null : Number((score - state.previousScore).toFixed(1));
  const unavailable = [...state.cameraInputs.filter((camera) => !camera.enabled).map((camera) => camera.id), ...state.sensorInputs.filter((sensor) => !sensor.enabled).map((sensor) => sensor.id), ...state.sensorInputs.filter((sensor) => sensor.enabled && sensor.stale).map((sensor) => `${sensor.id} (STALE)` )];
  const explanation = score === null
    ? "Hazard risk is UNKNOWN. All configured sensing inputs are offline; AEGIS will not interpret missing coverage as safe."
    : `Hazard Risk ${score.toFixed(1)}/100 (${band}). Primary drivers: ${dominantContributors.length ? dominantContributors.join(", ") : "baseline telemetry"}. ${unavailable.length ? `Unavailable inputs: ${unavailable.join(", ")}; weights renormalized.` : "All configured inputs are active."}`;
  const activeHazards = score !== null && score >= 25 ? ["FIRE", ...(score >= 40 ? ["SMOKE / TOXIC GAS"] : []), ...(score >= 70 ? ["CAMERA VISIBILITY LOSS"] : []), ...(score >= 75 ? ["STRUCTURAL INSTABILITY"] : [])] : [];
  const priorities = score === null ? [{ id: "T-0001", band: "UNKNOWN" as const, score: null, reason: "No active observation", location: "SECTOR-C · North atrium", confidence: null }] : [
    { id: "T-0001", band: score >= 70 ? "P1" as const : "P2" as const, score: Number(Math.min(99, score + 10).toFixed(1)), reason: score >= 70 ? "High heat + trapped signature" : "Closest observed person", location: "SECTOR-C · North atrium", confidence: confidence },
    { id: "T-0002", band: score >= 55 ? "P2" as const : "P3" as const, score: Number(Math.min(95, score - 4).toFixed(1)), reason: "Smoke exposure proximity", location: "SECTOR-C · Service corridor", confidence: confidence },
    { id: "T-0003", band: "P3" as const, score: Number(Math.max(22, score - 22).toFixed(1)), reason: "Egress movement observed", location: "SECTOR-B · East stairwell", confidence: confidence },
  ];
  const hasObstruction = activeCameras.some((camera) => camera.obstructionConfidence > 0.55);
  const route = score === null ? { status: "UNKNOWN" as const, waypoints: [], peakHazard: null, uncertainty: 1, explanation: "No safe route claim: sensing is unavailable." } : score >= 75 ? { status: "PARTIAL" as const, waypoints: ["ENTRY", "SECTOR-B", "SERVICE EXIT"], peakHazard: score, uncertainty: Number((1 - confidence).toFixed(2)), explanation: "Direct traversal is prohibited through the critical zone; route bypasses the highest observed hazard." } : hasObstruction ? { status: "PARTIAL" as const, waypoints: ["ENTRY", "SERVICE EXIT"], peakHazard: score, uncertainty: Number((1 - confidence + 0.18).toFixed(2)), explanation: "Camera visibility is degraded; route is shown as a partial decision-support path until coverage returns." } : { status: "SAFE" as const, waypoints: ["ENTRY", "CORRIDOR", "SECTOR-C", "EX"], peakHazard: score, uncertainty: Number((1 - confidence).toFixed(2)), explanation: "Lowest-cost route across currently observed zones." };
  return {
    replay: state,
    risk: { score, band, confidence, dataStatus, explanation, modalityContributions, dominantContributors, previousScore: state.previousScore, delta },
    modalities: {
      overall: rawSum === 0 ? "NO DATA" : unavailableInputCount > 0 || confidence < 0.65 ? "DEGRADED" : "NOMINAL",
      activeCount: activeCameras.length + activeSensors.length,
      totalCount: state.cameraInputs.length + state.sensorInputs.length,
      coverageGap: activeCameras.length < state.cameraInputs.length,
      inputs: [...state.cameraInputs.map((camera) => ({ id: camera.id, label: camera.label, category: "camera", zoneId: camera.zoneId, value: camera.loaded && camera.visionStatus !== "FAILED" ? camera.fireConfidence : null, unit: "confidence", healthState: camera.healthState, reliability: camera.enabled ? (camera.visionStatus === "READY" ? 0.92 : camera.visionStatus === "FAILED" ? 0 : camera.loaded ? 0.72 : 0) : 0, enabled: camera.enabled, note: camera.loaded ? `${camera.fileName} · ${camera.visionStatus === "READY" ? `YOLO / ${camera.visionModel ?? "local model"}` : camera.visionMessage}` : "Awaiting a local clip" })), ...state.sensorInputs.map((sensor) => ({ id: sensor.id, label: sensor.label, category: sensor.category, zoneId: sensor.zoneId, value: sensor.enabled && !sensor.stale ? sensor.value : null, unit: sensor.unit, healthState: sensor.healthState, reliability: sensor.enabled && !sensor.stale ? sensor.reliability : 0, enabled: sensor.enabled && !sensor.stale, note: !sensor.enabled ? "Excluded from fusion · weight renormalized" : sensor.stale ? "STALE local stream · excluded from fusion" : "Local edge telemetry" }))],
    },
    incident: { state: state.status === "idle" ? "STANDBY" : "ACTIVE", temporalScore: Number((temporalEvidence ?? 0).toFixed(2)), activeHazards, affectedZones: score !== null && score >= 50 ? ["SECTOR-C", "SECTOR-B"] : ["SECTOR-C"] },
    priorities,
    route,
    riskHistory: history.slice(-24),
  };
}

export function advancePhase(state: ReplayState) {
  const next = state.phase === 1 ? 12 : state.phase === 2 ? 24 : 0;
  state.currentTime = next;
  state.status = "paused";
  state.lastAction = state.phase === 3 ? "Replay looped to baseline." : `Advanced to ${phaseLabel(phaseAt(next))} evidence phase.`;
  return state;
}

export function formatTime(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export { phaseAt, phaseLabel, updateInputs };


export type ReferenceModality = { evidence: number | null; reliability: number; coverageGap?: boolean };
export type ReferencePriorityInput = { hazardProximity: number | null; environmentalExposure: number | null; distressEvidence: number | null; temporalDeterioration: number | null; observationConfidence: number | null };

/** Locked Python contract: w_eff_i = (w_i * r_i) / Σ(w_j * r_j). */
export function fuseReferenceModalities(modalities: Record<string, ReferenceModality>) {
  const weights: Record<string, number> = { vision: 0.4, audio: 0.15, environment: 0.3, temporal: 0.15 };
  const denominator = Object.entries(weights).reduce((sum, [name, weight]) => sum + (modalities[name]?.evidence === null || modalities[name]?.evidence === undefined ? 0 : weight * modalities[name].reliability), 0);
  if (denominator === 0) return { fusedEvidence: null, confidence: 0, dataStatus: "UNKNOWN" as const, coverageGap: Boolean(modalities.vision?.coverageGap), unknown: true };
  const numerator = Object.entries(weights).reduce((sum, [name, weight]) => sum + (modalities[name]?.evidence === null || modalities[name]?.evidence === undefined ? 0 : weight * modalities[name].reliability * modalities[name].evidence), 0);
  const anyUnavailable = Object.values(modalities).some((modality) => modality.evidence === null || modality.reliability <= 0);
  return { fusedEvidence: numerator / denominator, confidence: denominator, dataStatus: anyUnavailable ? "PARTIAL" as const : "AVAILABLE" as const, coverageGap: Boolean(modalities.vision?.coverageGap), unknown: false };
}

/** Locked Python contract: P = 100 × Σ(w_eff_i × component_i), with missing components renormalized. */
export function scorePriorityReference(input: ReferencePriorityInput) {
  const components: Array<[keyof ReferencePriorityInput, number]> = [["hazardProximity", 0.3], ["environmentalExposure", 0.25], ["distressEvidence", 0.15], ["temporalDeterioration", 0.2], ["observationConfidence", 0.1]];
  const available = components.filter(([key]) => input[key] !== null && input[key] !== undefined);
  if (available.length < 2) return { score: null, band: "UNKNOWN" as const };
  const denominator = available.reduce((sum: number, entry: [keyof ReferencePriorityInput, number]) => sum + entry[1], 0);
  const numerator = available.reduce((sum: number, entry: [keyof ReferencePriorityInput, number]) => sum + entry[1] * (input[entry[0]] as number), 0);
  const score = 100 * numerator / denominator;
  const band = score >= 75 ? "P1_CRITICAL" as const : score >= 50 ? "P2_URGENT" as const : "P3_DELAYED" as const;
  return { score, band };
}

export function classifyReferenceRoute(input: { hasPath: boolean; allPathsCritical?: boolean; coverageGap?: boolean }) {
  if (!input.hasPath || input.allPathsCritical) return "NO_SAFE_ROUTE" as const;
  if (input.coverageGap) return "PARTIAL" as const;
  return "SAFE" as const;
}
