import { describe, expect, it } from "vitest";
import { videoProfileSignals } from "../../../server/aegis/engine";
import { buildVideoOverlayState, clampVideoTime, fullscreenButtonLabel, nextTransportStatus, operatorShellClass, syncVideoTime } from "./videoReplay";

describe("local video transport", () => {
  it("labels fullscreen state for the operator toolbar", () => {
    expect(fullscreenButtonLabel(false)).toBe("FULLSCREEN");
    expect(fullscreenButtonLabel(true)).toBe("WINDOW");
    expect(operatorShellClass(false)).toBe("aegis-shell");
    expect(operatorShellClass(true)).toBe("aegis-shell expanded-mode");
  });

  it("steps exactly five seconds and clamps at both ends", () => {
    expect(clampVideoTime(10, -5, 40)).toBe(5);
    expect(clampVideoTime(2, -5, 40)).toBe(0);
    expect(clampVideoTime(38, 5, 40)).toBe(40);
  });

  it("toggles and ends in a safe paused state", () => {
    expect(nextTransportStatus("idle", "toggle")).toBe("playing");
    expect(nextTransportStatus("playing", "toggle")).toBe("paused");
    expect(nextTransportStatus("playing", "ended")).toBe("paused");
    expect(nextTransportStatus("playing", "reset")).toBe("idle");
  });

  it("only seeks the video element when replay drift exceeds tolerance", () => {
    expect(syncVideoTime(10.2, 10.8, 40)).toEqual({ target: 10.8, shouldSeek: false });
    expect(syncVideoTime(4, 10, 8)).toEqual({ target: 8, shouldSeek: true });
  });
});

describe("video evidence overlays", () => {
  const track = { id: "P-001", confidence: 0.93, x: 20, y: 30, width: 12, height: 36 };

  it("shows people, smoke, and fire overlays as evidence crosses thresholds", () => {
    const overlay = buildVideoOverlayState({ tracks: [track], smokeConfidence: 0.61, fireConfidence: 0.72, obstructionConfidence: 0 });
    expect(overlay.tracks).toHaveLength(1);
    expect(overlay.showSmoke).toBe(true);
    expect(overlay.showFire).toBe(true);
    expect(overlay.showObstruction).toBe(false);
  });

  it("shows obstruction while retaining a safe empty-track state after whiteout", () => {
    const overlay = buildVideoOverlayState({ tracks: [], smokeConfidence: 0.98, fireConfidence: 0.99, obstructionConfidence: 1 });
    expect(overlay.tracks).toHaveLength(0);
    expect(overlay.showObstruction).toBe(true);
  });

  it("matches the analyzed clip moments with people, smoke, fire, and obstruction states", () => {
    const toOverlay = (signals: ReturnType<typeof videoProfileSignals>) => buildVideoOverlayState({ tracks: signals.tracks, smokeConfidence: signals.smoke, fireConfidence: signals.fire, obstructionConfidence: signals.obstruction });
    const kitchenAtZero = toOverlay(videoProfileSignals("kitchen_flashover", 0));
    const kitchenAtEight = toOverlay(videoProfileSignals("kitchen_flashover", 8));
    const kitchenAtTwentyFour = toOverlay(videoProfileSignals("kitchen_flashover", 24));
    const kitchenAtTwentyNine = toOverlay(videoProfileSignals("kitchen_flashover", 29));
    const livingAtSeventeen = toOverlay(videoProfileSignals("living_room_flash", 17));
    const kitchenAtSeventeen = toOverlay(videoProfileSignals("kitchen_flashover", 17));
    expect(kitchenAtZero.tracks).toHaveLength(1);
    expect(kitchenAtZero.showSmoke).toBe(false);
    expect(kitchenAtZero.showFire).toBe(false);
    expect(kitchenAtEight.tracks).toHaveLength(2);
    expect(kitchenAtEight.showSmoke).toBe(true);
    expect(kitchenAtEight.showFire).toBe(false);
    expect(kitchenAtSeventeen.showSmoke).toBe(true);
    expect(kitchenAtSeventeen.showFire).toBe(true);
    expect(kitchenAtTwentyFour.showFire).toBe(true);
    expect(kitchenAtTwentyFour.showObstruction).toBe(false);
    expect(kitchenAtTwentyNine.showObstruction).toBe(true);
    expect(kitchenAtTwentyNine.tracks).toHaveLength(0);
    expect(livingAtSeventeen.showFire).toBe(true);
    expect(livingAtSeventeen.showSmoke).toBe(true);
  });
});
