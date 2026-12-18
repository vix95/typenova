// Takes the pictures of the README in the running program (see readme-shots.e2e.mjs).
import { spawnSync } from "node:child_process";
const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", "e2e/readme-shots.e2e.mjs"], { stdio: "inherit", env: { ...process.env, README_SHOTS: "1" } });
process.exit(result.status ?? 1);
