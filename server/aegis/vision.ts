import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export type RawVisionTrack = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
};

export type VisionFrame = { time: number; tracks: RawVisionTrack[] };

export type VisionWorkerResult =
  | { ok: true; model: string; sourceFps: number; duration: number; sampleInterval: number; frames: VisionFrame[] }
  | { ok: false; code: string; message: string; details?: string };

const MAX_OUTPUT_BYTES = 12 * 1024 * 1024;

/**
 * Runs independently from the replay engine. A model, codec, or runtime failure is
 * intentionally returned as data to the camera state; it never rejects the API loop.
 */
export async function analyzeVideoLocally(videoPath: string): Promise<VisionWorkerResult> {
  const resolvedVideo = path.resolve(videoPath);
  // Electron uses AEGIS_ASSET_ROOT for files unpacked from app.asar; source mode uses the project root.
  const assetRoot = process.env.AEGIS_ASSET_ROOT || process.cwd();
  const workerPath = path.join(assetRoot, "server", "aegis", "yolo_worker.py");
  const modelPath = process.env.AEGIS_YOLO_MODEL || path.join(assetRoot, "models", "yolo11n.pt");

  if (!existsSync(resolvedVideo)) return { ok: false, code: "VIDEO_NOT_FOUND", message: "The selected local video is no longer available." };
  if (!existsSync(workerPath)) return { ok: false, code: "WORKER_NOT_FOUND", message: "The local vision worker is missing from this installation." };
  if (!existsSync(modelPath)) return { ok: false, code: "MODEL_NOT_FOUND", message: "The local YOLO model is unavailable. Reinstall the application model package." };

  return new Promise(resolve => {
    const child = spawn(process.env.AEGIS_PYTHON_BIN || "python3", [workerPath], {
      cwd: process.cwd(),
      env: { ...process.env, AEGIS_YOLO_MODEL: modelPath, PYTHONUNBUFFERED: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: VisionWorkerResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.length > MAX_OUTPUT_BYTES) {
        child.kill("SIGKILL");
        finish({ ok: false, code: "OUTPUT_LIMIT", message: "The analysis output exceeded the safe local limit." });
      }
    });
    child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.on("error", error => finish({ ok: false, code: "WORKER_START_FAILED", message: "The local YOLO worker could not start.", details: error.message }));
    child.on("close", code => {
      if (settled) return;
      try {
        const parsed = JSON.parse(stdout.trim()) as VisionWorkerResult;
        if (parsed && typeof parsed.ok === "boolean") finish(parsed);
        else finish({ ok: false, code: "INVALID_WORKER_RESPONSE", message: "The local detector returned an invalid response.", details: stderr || `exit ${code}` });
      } catch {
        finish({ ok: false, code: "WORKER_EXITED", message: "The local detector stopped before completing analysis.", details: stderr || `exit ${code}` });
      }
    });
    child.stdin.end(JSON.stringify({ videoPath: resolvedVideo, analysisFps: 6, confidence: 0.18, imageSize: 960 }));
  });
}
