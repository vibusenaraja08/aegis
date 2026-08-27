/* AEGIS Tactical Observatory — dark, offline-first responder command surface. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { ObjectDetector } from "@mediapipe/tasks-vision";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BatteryMedium,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  CloudOff,
  Crosshair,
  Eye,
  FastForward,
  Info,
  Layers3,
  LockKeyhole,
  Maximize2,
  Minimize2,
  Mic2,
  Pause,
  Play,
  Radio,
  Rewind,
  RotateCcw,
  Route,
  ScanLine,
  Settings2,
  ShieldCheck,
  Siren,
  SlidersHorizontal,
  Square,
  Thermometer,
  TimerReset,
  TriangleAlert,
  Upload,
  Users,
  Volume2,
  Waves,
  Wind,
  X,
  Zap,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { buildVideoOverlayState, clampVideoTime, fullscreenButtonLabel, operatorShellClass, syncVideoTime } from "@/lib/videoReplay";
import { buildPersonNotifications, formatLastSeen, reconcileFirstSeenOrder, sortByFirstSeen, type PersonNotification } from "@/lib/triage";
import { BrowserPersonTracker, getBrowserPersonDetector, type BrowserTrack, type BrowserVisionState } from "@/lib/browserVision";
import { CommandCenterV2 } from "@/components/CommandCenterV2";

const brandOrange = "#F36B3B";
const textureUrl = "/manus-storage/aegis-command-texture_7a1a37f9.png";

type CameraFile = { url: string; fileName: string; duration?: number; localPath?: string };
type ActionLog = { id: number; time: string; message: string; tone: "normal" | "danger" | "success" };
const EMPTY_BROWSER_VISION: BrowserVisionState = { status: "IDLE", message: "Browser fallback is standing by.", tracks: [], livePeople: 0 };

const phaseCopy = {
  BASELINE: { eyebrow: "PHASE 01", title: "Baseline", detail: "People / smoke watch", color: "#F6D36C" },
  ESCALATION: { eyebrow: "PHASE 02", title: "Escalation", detail: "Smoke + fire rise", color: "#F6B84B" },
  CRITICAL: { eyebrow: "PHASE 03", title: "Critical", detail: "Flashover / whiteout", color: "#F36B3B" },
};

export default function Home() {
  const { data, isLoading, isError, refetch } = trpc.demo.decision.useQuery(undefined, { refetchInterval: 1000 });
  const start = trpc.demo.start.useMutation({ onSuccess: () => refetch() });
  const pause = trpc.demo.pause.useMutation({ onSuccess: () => refetch() });
  const resume = trpc.demo.resume.useMutation({ onSuccess: () => refetch() });
  const stop = trpc.demo.stop.useMutation({ onSuccess: () => refetch() });
  const reset = trpc.demo.reset.useMutation({ onSuccess: () => { setCameraFiles({}); setActions([]); refetch(); } });
  const restart = trpc.demo.restart.useMutation({ onSuccess: () => refetch() });
  const advance = trpc.demo.advance.useMutation({ onSuccess: () => refetch() });
  const seek = trpc.demo.seek.useMutation({ onSuccess: () => refetch() });
  const setRate = trpc.demo.setRate.useMutation({ onSuccess: () => refetch() });
  const toggleCamera = trpc.demo.toggleCamera.useMutation({ onSuccess: () => refetch() });
  const toggleSensor = trpc.demo.toggleSensor.useMutation({ onSuccess: () => refetch() });
  const toggleSensorStale = trpc.demo.toggleSensorStale.useMutation({ onSuccess: () => refetch(), onError: error => toast.error(error.message) });
  const loadMedia = trpc.demo.loadMedia.useMutation({ onSuccess: () => refetch() });
  const retryVision = trpc.demo.retryVision.useMutation({ onSuccess: () => refetch(), onError: error => toast.error(error.message) });
  const [cameraFiles, setCameraFiles] = useState<Record<string, CameraFile>>({});
  const [actions, setActions] = useState<ActionLog[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("CAM-01");
  const [isFullscreen, setIsFullscreen] = useState(() => new URLSearchParams(window.location.search).get("expanded") === "1");
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [deployedByPerson, setDeployedByPerson] = useState<Record<string, boolean>>({});
  const previousAction = useRef("");
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const browserTrackers = useRef<Record<string, BrowserPersonTracker>>({});
  const [browserDetector, setBrowserDetector] = useState<ObjectDetector | null>(null);
  const [browserVision, setBrowserVision] = useState<Record<string, BrowserVisionState>>({});
  const [firstSeenOrder, setFirstSeenOrder] = useState<Record<string, number>>({});
  const [lastKnownDanger, setLastKnownDanger] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!data?.replay.lastAction || previousAction.current === data.replay.lastAction) return;
    previousAction.current = data.replay.lastAction;
    const tone: ActionLog["tone"] = /cut off|offline|excluded|UNKNOWN/i.test(data.replay.lastAction) ? "danger" : /restored|loaded|started|resumed/i.test(data.replay.lastAction) ? "success" : "normal";
    setActions((current) => [{ id: Date.now(), time: new Date().toLocaleTimeString([], { hour12: false }), message: data.replay.lastAction, tone }, ...current].slice(0, 5));
  }, [data?.replay.lastAction]);

  const run = (operation: () => void, message?: string) => {
    operation();
    if (message) toast(message);
  };

  const cameras = data?.replay.cameraInputs ?? [];
  const sensors = data?.replay.sensorInputs ?? [];
  const risk = data?.risk;
  const phase = data?.replay.phaseLabel ?? "BASELINE";
  const phaseInfo = phaseCopy[phase as keyof typeof phaseCopy] ?? phaseCopy.BASELINE;
  const score = risk?.score ?? null;
  const scorePct = score === null ? 0 : Math.round(score);
  const scoreColor = score === null ? "#8A8A8A" : score >= 75 ? "#F36B3B" : score >= 50 ? "#F6B84B" : score >= 25 ? "#F6D36C" : "#F6D36C";
  const selectedCamera = cameras.find((camera) => camera.id === selectedCameraId) ?? cameras[0];
  const currentFile = selectedCamera ? cameraFiles[selectedCamera.id] : undefined;
  const cameraUrl = currentFile?.url;
  const overlayState = buildVideoOverlayState(selectedCamera);
  const activeCameras = cameras.filter((camera) => camera.enabled && camera.loaded).length;
  const activeSensors = sensors.filter((sensor) => sensor.enabled).length;
  const cameraVisibility = selectedCamera ? Math.round(selectedCamera.enabled ? Math.max(0, 100 * (1 - selectedCamera.obstructionConfidence)) : 0) : 0;
  const contributionItems = [
    { name: "camera", value: cameraVisibility, color: cameraVisibility > 60 ? "#64E0A0" : cameraVisibility > 20 ? "#F6D36C" : "#F36B3B" },
    { name: "audio", value: risk?.modalityContributions.audio ?? 0, color: "#E7EDF5" },
    { name: "environment", value: risk?.modalityContributions.environment ?? 0, color: brandOrange },
  ];
  const visibleContributors = (risk?.dominantContributors ?? []).filter(item => item !== "temporal").map(item => item === "vision" ? "camera" : item);
  const cameraFileInput = useRef<HTMLInputElement>(null);

  const sensorsByCategory = useMemo(() => ({
    temperature: sensors.filter((sensor) => sensor.category === "temperature"),
    smoke_gas: sensors.filter((sensor) => sensor.category === "smoke_gas"),
    vibration: sensors.filter((sensor) => sensor.category === "vibration"),
    audio: sensors.filter((sensor) => sensor.category === "audio"),
  }), [sensors]);

  const browserTracks = selectedCamera ? (browserVision[selectedCamera.id]?.tracks ?? []) : [];
  const browserRegistryReady = selectedCamera ? browserVision[selectedCamera.id]?.status === "READY" : false;
  // Registry identities always come from one local association stream. YOLO remains active for
  // camera analysis, but its occasional raw-ID churn can never add duplicate people to the list.
  const effectiveCameras = useMemo(() => cameras.map(camera => camera.id === selectedCamera?.id && browserRegistryReady ? { ...camera, loaded: true, tracks: browserTracks } : camera), [cameras, browserTracks, browserRegistryReady, selectedCamera?.id]);
  const rawPeople = useMemo<PersonNotification[]>(() => buildPersonNotifications(effectiveCameras, deployedByPerson), [effectiveCameras, deployedByPerson]);
  const riskSignature = rawPeople.map(person => `${person.id}:${person.status}:${person.danger}`).sort().join("|");
  useEffect(() => {
    setLastKnownDanger(current => {
      let next = current;
      rawPeople.filter(person => person.status === "TRACKED").forEach(person => {
        if (next[person.id] === person.danger) return;
        if (next === current) next = { ...current };
        next[person.id] = person.danger;
      });
      return next;
    });
  }, [riskSignature]);
  const detectedPeople = useMemo(() => rawPeople.map(person => person.status === "LAST_SEEN" && lastKnownDanger[person.id] !== undefined ? { ...person, danger: lastKnownDanger[person.id] } : person), [rawPeople, lastKnownDanger]);
  const personSignature = detectedPeople.map(person => person.id).sort().join("|");
  useEffect(() => {
    setFirstSeenOrder(current => reconcileFirstSeenOrder(current, detectedPeople));
  }, [personSignature]);
  const personNotifications = useMemo(() => sortByFirstSeen(detectedPeople, firstSeenOrder), [detectedPeople, firstSeenOrder]);

  const toggleDeployment = (person: PersonNotification) => {
    setDeployedByPerson((current) => ({ ...current, [person.id]: !person.deployed }));
    toast(`${person.id} marked ${person.deployed ? "not deployed" : "deployed"}`);
  };

  const useBrowserFallback = Boolean(selectedCamera && cameraUrl);

  useEffect(() => {
    if (!useBrowserFallback || !selectedCamera || !cameraUrl) return;
    let cancelled = false;
    setBrowserVision(current => ({ ...current, [selectedCamera.id]: { ...EMPTY_BROWSER_VISION, status: "LOADING", message: "Loading local human-detection fallback…" } }));
    void getBrowserPersonDetector().then(detector => {
      if (cancelled) return;
      setBrowserDetector(detector);
      setBrowserVision(current => ({ ...current, [selectedCamera.id]: { ...(current[selectedCamera.id] ?? EMPTY_BROWSER_VISION), status: "READY", message: "Browser-local human tracker is active." } }));
    }).catch(error => {
      if (cancelled) return;
      setBrowserVision(current => ({ ...current, [selectedCamera.id]: { ...EMPTY_BROWSER_VISION, status: "FAILED", message: error instanceof Error ? error.message : "Browser tracker could not start." } }));
    });
    return () => { cancelled = true; };
  }, [useBrowserFallback, selectedCamera?.id, cameraUrl]);

  useEffect(() => {
    const camera = selectedCamera;
    const video = camera ? videoRefs.current[camera.id] : null;
    if (!useBrowserFallback || !camera || !cameraUrl || !video || !browserDetector) return;
    let disposed = false;
    let processing = false;
    const tracker = browserTrackers.current[camera.id] ?? (browserTrackers.current[camera.id] = new BrowserPersonTracker());
    const analyze = () => {
      if (disposed || processing || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;
      processing = true;
      try {
        const output = browserDetector.detectForVideo(video, performance.now());
        const tracks = tracker.update(output.detections, video.videoWidth, video.videoHeight, video.currentTime);
        setBrowserVision(current => ({ ...current, [camera.id]: { status: "READY", message: `${tracks.filter(track => track.status === "TRACKED").length} human track(s) in local fallback.`, tracks, livePeople: tracks.filter(track => track.status === "TRACKED").length } }));
      } catch (error) {
        setBrowserVision(current => ({ ...current, [camera.id]: { ...(current[camera.id] ?? EMPTY_BROWSER_VISION), status: "FAILED", message: error instanceof Error ? error.message : "Frame detection failed safely." } }));
      } finally { processing = false; }
    };
    const timer = window.setInterval(analyze, 200);
    video.addEventListener("loadeddata", analyze);
    video.addEventListener("seeked", analyze);
    return () => { disposed = true; window.clearInterval(timer); video.removeEventListener("loadeddata", analyze); video.removeEventListener("seeked", analyze); };
  }, [useBrowserFallback, selectedCamera?.id, cameraUrl, browserDetector]);

  const handleCameraFile = async (cameraId: string, file?: File) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    browserTrackers.current[cameraId]?.reset();
    setBrowserVision(current => ({ ...current, [cameraId]: EMPTY_BROWSER_VISION }));
    setSelectedCameraId(cameraId);
    try {
      const response = await fetch("/api/local-media", {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream", "x-aegis-camera-id": cameraId, "x-aegis-file-name": file.name },
        body: file,
      });
      const payload = await response.json() as { localPath?: string; error?: string };
      if (!response.ok || !payload.localPath) throw new Error(payload.error || "The local clip could not be prepared for analysis.");
      setCameraFiles(current => {
        if (current[cameraId]?.url) URL.revokeObjectURL(current[cameraId].url);
        return { ...current, [cameraId]: { url, fileName: file.name, localPath: payload.localPath } };
      });
      loadMedia.mutate({ cameraId, fileName: file.name, mimeType: file.type || "video/*", size: file.size, localPath: payload.localPath });
      toast.success(`${cameraId} queued for on-device YOLO person tracking`);
    } catch (error) {
      setCameraFiles(current => ({ ...current, [cameraId]: { url, fileName: file.name } }));
      loadMedia.mutate({ cameraId, fileName: file.name, mimeType: file.type || "video/*", size: file.size });
      toast.error(error instanceof Error ? `${error.message} Preview remains available and the browser-local human tracker will take over.` : "Local analysis could not be prepared; the browser-local tracker will take over.");
    }
  };

  const handleVideoMetadata = (cameraId: string, event: React.SyntheticEvent<HTMLVideoElement>) => {
    const duration = event.currentTarget.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    setCameraFiles((current) => current[cameraId] ? { ...current, [cameraId]: { ...current[cameraId], duration } } : current);
    const camera = cameras.find((item) => item.id === cameraId);
    const file = cameraFiles[cameraId];
    if (camera && file && !file.localPath) loadMedia.mutate({ cameraId, fileName: file.fileName, mimeType: camera.mimeType ?? "video/*", size: camera.size ?? 0, duration: Math.min(120, duration) });
  };

  const handleCameraInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    void handleCameraFile(selectedCameraId, event.target.files?.[0]);
    event.target.value = "";
  };

  const fire = (cameraId: string) => toggleCamera.mutate({ cameraId });
  const toggleSensorInput = (sensorId: string) => toggleSensor.mutate({ sensorId });

  const toggleSelectedVideo = async () => {
    if (!selectedCamera?.loaded || !cameraUrl) {
      toast("Attach a local video to the selected camera first");
      return;
    }
    const video = videoRefs.current[selectedCamera.id];
    if (!video) return;
    if (video.paused) {
      await video.play().catch(() => toast("The browser blocked playback; press play again"));
      start.mutate();
    } else {
      video.pause();
      pause.mutate();
    }
  };

  const stepSelectedVideo = (offset: number) => {
    const target = clampVideoTime(data?.replay.currentTime ?? 0, offset, data?.replay.duration ?? 40);
    const video = selectedCamera ? videoRefs.current[selectedCamera.id] : null;
    if (video) video.currentTime = target;
    seek.mutate({ seconds: target });
  };

  const exitDemo = () => {
    window.close();
    window.setTimeout(() => toast("Demo session ended. You can close this browser tab."), 120);
  };

  const toggleFullscreen = async () => {
    const entering = !isFullscreen;
    setIsFullscreen(entering);
    try {
      if (entering && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!entering && document.fullscreenElement) await document.exitFullscreen();
      toast(entering ? "Native fullscreen enabled" : "Fullscreen disabled");
    } catch {
      // The Electron/window layout remains expanded even if the browser denies native fullscreen.
      toast(entering ? "Expanded operator mode enabled" : "Expanded operator mode disabled");
    }
  };

  const toggleBrowserFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast("Browser fullscreen is unavailable in this session");
    }
  };



  useEffect(() => {
    const syncBrowserFullscreen = () => {
      const active = Boolean(document.fullscreenElement);
      setIsBrowserFullscreen(active);
      if (!active) setIsFullscreen(false);
    };
    document.addEventListener("fullscreenchange", syncBrowserFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncBrowserFullscreen);
  }, []);

  useEffect(() => {
    const video = selectedCamera ? videoRefs.current[selectedCamera.id] : null;
    if (!video || !selectedCamera?.loaded || !data) return;
    const sync = syncVideoTime(video.currentTime, data.replay.currentTime, video.duration || data.replay.duration);
    if (sync.shouldSeek) video.currentTime = sync.target;
    if (data.replay.status === "playing" && video.paused) void video.play().catch(() => undefined);
    if (data.replay.status !== "playing" && !video.paused) video.pause();
  }, [data?.replay.currentTime, data?.replay.status, selectedCamera?.id, selectedCamera?.loaded, cameraUrl]);

  if (isLoading || !data) return isError ? <OfflineScreen onRetry={() => refetch()} /> : <LoadingScreen />;

  return (
    <main className={operatorShellClass(isFullscreen)} style={{ backgroundImage: `linear-gradient(180deg, rgba(7,14,27,.96), rgba(7,14,27,.98)), url(${textureUrl})` }}>
      <aside className="aegis-rail">
        <div className="rail-brand" aria-label="AEGIS Edge Responder">
          <AegisMark />
          <div><span className="rail-wordmark">AEGIS</span><span className="rail-node">EDGE / 01</span></div>
        </div>
        <div className="rail-rule" />
        <nav className="rail-nav" aria-label="Primary">
          <span className="rail-nav-item active"><Activity size={17} /><span>Command</span></span>
        </nav>
        <div className="rail-footer">
          <span className="rail-small">LOCAL MODE</span>
          <span className="rail-small muted">NO CLOUD / NO INTERNET</span>
          <span className="rail-shield"><ShieldCheck size={15} /> Decision support only</span>
        </div>
      </aside>

      <section className="aegis-content">
        <header className="topbar">
          <div className="topbar-title"><span className="section-kicker">OPERATIONS / LOCAL EDGE MESH</span><h1>Command View <span className="slash">/</span> <span>Incident {data.replay.incidentId}</span></h1></div>
          <div className="topbar-tools"><div className="topbar-stats">
            <div className="top-stat"><span className="stat-dot green" /><span>EDGE ENGINE</span><strong>OPERATIONAL</strong></div>
            <div className="top-stat"><CloudOff size={15} className="cyan" /><span>NETWORK</span><strong className="cyan">OFFLINE MESH</strong></div>
            <div className="top-stat"><BatteryMedium size={16} /><span>NODE BATTERY</span><strong>82%</strong></div>
          </div><div className="topbar-actions"><button className="fullscreen-button" onClick={toggleFullscreen} aria-pressed={isFullscreen} title={isFullscreen ? "Exit expanded operator mode" : "Expand operator mode"}>{isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {fullscreenButtonLabel(isFullscreen)}</button><button className="browser-fullscreen-button" onClick={toggleBrowserFullscreen} aria-pressed={isBrowserFullscreen} title="Optional browser-level fullscreen">{isBrowserFullscreen ? "EXIT BROWSER" : "BROWSER FS"}</button><button className="exit-button" onClick={exitDemo} title="Exit the local demo"><X size={14} /> EXIT</button></div></div>
        </header>

        <div className="incident-strip">
          <div className="incident-main"><span className="live-pulse" /><span className="incident-label">INCIDENT STATE</span><strong>{data.incident.state}</strong><span className="strip-divider" /><span className="incident-label">AFFECTED</span><strong>{data.incident.affectedZones.join(" / ")}</strong></div>
          <div className="incident-strip-right"><span className="mono">UPDATED {new Date().toLocaleTimeString([], { hour12: false })}</span><span className="incident-badge"><CircleDot size={12} /> {phase}</span></div>
        </div>
        {isError && <div className="api-warning"><div><AlertTriangle size={15} /><span><strong>LOCAL API INTERRUPTED.</strong> Showing the last known decision snapshot; no new safety decision is being inferred.</span></div><button onClick={() => refetch()}><RotateCcw size={13} /> Retry</button></div>}


        <section className="hero-grid">
          <article className={`risk-hero ${risk?.band === "CRITICAL" ? "critical-glow" : ""}`}>
            <div className="card-topline"><div><span className="section-kicker">HAZARD RISK ASSESSMENT</span><h2>Current operational picture</h2></div><RiskBadge band={risk?.band ?? "UNKNOWN"} /></div>
            <div className="risk-core">
              <div className="risk-gauge-wrap"><div className="risk-gauge" style={{ background: `conic-gradient(${scoreColor} ${scorePct}%, rgba(255,255,255,.07) 0)` }}><div className="gauge-inner"><span className="gauge-caption">HAZARD RISK</span><strong>{score === null ? "UNK" : score.toFixed(1)}</strong><span className="gauge-unit">/ 100</span></div></div><span className="gauge-foot">FUSION OUTPUT <span>•</span> {risk?.dataStatus ?? "UNKNOWN"}</span></div>
              <div className="risk-copy"><div className="risk-change">{risk?.delta !== null && risk?.delta !== undefined ? <><span className={risk.delta >= 0 ? "up" : "down"}>{risk.delta >= 0 ? "↗" : "↘"} {Math.abs(risk.delta).toFixed(1)}</span><span>since last decision</span></> : <><span className="cyan">—</span><span>awaiting replay</span></>}</div><div className="risk-meta-list"><MetaLine label="CLASSIFICATION" value={`${risk?.band ?? "UNKNOWN"} RISK`} tone={scoreColor} /><MetaLine label="SENSING CONFIDENCE" value={`${Math.round((risk?.confidence ?? 0) * 100)}%`} /><MetaLine label="CAMERA STATUS" value={selectedCamera?.enabled ? `${cameraVisibility}% VISIBLE` : "0% / CUTOFF"} tone={cameraVisibility > 60 ? "#64E0A0" : cameraVisibility > 20 ? "#F6D36C" : brandOrange} /></div><p className="risk-explanation">{risk?.explanation}</p></div>
            </div>
            <div className="contribution-section"><div className="section-caption"><span>CAMERA / AUDIO / ENVIRONMENT STATUS</span><span className="mono">CAMERA VISIBILITY IS LIVE</span></div><div className="contribution-bars">{contributionItems.map(item => <ContributionBar key={item.name} name={item.name} value={item.value} color={item.color} />)}</div></div>
            <div className="signal-tags"><span className="section-caption">DOMINANT SIGNALS</span><div className="tags">{(visibleContributors.length ? visibleContributors : ["none identified"]).map((tag) => <span className="signal-tag" key={tag}>{tag.toUpperCase()}</span>)}</div></div>
          </article>

          <article className="history-card">
            <div className="card-topline"><div><span className="section-kicker">TEMPORAL SIGNAL</span><h2>Escalation history</h2></div><span className="data-chip"><span className="pulse-mini" /> LIVE</span></div>
            <div className="history-chart"><Sparkline history={data.riskHistory} color={scoreColor} /><div className="history-axis"><span>00:00</span><span>BASELINE</span><span>ESCALATION</span><span>CRITICAL</span><span>{formatTime(data.replay.duration)}</span></div></div>
            <div className="phase-stack">{(["BASELINE", "ESCALATION", "CRITICAL"] as const).map((item, index) => <div className={`phase-row ${phase === item ? "selected" : ""}`} key={item}><span className="phase-index">0{index + 1}</span><span className="phase-name" style={{ color: phase === item ? phaseCopy[item].color : undefined }}>{phaseCopy[item].title}</span><span className="phase-detail">{phaseCopy[item].detail}</span><span className={`phase-state ${phase === item ? "now" : ""}`}>{phase === item ? "NOW" : index < (data.replay.phase - 1) ? "PASSED" : "QUEUED"}</span></div>)}</div>
            <div className="history-callout"><Zap size={15} /><span>Risk rises as independent camera and sensor signals corroborate the event.</span></div>
          </article>
        </section>

        <section className="demo-banner"><div><span className="section-kicker">LOCAL EVIDENCE MODE</span><strong>Load one or more CCTV clips into camera slots.</strong><span>Playback drives the local detector, hazard evidence, and stable first-seen person registry.</span></div><div className="demo-banner-actions"><span className="demo-banner-phase" style={{ color: phaseInfo.color }}>{phaseInfo.eyebrow} · {phaseInfo.detail.toUpperCase()}</span></div></section>

        <CommandCenterV2
          cameras={cameras}
          environmentalRisk={risk?.modalityContributions.environment ?? null}
          incidentId={data.replay.incidentId}
          phase={phase}
          selectedCameraId={selectedCameraId}
          onSelectCamera={setSelectedCameraId}
          onAttach={() => cameraFileInput.current?.click()}
          onToggleCamera={fire}
          onToggleAirSensorStale={() => toggleSensorStale.mutate({ sensorId: "AIR-07" })}
          airSensorStale={sensors.find(sensor => sensor.id === "AIR-07")?.healthState === "STALE"}
          cameraFiles={cameraFiles}
        />

        <section className="workspace-grid">
          <article className="workspace-card camera-workspace">
            <div className="workspace-header"><div><span className="section-kicker">PERCEPTION / LOCAL VIDEO</span><h2>Camera inputs</h2></div><div className="workspace-actions"><span className="count-chip"><Camera size={13} /> {activeCameras} / {cameras.length} ACTIVE</span><button className="ghost-button" onClick={() => cameraFileInput.current?.click()}><Upload size={14} /> Attach clip</button><input ref={cameraFileInput} type="file" accept="video/*" className="sr-only" onChange={handleCameraInput} /></div></div>
            <div className="camera-layout">
              <div className="camera-preview">
                <div className="preview-viewport">
                  {cameraUrl ? <video ref={(node) => { if (selectedCamera) videoRefs.current[selectedCamera.id] = node; }} src={cameraUrl} className="preview-video" muted playsInline preload="metadata" onLoadedMetadata={(event) => selectedCamera && handleVideoMetadata(selectedCamera.id, event)} onEnded={() => pause.mutate()} /> : <div className="demo-feed"><div className="feed-grid" /><div className="feed-center"><Crosshair size={26} /><span>SELECTED SLOT READY</span><small>Attach a local CCTV clip to register this as a camera</small></div></div>}
                  <div className="smoke-haze" style={{ opacity: selectedCamera?.enabled ? Math.min(.68, (selectedCamera?.smokeConfidence ?? 0) * .62) : 0 }} />
                  <div className="scan-line" /><div className="preview-overlay top-left"><span className="rec-dot" /> {selectedCamera?.id} / {selectedCamera?.zoneId} / {data.replay.phaseLabel}</div><div className="preview-overlay top-right"><span>{selectedCamera?.healthState === "DEGRADED" ? "VISIBILITY DEGRADED" : "LOCAL FEED"}</span><Maximize2 size={14} /></div>
                  {selectedCamera?.enabled && overlayState.showSmoke && <div className="detection-box smoke-box" style={{ opacity: Math.min(1, selectedCamera.smokeConfidence + .18) }}><span>SMOKE / {Math.round(selectedCamera.smokeConfidence * 100)}%</span></div>}
                  {selectedCamera?.enabled && overlayState.showFire && <div className="fire-alert"><Siren size={13} /> FIRE SIGNATURE / {Math.round(selectedCamera.fireConfidence * 100)}%</div>}
                  {selectedCamera?.enabled && overlayState.showObstruction && <div className="obstruction-overlay"><Eye size={15} /><span>CAMERA OBSTRUCTION / {Math.round(selectedCamera.obstructionConfidence * 100)}%</span></div>}
                  {!selectedCamera?.enabled && <div className="feed-offline"><Square size={15} /> CAMERA CUTOFF / COVERAGE GAP</div>}
                </div>
                <div className="video-transport" aria-label="Camera playback controls"><button className="video-control primary" onClick={toggleSelectedVideo}>{data.replay.status === "playing" ? <Pause size={14} /> : <Play size={14} />}{data.replay.status === "playing" ? "PAUSE" : "PLAY"}</button><button className="video-control" onClick={() => stepSelectedVideo(-5)} title="Go back 5 seconds"><Rewind size={14} /> 5S</button><button className="video-control" onClick={() => stepSelectedVideo(5)} title="Go forward 5 seconds"><FastForward size={14} /> 5S</button><div className="video-time"><span>{formatTime(data.replay.currentTime)}</span><input aria-label="Camera playback position" type="range" min="0" max={data.replay.duration} step="0.1" value={Math.min(data.replay.duration, data.replay.currentTime)} onChange={(event) => { const value = Number(event.target.value); const video = selectedCamera ? videoRefs.current[selectedCamera.id] : null; if (video) video.currentTime = value; seek.mutate({ seconds: value }); }} /><span>{formatTime(currentFile?.duration ?? data.replay.duration)}</span></div></div>
                <div className="camera-preview-footer"><div><span className="section-caption">VISION ENGINE</span><strong>{browserRegistryReady ? `LOCAL IDENTITY REGISTRY / ${browserVision[selectedCamera?.id ?? ""]?.livePeople ?? 0} person(s) live` : selectedCamera?.visionStatus === "READY" ? `YOLO + ByteTrack / ${selectedCamera.people} person${selectedCamera.people === 1 ? "" : "s"} live` : selectedCamera?.visionStatus === "FAILED" ? "YOLO UNAVAILABLE / LOCAL REGISTRY READY" : selectedCamera?.visionMessage ?? "Awaiting local clip"}</strong><small className={`vision-state ${selectedCamera?.visionStatus?.toLowerCase()}`}>{selectedCamera?.visionStatus?.replaceAll("_", " ")}</small></div><div className="preview-file-meta"><span className="mono">{currentFile?.fileName ?? "NO LOCAL CLIP"}</span>{selectedCamera?.visionStatus === "FAILED" && <button className="retry-vision" onClick={() => selectedCamera && retryVision.mutate({ cameraId: selectedCamera.id })}>Retry detector</button>}</div></div>
              </div>
              <div className="camera-list">{cameras.map((camera) => <button key={camera.id} className={`camera-row ${selectedCameraId === camera.id ? "selected" : ""}`} onClick={() => setSelectedCameraId(camera.id)}><span className="camera-icon"><Camera size={15} /></span><span className="camera-row-copy"><strong>{camera.id} <span>{camera.label}</span></strong><small>{camera.loaded ? camera.visionMessage : "Awaiting a local clip"}</small></span><span className={`status-dot ${camera.enabled && camera.visionStatus !== "FAILED" ? "available" : "offline"}`} /><span className="camera-state">{camera.enabled ? camera.visionStatus.replaceAll("_", " ") : "OFFLINE"}</span><span className="camera-chevron"><ChevronRight size={15} /></span></button>)}</div>
            </div>
            <div className="ptz-strip"><div className="ptz-label"><Settings2 size={14} /><span>MANUAL PTZ</span></div><PtzControl label="PAN" value="+14°" /><PtzControl label="TILT" value="−08°" /><PtzControl label="ZOOM" value="2.4×" /><span className="ptz-note">Controls visual framing only · local demo affordance</span><button className="cutoff-button" onClick={() => selectedCamera && fire(selectedCamera.id)}>{selectedCamera?.enabled ? <><Pause size={13} /> Cut off camera</> : <><Play size={13} /> Restore camera</>}</button></div>
          </article>

          <article className="workspace-card triage-workspace">
            <div className="workspace-header"><div><span className="section-kicker">LIVE NOTIFICATIONS / HUMAN TRACKS</span><h2>Person triage</h2></div><span className="count-chip"><Users size={13} /> {personNotifications.length} ACTIVE</span></div>
            <p className="triage-note">People are added in first-seen order and keep both their number and their position. Risk changes colour only; it never reorders the registry.</p>
            <div className="triage-list">{personNotifications.length ? personNotifications.map((person) => { const tone = person.danger < 20 ? "green" : person.danger <= 60 ? "orange" : "red"; const isLastSeen = person.status === "LAST_SEEN"; const position = String(firstSeenOrder[person.id] ?? 0).padStart(2, "0"); const label = person.danger < 20 ? "SAFE" : person.danger <= 60 ? "DANGER" : "HEAVY DANGER"; return <div className={`triage-item ${tone} ${isLastSeen ? "last-seen" : ""}`} key={person.id}><div className="triage-rank">{position}</div><div className="triage-person"><span className="triage-id">{person.id} · {isLastSeen ? `OUT OF FRAME · ${formatLastSeen(data.replay.currentTime, person.lastSeenAt)}` : "LIVE TRACK"}</span><strong>{`${label} · ${person.danger}%`}</strong><small>{isLastSeen ? "Last known danger retained while out of frame" : `Detection confidence ${person.confidence}%`}</small></div>{person.danger >= 20 && <span className="attention-dot blinking" aria-label="Attention required" />}<button className={`deploy-toggle ${person.deployed ? "deployed" : ""}`} onClick={() => toggleDeployment(person)}>{person.deployed ? "DEPLOYED" : isLastSeen ? "RECHECK" : "MONITOR"}</button></div>; }) : <div className="triage-empty"><Users size={17} /><span>Attach a local clip to begin person notifications.</span></div>}</div>
            <div className="triage-legend"><span><i className="legend-dot green" /> SAFE</span><span><i className="legend-dot orange" /> DANGER</span><span><i className="legend-dot red" /> HEAVY DANGER</span><span className="mono">FIRST SEEN ORDER · LAST SEEN 30S</span></div>
          </article>

          <article className="workspace-card sensor-workspace">
            <div className="workspace-header"><div><span className="section-kicker">TELEMETRY / ENVIRONMENTAL</span><h2>Sensor bank</h2></div><div className="workspace-actions"><span className="count-chip"><Radio size={13} /> {activeSensors} / {sensors.length} STREAMS</span><button className="icon-button" onClick={() => toast("Sensors are generated from the local replay profile.")} aria-label="Sensor settings"><SlidersHorizontal size={15} /></button></div></div>
            <div className="sensor-groups"><SensorGroup title="TEMPERATURE" icon={<Thermometer size={15} />} sensors={sensorsByCategory.temperature} onToggle={toggleSensorInput} /><SensorGroup title="SMOKE / GAS" icon={<Wind size={15} />} sensors={sensorsByCategory.smoke_gas} onToggle={toggleSensorInput} /><SensorGroup title="VIBRATION" icon={<Waves size={15} />} sensors={sensorsByCategory.vibration} onToggle={toggleSensorInput} /><SensorGroup title="AUDIO" icon={<Mic2 size={15} />} sensors={sensorsByCategory.audio} onToggle={toggleSensorInput} /></div>
            <div className="sensor-note"><Info size={14} /><span>Manual cutoff is part of the live proof: inactive streams are removed from fusion and shown as degraded or unknown, never silently treated as safe.</span></div>
          </article>
        </section>

        <section className="console-grid">
          <article className="console-card replay-console"><div className="console-heading"><div><span className="section-kicker">OPERATOR CONTROL</span><h2>Local replay console</h2><p>Run one coherent incident. Use phase jumps if the judge needs the signal change now.</p></div><div className="replay-status"><span className={`status-dot ${data.replay.status === "playing" ? "available" : "paused"}`} /> {data.replay.status.toUpperCase()}</div></div><div className="transport"><button className="transport-main" onClick={() => run(() => data.replay.status === "playing" ? pause.mutate() : start.mutate())}>{data.replay.status === "playing" ? <Pause size={16} /> : <Play size={16} />}{data.replay.status === "playing" ? "PAUSE INCIDENT" : data.replay.status === "paused" ? "RESUME INCIDENT" : "START INCIDENT"}</button><button className="transport-button" onClick={() => restart.mutate()}><RotateCcw size={15} /> Restart</button><button className="transport-button" onClick={() => stop.mutate()}><Square size={14} /> Stop</button><button className="transport-button advance-button" onClick={() => advance.mutate()}><Zap size={15} /> Next escalation</button><div className="speed-control"><span>SPEED</span>{[0.5, 1, 2, 4].map((rate) => <button key={rate} className={data.replay.playbackRate === rate ? "selected" : ""} onClick={() => setRate.mutate({ rate: rate as 0.5 | 1 | 2 | 4 })}>{rate}×</button>)}</div></div><div className="timeline-wrap"><div className="timeline-labels"><span>REPLAY TIMELINE</span><span className="mono">{formatTime(data.replay.currentTime)} / {formatTime(data.replay.duration)}</span></div><input aria-label="Replay timeline" type="range" min="0" max={data.replay.duration} step="1" value={data.replay.currentTime} onChange={(event) => seek.mutate({ seconds: Number(event.target.value) })} className="timeline" /><div className="timeline-phases"><span style={{ left: "30%" }}>ESCALATION</span><span style={{ left: "65%" }}>CRITICAL</span></div></div><div className="console-footer"><span><Circle size={8} fill={brandOrange} color={brandOrange} /> {data.replay.lastAction}</span><button className="reset-link" onClick={() => reset.mutate()}><TimerReset size={14} /> Reset demo</button></div></article>
          <article className="console-card activity-card"><div className="console-heading"><div><span className="section-kicker">AUDIT TRAIL</span><h2>Operator actions</h2></div><LockKeyhole size={15} className="muted-icon" /></div><div className="action-list">{actions.length ? actions.map((action) => <div className="action-row" key={action.id}><span className={`action-marker ${action.tone}`} /><span className="action-time">{action.time}</span><span className="action-message">{action.message}</span></div>) : <div className="empty-action">No operator actions yet. Start the incident to begin the local audit trail.</div>}</div></article>
        </section>

        <section className="lower-grid">
          <article className="lower-card evidence-inventory"><div className="lower-header"><div><span className="section-kicker">EVIDENCE INVENTORY</span><h2>Active inputs</h2></div><span className="count-chip"><Layers3 size={14} /> {activeCameras + activeSensors} ONLINE</span></div><div className="inventory-list">{cameras.map((camera) => <div className="inventory-row" key={camera.id}><span className="inventory-icon"><Camera size={14} /></span><span><strong>{camera.id}</strong><small>{camera.loaded ? camera.fileName : "Awaiting local clip"}</small></span><span className={`inventory-state ${camera.enabled && camera.loaded ? "ready" : camera.enabled ? "profile" : "offline"}`}>{camera.enabled ? camera.loaded ? "READY" : "PROFILE" : "OFFLINE"}</span></div>)}{sensors.slice(0, 4).map((sensor) => <div className="inventory-row" key={sensor.id}><span className="inventory-icon"><Radio size={14} /></span><span><strong>{sensor.id}</strong><small>{sensor.label}</small></span><span className={`inventory-state ${sensor.enabled ? "ready" : "offline"}`}>{sensor.enabled ? "LIVE" : "CUTOFF"}</span></div>)}</div><p className="disclaimer"><Info size={13} /> Person triage is shown in the live notification panel above; this inventory lists only the evidence sources feeding fusion.</p></article>
          <article className="lower-card route-panel"><div className="lower-header"><div><span className="section-kicker">ROUTE ENGINE</span><h2>Tactical rescue route</h2></div><span className={`route-status ${data.route.status.toLowerCase()}`}>{data.route.status}</span></div><div className="route-map"><div className="route-line" />{data.route.waypoints.length ? data.route.waypoints.map((waypoint, index) => <div className="route-node" style={{ left: `${8 + index * (84 / Math.max(1, data.route.waypoints.length - 1))}%` }} key={`${waypoint}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><strong>{waypoint}</strong></div>) : <div className="route-unknown"><TriangleAlert size={16} /> NO SAFE ROUTE CLAIM</div>}</div><div className="route-metrics"><MetaLine label="PEAK HAZARD" value={data.route.peakHazard === null ? "UNKNOWN" : `${data.route.peakHazard.toFixed(1)} / 100`} tone={data.route.peakHazard !== null && data.route.peakHazard >= 75 ? brandOrange : undefined} /><MetaLine label="UNCERTAINTY" value={data.route.uncertainty.toFixed(2)} /><MetaLine label="PATH COST" value={data.route.status === "UNKNOWN" ? "—" : data.route.status === "PARTIAL" ? "BYPASS" : "0.42"} /></div><p className="route-explanation"><Route size={14} /> {data.route.explanation}</p></article>
        </section>

        <footer className="app-footer"><span>AEGIS EDGE RESPONDER / v1.0</span><span>LOCAL DEMO ADAPTER · NO CLOUD DEPENDENCIES</span><span>Risk estimation · reliability aware · explainable</span></footer>
      </section>
    </main>
  );
}

function LoadingScreen() { return <div className="loading-screen"><AegisMark /><span>INITIALIZING LOCAL EDGE ENGINE…</span></div>; }
function OfflineScreen({ onRetry }: { onRetry: () => void }) { return <div className="loading-screen"><AegisMark /><div className="offline-screen-copy"><span className="section-kicker">LOCAL API UNAVAILABLE</span><h1>Edge engine is not reachable.</h1><p>Start the AEGIS server with <code>pnpm dev</code>, then retry. The demo never substitutes a safe decision when the local decision service is unavailable.</p><button className="transport-main" onClick={onRetry}><RotateCcw size={15} /> Retry connection</button></div></div>; }
function AegisMark() { return <svg className="aegis-mark" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3 42 10v12c0 11-7.2 19.3-18 23C13.2 41.3 6 33 6 22V10L24 3Z" fill="none" stroke={brandOrange} strokeWidth="2.5" /><path d="m16 29 8-14 8 14M19.3 24h9.4" fill="none" stroke="#F6D36C" strokeWidth="2.5" strokeLinecap="square" /><rect x="31.5" y="11" width="4" height="4" fill={brandOrange} /></svg>; }
function RiskBadge({ band }: { band: string }) { return <span className={`risk-badge ${band.toLowerCase()}`}><span className="badge-dot" />{band}</span>; }
function MetaLine({ label, value, tone }: { label: string; value: string; tone?: string }) { return <div className="meta-line"><span>{label}</span><strong style={tone ? { color: tone } : undefined}>{value}</strong></div>; }
function ContributionBar({ name, value, color }: { name: string; value: number; color: string }) { return <div className="contribution-row"><span>{name}</span><div className="contribution-track"><span style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: color }} /></div><strong>{value.toFixed(1)}</strong></div>; }
function Sparkline({ history, color }: { history: Array<{ time: number; score: number | null; phase: number }>; color: string }) { const points = history.filter((point) => point.score !== null); const coordinates = points.length > 1 ? points.map((point, index) => `${(index / Math.max(1, points.length - 1)) * 100},${92 - Math.min(84, (point.score ?? 0) * 0.82)}`).join(" ") : "0,92 32,86 58,74 100,64"; return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="sparkline" aria-label="Risk score history"><defs><linearGradient id="sparkFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".32" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs><path d={`M ${coordinates.replaceAll(" ", " L ")} L 100,100 L 0,100 Z`} fill="url(#sparkFill)" /><polyline points={coordinates} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" /></svg>; }
function PtzControl({ label, value }: { label: string; value: string }) { return <div className="ptz-control"><span>{label}</span><strong>{value}</strong><ChevronDown size={12} /></div>; }
function SensorGroup({ title, icon, sensors, onToggle }: { title: string; icon: React.ReactNode; sensors: Array<{ id: string; label: string; value: number; unit: string; enabled: boolean; healthState: string; reliability: number }>; onToggle: (id: string) => void }) { return <div className="sensor-group"><div className="sensor-group-title">{icon}<span>{title}</span><span className="group-count">{sensors.length}</span></div>{sensors.map((sensor) => <div className={`sensor-row ${sensor.enabled ? "" : "disabled"}`} key={sensor.id}><span className="sensor-signal"><span className={`status-dot ${sensor.enabled ? "available" : "offline"}`} /></span><span className="sensor-copy"><strong>{sensor.id} <small>{sensor.label}</small></strong><span className="sensor-value">{sensor.enabled && sensor.value !== null ? formatSensorValue(sensor.value, sensor.unit) : "—"}</span></span><span className="sensor-reliability">R {Math.round(sensor.reliability * 100)}%</span><button className={`sensor-toggle ${sensor.enabled ? "on" : "off"}`} onClick={() => onToggle(sensor.id)} aria-label={`${sensor.enabled ? "Disable" : "Enable"} ${sensor.id}`}><span /></button></div>)}</div>; }
function formatSensorValue(value: number, unit: string) { if (unit === "°C") return `${value.toFixed(1)}°`; if (unit === "g RMS") return value.toFixed(2); if (unit === "confidence") return `${Math.round(value * 100)}%`; return `${Math.round(value)} ${unit.replace("ppm CO", "ppm")}`; }
function formatTime(seconds: number) { const safe = Math.max(0, Math.floor(seconds)); return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`; }
