import { describe, expect, it } from "vitest";
import { buildZoneStates, computeRiskAwareRoute } from "./zoneCommand";

const baseCameras = [
  { id: "CAM-01", zoneId: "SECTOR-C", enabled: true, loaded: true, healthState: "AVAILABLE", visionStatus: "READY", fireConfidence: 0.02, smokeConfidence: 0.04, obstructionConfidence: 0, people: 0, tracks: [] },
  { id: "CAM-02", zoneId: "SECTOR-C", enabled: true, loaded: true, healthState: "AVAILABLE", visionStatus: "READY", fireConfidence: 0.02, smokeConfidence: 0.04, obstructionConfidence: 0, people: 0, tracks: [] },
  { id: "CAM-03", zoneId: "SECTOR-C", enabled: true, loaded: true, healthState: "AVAILABLE", visionStatus: "READY", fireConfidence: 0.02, smokeConfidence: 0.04, obstructionConfidence: 0, people: 0, tracks: [] },
  { id: "CAM-04", zoneId: "SECTOR-B", enabled: true, loaded: true, healthState: "AVAILABLE", visionStatus: "READY", fireConfidence: 0.02, smokeConfidence: 0.04, obstructionConfidence: 0, people: 0, tracks: [] },
];

describe("risk aware building graph", () => {
  it("maps camera evidence to named zone state", () => {
    const zones = buildZoneStates(baseCameras, 20);
    expect(zones.find(zone => zone.id === "LOBBY")?.cameraId).toBe("CAM-01");
    expect(zones.find(zone => zone.id === "KITCHEN")?.coverage).toBe(100);
  });

  it("avoids a critical Corridor A when another path exists", () => {
    const critical = baseCameras.map(camera => camera.id === "CAM-02" ? { ...camera, fireConfidence: 0.98, smokeConfidence: 0.95 } : camera);
    const zones = buildZoneStates(critical, 30);
    const route = computeRiskAwareRoute("ENTRY", "KITCHEN", zones);
    expect(route.path).toEqual(["ENTRY", "LOBBY", "STAIRWELL_B", "EXIT", "KITCHEN"]);
    expect(route.status).toBe("RECOMMENDED");
  });

  it("marks a route partial when the only safe bypass has degraded camera coverage", () => {
    const degraded = baseCameras.map(camera => camera.id === "CAM-02" ? { ...camera, fireConfidence: 0.98, smokeConfidence: 0.95 } : camera.id === "CAM-04" ? { ...camera, obstructionConfidence: 0.7 } : camera);
    const zones = buildZoneStates(degraded, 20);
    const route = computeRiskAwareRoute("ENTRY", "EXIT", zones);
    expect(route.status).toBe("PARTIAL");
  });

  it("refuses a route when all connected choices are critical", () => {
    const unsafe = baseCameras.map(camera => (camera.id === "CAM-01" || camera.id === "CAM-02" || camera.id === "CAM-04") ? { ...camera, fireConfidence: 1, smokeConfidence: 1 } : camera);
    const zones = buildZoneStates(unsafe, 20);
    expect(computeRiskAwareRoute("ENTRY", "EXIT", zones).status).toBe("NO_SAFE_ROUTE");
  });
});
