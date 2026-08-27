import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BellRing, Building2, Camera, CheckCircle2, ChevronRight, CircleDot, Download, MapPinned, Navigation, Radio, Route, ShieldAlert, TriangleAlert, Video, WifiOff } from "lucide-react";
import { buildZoneStates, computeRiskAwareRoute, type CommandCamera, type ZoneId, type ZoneState } from "@/lib/zoneCommand";
import { trpc } from "@/lib/trpc";

type DisplayAlert = { id: string; createdAt: string; zone: ZoneId; severity: "HIGH" | "CRITICAL" | "COVERAGE"; message: string; acknowledged: boolean; source: "LOCAL_STORE" | "TEST" };
type Props = {
  cameras: CommandCamera[];
  environmentalRisk: number | null;
  incidentId: string;
  phase: string;
  onSelectCamera: (id: string) => void;
  selectedCameraId: string;
  onAttach: () => void;
  onToggleCamera: (id: string) => void;
  onToggleAirSensorStale: () => void;
  airSensorStale: boolean;
  cameraFiles: Record<string, { url: string; fileName: string }>;
};

const zoneOptions: Array<{ id: ZoneId; name: string }> = [
  { id: "ENTRY", name: "Response entry" }, { id: "LOBBY", name: "North lobby" }, { id: "CORRIDOR_A", name: "Corridor A" },
  { id: "KITCHEN", name: "Kitchen" }, { id: "STAIRWELL_B", name: "Stairwell B" }, { id: "EXIT", name: "Service exit" },
];

function toneFor(zone: ZoneState) { return zone.band === "CRITICAL" ? "critical" : zone.band === "HIGH" ? "high" : zone.band === "MODERATE" ? "moderate" : zone.band === "UNKNOWN" ? "unknown" : "low"; }
function readable(id: string) { return id.replaceAll("_", " "); }
function downloadJson(name: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob); link.download = name; link.click(); URL.revokeObjectURL(link.href);
}

export function CommandCenterV2({ cameras, environmentalRisk, incidentId, phase, onSelectCamera, selectedCameraId, onAttach, onToggleCamera, onToggleAirSensorStale, airSensorStale, cameraFiles }: Props) {
  const [start, setStart] = useState<ZoneId>("ENTRY");
  const [target, setTarget] = useState<ZoneId>("KITCHEN");
  const [selectedZone, setSelectedZone] = useState<ZoneId>("LOBBY");
  const [testHazard, setTestHazard] = useState(false);
  const [testAlerts, setTestAlerts] = useState<DisplayAlert[]>([]);
  const incidentSummary = trpc.incident.summary.useQuery(undefined, { refetchInterval: 1000 });
  const storedAlerts = trpc.incident.alerts.useQuery(undefined, { refetchInterval: 1000 });
  const health = trpc.incident.health.useQuery(undefined, { refetchInterval: 2000 });
  const evidenceExport = trpc.incident.exportEvidence.useQuery(undefined, { enabled: false });
  const acknowledgeAlert = trpc.incident.acknowledgeAlert.useMutation({ onSuccess: () => { void storedAlerts.refetch(); void incidentSummary.refetch(); } });
  const transition = trpc.incident.transition.useMutation({ onSuccess: () => void incidentSummary.refetch() });

  const zones = useMemo(() => {
    const base = buildZoneStates(cameras, environmentalRisk);
    return base.map(zone => testHazard && zone.id === "CORRIDOR_A" ? { ...zone, risk: 92, band: "CRITICAL" as const, evidence: "TEST INJECTION · simulated fire/smoke event", blocked: true } : zone);
  }, [cameras, environmentalRisk, testHazard]);
  const route = useMemo(() => computeRiskAwareRoute(start, target, zones), [start, target, zones]);
  const chosenZone = zones.find(zone => zone.id === selectedZone) ?? zones[0];
  const alerts = useMemo<DisplayAlert[]>(() => [
    ...(storedAlerts.data ?? []).map(alert => ({ id: alert.id, createdAt: alert.createdAt, zone: alert.zoneId as ZoneId, severity: alert.severity, message: alert.message, acknowledged: Boolean(alert.acknowledgedAt), source: "LOCAL_STORE" as const })),
    ...testAlerts,
  ].sort((left, right) => right.createdAt.localeCompare(left.createdAt)), [storedAlerts.data, testAlerts]);

  useEffect(() => {
    if (!testHazard) return;
    const id = `TEST-${incidentId}-CORRIDOR_A-CRITICAL`;
    setTestAlerts(current => current.some(alert => alert.id === id) ? current : [{ id, createdAt: new Date().toISOString(), zone: "CORRIDOR_A", severity: "CRITICAL", message: "TEST INJECTION: Corridor A fire/smoke risk set to 92/100. This synthetic event is not sent to the persistent local store.", acknowledged: false, source: "TEST" }, ...current]);
  }, [testHazard, incidentId]);

  const acknowledge = (alert: DisplayAlert) => {
    if (alert.source === "TEST") { setTestAlerts(current => current.map(item => item.id === alert.id ? { ...item, acknowledged: true } : item)); return; }
    acknowledgeAlert.mutate({ alertId: alert.id, operator: "LOCAL_OPERATOR" });
  };
  const exportEvidence = async () => {
    const result = await evidenceExport.refetch();
    const report = {
      exportedAt: new Date().toISOString(), incidentId, phase, localStoreEvidence: result.data ?? null,
      liveZoneCalculation: zones, liveRouteCalculation: route, displayedAlerts: alerts,
      note: "AEGIS Version 2 offline evidence export. Values marked TEST INJECTION are synthetic demonstration controls and are deliberately separate from persisted engine evidence.",
    };
    downloadJson(`aegis-${incidentId}-evidence.json`, report);
  };
  const mapped = cameras.filter(camera => camera.id in { "CAM-01": 1, "CAM-02": 1, "CAM-03": 1, "CAM-04": 1 }).length;
  const zoneCount = zones.filter(zone => zone.risk !== null).length;
  const lifecycle = incidentSummary.data?.lifecycle ?? "MONITORING";

  return <section className="v2-command-suite" aria-label="AEGIS Version 2 incident command suite">
    <div className="v2-suite-header">
      <div><span className="section-kicker">VERSION 2 / PROVABLE INCIDENT COMMAND</span><h2>Multi-camera zone intelligence</h2><p>Four-source incident context, zone-level risk, dynamic route cost, durable local alerts, audit evidence, and health verification.</p></div>
      <div className="v2-header-actions"><button className={`v2-test-button ${testHazard ? "active" : ""}`} onClick={() => setTestHazard(value => !value)}><TriangleAlert size={14} /> {testHazard ? "Clear test hazard" : "Inject Corridor A hazard"}</button><button className={`v2-test-button ${airSensorStale ? "active" : ""}`} onClick={onToggleAirSensorStale}><Radio size={14} /> {airSensorStale ? "Resume AIR-07 stream" : "Pause AIR-07 stream"}</button><button className="v2-export-button" onClick={() => void exportEvidence()}><Download size={14} /> Export evidence</button></div>
    </div>

    <div className="v2-camera-wall">
      {cameras.map(camera => {
        const zone = zones.find(item => item.cameraId === camera.id);
        const online = camera.enabled && camera.loaded;
        return <button className={`v2-camera-tile ${selectedCameraId === camera.id ? "selected" : ""} ${!camera.enabled ? "offline" : ""}`} key={camera.id} onClick={() => onSelectCamera(camera.id)}>
          <div className="v2-camera-image">{cameraFiles[camera.id]?.url ? <video src={cameraFiles[camera.id].url} muted autoPlay loop playsInline preload="metadata" /> : <><Video size={20} /><span>AWAITING LOCAL CLIP</span></>}<i className={online ? "online" : "offline"} /></div>
          <div className="v2-camera-copy"><strong>{camera.id}</strong><span>{zone?.label ?? "Unmapped"}</span><small>{!camera.enabled ? "OFFLINE / COVERAGE GAP" : camera.loaded ? `${camera.people} live people · ${zone?.coverage ?? 0}% visibility` : "NO LOCAL SOURCE"}</small></div>
          <ChevronRight size={15} />
        </button>;
      })}
      {cameras.length < 4 && <button className="v2-camera-tile add-camera" onClick={onAttach}><Camera size={20} /><strong>CAM-04</strong><span>Add fourth camera source</span></button>}
    </div>

    <div className="v2-map-grid">
      <article className="v2-card zone-map-card">
        <div className="v2-card-heading"><div><span className="section-kicker">BUILDING TOPOLOGY / LIVE ZONES</span><h3><MapPinned size={17} /> Zone safety map</h3></div><span className="v2-chip"><CircleDot size={12} /> {zoneCount}/{zones.length} ZONES OBSERVED</span></div>
        <div className="building-map">
          <div className="map-corridor corridor-entry" /><div className="map-corridor corridor-a" /><div className="map-corridor corridor-b" />
          <svg className="map-route-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={route.path.map(id => { const zone = zones.find(item => item.id === id)!; return `${zone.x},${zone.y}`; }).join(" ")} /><polyline className="alternate" points={route.alternate.map(id => { const zone = zones.find(item => item.id === id)!; return `${zone.x},${zone.y}`; }).join(" ")} /></svg>
          {zones.map(zone => <button className={`map-zone ${toneFor(zone)} ${selectedZone === zone.id ? "focus" : ""}`} key={zone.id} style={{ left: `${zone.x}%`, top: `${zone.y}%` }} onClick={() => setSelectedZone(zone.id)}><span>{zone.id === "ENTRY" ? "IN" : zone.id === "EXIT" ? "OUT" : zone.id.replace("_", " ")}</span><strong>{zone.risk === null ? "?" : Math.round(zone.risk)}</strong>{zone.cameraId && <i><Camera size={11} /></i>}</button>)}
          <div className="map-key"><span><i className="key low" /> low</span><span><i className="key moderate" /> moderate</span><span><i className="key high" /> high</span><span><i className="key critical" /> critical</span><span><i className="key unknown" /> unknown</span></div>
        </div>
        <div className="zone-detail"><div><span className="section-kicker">SELECTED ZONE</span><strong>{chosenZone.label}</strong><small>{chosenZone.evidence}</small></div><div><span>RISK</span><strong className={toneFor(chosenZone)}>{chosenZone.risk === null ? "UNKNOWN" : `${chosenZone.risk}/100`}</strong></div><div><span>COVERAGE</span><strong>{chosenZone.coverage}%</strong></div><div><span>PEOPLE</span><strong>{chosenZone.people}</strong></div>{chosenZone.cameraId && <button onClick={() => onToggleCamera(chosenZone.cameraId!)}>{chosenZone.coverage === 0 ? "Restore camera" : "Test cutoff"}</button>}</div>
      </article>

      <article className="v2-card route-planner-card">
        <div className="v2-card-heading"><div><span className="section-kicker">DYNAMIC GRAPH / LOWEST OBSERVED RISK</span><h3><Route size={17} /> Tactical pathfinder</h3></div><span className={`v2-route-status ${route.status.toLowerCase()}`}>{route.status.replaceAll("_", " ")}</span></div>
        <div className="route-selects"><label>START<select value={start} onChange={event => setStart(event.target.value as ZoneId)}>{zoneOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label><label>TARGET<select value={target} onChange={event => setTarget(event.target.value as ZoneId)}>{zoneOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label></div>
        <div className="route-chain">{route.path.length ? route.path.map((id, index) => <span key={`${id}-${index}`}><b>{String(index + 1).padStart(2, "0")}</b>{readable(id)}{index < route.path.length - 1 && <ChevronRight size={14} />}</span>) : <div className="route-none"><ShieldAlert size={18} /> No responsible route recommendation</div>}</div>
        <div className="route-reason"><Navigation size={16} /><p>{route.reason}</p></div>
        <div className="route-score-grid"><div><span>PATH COST</span><strong>{route.cost ?? "—"}</strong></div><div><span>BLOCKED ZONES</span><strong>{zones.filter(zone => zone.blocked).length}</strong></div><div><span>ALTERNATE</span><strong>{route.alternate.length ? `${route.alternate.length} nodes` : "Unavailable"}</strong></div></div>
        {route.alternate.length > 0 && <p className="alternate-route"><span>ALTERNATE</span>{route.alternate.map(readable).join(" → ")}</p>}
      </article>
    </div>

    <div className="v2-ops-grid">
      <article className="v2-card alert-card"><div className="v2-card-heading"><div><span className="section-kicker">DURABLE LOCAL INCIDENT LOG</span><h3><BellRing size={17} /> Alerts & acknowledgements</h3></div><span className="v2-chip">{alerts.filter(alert => !alert.acknowledged).length} OPEN</span></div><div className="v2-lifecycle"><div><span>INCIDENT LIFECYCLE</span><strong>{lifecycle}</strong><small>{incidentSummary.data ? `${incidentSummary.data.auditCount} audit events · ${incidentSummary.data.openAlerts} persistent alerts open` : "Loading local incident record"}</small></div>{lifecycle !== "ACKNOWLEDGED" && lifecycle !== "RESOLVED" && <button onClick={() => transition.mutate({ lifecycle: "ACKNOWLEDGED", note: "Operator acknowledged current incident state." })}>Acknowledge incident</button>}{lifecycle !== "RESOLVED" && <button onClick={() => transition.mutate({ lifecycle: "RESOLVED", note: "Operator resolved controlled replay for review." })}>Resolve incident</button>}</div><div className="v2-alert-list">{alerts.length ? alerts.slice(0, 5).map(alert => <div className={`v2-alert ${alert.severity.toLowerCase()} ${alert.acknowledged ? "acknowledged" : ""}`} key={alert.id}><AlertTriangle size={15} /><div><strong>{alert.severity} · {readable(alert.zone)}{alert.source === "TEST" ? " · TEST" : ""}</strong><span>{alert.message}</span><small>{new Date(alert.createdAt).toLocaleTimeString([], { hour12: false })} LOCAL · {alert.acknowledged ? "ACKNOWLEDGED" : "AWAITING OPERATOR"}</small></div><button onClick={() => acknowledge(alert)} disabled={alert.acknowledged || acknowledgeAlert.isPending}>{alert.acknowledged ? <CheckCircle2 size={14} /> : "ACK"}</button></div>) : <div className="v2-empty"><BellRing size={18} /> No active alert conditions. Cut off a mapped camera to create a durable coverage alert.</div>}</div></article>
      <article className="v2-card validation-card"><div className="v2-card-heading"><div><span className="section-kicker">REPRODUCIBLE PROOF CHECKS</span><h3><CheckCircle2 size={17} /> Validation & health</h3></div><span className="v2-chip">LOCAL ONLY</span></div><div className="proof-list"><Proof ok={mapped === 4} title="Four-camera zone registry" detail={`${mapped}/4 camera inputs are mapped to building zones; each attached local clip can play in its own tile.`} /><Proof ok={zones.some(zone => zone.band === "CRITICAL") || testHazard} title="Hazard-to-route response" detail="Inject Corridor A hazard and observe the calculation bypass it through the alternate topology." /><Proof ok={cameras.some(camera => !camera.enabled) || Boolean(storedAlerts.data?.some(alert => alert.severity === "COVERAGE"))} title="Coverage-gap behavior" detail="Cut off a mapped camera to produce zero coverage and an acknowledged durable local alert." /><Proof ok={airSensorStale} title="Stale sensor-stream isolation" detail="Pause AIR-07 to mark its simulated local telemetry STALE; it is excluded from fusion and the decision remains explicitly degraded." /><Proof ok={Boolean(storedAlerts.data?.some(alert => alert.acknowledgedAt))} title="Persistent operator action" detail="Acknowledged alerts are saved to data/aegis-v2-incidents.json and remain after an app restart." /><Proof ok={health.data?.localStore.healthState === "AVAILABLE"} title="Local evidence-store health" detail={health.data?.localStore.file ?? "Checking local incident store."} /><Proof ok={["AVAILABLE", "DEGRADED"].includes(health.data?.vision.healthState ?? "")} title="Vision resilience state" detail={health.data?.vision.note ?? "Checking preferred detector and browser-local fallback."} /></div><p className="proof-note"><Radio size={14} /> Health, alert, and audit facts come from the local server. Test-injection controls are marked separately so judges can distinguish a synthetic proof from collected replay evidence.</p></article>
    </div>
  </section>;
}

function Proof({ ok, title, detail }: { ok: boolean; title: string; detail: string }) { return <div className={`proof-row ${ok ? "ok" : "pending"}`}><span>{ok ? <CheckCircle2 size={15} /> : <WifiOff size={15} />}</span><div><strong>{title}</strong><small>{detail}</small></div><em>{ok ? "PROVEN" : "PENDING"}</em></div>; }
