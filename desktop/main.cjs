const { app, BrowserWindow, globalShortcut, Menu, dialog } = require("electron");
const { spawn } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");

let windowRef = null;
let serverProcess = null;
const appRoot = path.resolve(__dirname, "..");
const serverUrl = process.env.AEGIS_DESKTOP_URL || "http://127.0.0.1:3000";

function waitForServer(url, timeoutMs = 30000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get(url, response => {
        response.resume();
        if (response.statusCode && response.statusCode < 500) return resolve();
        retry();
      });
      request.on("error", retry);
      request.setTimeout(1500, () => { request.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() - startedAt > timeoutMs) return reject(new Error("The local AEGIS engine did not become ready in time."));
      setTimeout(attempt, 350);
    };
    attempt();
  });
}

function startLocalEngine() {
  if (process.env.AEGIS_DESKTOP_URL) return;
  const packaged = app.isPackaged;
  const options = {
    cwd: appRoot,
    env: {
      ...process.env,
      PORT: "3000",
      AEGIS_DESKTOP: "1",
      // In packaged mode app.asar is read-only; use the per-user Electron data directory for clips and evidence.
      AEGIS_RUNTIME_ROOT: packaged ? app.getPath("userData") : appRoot,
      // External Python cannot read files inside app.asar, so resolve unpacked model/worker assets explicitly.
      AEGIS_ASSET_ROOT: packaged ? path.join(process.resourcesPath, "app.asar.unpacked") : appRoot,
      NODE_ENV: packaged ? "production" : "development",
      ...(packaged ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
    },
    stdio: "inherit",
    windowsHide: true,
    shell: false,
  };
  try {
    if (packaged) {
      serverProcess = spawn(process.execPath, [path.join(appRoot, "dist", "index.js")], options);
    } else {
      // pnpm is a .cmd shim on Windows. Launching it directly from Electron can throw EINVAL,
      // so invoke it through cmd.exe rather than treating the shim as a binary.
      serverProcess = process.platform === "win32"
        ? spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "pnpm dev"], options)
        : spawn("pnpm", ["dev"], options);
    }
    serverProcess.on("error", error => console.error("[AEGIS desktop] unable to start local engine", error));
  } catch (error) {
    throw new Error(`The local AEGIS engine could not be started: ${error.message}`);
  }
}

async function createWindow() {
  startLocalEngine();
  try {
    await waitForServer(serverUrl);
  } catch (error) {
    await dialog.showMessageBox({ type: "error", title: "AEGIS could not start", message: error.message, detail: "Run `pnpm install` and then `pnpm desktop` from the AEGIS folder." });
    app.quit();
    return;
  }

  windowRef = new BrowserWindow({
    width: 1540,
    height: 940,
    minWidth: 980,
    minHeight: 680,
    title: "AEGIS // Edge Response Layer",
    backgroundColor: "#06080d",
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  windowRef.once("ready-to-show", () => windowRef.show());
  windowRef.on("closed", () => { windowRef = null; });
  await windowRef.loadURL(serverUrl);
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  globalShortcut.register("F11", () => { if (windowRef) windowRef.setFullScreen(!windowRef.isFullScreen()); });
  globalShortcut.register("CommandOrControl+Shift+F", () => { if (windowRef) windowRef.setFullScreen(!windowRef.isFullScreen()); });
  await createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) void createWindow(); });
}).catch(async error => {
  await dialog.showMessageBox({ type: "error", title: "AEGIS launcher error", message: error instanceof Error ? error.message : String(error) });
  app.quit();
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
});
