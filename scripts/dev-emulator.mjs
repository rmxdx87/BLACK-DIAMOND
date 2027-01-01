import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { createConnection } from "node:net"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const projectId = "demo-black-diamond-local"
const databaseUrl = `https://${projectId}-default-rtdb.firebaseio.com`
const noCredentials = "__firebase_emulator_no_credentials__"
const authPort = 9099
const databasePort = 9000
const uiPort = 4000
const hubPort = 4400
const loggingPort = 4500
const startupTimeoutMs = 120_000

function fail(message) {
  throw new Error(message)
}

function readConfig(path) {
  try {
    return JSON.parse(readFileSync(join(root, path), "utf8"))
  } catch {
    fail(`Unable to read valid local emulator configuration: ${path}`)
  }
}

function verifyLocalConfig() {
  const projectConfig = readConfig(".firebaserc")
  if (projectConfig.projects?.default !== projectId) {
    fail("The Firebase CLI default project must be demo-black-diamond-local.")
  }

  const config = readConfig("firebase.json")
  if (
    config.emulators?.auth?.host !== "127.0.0.1" ||
    config.emulators?.auth?.port !== authPort ||
    config.emulators?.database?.host !== "127.0.0.1" ||
    config.emulators?.database?.port !== databasePort ||
    config.emulators?.ui?.enabled !== true ||
    config.emulators?.ui?.host !== "127.0.0.1" ||
    config.emulators?.ui?.port !== uiPort ||
    config.emulators?.hub?.host !== "127.0.0.1" ||
    config.emulators?.hub?.port !== hubPort ||
    config.emulators?.logging?.host !== "127.0.0.1" ||
    config.emulators?.logging?.port !== loggingPort ||
    config.emulators?.singleProjectMode !== true ||
    config.database?.rules !== "database.rules.json"
  ) {
    fail("Firebase emulator hosts, ports, or rules differ from the required local-only configuration.")
  }

  const rules = readConfig("database.rules.json").rules
  if (rules?.[".read"] !== false || rules?.[".write"] !== false) {
    fail("The local Realtime Database emulator must deny client reads and writes by default.")
  }
}

function createLocalEnvironment(appPort) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (
      key.startsWith("NEXT_PUBLIC_FIREBASE_") ||
      key.startsWith("FIREBASE_") ||
      key === "GOOGLE_APPLICATION_CREDENTIALS" ||
      key === "GOOGLE_CLOUD_PROJECT" ||
      key === "GCLOUD_PROJECT"
    ) {
      delete env[key]
    }
  }

  Object.assign(env, {
    FIREBASE_EMULATOR_MODE: "true",
    NEXT_PUBLIC_FIREBASE_EMULATOR_MODE: "true",
    FIREBASE_ADMIN_PROJECT_ID: projectId,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: projectId,
    GCLOUD_PROJECT: projectId,
    GOOGLE_CLOUD_PROJECT: projectId,
    FIREBASE_ADMIN_DATABASE_URL: databaseUrl,
    NEXT_PUBLIC_FIREBASE_DATABASE_URL: databaseUrl,
    FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${authPort}`,
    FIREBASE_DATABASE_EMULATOR_HOST: `127.0.0.1:${databasePort}`,
    GOOGLE_APPLICATION_CREDENTIALS: noCredentials,
    FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: noCredentials,
    NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${projectId}.firebaseapp.com`,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: `${projectId}.appspot.com`,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:demo-local-emulator",
    NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: "",
    ADMIN_WEBAUTHN_RP_ID: "localhost",
    ADMIN_WEBAUTHN_ORIGINS: `http://localhost:${appPort}`,
  })
  return env
}

function resolveFirebaseCli() {
  const packageJsonPath = require.resolve("firebase-tools/package.json")
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"))
  const cliPath = resolve(dirname(packageJsonPath), packageJson.bin.firebase)
  return cliPath
}

function checkPort(port) {
  return new Promise((resolveCheck) => {
    const socket = createConnection({ host: "127.0.0.1", port })
    const finish = (available) => {
      socket.destroy()
      resolveCheck(available)
    }
    socket.setTimeout(500)
    socket.once("connect", () => finish(true))
    socket.once("error", () => finish(false))
    socket.once("timeout", () => finish(false))
  })
}

function wait(milliseconds) {
  return new Promise((resolveWait) => setTimeout(resolveWait, milliseconds))
}

function monitor(child, label) {
  return new Promise((resolveExit, rejectExit) => {
    child.once("error", (error) => rejectExit(new Error(`${label} failed to start: ${error.message}`)))
    child.once("exit", (code, signal) => resolveExit({ code, signal, label }))
  })
}

async function waitForEmulators(child) {
  const deadline = Date.now() + startupTimeoutMs
  const requiredPorts = [authPort, databasePort, uiPort, hubPort, loggingPort]
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      fail("Firebase Emulator Suite stopped before all local services were ready.")
    }
    const ready = await Promise.all(requiredPorts.map(checkPort))
    if (ready.every(Boolean)) return
    await wait(250)
  }
  fail("Firebase Emulator Suite did not open Auth, Database, and UI ports in time.")
}

function startChild(command, args, env, label) {
  const child = spawn(command, args, {
    cwd: root,
    env,
    stdio: "inherit",
    windowsHide: true,
  })
  return { child, exit: monitor(child, label) }
}

async function main() {
  verifyLocalConfig()

  const requestedPortIndex = process.argv.indexOf("--port")
  const appPort = Number(
    requestedPortIndex >= 0
      ? process.argv[requestedPortIndex + 1]
      : process.env.DEV_EMULATOR_PORT || "3001",
  )
  if (!Number.isInteger(appPort) || appPort < 1 || appPort > 65535) {
    fail("The Next.js port must be an integer between 1 and 65535.")
  }
  if ([authPort, databasePort, uiPort, hubPort, loggingPort].includes(appPort)) {
    fail("The Next.js port must not overlap with a Firebase Emulator Suite port.")
  }
  if (await checkPort(appPort)) {
    fail(`Next.js port ${appPort} is already in use; choose a different port with --port.`)
  }

  for (const port of [authPort, databasePort, uiPort, hubPort, loggingPort]) {
    if (await checkPort(port)) {
      fail(`Port ${port} is already in use; refusing to connect to an unknown service.`)
    }
  }

  const env = createLocalEnvironment(appPort)
  const firebaseEnv = { ...env }
  delete firebaseEnv.GOOGLE_APPLICATION_CREDENTIALS
  delete firebaseEnv.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON

  const children = []
  let stopping = false
  let stoppingPromise
  const stopChildren = () => {
    if (stoppingPromise) return stoppingPromise
    stopping = true
    stoppingPromise = (async () => {
      for (const child of children) {
        if (child.exitCode === null) child.kill("SIGINT")
      }
      const exited = Promise.all(
        children.map((child) =>
          child.exitCode !== null
            ? Promise.resolve()
            : new Promise((resolveExit) => child.once("exit", resolveExit)),
        ),
      )
      await Promise.race([exited, wait(5000)])
      for (const child of children) {
        if (child.exitCode === null) child.kill("SIGTERM")
      }
    })()
    return stoppingPromise
  }
  const handleStopSignal = () => {
    stopChildren().catch((error) => {
      console.error(`[Local Emulator] ${error instanceof Error ? error.message : "Cleanup failed."}`)
      process.exitCode = 1
    })
  }
  process.once("SIGINT", handleStopSignal)
  process.once("SIGTERM", handleStopSignal)

  try {
    const emulator = startChild(
      process.execPath,
      [
        resolveFirebaseCli(),
        "emulators:start",
        "--project",
        projectId,
        "--config",
        join(root, "firebase.json"),
        "--only",
        "auth,database",
      ],
      firebaseEnv,
      "Firebase Emulator Suite",
    )
    children.push(emulator.child)
    const emulatorExit = emulator.exit.then((result) => {
      if (!stopping) throw new Error("Firebase Emulator Suite exited unexpectedly.")
      return result
    })

    await Promise.race([
      waitForEmulators(emulator.child),
      emulatorExit.then(() => fail("Firebase Emulator Suite stopped during startup.")),
    ])

    const nextCli = require.resolve("next/dist/bin/next")
    const next = startChild(
      process.execPath,
      [nextCli, "dev", "--hostname", "127.0.0.1", "--port", String(appPort)],
      env,
      "Next.js emulator development server",
    )
    children.push(next.child)

    console.info(`[Local Emulator] Firebase project: ${projectId}`)
    console.info(`[Local Emulator] Dashboard: http://127.0.0.1:${uiPort}`)
    console.info(`[Local Emulator] Next.js: http://localhost:${appPort}`)

    const result = await Promise.race([
      next.exit,
      emulatorExit.then(() => fail("Firebase Emulator Suite stopped; shutting down Next.js.")),
    ])
    if (result.code !== 0 && result.code !== null) {
      process.exitCode = result.code
    }
  } catch (error) {
    console.error(`[Local Emulator] ${error instanceof Error ? error.message : "Startup failed."}`)
    process.exitCode = 1
  } finally {
    await stopChildren()
    await Promise.all(
      children.map((child) =>
        child.exitCode !== null
          ? Promise.resolve()
          : new Promise((resolveExit) => child.once("exit", resolveExit)),
      ),
    )
  }
}

main().catch((error) => {
  console.error(`[Local Emulator] ${error instanceof Error ? error.message : "Startup failed."}`)
  process.exitCode = 1
})
