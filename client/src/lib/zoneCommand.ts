export type ZoneId = "ENTRY" | "LOBBY" | "CORRIDOR_A" | "KITCHEN" | "STAIRWELL_B" | "EXIT";
export type ZoneBand = "LOW" | "MODERATE" | "HIGH" | "CRITICAL" | "UNKNOWN";

export type CommandCamera = {
  id: string; zoneId: string; enabled: boolean; loaded: boolean; healthState: string;
  visionStatus: string; fireConfidence: number; smokeConfidence: number; obstructionConfidence: number;
  people: number; tracks: Array<{ id: string; status?: string }>;
};

export type ZoneState = {
  id: ZoneId; label: string; x: number; y: number; risk: number | null; band: ZoneBand;
  coverage: number; people: number; cameraId?: string; evidence: string; blocked: boolean;
};

export type RouteResult = {
  path: ZoneId[]; alternate: ZoneId[]; cost: number | null;
  status: "RECOMMENDED" | "PARTIAL" | "NO_SAFE_ROUTE" | "UNKNOWN";
  reason: string;
};

const ZONES: Array<Omit<ZoneState, "risk" | "band" | "coverage" | "people" | "cameraId" | "evidence" | "blocked">> = [
  { id: "ENTRY", label: "Response entry", x: 10, y: 77 },
  { id: "LOBBY", label: "North lobby", x: 29, y: 55 },
  { id: "CORRIDOR_A", label: "Corridor A", x: 49, y: 55 },
  { id: "KITCHEN", label: "Kitchen", x: 71, y: 30 },
  { id: "STAIRWELL_B", label: "Stairwell B", x: 70, y: 78 },
  { id: "EXIT", label: "Service exit", x: 91, y: 78 },
];

const CAMERA_ZONE: Record<string, ZoneId> = { "CAM-01": "LOBBY", "CAM-02": "CORRIDOR_A", "CAM-03": "KITCHEN", "CAM-04": "STAIRWELL_B" };
const EDGES: Array<[ZoneId, ZoneId, number]> = [
  ["ENTRY", "LOBBY", 10], ["LOBBY", "CORRIDOR_A", 12], ["CORRIDOR_A", "KITCHEN", 11],
  ["LOBBY", "STAIRWELL_B", 15], ["STAIRWELL_B", "EXIT", 11], ["CORRIDOR_A", "STAIRWELL_B", 10], ["KITCHEN", "EXIT", 20],
];

const clamp = (value: number, min = 0, max = 100) => Math.min(max, Math.max(min, value));
const bandFor = (risk: number | null): ZoneBand => risk === null ? "UNKNOWN" : risk >= 75 ? "CRITICAL" : risk >= 50 ? "HIGH" : risk >= 25 ? "MODERATE" : "LOW";

export function buildZoneStates(cameras: CommandCamera[], environmentalRisk: number | null): ZoneState[] {
  return ZONES.map(zone => {
    const camera = cameras.find(item => CAMERA_ZONE[item.id] === zone.id);
    if (!camera) return { ...zone, risk: zone.id === "ENTRY" || zone.id === "EXIT" ? 8 : null, band: zone.id === "ENTRY" || zone.id === "EXIT" ? "LOW" : "UNKNOWN", coverage: zone.id === "ENTRY" || zone.id === "EXIT" ? 100 : 0, people: 0, evidence: zone.id === "ENTRY" || zone.id === "EXIT" ? "Known ingress/egress topology" : "No mapped camera", blocked: false };
    const coverage = camera.enabled ? Math.round(100 * (1 - camera.obstructionConfidence)) : 0;
    const visual = (camera.fireConfidence * 0.65 + camera.smokeConfidence * 0.35) * 100;
    const environmental = environmentalRisk === null ? 0 : environmentalRisk * 0.16;
    const risk = !camera.enabled ? null : Math.round(clamp(visual + environmental + (coverage < 45 ? 10 : 0)) * 10) / 10;
    const evidence = !camera.enabled ? "Camera cut off · coverage gap" : camera.loaded ? `${camera.id} · fire ${Math.round(camera.fireConfidence * 100)}% · smoke ${Math.round(camera.smokeConfidence * 100)}%` : `${camera.id} awaiting local clip`;
    return { ...zone, risk, band: bandFor(risk), coverage, people: camera.tracks.filter(track => track.status !== "LAST_SEEN").length || camera.people, cameraId: camera.id, evidence, blocked: risk !== null && risk >= 75 };
  });
}

function edgeCost(left: ZoneState, right: ZoneState, distance: number) {
  if (left.blocked || right.blocked) return Number.POSITIVE_INFINITY;
  const risks = [left.risk, right.risk].filter((value): value is number => value !== null);
  const averageRisk = risks.length ? risks.reduce((sum, value) => sum + value, 0) / risks.length : 45;
  const coveragePenalty = (200 - left.coverage - right.coverage) * 0.35;
  return distance + averageRisk * 1.65 + coveragePenalty;
}

function shortestPath(start: ZoneId, target: ZoneId, zones: ZoneState[], excludedEdge?: string) {
  const zoneById = Object.fromEntries(zones.map(zone => [zone.id, zone])) as Record<ZoneId, ZoneState>;
  const dist = new Map<ZoneId, number>(ZONES.map(zone => [zone.id, Number.POSITIVE_INFINITY]));
  const previous = new Map<ZoneId, ZoneId>();
  const pending = new Set<ZoneId>(ZONES.map(zone => zone.id));
  dist.set(start, 0);
  while (pending.size) {
    const current = Array.from(pending).sort((a, b) => (dist.get(a) ?? Infinity) - (dist.get(b) ?? Infinity))[0];
    if (!current || (dist.get(current) ?? Infinity) === Infinity) break;
    pending.delete(current);
    if (current === target) break;
    EDGES.forEach(([from, to, length]) => {
      if (from !== current && to !== current) return;
      const neighbor = from === current ? to : from;
      if (!pending.has(neighbor) || excludedEdge === [from, to].sort().join("|")) return;
      const candidate = (dist.get(current) ?? Infinity) + edgeCost(zoneById[current], zoneById[neighbor], length);
      if (candidate < (dist.get(neighbor) ?? Infinity)) { dist.set(neighbor, candidate); previous.set(neighbor, current); }
    });
  }
  const cost = dist.get(target) ?? Infinity;
  if (!Number.isFinite(cost)) return { path: [] as ZoneId[], cost: null };
  const path: ZoneId[] = [target];
  let node = target;
  while (node !== start) { const prior = previous.get(node); if (!prior) return { path: [] as ZoneId[], cost: null }; path.unshift(prior); node = prior; }
  return { path, cost: Math.round(cost * 10) / 10 };
}

export function computeRiskAwareRoute(start: ZoneId, target: ZoneId, zones: ZoneState[]): RouteResult {
  const source = zones.find(zone => zone.id === start);
  const destination = zones.find(zone => zone.id === target);
  if (!source || !destination || source.risk === null || destination.risk === null) return { path: [], alternate: [], cost: null, status: "UNKNOWN", reason: "Start or destination zone has insufficient live coverage." };
  const primary = shortestPath(start, target, zones);
  if (!primary.path.length) return { path: [], alternate: [], cost: null, status: "NO_SAFE_ROUTE", reason: "Every connected route crosses a critical/prohibited zone." };
  const firstEdge = primary.path.length > 1 ? [primary.path[0], primary.path[1]].sort().join("|") : undefined;
  const backup = shortestPath(start, target, zones, firstEdge);
  const uncertain = primary.path.some(id => (zones.find(zone => zone.id === id)?.coverage ?? 0) < 60);
  return { path: primary.path, alternate: backup.path, cost: primary.cost, status: uncertain ? "PARTIAL" : "RECOMMENDED", reason: uncertain ? "Route avoids known critical zones but crosses degraded coverage; operator verification required." : "Lowest observed-risk path based on current zone hazard and coverage costs." };
}

export const buildingZones = ZONES;
export const cameraZoneMap = CAMERA_ZONE;
