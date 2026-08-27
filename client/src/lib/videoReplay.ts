export type VideoTransportStatus = "idle" | "playing" | "paused" | "stopped";

export function clampVideoTime(current: number, delta: number, duration: number) {
  return Math.max(0, Math.min(Math.max(0, duration), current + delta));
}

export function syncVideoTime(videoTime: number, replayTime: number, duration: number, tolerance = 1.25) {
  const target = Math.max(0, Math.min(Math.max(0, duration), replayTime));
  return { target, shouldSeek: Math.abs(videoTime - target) > tolerance };
}

export function fullscreenButtonLabel(isFullscreen: boolean) {
  return isFullscreen ? "WINDOW" : "FULLSCREEN";
}

export function operatorShellClass(isExpanded: boolean) {
  return isExpanded ? "aegis-shell expanded-mode" : "aegis-shell";
}

export function nextTransportStatus(status: VideoTransportStatus, action: "toggle" | "ended" | "reset") {
  if (action === "reset") return "idle" as const;
  if (action === "ended") return "paused" as const;
  if (status === "playing") return "paused" as const;
  return "playing" as const;
}

type Track = { id: string; confidence: number; x: number; y: number; width: number; height: number; status?: "TRACKED" | "LAST_SEEN"; lastSeenAt?: number };
type CameraEvidence = {
  tracks?: Track[];
  smokeConfidence: number;
  fireConfidence: number;
  obstructionConfidence: number;
};

export function buildVideoOverlayState(camera: CameraEvidence | undefined) {
  if (!camera) return { tracks: [], showSmoke: false, showFire: false, showObstruction: false };
  return {
    tracks: camera.tracks ?? [],
    showSmoke: camera.smokeConfidence > 0.14,
    showFire: camera.fireConfidence > 0.32,
    showObstruction: camera.obstructionConfidence > 0.45,
  };
}
