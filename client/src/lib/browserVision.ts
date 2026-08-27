import { FilesetResolver, ObjectDetector, type Detection } from "@mediapipe/tasks-vision";

export type BrowserTrack = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  status: "TRACKED" | "LAST_SEEN";
  lastSeenAt: number;
};

export type BrowserVisionState = {
  status: "IDLE" | "LOADING" | "READY" | "FAILED";
  message: string;
  tracks: BrowserTrack[];
  livePeople: number;
};

type MemoryTrack = Omit<BrowserTrack, "status">;
type PendingTrack = Omit<MemoryTrack, "id"> & { confirmations: number };
type Geometry = Pick<MemoryTrack, "x" | "y" | "width" | "height">;

const LAST_SEEN_SECONDS = 30;
const CONFIRMATION_FRAMES = 3;
let detectorPromise: Promise<ObjectDetector> | null = null;

async function createDetector(delegate: "GPU" | "CPU") {
  const fileset = await FilesetResolver.forVisionTasks("/vision/wasm");
  return ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: "/vision/models/efficientdet_lite2.tflite", delegate },
    runningMode: "VIDEO",
    scoreThreshold: 0.22,
    maxResults: 8,
    categoryAllowlist: ["person"],
  });
}

/** Loads a local browser-side person detector. GPU is preferred, with a transparent CPU fallback. */
export function getBrowserPersonDetector() {
  if (!detectorPromise) detectorPromise = createDetector("GPU").catch(() => createDetector("CPU"));
  return detectorPromise;
}

function overlap(a: Geometry, b: Geometry) {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

function containment(a: Geometry, b: Geometry) {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const smaller = Math.min(a.width * a.height, b.width * b.height);
  return smaller > 0 ? intersection / smaller : 0;
}

function distance(a: Geometry, b: Geometry) {
  const dx = a.x + a.width / 2 - (b.x + b.width / 2);
  const dy = a.y + a.height / 2 - (b.y + b.height / 2);
  return Math.sqrt(dx * dx + dy * dy) / 100;
}

function related(a: Geometry, b: Geometry) {
  const areaRatio = Math.min(a.width * a.height, b.width * b.height) / Math.max(1, Math.max(a.width * a.height, b.width * b.height));
  return overlap(a, b) >= 0.08 || containment(a, b) >= 0.65 || (distance(a, b) <= 0.25 && areaRatio >= 0.28);
}

function personDetections(detections: Detection[], videoWidth: number, videoHeight: number) {
  const candidates = detections.flatMap(detection => {
    const category = detection.categories?.[0];
    const box = detection.boundingBox;
    if (!box || !category || category.categoryName !== "person" || videoWidth <= 0 || videoHeight <= 0) return [];
    const x = Math.max(0, Math.min(100, box.originX / videoWidth * 100));
    const y = Math.max(0, Math.min(100, box.originY / videoHeight * 100));
    const width = Math.max(0, Math.min(100 - x, box.width / videoWidth * 100));
    const height = Math.max(0, Math.min(100 - y, box.height / videoHeight * 100));
    if (width < 1 || height < 2) return [];
    return [{ x, y, width, height, confidence: category.score ?? 0 }];
  }).sort((a, b) => b.confidence - a.confidence);

  // Collapse nested/overlapping boxes that describe the same physical person.
  return candidates.filter((candidate, index) => !candidates.slice(0, index).some(accepted => overlap(candidate, accepted) >= 0.40 || containment(candidate, accepted) >= 0.70));
}

/**
 * A local identity registry. A person is only assigned an ID after repeated nearby detections;
 * that prevents one-frame false positives or shifting boxes from becoming extra people.
 */
export class BrowserPersonTracker {
  private tracks = new Map<string, MemoryTrack>();
  private pending: PendingTrack[] = [];
  private nextId = 1;

  update(detections: Detection[], videoWidth: number, videoHeight: number, videoTime: number): BrowserTrack[] {
    const people = personDetections(detections, videoWidth, videoHeight);
    const unmatchedTracks = new Set(this.tracks.keys());
    const unmatchedPending = new Set(this.pending.map((_, index) => index));
    const live: BrowserTrack[] = [];

    people.forEach(person => {
      let bestId: string | undefined;
      let bestScore = 0;
      unmatchedTracks.forEach(id => {
        const prior = this.tracks.get(id);
        if (!prior || !related(person, prior)) return;
        const score = overlap(person, prior) + containment(person, prior) * 0.4 + Math.max(0, 0.25 - distance(person, prior));
        if (score > bestScore) { bestScore = score; bestId = id; }
      });
      if (bestId) {
        unmatchedTracks.delete(bestId);
        const tracked: MemoryTrack = { id: bestId, ...person, lastSeenAt: videoTime };
        this.tracks.set(bestId, tracked);
        live.push({ ...tracked, status: "TRACKED" });
        return;
      }

      let pendingIndex: number | undefined;
      let pendingScore = 0;
      unmatchedPending.forEach(index => {
        const candidate = this.pending[index];
        if (!candidate || videoTime - candidate.lastSeenAt > 1.5 || !related(person, candidate)) return;
        const score = overlap(person, candidate) + containment(person, candidate) * 0.4 + Math.max(0, 0.25 - distance(person, candidate));
        if (score > pendingScore) { pendingScore = score; pendingIndex = index; }
      });
      if (pendingIndex !== undefined) {
        const candidate = this.pending[pendingIndex]!;
        unmatchedPending.delete(pendingIndex);
        const promoted = { ...person, lastSeenAt: videoTime, confirmations: candidate.confirmations + 1 };
        if (promoted.confirmations >= CONFIRMATION_FRAMES) {
          const id = `P-${String(this.nextId++).padStart(3, "0")}`;
          const tracked: MemoryTrack = { id, ...person, lastSeenAt: videoTime };
          this.tracks.set(id, tracked);
          live.push({ ...tracked, status: "TRACKED" });
          this.pending.splice(pendingIndex, 1);
        } else this.pending[pendingIndex] = promoted;
      } else this.pending.push({ ...person, lastSeenAt: videoTime, confirmations: 1 });
    });

    this.pending = this.pending.filter(pending => videoTime - pending.lastSeenAt <= 1.5);
    const retained: BrowserTrack[] = [];
    this.tracks.forEach((track, id) => {
      if (videoTime - track.lastSeenAt > LAST_SEEN_SECONDS) {
        this.tracks.delete(id);
        return;
      }
      if (!live.some(current => current.id === id)) retained.push({ ...track, status: "LAST_SEEN" });
    });
    return [...live, ...retained].sort((left, right) => left.id.localeCompare(right.id));
  }

  reset() {
    this.tracks.clear();
    this.pending = [];
    this.nextId = 1;
  }
}
