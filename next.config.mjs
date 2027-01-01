import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare"

const emulatorMode = process.env.FIREBASE_EMULATOR_MODE === "true"
const publicEmulatorMode = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE === "true"
const emulatorProjectId = "demo-black-diamond-local"
const emulatorDatabaseUrl = `https://${emulatorProjectId}-default-rtdb.firebaseio.com`
const noCredentials = "__firebase_emulator_no_credentials__"
const emulatorDistDir = process.env.NEXT_FIREBASE_EMULATOR_DIST_DIR || ".next-emulator"

if (emulatorMode && !/^\.next-emulator(?:-[a-z0-9-]+)?$/.test(emulatorDistDir)) {
  throw new Error("The emulator Next.js output directory must remain inside a dedicated local directory.")
}

if (emulatorMode !== publicEmulatorMode) {
  throw new Error("Firebase client and server emulator flags must be enabled together.")
}

if (
  !emulatorMode &&
  (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIREBASE_DATABASE_EMULATOR_HOST)
) {
  throw new Error("Firebase emulator hosts require explicit emulator mode.")
}

if (emulatorMode) {
  const projectIds = [
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    process.env.FIREBASE_ADMIN_PROJECT_ID,
    process.env.GCLOUD_PROJECT,
    process.env.GOOGLE_CLOUD_PROJECT,
  ]
  if (projectIds.some((projectId) => projectId !== emulatorProjectId)) {
    throw new Error("Emulator mode requires every Firebase project ID to be demo-black-diamond-local.")
  }
  if (
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN !== `${emulatorProjectId}.firebaseapp.com` ||
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL !== emulatorDatabaseUrl ||
    process.env.FIREBASE_ADMIN_DATABASE_URL !== emulatorDatabaseUrl ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
    process.env.FIREBASE_DATABASE_EMULATOR_HOST !== "127.0.0.1:9000"
  ) {
    throw new Error("Emulator mode requires the configured local Auth and Database emulator endpoints.")
  }
  if (
    [process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON, process.env.GOOGLE_APPLICATION_CREDENTIALS]
      .some((value) => value && value !== noCredentials)
  ) {
    throw new Error("Service-account credentials must not be used in emulator mode.")
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: emulatorMode ? emulatorDistDir : ".next",
  images: {
    unoptimized: true,
  },
}

initOpenNextCloudflareForDev()

export default nextConfig
