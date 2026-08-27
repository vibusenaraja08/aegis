import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aegisController } from "./controller";
import { LocalIncidentStore } from "./incidentStore";

const temporaryFolders: string[] = [];

function makeStore() {
  const folder = mkdtempSync(join(tmpdir(), "aegis-v2-store-"));
  temporaryFolders.push(folder);
  return new LocalIncidentStore(join(folder, "data", "incidents.json"));
}

afterEach(() => {
  while (temporaryFolders.length) rmSync(temporaryFolders.pop()!, { recursive: true, force: true });
});

describe("AEGIS Version 2 local incident store", () => {
  it("persists a real coverage alert and its acknowledgement", () => {
    const store = makeStore();
    const baseline = aegisController.reset();
    store.sync(baseline);
    const cutOff = aegisController.toggleCamera("CAM-02");
    store.sync(cutOff);

    const alerts = store.getAlerts(cutOff.replay.incidentId);
    const coverageAlert = alerts.find(alert => alert.sourceId === "CAM-02");
    expect(coverageAlert?.severity).toBe("COVERAGE");
    expect(coverageAlert?.acknowledgedAt).toBeNull();

    store.acknowledge(cutOff.replay.incidentId, coverageAlert!.id, "TEST_OPERATOR");
    expect(store.getAlerts(cutOff.replay.incidentId).find(alert => alert.id === coverageAlert!.id)?.acknowledgedBy).toBe("TEST_OPERATOR");
  });

  it("records critical activation, lifecycle transition, and a self-contained local evidence export", () => {
    const store = makeStore();
    aegisController.reset();
    aegisController.loadMedia({ cameraId: "CAM-01", fileName: "proof.mp4", mimeType: "video/mp4", size: 1024, duration: 40 });
    aegisController.advance();
    const critical = aegisController.advance();
    const summary = store.sync(critical);

    expect(summary?.lifecycle).toBe("ACTIVE");
    expect(store.getAlerts(critical.replay.incidentId).some(alert => alert.severity === "CRITICAL")).toBe(true);
    expect(store.getAudit(critical.replay.incidentId).some(event => event.action === "Incident activated")).toBe(true);

    store.transition(critical.replay.incidentId, "RESOLVED", "TEST_OPERATOR", "Controlled replay complete");
    const evidence = store.exportIncident(critical.replay.incidentId);
    expect(evidence.localOnly).toBe(true);
    expect(evidence.incident.lifecycle).toBe("RESOLVED");
    expect(evidence.incident.latestSnapshot.replay.cameraInputs.find(camera => camera.id === "CAM-01")?.fileName).toBe("proof.mp4");
  });
});
