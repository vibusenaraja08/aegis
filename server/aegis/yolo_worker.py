#!/usr/bin/env python3
"""Local-only YOLO + ByteTrack video analyzer for the AEGIS desktop app.

Writes a single JSON document to stdout. All progress and errors go to stderr so the
TypeScript host can handle failures without compromising the rest of the application.
"""

from __future__ import annotations

import json
import os
import sys
import contextlib
import traceback
from pathlib import Path
from typing import Any


def emit(payload: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, separators=(",", ":")))
    sys.stdout.flush()


def fail(code: str, message: str, details: str | None = None) -> None:
    payload: dict[str, Any] = {
        "ok": False,
        "code": code,
        "message": message,
    }
    if details:
        payload["details"] = details[-1000:]
    emit(payload)


def box_iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    intersection = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = (ax2 - ax1) * (ay2 - ay1) + (bx2 - bx1) * (by2 - by1) - intersection
    return intersection / union if union > 0 else 0.0


def box_containment(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    """How much of the smaller box is contained in the other one."""
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    intersection = max(0.0, min(ax2, bx2) - max(ax1, bx1)) * max(0.0, min(ay2, by2) - max(ay1, by1))
    smaller = min((ax2 - ax1) * (ay2 - ay1), (bx2 - bx1) * (by2 - by1))
    return intersection / smaller if smaller > 0 else 0.0


def main() -> None:
    try:
        request = json.loads(sys.stdin.read())
        video_path = Path(str(request["videoPath"])).expanduser().resolve()
        if not video_path.is_file():
            fail("VIDEO_NOT_FOUND", "The local video file could not be found.")
            return

        try:
            import cv2  # type: ignore
            # Ultralytics can emit first-run configuration messages to stdout. Reserve
            # stdout exclusively for the final JSON contract consumed by TypeScript.
            with contextlib.redirect_stdout(sys.stderr):
                from ultralytics import YOLO  # type: ignore
        except Exception as exc:
            fail("DEPENDENCY_UNAVAILABLE", "YOLO dependencies are not available on this device.", repr(exc))
            return

        project_root = Path(__file__).resolve().parents[2]
        model_path = Path(os.environ.get("AEGIS_YOLO_MODEL", str(project_root / "models" / "yolo11n.pt"))).expanduser()
        if not model_path.is_file():
            fail("MODEL_NOT_FOUND", f"YOLO model is unavailable at {model_path}. Install the local model before analysis.")
            return

        analysis_fps = max(1.0, min(12.0, float(request.get("analysisFps", 6.0))))
        confidence = max(0.05, min(0.95, float(request.get("confidence", 0.18))))
        image_size = int(request.get("imageSize", 960))

        capture = cv2.VideoCapture(str(video_path))
        if not capture.isOpened():
            fail("VIDEO_OPEN_FAILED", "OpenCV could not open this local video file.")
            return

        source_fps = float(capture.get(cv2.CAP_PROP_FPS) or 0.0)
        if source_fps < 1 or source_fps > 240:
            source_fps = 30.0
        frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = frame_count / source_fps if frame_count > 0 else 0.0
        sample_every = max(1, int(round(source_fps / analysis_fps)))

        print(f"[AEGIS] Loading YOLO model from {model_path}", file=sys.stderr)
        with contextlib.redirect_stdout(sys.stderr):
            model = YOLO(str(model_path))
        frames: list[dict[str, Any]] = []
        frame_index = 0
        processed = 0
        # Used only when a valid YOLO detection has no tracker identity. It avoids
        # replacing a person with a new ID every sampled frame during difficult light.
        fallback_memory: list[dict[str, Any]] = []
        next_fallback_id = 1000

        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if frame_index % sample_every != 0:
                frame_index += 1
                continue

            timestamp = round(frame_index / source_fps, 3)
            # ByteTrack supplies persistent identities within the local clip. Restricting
            # classes to COCO person (0) ensures cars, furniture, and pets are ignored.
            with contextlib.redirect_stdout(sys.stderr):
                result = model.track(
                    frame,
                    persist=True,
                    tracker="bytetrack.yaml",
                    classes=[0],
                    conf=confidence,
                    iou=0.5,
                    imgsz=image_size,
                    verbose=False,
                )[0]

            height, width = frame.shape[:2]
            people: list[dict[str, Any]] = []
            boxes = result.boxes
            fallback_memory = [item for item in fallback_memory if frame_index - item["frame"] <= sample_every * 12]
            used_memory_ids: set[str] = set()
            if boxes is not None and boxes.xyxy is not None and len(boxes) > 0:
                coordinates = boxes.xyxy.cpu().tolist()
                confidences = boxes.conf.cpu().tolist() if boxes.conf is not None else []
                identities = boxes.id.int().cpu().tolist() if boxes.id is not None else []
                candidates: list[dict[str, Any]] = []
                for index, xyxy in enumerate(coordinates):
                    x1, y1, x2, y2 = [float(value) for value in xyxy]
                    box_width = max(0.0, x2 - x1)
                    box_height = max(0.0, y2 - y1)
                    if box_width < 6 or box_height < 12:
                        continue
                    candidates.append({
                        "box": (x1, y1, x2, y2),
                        "tracker_id": f"P-{identities[index]}" if index < len(identities) else None,
                        "confidence": float(confidences[index]) if index < len(confidences) else 0.0,
                    })

                # Some low-confidence smoke/blur frames produce a small box nested inside
                # the same person's larger box. Keep only the highest-confidence physical person.
                accepted: list[dict[str, Any]] = []
                for candidate in sorted(candidates, key=lambda item: item["confidence"], reverse=True):
                    if any(box_iou(candidate["box"], item["box"]) >= 0.42 or box_containment(candidate["box"], item["box"]) >= 0.70 for item in accepted):
                        continue
                    accepted.append(candidate)

                for candidate_data in accepted:
                    detection_box = candidate_data["box"]
                    x1, y1, x2, y2 = detection_box
                    box_width = x2 - x1
                    box_height = y2 - y1
                    # Geometry-first matching takes precedence over a raw tracker ID because
                    # ByteTrack can briefly replace an ID in occlusion or low-light footage.
                    remembered = max((item for item in fallback_memory if item["id"] not in used_memory_ids), key=lambda item: box_iou(detection_box, item["box"]), default=None)
                    if remembered and box_iou(detection_box, remembered["box"]) >= 0.15:
                        track_id = remembered["id"]
                    elif candidate_data["tracker_id"] and candidate_data["tracker_id"] not in used_memory_ids:
                        track_id = candidate_data["tracker_id"]
                    else:
                        track_id = f"P-F{next_fallback_id}"
                        next_fallback_id += 1
                    used_memory_ids.add(track_id)
                    fallback_memory = [item for item in fallback_memory if item["id"] != track_id]
                    fallback_memory.append({"id": track_id, "box": detection_box, "frame": frame_index})
                    people.append({
                        "id": track_id,
                        "x": round(max(0.0, min(100.0, x1 / width * 100)), 2),
                        "y": round(max(0.0, min(100.0, y1 / height * 100)), 2),
                        "width": round(max(0.0, min(100.0, box_width / width * 100)), 2),
                        "height": round(max(0.0, min(100.0, box_height / height * 100)), 2),
                        "confidence": round(candidate_data["confidence"], 4),
                    })

            frames.append({"time": timestamp, "tracks": people})
            processed += 1
            if processed % 25 == 0:
                print(f"[AEGIS] Analyzed {timestamp:.1f}s / {duration:.1f}s", file=sys.stderr)
            frame_index += 1

        capture.release()
        emit({
            "ok": True,
            "model": model_path.name,
            "sourceFps": round(source_fps, 3),
            "duration": round(duration, 3),
            "sampleInterval": round(sample_every / source_fps, 3),
            "frames": frames,
        })
    except Exception as exc:  # Defensive boundary: caller remains available on any model failure.
        fail("ANALYSIS_FAILED", "The local detector could not analyze this clip.", "".join(traceback.format_exception(exc)))


if __name__ == "__main__":
    main()
