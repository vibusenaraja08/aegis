import { advancePhase, buildDecision, makeInitialState, type DecisionSnapshot, type ReplayState, type TrackBox } from "./engine";
import { analyzeVideoLocally, type VisionFrame } from "./vision";

type MediaMeta = {
  cameraId: string;
  fileName: string;
  mimeType: string;
  size: number;
  duration?: number;
  profile?: "kitchen_flashover" | "living_room_flash" | "generic";
  localPath?: string;
};

const LAST_SEEN_WINDOW_SECONDS = 30;
const CANONICAL_MATCH_WINDOW_SECONDS = 30;

function overlap(left: Pick<TrackBox, "x" | "y" | "width" | "height">, right: Pick<TrackBox, "x" | "y" | "width" | "height">) {
  const x1 = Math.max(left.x, right.x);
  const y1 = Math.max(left.y, right.y);
  const x2 = Math.min(left.x + left.width, right.x + right.width);
  const y2 = Math.min(left.y + left.height, right.y + right.height);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = left.width * left.height + right.width * right.height - intersection;
  return union > 0 ? intersection / union : 0;
}

function centerDistance(left: Pick<TrackBox, "x" | "y" | "width" | "height">, right: Pick<TrackBox, "x" | "y" | "width" | "height">) {
  const dx = left.x + left.width / 2 - (right.x + right.width / 2);
  const dy = left.y + left.height / 2 - (right.y + right.height / 2);
  return Math.sqrt(dx * dx + dy * dy) / 100;
}

/** Converts changing raw tracker IDs into canonical P-001 style local identities. */
function canonicalizeFrames(frames: VisionFrame[]): VisionFrame[] {
  let nextId = 1;
  const memory = new Map<string, TrackBox & { seenAt: number }>();
  const canonicalFrames = frames.map(frame => {
    const unmatched = new Set(memory.keys());
    const tracks = frame.tracks.map(raw => {
      let bestId: string | undefined;
      let bestScore = 0;
      unmatched.forEach(id => {
        const prior = memory.get(id);
        if (!prior || frame.time - prior.seenAt > CANONICAL_MATCH_WINDOW_SECONDS) return;
        const iou = overlap(raw, prior);
        const distance = centerDistance(raw, prior);
        const scale = Math.min(raw.width * raw.height, prior.width * prior.height) / Math.max(1, Math.max(raw.width * raw.height, prior.width * prior.height));
        // Reuse a known local identity across smoke, partial occlusion, and tracker-ID churn.
        const score = iou + Math.max(0, 0.34 - distance) * 1.5 * scale;
        if ((iou >= 0.04 || (distance < 0.30 && scale > 0.25)) && score > bestScore) { bestScore = score; bestId = id; }
      });
      const id = bestId ?? `P-${String(nextId++).padStart(3, "0")}`;
      unmatched.delete(id);
      memory.set(id, { ...raw, id, label: "PERSON", seenAt: frame.time });
      return { ...raw, id };
    });
    return { ...frame, tracks };
  });
  const confirmations = new Map<string, number>();
  canonicalFrames.forEach(frame => frame.tracks.forEach(track => confirmations.set(track.id, (confirmations.get(track.id) ?? 0) + 1)));
  // A person must appear in at least two sampled frames before becoming a registry identity.
  return canonicalFrames.map(frame => ({ ...frame, tracks: frame.tracks.filter(track => (confirmations.get(track.id) ?? 0) >= 2) }));
}

class AegisReplayController {
  private state: ReplayState = makeInitialState();
  private history: Array<{ time: number; score: number | null; phase: number }> = [];
  private lastScore: number | null = null;
  private lastTick = Date.now();
  private analyses = new Map<string, VisionFrame[]>();
  private analysisTokens = new Map<string, number>();

  private tick() {
    const now = Date.now();
    if (this.state.status === "playing") {
      const elapsed = ((now - this.lastTick) / 1000) * this.state.playbackRate;
      const nextTime = Math.min(this.state.duration, this.state.currentTime + elapsed);
      this.state.currentTime = nextTime;
      if (nextTime >= this.state.duration) {
        this.state.status = "paused";
        this.state.lastAction = "Replay reached the end of the local evidence window.";
      }
    }
    this.lastTick = now;
  }

  /** Derives active and last-seen tracks from YOLO/ByteTrack samples at the current replay time. */
  private refreshVisionTracks() {
    const time = this.state.currentTime;
    this.state.cameraInputs.forEach(camera => {
      if (camera.visionStatus !== "READY") return;
      const frames = this.analyses.get(camera.id) ?? [];
      const framesToNow = frames.filter(frame => frame.time <= time + 0.16);
      const currentFrame = framesToNow.at(-1);
      const lastByPerson = new Map<string, { track: TrackBox; seenAt: number }>();
      framesToNow.forEach(frame => frame.tracks.forEach(track => {
        lastByPerson.set(track.id, { track: { ...track, label: "PERSON" }, seenAt: frame.time });
      }));
      const activeIds = new Set((currentFrame?.tracks ?? []).map(track => track.id));
      camera.tracks = Array.from(lastByPerson.entries())
        .filter(([, item]) => time - item.seenAt <= LAST_SEEN_WINDOW_SECONDS)
        .map(([id, item]) => ({
          ...item.track,
          id,
          label: "PERSON" as const,
          status: activeIds.has(id) ? "TRACKED" as const : "LAST_SEEN" as const,
          lastSeenAt: Number(item.seenAt.toFixed(2)),
        }))
        .sort((left, right) => (left.status === right.status ? right.confidence - left.confidence : left.status === "TRACKED" ? -1 : 1));
    });
  }

  private tickAndRefresh() {
    this.tick();
    this.refreshVisionTracks();
  }

  private snapshot(): DecisionSnapshot {
    this.tickAndRefresh();
    const previousScore = this.lastScore;
    this.state.previousScore = previousScore;
    const decision = buildDecision(this.state, this.history);
    if (decision.risk.score !== null && decision.risk.score !== this.lastScore) {
      this.lastScore = decision.risk.score;
      this.history = [...this.history, { time: this.state.currentTime, score: decision.risk.score, phase: this.state.phase }].slice(-48);
    }
    this.state.previousScore = previousScore;
    const updated = buildDecision(this.state, this.history);
    updated.risk.previousScore = previousScore;
    updated.risk.delta = previousScore === null || updated.risk.score === null ? null : Number((updated.risk.score - previousScore).toFixed(1));
    updated.replay = { ...updated.replay, previousScore };
    return updated;
  }

  private queueVisionAnalysis(cameraId: string) {
    const camera = this.state.cameraInputs.find(item => item.id === cameraId);
    if (!camera?.localPath) return;
    const token = (this.analysisTokens.get(cameraId) ?? 0) + 1;
    this.analysisTokens.set(cameraId, token);
    camera.visionStatus = "PROCESSING";
    camera.visionMessage = "Local YOLO + ByteTrack analysis is running on this device.";
    camera.visionModel = null;
    camera.tracks = [];
    this.state.lastAction = `${camera.id} local person analysis started.`;

    void analyzeVideoLocally(camera.localPath).then(result => {
      if (this.analysisTokens.get(cameraId) !== token) return;
      const currentCamera = this.state.cameraInputs.find(item => item.id === cameraId);
      if (!currentCamera) return;
      if (result.ok) {
        this.analyses.set(cameraId, canonicalizeFrames(result.frames));
        currentCamera.visionStatus = "READY";
        currentCamera.visionMessage = `${result.frames.length} sampled frames analyzed locally; track identities are maintained by ByteTrack.`;
        currentCamera.visionModel = result.model;
        if (result.duration > 0) {
          currentCamera.duration = Math.min(120, result.duration);
          this.state.duration = Math.max(this.state.duration, currentCamera.duration);
        }
        this.refreshVisionTracks();
        this.state.lastAction = `${cameraId} local person analysis ready (${result.model}).`;
      } else {
        this.analyses.delete(cameraId);
        currentCamera.visionStatus = "FAILED";
        currentCamera.visionModel = null;
        currentCamera.tracks = [];
        currentCamera.visionMessage = `${result.code}: ${result.message}`;
        this.state.lastAction = `${cameraId} detector unavailable. Vision coverage is degraded; the dashboard and remaining inputs continue.`;
      }
    }).catch(error => {
      if (this.analysisTokens.get(cameraId) !== token) return;
      const currentCamera = this.state.cameraInputs.find(item => item.id === cameraId);
      if (!currentCamera) return;
      currentCamera.visionStatus = "FAILED";
      currentCamera.visionMessage = `ANALYSIS_EXCEPTION: ${error instanceof Error ? error.message : "Unknown local analysis error"}`;
      currentCamera.visionModel = null;
      currentCamera.tracks = [];
      this.state.lastAction = `${cameraId} detector exception isolated. Vision coverage is degraded; the dashboard remains operational.`;
    });
  }

  getDecision() { return this.snapshot(); }

  start() {
    this.tickAndRefresh();
    this.state.status = "playing";
    this.state.lastAction = "Incident started. Edge replay is processing local evidence.";
    return this.snapshot();
  }

  pause() {
    this.tickAndRefresh();
    this.state.status = "paused";
    this.state.lastAction = "Replay paused by operator.";
    return this.snapshot();
  }

  resume() {
    this.tickAndRefresh();
    this.state.status = "playing";
    this.state.lastAction = "Replay resumed. Evidence stream is live.";
    return this.snapshot();
  }

  stop() {
    this.tickAndRefresh();
    this.state.status = "stopped";
    this.state.lastAction = "Replay stopped. Last decision remains visible for review.";
    return this.snapshot();
  }

  reset() {
    this.state = makeInitialState();
    this.history = [];
    this.lastScore = null;
    this.lastTick = Date.now();
    this.analyses.clear();
    this.analysisTokens.clear();
    return this.snapshot();
  }

  restart() {
    const media = this.state.cameraInputs.map(camera => ({
      id: camera.id, fileName: camera.fileName, mimeType: camera.mimeType, size: camera.size, localPath: camera.localPath,
      loaded: camera.loaded, visionStatus: camera.visionStatus, visionMessage: camera.visionMessage, visionModel: camera.visionModel,
    }));
    this.state = makeInitialState();
    this.state.cameraInputs = this.state.cameraInputs.map(camera => {
      const old = media.find(item => item.id === camera.id);
      return old ? { ...camera, ...old } : camera;
    });
    this.history = [];
    this.lastScore = null;
    this.lastTick = Date.now();
    this.state.status = "paused";
    this.state.lastAction = "Replay restarted at baseline. Local inputs retained.";
    return this.snapshot();
  }

  seek(seconds: number) {
    this.tickAndRefresh();
    this.state.currentTime = Math.max(0, Math.min(this.state.duration, seconds));
    this.refreshVisionTracks();
    this.state.lastAction = `Replay seeked to ${Math.floor(this.state.currentTime)} seconds.`;
    return this.snapshot();
  }

  setRate(rate: number) {
    this.tickAndRefresh();
    this.state.playbackRate = rate;
    this.state.lastAction = `Playback rate set to ${rate}×.`;
    return this.snapshot();
  }

  advance() {
    this.tickAndRefresh();
    const oldPhase = this.state.phase;
    advancePhase(this.state);
    this.refreshVisionTracks();
    if (oldPhase === 3) {
      this.history = [];
      this.lastScore = null;
    }
    return this.snapshot();
  }

  toggleCamera(cameraId: string) {
    this.tickAndRefresh();
    const camera = this.state.cameraInputs.find(item => item.id === cameraId);
    if (!camera) throw new Error("Camera not found");
    camera.enabled = !camera.enabled;
    camera.healthState = camera.enabled ? (camera.visionStatus === "FAILED" ? "DEGRADED" : camera.loaded ? "AVAILABLE" : "NOT_LOADED") : "OFFLINE";
    this.state.lastAction = `${camera.id} ${camera.enabled ? "restored to" : "cut off from"} the edge fusion pipeline.`;
    return this.snapshot();
  }

  toggleSensor(sensorId: string) {
    this.tickAndRefresh();
    const sensor = this.state.sensorInputs.find(item => item.id === sensorId);
    if (!sensor) throw new Error("Sensor not found");
    sensor.enabled = !sensor.enabled;
    if (sensor.enabled) sensor.stale = false;
    sensor.healthState = sensor.enabled ? "AVAILABLE" : "OFFLINE";
    this.state.lastAction = `${sensor.id} ${sensor.enabled ? "reconnected to" : "excluded from"} the edge fusion pipeline.`;
    return this.snapshot();
  }

  toggleSensorStale(sensorId: string) {
    this.tickAndRefresh();
    const sensor = this.state.sensorInputs.find(item => item.id === sensorId);
    if (!sensor) throw new Error("Sensor not found");
    if (!sensor.enabled) throw new Error("Reconnect the sensor before setting a stale-stream test state.");
    sensor.stale = !sensor.stale;
    sensor.healthState = sensor.stale ? "STALE" : "AVAILABLE";
    this.state.lastAction = sensor.stale ? `${sensor.id} local telemetry stream intentionally paused; stale readings are excluded from fusion.` : `${sensor.id} local telemetry stream resumed and is eligible for fusion.`;
    return this.snapshot();
  }

  loadMedia(input: MediaMeta) {
    const camera = this.state.cameraInputs.find(item => item.id === input.cameraId);
    if (!camera) throw new Error("Camera not found");
    camera.fileName = input.fileName;
    camera.mimeType = input.mimeType;
    camera.size = input.size;
    camera.localPath = input.localPath ?? null;
    if (input.profile) camera.videoProfile = input.profile;
    if (input.duration && Number.isFinite(input.duration) && input.duration > 0) {
      camera.duration = Math.min(120, input.duration);
      this.state.duration = Math.max(this.state.duration, camera.duration);
    }
    camera.loaded = true;
    camera.tracks = [];
    if (input.localPath) {
      camera.visionStatus = "QUEUED";
      camera.visionMessage = "Clip saved locally and queued for YOLO analysis.";
      camera.visionModel = null;
      camera.healthState = camera.enabled ? "AVAILABLE" : "OFFLINE";
      this.state.lastAction = `${camera.id} loaded local media and queued on-device person analysis.`;
      this.queueVisionAnalysis(camera.id);
    } else {
      camera.visionStatus = "PROFILE_ONLY";
      camera.visionMessage = "Profile-only mode; attach a local clip for YOLO person analysis.";
      camera.visionModel = null;
      camera.healthState = camera.enabled ? "AVAILABLE" : "OFFLINE";
      this.state.lastAction = `${camera.id} loaded replay metadata in profile-only mode.`;
    }
    return this.snapshot();
  }

  retryVision(cameraId: string) {
    const camera = this.state.cameraInputs.find(item => item.id === cameraId);
    if (!camera?.localPath) throw new Error("No locally stored clip is available for this camera.");
    this.queueVisionAnalysis(cameraId);
    return this.snapshot();
  }
}

export const aegisController = new AegisReplayController();
