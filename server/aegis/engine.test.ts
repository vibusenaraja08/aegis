import { describe, expect, it } from "vitest";
import { aegisController } from "./controller";

describe("AEGIS local replay engine", () => {
  it("starts with a known low-risk baseline", () => {
    const decision = aegisController.reset();
    expect(decision.risk.band).toBe("LOW");
    expect(decision.risk.score).not.toBeNull();
    expect(decision.replay.phaseLabel).toBe("BASELINE");
  });

  it("moves monotonically through the escalation phases", () => {
    aegisController.reset();
    aegisController.loadMedia({ cameraId: "CAM-01", fileName: "kitchen-fire.mp4", mimeType: "video/mp4", size: 1000, duration: 40 });
    const baseline = aegisController.getDecision().risk.score ?? 0;
    const escalation = aegisController.advance().risk.score ?? 0;
    const critical = aegisController.advance().risk.score ?? 0;
    expect(escalation).toBeGreaterThan(baseline);
    expect(critical).toBeGreaterThan(escalation);
    expect(aegisController.getDecision().risk.band).toBe("CRITICAL");
  });

  it("supports multiple camera files and sensor categories", () => {
    const decision = aegisController.loadMedia({ cameraId: "CAM-01", fileName: "north.mp4", mimeType: "video/mp4", size: 1000 });
    expect(decision.replay.cameraInputs.filter((camera) => camera.loaded)).toHaveLength(1);
    expect(decision.replay.cameraInputs).toHaveLength(4);
    expect(decision.replay.sensorInputs.filter((sensor) => sensor.category === "temperature")).toHaveLength(2);
    expect(decision.replay.sensorInputs.filter((sensor) => sensor.category === "smoke_gas")).toHaveLength(2);
  });

  it("reduces confidence and marks coverage when a camera is cut off", () => {
    aegisController.reset();
    aegisController.loadMedia({ cameraId: "CAM-02", fileName: "service-corridor.mp4", mimeType: "video/mp4", size: 1000, duration: 40 });
    const before = aegisController.getDecision();
    const after = aegisController.toggleCamera("CAM-02");
    expect(after.modalities.coverageGap).toBe(true);
    expect(after.modalities.activeCount).toBe(before.modalities.activeCount - 1);
    expect(after.modalities.inputs.find((input) => input.id === "CAM-02")?.healthState).toBe("OFFLINE");
  });

  it("marks a paused local sensor stream stale and excludes it from fusion", () => {
    aegisController.reset();
    const before = aegisController.getDecision();
    const paused = aegisController.toggleSensorStale("AIR-07");
    expect(paused.replay.sensorInputs.find((sensor) => sensor.id === "AIR-07")?.healthState).toBe("STALE");
    expect(paused.modalities.inputs.find((input) => input.id === "AIR-07")?.enabled).toBe(false);
    expect(paused.risk.dataStatus).toBe("DEGRADED");
    expect(paused.modalities.activeCount).toBe(before.modalities.activeCount - 1);
  });

  it("returns UNKNOWN when every input is manually disabled", () => {
    aegisController.reset();
    for (const camera of ["CAM-01", "CAM-02", "CAM-03", "CAM-04"]) aegisController.toggleCamera(camera);
    for (const sensor of ["THERM-02", "THERM-03", "AIR-07", "AIR-08", "SEISM-03", "MIC-02"]) aegisController.toggleSensor(sensor);
    const decision = aegisController.getDecision();
    expect(decision.risk.score).toBeNull();
    expect(decision.risk.band).toBe("UNKNOWN");
    expect(decision.route.status).toBe("UNKNOWN");
    expect(decision.risk.explanation).toContain("will not interpret missing coverage as safe");
  });
});


describe("AEGIS video-derived camera behavior", () => {
  it("maps replay time to people tracking and obstruction evidence", () => {
    aegisController.reset();
    aegisController.loadMedia({ cameraId: "CAM-01", fileName: "kitchen-fire.mp4", mimeType: "video/mp4", size: 1000, duration: 40 });
    const baseline = aegisController.seek(0);
    const early = aegisController.seek(8);
    const moving = aegisController.seek(16);
    const flashover = aegisController.seek(25);
    const whiteout = aegisController.seek(29);
    expect(baseline.replay.cameraInputs[0]?.tracks).toHaveLength(1);
    expect(early.replay.cameraInputs[0]?.tracks).toHaveLength(2);
    expect(early.replay.cameraInputs[0]?.people).toBe(2);
    expect(moving.replay.cameraInputs[0]?.tracks[0]?.id).toBe(early.replay.cameraInputs[0]?.tracks[0]?.id);
    expect(moving.replay.cameraInputs[0]?.tracks[0]?.x).not.toBe(early.replay.cameraInputs[0]?.tracks[0]?.x);
    expect(flashover.replay.cameraInputs[0]?.obstructionConfidence).toBeGreaterThan(0);
    expect(whiteout.replay.cameraInputs[0]?.obstructionConfidence).toBe(1);
    expect(whiteout.replay.cameraInputs[0]?.tracks).toHaveLength(0);
    expect(whiteout.replay.cameraInputs[0]?.healthState).toBe("DEGRADED");
  });

  it("retains the selected camera duration and seek position", () => {
    aegisController.reset();
    const loaded = aegisController.loadMedia({ cameraId: "CAM-02", fileName: "living-room-flash.mp4", mimeType: "video/mp4", size: 1000, duration: 39 });
    const moved = aegisController.seek(17);
    expect(loaded.replay.cameraInputs.find((camera) => camera.id === "CAM-02")?.duration).toBe(39);
    expect(moved.replay.currentTime).toBe(17);
    expect(moved.replay.phaseLabel).toBe("ESCALATION");
  });
});
