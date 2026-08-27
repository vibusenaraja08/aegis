export type TriageTrack = {
  id: string;
  confidence: number;
  status?: "TRACKED" | "LAST_SEEN";
  lastSeenAt?: number;
};

export type TriageCamera = {
  id: string;
  enabled: boolean;
  loaded: boolean;
  fireConfidence: number;
  smokeConfidence: number;
  obstructionConfidence: number;
  tracks: TriageTrack[];
};

export type PersonNotification = {
  id: string;
  cameraId: string;
  danger: number;
  deployed: boolean;
  confidence: number;
  status: "TRACKED" | "LAST_SEEN";
  lastSeenAt?: number;
};

export function personDanger(camera: Pick<TriageCamera, "fireConfidence" | "smokeConfidence" | "obstructionConfidence">, confidence: number) {
  const cameraRisk = (camera.fireConfidence * 0.55 + camera.smokeConfidence * 0.3 + camera.obstructionConfidence * 0.15) * 100;
  return Math.round(Math.min(100, Math.max(0, cameraRisk * (0.82 + confidence * 0.18))));
}

export function personPriorityClass(danger: number) {
  return danger < 20 ? "green" : danger <= 60 ? "yellow" : "red";
}

export function buildPersonNotifications(cameras: TriageCamera[], deployedByPerson: Record<string, boolean> = {}) {
  return cameras
    .filter(camera => camera.enabled && camera.loaded)
    .flatMap(camera => camera.tracks.map(track => ({
      id: track.id,
      cameraId: camera.id,
      danger: personDanger(camera, track.confidence),
      deployed: Boolean(deployedByPerson[track.id]),
      confidence: Math.round(track.confidence * 100),
      status: track.status ?? "TRACKED" as const,
      lastSeenAt: track.lastSeenAt,
    })))
    .sort((left, right) => (left.status === right.status ? right.danger - left.danger || left.id.localeCompare(right.id) : left.status === "TRACKED" ? -1 : 1));
}

export function formatLastSeen(currentTime: number, lastSeenAt?: number) {
  if (lastSeenAt === undefined) return "Last seen unavailable";
  const seconds = Math.max(0, Math.floor(currentTime - lastSeenAt));
  return `Last seen ${seconds}s ago`;
}

/** Assigns registry positions exactly once, when each identity is first observed. */
export function reconcileFirstSeenOrder(current: Record<string, number>, people: Array<Pick<PersonNotification, "id">>) {
  let next = current;
  people.forEach(person => {
    if (next[person.id] !== undefined) return;
    if (next === current) next = { ...current };
    next[person.id] = Object.keys(next).length + 1;
  });
  return next;
}

/** Registry display order remains first-seen order, independent of changing severity. */
export function sortByFirstSeen<T extends Pick<PersonNotification, "id">>(people: T[], order: Record<string, number>) {
  return people.slice().sort((left, right) => (order[left.id] ?? Number.MAX_SAFE_INTEGER) - (order[right.id] ?? Number.MAX_SAFE_INTEGER));
}
