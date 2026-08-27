import { spawn } from "node:child_process";

process.env.NODE_ENV = "production";
const child = spawn(process.execPath, ["dist/index.js"], { stdio: "inherit", env: process.env });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
