import { aegisController } from "../server/aegis/controller.ts";

aegisController.reset();
aegisController.loadMedia({ cameraId: "CAM-01", fileName: "kitchen-fire.mp4", mimeType: "video/mp4", size: 1000, duration: 40 });
for (const label of ["baseline", "escalation", "critical"]) {
  const decision = label === "baseline" ? aegisController.getDecision() : aegisController.advance();
  console.log(label, decision.replay.currentTime, decision.risk.score, decision.risk.band, decision.risk.modalityContributions);
}
