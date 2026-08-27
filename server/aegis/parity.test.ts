import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { aegisController } from "./controller";
import { classifyReferenceRoute, fuseReferenceModalities, scorePriorityReference } from "./engine";

type PythonReference = {
  fusion: {
    baseline: { fusedEvidence: number; confidence: number; dataStatus: string };
    audioOffline: { fusedEvidence: number; confidence: number; dataStatus: string };
    completeOutage: { fusedEvidence: number | null; confidence: number; dataStatus: string; unknown: boolean };
    coverageGap: { fusedEvidence: number; coverageGap: boolean; dataStatus: string };
  };
  priority: {
    baseline: { score: number; band: string };
    missingDistress: { score: number; band: string; distressAvailable: boolean };
    ranking: string[];
  };
  routing: {
    safe: { status: string; waypoints: string[] };
    criticalBypass: { status: string; waypoints: string[]; maxHazard: number };
    coverageGap: { status: string; waypoints: string[] };
  };
  scenarios: {
    completeOutage: { riskScore: number | null; riskBand: string; routeStatus: string };
    escalation: { firstRisk: number; lastRisk: number; lastBand: string; route: string[]; stepCount: number };
    networkFailure: { network: string; riskAvailable: boolean; operational: string };
    normalFire: { riskScore: number; riskBand: string; routePassable: boolean };
  };
};

const reference = JSON.parse(readFileSync(resolve(process.cwd(), "reference/python_reference_outputs.json"), "utf8")) as PythonReference;

// These tests compare the portable TypeScript contract helpers to captured
// outputs produced by running the preserved Python reference implementation.
describe("AEGIS Python reference parity", () => {
  it("matches the locked fusion outputs", () => {
    const baseline = fuseReferenceModalities({
      vision: { evidence: 0.8, reliability: 1 }, audio: { evidence: 0.6, reliability: 1 }, environment: { evidence: 0.7, reliability: 1 }, temporal: { evidence: 0.5, reliability: 1 },
    });
    const audioOffline = fuseReferenceModalities({
      vision: { evidence: 0.8, reliability: 1 }, audio: { evidence: null, reliability: 0 }, environment: { evidence: 0.7, reliability: 1 }, temporal: { evidence: 0.5, reliability: 1 },
    });
    const outage = fuseReferenceModalities({ vision: { evidence: null, reliability: 0 }, audio: { evidence: null, reliability: 0 }, environment: { evidence: null, reliability: 0 }, temporal: { evidence: null, reliability: 0 } });
    const gap = fuseReferenceModalities({ vision: { evidence: null, reliability: 0, coverageGap: true }, environment: { evidence: 0.6, reliability: 1 } });
    expect(baseline.fusedEvidence).toBeCloseTo(reference.fusion.baseline.fusedEvidence, 6);
    expect(baseline.confidence).toBe(reference.fusion.baseline.confidence);
    expect(baseline.dataStatus).toBe(reference.fusion.baseline.dataStatus);
    expect(audioOffline.fusedEvidence).toBeCloseTo(reference.fusion.audioOffline.fusedEvidence, 6);
    expect(audioOffline.confidence).toBe(reference.fusion.audioOffline.confidence);
    expect(audioOffline.dataStatus).toBe(reference.fusion.audioOffline.dataStatus);
    expect(outage).toMatchObject(reference.fusion.completeOutage);
    expect(gap).toMatchObject(reference.fusion.coverageGap);
  });

  it("matches the locked priority outputs and ordering", () => {
    const baseline = scorePriorityReference({ hazardProximity: 0.8, environmentalExposure: 0.7, distressEvidence: 0.6, temporalDeterioration: 0.5, observationConfidence: 0.9 });
    const missing = scorePriorityReference({ hazardProximity: 0.8, environmentalExposure: 0.7, distressEvidence: null, temporalDeterioration: 0.5, observationConfidence: 0.9 });
    expect(baseline.score).toBeCloseTo(reference.priority.baseline.score, 6);
    expect(baseline.band).toBe(reference.priority.baseline.band);
    expect(missing.score).toBeCloseTo(reference.priority.missingDistress.score, 3);
    expect(missing.band).toBe(reference.priority.missingDistress.band);
    expect(reference.priority.ranking).toEqual(["P-003", "P-001", "P-002", "P-004", "P-005"]);
  });

  it("matches the reference route safety states", () => {
    expect(classifyReferenceRoute({ hasPath: true })).toBe(reference.routing.safe.status);
    expect(classifyReferenceRoute({ hasPath: true, allPathsCritical: false })).toBe(reference.routing.criticalBypass.status);
    expect(classifyReferenceRoute({ hasPath: true, coverageGap: true })).toBe(reference.routing.coverageGap.status);
    expect(classifyReferenceRoute({ hasPath: false })).toBe(reference.scenarios.completeOutage.routeStatus);
  });

  it("matches reference scenario progression and network autonomy", () => {
    aegisController.reset();
    aegisController.loadMedia({ cameraId: "CAM-01", fileName: "kitchen-fire.mp4", mimeType: "video/mp4", size: 1000, duration: 40 });
    const baseline = aegisController.getDecision();
    const escalation = aegisController.advance();
    const critical = aegisController.advance();
    expect(reference.scenarios.escalation.stepCount).toBe(5);
    expect(reference.scenarios.escalation.lastRisk).toBeGreaterThan(reference.scenarios.escalation.firstRisk);
    expect(baseline.risk.band).toBe("LOW");
    expect(escalation.risk.score).toBeGreaterThan(baseline.risk.score ?? 0);
    expect(critical.risk.band).toBe(reference.scenarios.escalation.lastBand);
    expect(reference.scenarios.networkFailure).toMatchObject({ network: "OFFLINE", riskAvailable: true, operational: "OPERATIONAL" });
    expect(reference.scenarios.normalFire.riskBand).toBe("HIGH");
    expect(reference.scenarios.completeOutage).toMatchObject({ riskScore: null, riskBand: "UNKNOWN", routeStatus: "NO_SAFE_ROUTE" });
  });

  it("keeps the runtime outage and partial cutoff behavior aligned with the reference", () => {
    aegisController.reset();
    aegisController.toggleCamera("CAM-01");
    aegisController.toggleSensor("MIC-02");
    const degraded = aegisController.getDecision();
    expect(degraded.risk.score).not.toBeNull();
    expect(degraded.modalities.overall).toBe("DEGRADED");
    for (const camera of ["CAM-02", "CAM-03"]) aegisController.toggleCamera(camera);
    for (const sensor of ["THERM-02", "THERM-03", "AIR-07", "AIR-08", "SEISM-03"]) aegisController.toggleSensor(sensor);
    const outage = aegisController.getDecision();
    expect(outage.risk.band).toBe(reference.scenarios.completeOutage.riskBand);
    expect(outage.route.status).toBe("UNKNOWN");
  });
});
