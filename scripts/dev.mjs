import { spawn } from "node:child_process";

process.env.NODE_ENV = "development";

// pnpm is a .cmd shim on Windows. Node can reject a direct spawn of that shim
// from an Electron-launched process, so run the full command through cmd.exe.
const isWindows = process.platform === "win32";
const command = isWindows ? (process.env.ComSpec || "cmd.exe") : "pnpm";
const args = isWindows
  ? ["/d", "/s", "/c", "pnpm exec tsx watch server/_core/index.ts"]
  : ["exec", "tsx", "watch", "server/_core/index.ts"];
const child = spawn(command, args, { stdio: "inherit", env: process.env, shell: false, windowsHide: true });
child.on("error", error => {
  console.error("[AEGIS] Development server could not start:", error.message);
  process.exit(1);
});
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
