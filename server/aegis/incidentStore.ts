import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { DecisionSnapshot, HealthState, RiskBand } from "./engine";

export type IncidentLifecycle = "MONITORING" | "ACTIVE" | "ACKNOWLEDGED" | "RESOLVED";
export type IncidentAlertSeverity = "HIGH" | "CRITICAL" | "COVERAGE";

export type IncidentAlert = {
  id: string;
  incidentId: string;
  createdAt: string;
  severity: IncidentAlertSeverity;
  zoneId: string;
  sourceId: string;
  message: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
};

export type AuditEvent = {
  id: string;
  incidentId: string;
  at: string;
  action: string;
  category: "ENGINE" | "OPERATOR" | "ALERT" | "SYSTEM";
  detail: string;
};

export type StoredIncident = {
  id: string;
  createdAt: string;
  updatedAt: string;
  lifecycle: IncidentLifecycle;
  latestRiskBand: RiskBand;
  latestRiskScore: number | null;
  latestSnapshot: DecisionSnapshot;
  alerts: IncidentAlert[];
  audit: AuditEvent[];
  lastAction: string;
};

type StoreData = { version: 2; incidents: StoredIncident[] };

const now = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function defaultData(): StoreData { return { version: 2, incidents: [] }; }

/**
 * Small, deliberately dependency-free offline store. Atomic replacement prevents a half-written
 * audit file if the local process stops during a write. The app never sends this content off-device.
 */
export class LocalIncidentStore {
  private readonly filePath: string;
  private data: StoreData;

  constructor(filePath = resolve(process.env.AEGIS_RUNTIME_ROOT || process.cwd(), "data", "aegis-v2-incidents.json")) {
    this.filePath = filePath;
    this.data = this.load();
  }

  private load(): StoreData {
    try {
      if (!existsSync(this.filePath)) return defaultData();
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as Partial<StoreData>;
      if (parsed.version !== 2 || !Array.isArray(parsed.incidents)) return defaultData();
      return { version: 2, incidents: parsed.incidents as StoredIncident[] };
    } catch {
      // Preserve app availability: a malformed local file cannot stop incident command.
      return defaultData();
    }
  }

  private save() {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, `${JSON.stringify(this.data, null, 2)}\n`, "utf8");
    renameSync(temporaryPath, this.filePath);
  }

  private incidentFor(snapshot: DecisionSnapshot): StoredIncident {
    const existing = this.data.incidents.find(item => item.id === snapshot.replay.incidentId);
    if (existing) return existing;
    const created: StoredIncident = {
      id: snapshot.replay.incidentId,
      createdAt: now(),
      updatedAt: now(),
      lifecycle: "MONITORING",
      latestRiskBand: snapshot.risk.band,
      latestRiskScore: snapshot.risk.score,
      latestSnapshot: snapshot,
      alerts: [],
      audit: [],
      lastAction: "",
    };
    this.data.incidents.unshift(created);
    return created;
  }

  private addAudit(incident: StoredIncident, action: string, category: AuditEvent["category"], detail: string) {
    incident.audit.unshift({ id: newId("AUD"), incidentId: incident.id, at: now(), action, category, detail });
    incident.audit = incident.audit.slice(0, 250);
  }

  private upsertAlert(incident: StoredIncident, key: string, severity: IncidentAlertSeverity, zoneId: string, sourceId: string, message: string) {
    if (incident.alerts.some(alert => alert.id === key)) return;
    incident.alerts.unshift({ id: key, incidentId: incident.id, createdAt: now(), severity, zoneId, sourceId, message, acknowledgedAt: null, acknowledgedBy: null });
    incident.alerts = incident.alerts.slice(0, 150);
    this.addAudit(incident, "Alert raised", "ALERT", `${severity}: ${message}`);
  }

  /** Store only observed, local replay facts. Alerts are raised once per unique evidence state. */
  sync(snapshot: DecisionSnapshot) {
    const incident = this.incidentFor(snapshot);
    const previousBand = incident.latestRiskBand;
    incident.latestSnapshot = snapshot;
    incident.latestRiskBand = snapshot.risk.band;
    incident.latestRiskScore = snapshot.risk.score;
    incident.updatedAt = now();

    if (snapshot.risk.band === "HIGH" || snapshot.risk.band === "CRITICAL") {
      if (incident.lifecycle === "MONITORING") {
        incident.lifecycle = "ACTIVE";
        this.addAudit(incident, "Incident activated", "SYSTEM", `Risk reached ${snapshot.risk.band} (${snapshot.risk.score ?? "unknown"}/100).`);
      }
      this.upsertAlert(incident, `RISK-${incident.id}-${snapshot.risk.band}-P${snapshot.replay.phase}`, snapshot.risk.band, snapshot.replay.zoneId, "FUSION", `Fusion risk is ${snapshot.risk.band} at ${snapshot.risk.score ?? "unknown"}/100.`);
    }

    snapshot.replay.cameraInputs.forEach(camera => {
      if (!camera.enabled || camera.healthState === "OFFLINE") {
        this.upsertAlert(incident, `COVERAGE-${incident.id}-${camera.id}-OFFLINE`, "COVERAGE", camera.zoneId, camera.id, `${camera.label} is unavailable; its zone has a coverage gap.`);
      } else if (camera.healthState === "DEGRADED") {
        this.upsertAlert(incident, `COVERAGE-${incident.id}-${camera.id}-DEGRADED`, "COVERAGE", camera.zoneId, camera.id, `${camera.label} has degraded visibility or vision processing.`);
      }
    });

    if (snapshot.replay.lastAction && snapshot.replay.lastAction !== incident.lastAction) {
      this.addAudit(incident, "Engine event", "ENGINE", snapshot.replay.lastAction);
      incident.lastAction = snapshot.replay.lastAction;
    }
    if (previousBand !== snapshot.risk.band) this.addAudit(incident, "Risk band changed", "SYSTEM", `${previousBand} → ${snapshot.risk.band}.`);
    this.save();
    return this.summary(incident.id);
  }

  summary(incidentId: string) {
    const incident = this.data.incidents.find(item => item.id === incidentId);
    if (!incident) return null;
    return {
      id: incident.id,
      createdAt: incident.createdAt,
      updatedAt: incident.updatedAt,
      lifecycle: incident.lifecycle,
      latestRiskBand: incident.latestRiskBand,
      latestRiskScore: incident.latestRiskScore,
      openAlerts: incident.alerts.filter(alert => !alert.acknowledgedAt).length,
      auditCount: incident.audit.length,
      evidence: {
        attachedCameras: incident.latestSnapshot.replay.cameraInputs.filter(camera => camera.loaded).map(camera => ({ id: camera.id, zoneId: camera.zoneId, fileName: camera.fileName, visionStatus: camera.visionStatus })),
        activeSensors: incident.latestSnapshot.replay.sensorInputs.filter(sensor => sensor.enabled).map(sensor => ({ id: sensor.id, zoneId: sensor.zoneId, healthState: sensor.healthState })),
      },
    };
  }

  getAlerts(incidentId: string) { return this.data.incidents.find(item => item.id === incidentId)?.alerts ?? []; }
  getAudit(incidentId: string) { return this.data.incidents.find(item => item.id === incidentId)?.audit ?? []; }

  acknowledge(incidentId: string, alertId: string, operator = "LOCAL_OPERATOR") {
    const incident = this.data.incidents.find(item => item.id === incidentId);
    const alert = incident?.alerts.find(item => item.id === alertId);
    if (!incident || !alert) throw new Error("Incident alert not found");
    if (!alert.acknowledgedAt) {
      alert.acknowledgedAt = now();
      alert.acknowledgedBy = operator;
      if (incident.lifecycle === "ACTIVE") incident.lifecycle = "ACKNOWLEDGED";
      incident.updatedAt = now();
      this.addAudit(incident, "Alert acknowledged", "OPERATOR", `${alert.severity}: ${alert.message}`);
      this.save();
    }
    return alert;
  }

  transition(incidentId: string, lifecycle: IncidentLifecycle, operator = "LOCAL_OPERATOR", note = "") {
    const incident = this.data.incidents.find(item => item.id === incidentId);
    if (!incident) throw new Error("Incident not found");
    const prior = incident.lifecycle;
    incident.lifecycle = lifecycle;
    incident.updatedAt = now();
    this.addAudit(incident, "Incident lifecycle changed", "OPERATOR", `${prior} → ${lifecycle}${note ? `: ${note}` : ""}`);
    this.save();
    return this.summary(incidentId);
  }

  addNote(incidentId: string, note: string, operator = "LOCAL_OPERATOR") {
    const incident = this.data.incidents.find(item => item.id === incidentId);
    if (!incident) throw new Error("Incident not found");
    incident.updatedAt = now();
    this.addAudit(incident, "Operator note", "OPERATOR", `${operator}: ${note}`);
    this.save();
    return this.getAudit(incidentId)[0];
  }

  health(snapshot: DecisionSnapshot) {
    const cameras = snapshot.replay.cameraInputs.map(camera => ({ id: camera.id, label: camera.label, zoneId: camera.zoneId, healthState: camera.healthState, loaded: camera.loaded, visionStatus: camera.visionStatus }));
    const yoloStates = cameras.filter(camera => camera.loaded).map(camera => camera.visionStatus);
    const yoloStatus: HealthState = yoloStates.includes("FAILED") ? "DEGRADED" : yoloStates.includes("PROCESSING") || yoloStates.includes("QUEUED") ? "DEGRADED" : yoloStates.includes("READY") ? "AVAILABLE" : "NOT_LOADED";
    return {
      generatedAt: now(),
      localStore: { healthState: "AVAILABLE" as HealthState, file: join("data", "aegis-v2-incidents.json"), recordCount: this.data.incidents.length, localOnly: true },
      vision: { healthState: yoloStatus, preferred: "YOLO11n + ByteTrack", fallback: "MediaPipe EfficientDet-Lite2 browser-local", note: "Fallback is available in the local desktop client when preferred analysis is unavailable." },
      sensors: snapshot.replay.sensorInputs.map(sensor => ({ id: sensor.id, zoneId: sensor.zoneId, healthState: sensor.healthState, enabled: sensor.enabled })),
      cameras,
      coverageGap: snapshot.modalities.coverageGap,
    };
  }

  exportIncident(incidentId: string) {
    const incident = this.data.incidents.find(item => item.id === incidentId);
    if (!incident) throw new Error("Incident not found");
    return { exportedAt: now(), format: "AEGIS-V2-OFFLINE-EVIDENCE", localOnly: true, incident };
  }
}

export const localIncidentStore = new LocalIncidentStore();
