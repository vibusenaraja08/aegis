import { readFile } from "node:fs/promises";
import { aegisController } from "../server/aegis/controller";

const response = JSON.parse(await readFile("/tmp/aegis_local_media_response.json", "utf8")) as { localPath: string; size: number };
aegisController.loadMedia({
  cameraId: "CAM-03",
  fileName: "integration-test.mp4",
  mimeType: "video/mp4",
  size: response.size,
  localPath: response.localPath,
  profile: "generic",
});

const timeout = Date.now() + 300_000;
while (Date.now() < timeout) {
  const camera = aegisController.getDecision().replay.cameraInputs.find(item => item.id === "CAM-03");
  if (camera?.visionStatus === "READY") {
    aegisController.seek(Math.min(20, camera.duration - 0.2));
    const finalCamera = aegisController.getDecision().replay.cameraInputs.find(item => item.id === "CAM-03");
    console.log(JSON.stringify({
      status: finalCamera?.visionStatus,
      model: finalCamera?.visionModel,
      message: finalCamera?.visionMessage,
      peopleLive: finalCamera?.people,
      tracks: finalCamera?.tracks.map(track => ({ id: track.id, status: track.status, lastSeenAt: track.lastSeenAt })),
    }, null, 2));
    process.exit(0);
  }
  if (camera?.visionStatus === "FAILED") {
    console.error(JSON.stringify({ status: camera.visionStatus, message: camera.visionMessage }, null, 2));
    process.exit(1);
  }
  await new Promise(resolve => setTimeout(resolve, 750));
}
console.error("Local vision integration check timed out.");
process.exit(1);
