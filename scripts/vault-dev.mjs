import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";

// Local staging only. The worker has no need for database or provider credentials.
const root = resolve("exports/private-vault");
mkdirSync(root, { recursive: true, mode: 0o700 });
const python = resolve("workers/collectors/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  /^(path|systemroot|temp|tmp|lang|home|userprofile|localappdata|tessdata_prefix)$/i.test(k)));
const worker = spawn(python, ["-m", "sfi_collectors.vault", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...env, PYTHONPATH: resolve("workers/collectors/src"), SFI_VAULT_SPOOL: root },
});
worker.on("exit", code => { process.exitCode = code ?? 1; });
