import type { Express } from "express";
import express from "express";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime", "video/x-matroska", "application/octet-stream"]);

function safeFilename(input: string) {
  const cleaned = path.basename(input || "local-video.mp4").replace(/[^a-zA-Z0-9._-]+/g, "-");
  return cleaned.slice(0, 120) || "local-video.mp4";
}

/** Stores browser-selected footage solely inside the current local AEGIS directory. */
export function registerLocalMediaRoutes(app: Express) {
  app.post("/api/local-media", express.raw({ type: "*/*", limit: MAX_VIDEO_BYTES }), async (req, res) => {
    try {
      const mimeType = String(req.headers["content-type"] || "application/octet-stream").split(";")[0].toLowerCase();
      const filename = safeFilename(String(req.headers["x-aegis-file-name"] || "local-video.mp4"));
      const cameraId = String(req.headers["x-aegis-camera-id"] || "CAM-01").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "CAM-01";
      if (!ALLOWED_VIDEO_TYPES.has(mimeType) && !mimeType.startsWith("video/")) return res.status(415).json({ error: "Only local video files can be analyzed." });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: "The selected video did not contain readable bytes." });

      const directory = path.join(process.env.AEGIS_RUNTIME_ROOT || process.cwd(), "local-media", "runtime");
      await mkdir(directory, { recursive: true });
      const storedName = `${cameraId}-${Date.now()}-${randomUUID().slice(0, 8)}-${filename}`;
      const localPath = path.join(directory, storedName);
      await writeFile(localPath, req.body, { flag: "wx" });
      return res.status(201).json({ localPath, storedName, size: req.body.length });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown local media error";
      return res.status(500).json({ error: "The clip could not be prepared for local analysis.", details: message });
    }
  });
}
