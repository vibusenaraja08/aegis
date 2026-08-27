import { aegisController } from "../server/aegis/controller.ts";

aegisController.reset();
const baseline = aegisController.getDecision();
const escalation = aegisController.advance();
const critical = aegisController.advance();
console.log(JSON.stringify({
  baseline: { score: baseline.risk.score, band: baseline.risk.band, temporal: baseline.incident.temporalScore },
  escalation: { score: escalation.risk.score, band: escalation.risk.band, temporal: escalation.incident.temporalScore },
  critical: { score: critical.risk.score, band: critical.risk.band, temporal: critical.incident.temporalScore },
}, null, 2));
