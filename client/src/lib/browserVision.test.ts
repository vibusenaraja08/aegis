import { describe, expect, it } from "vitest";
import { BrowserPersonTracker } from "./browserVision";

function person(x: number, y: number, width = 100, height = 220, score = 0.9) {
  return {
    categories: [{ categoryName: "person", score }],
    boundingBox: { originX: x, originY: y, width, height },
  } as never;
}

function confirm(tracker: BrowserPersonTracker, detections: never[], startTime = 1) {
  tracker.update(detections, 1280, 720, startTime);
  tracker.update(detections, 1280, 720, startTime + 0.2);
  return tracker.update(detections, 1280, 720, startTime + 0.4);
}

describe("BrowserPersonTracker", () => {
  it("assigns exactly one ID only after repeated overlapping detections", () => {
    const tracker = new BrowserPersonTracker();
    expect(tracker.update([person(120, 100)], 1280, 720, 1)).toEqual([]);
    expect(tracker.update([person(128, 106)], 1280, 720, 1.2)).toEqual([]);
    const stable = tracker.update([person(132, 110)], 1280, 720, 1.4);
    expect(stable).toHaveLength(1);
    expect(stable[0]).toMatchObject({ id: "P-001", status: "TRACKED" });
    expect(tracker.update([person(140, 114)], 1280, 720, 1.6)[0]?.id).toBe("P-001");
  });

  it("does not mint an ID for a one-frame false positive", () => {
    const tracker = new BrowserPersonTracker();
    tracker.update([person(120, 100)], 1280, 720, 1);
    expect(tracker.update([], 1280, 720, 3)).toEqual([]);
  });

  it("retains one confirmed person as last seen before removing it after the retention window", () => {
    const tracker = new BrowserPersonTracker();
    confirm(tracker, [person(120, 100)]);
    const retained = tracker.update([], 1280, 720, 12);
    expect(retained).toHaveLength(1);
    expect(retained[0]).toMatchObject({ id: "P-001", status: "LAST_SEEN", lastSeenAt: 1.4 });
    expect(tracker.update([], 1280, 720, 31.5)).toEqual([]);
  });

  it("assigns two and only two IDs to two consistently separated people", () => {
    const tracker = new BrowserPersonTracker();
    confirm(tracker, [person(80, 100), person(900, 120)]);
    const tracks = tracker.update([person(92, 102), person(890, 122)], 1280, 720, 1.6);
    expect(tracks.map(track => track.id)).toEqual(["P-001", "P-002"]);
  });
});
