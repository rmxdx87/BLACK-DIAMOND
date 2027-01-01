import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const cliPath = fileURLToPath(
  new URL("../cli/index.js", import.meta.resolve("@opennextjs/cloudflare")),
)
const result = spawnSync(process.execPath, [cliPath, "build", ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  stdio: "inherit",
})

if (result.error) {
  throw result.error
}

process.exitCode = result.status ?? 1
