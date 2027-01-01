export const LOCAL_FIREBASE_EMULATOR_PROJECT_ID = "demo-black-diamond-local"
export const LOCAL_FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099"
export const LOCAL_FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000"
export const LOCAL_FIREBASE_DATABASE_EMULATOR_IP = "127.0.0.1"
export const LOCAL_FIREBASE_DATABASE_EMULATOR_PORT = 9000
export const LOCAL_FIREBASE_DATABASE_URL =
  `https://${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}-default-rtdb.firebaseio.com`
export const LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS =
  "__firebase_emulator_no_credentials__"

export interface LocalFirebaseClientConfiguration {
  projectId?: string
  authDomain?: string
  databaseURL?: string
}

export interface LocalFirebaseAdminConfiguration extends LocalFirebaseClientConfiguration {
  adminProjectId?: string
  gcloudProjectId?: string
  googleCloudProjectId?: string
  authEmulatorHost?: string
  databaseEmulatorHost?: string
  serviceAccountJson?: string
  credentialsPath?: string
}

export function validateLocalFirebaseClientConfiguration(
  config: LocalFirebaseClientConfiguration,
): string | null {
  if (config.projectId !== LOCAL_FIREBASE_EMULATOR_PROJECT_ID) {
    return "The client project ID must be demo-black-diamond-local."
  }
  if (config.authDomain !== `${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}.firebaseapp.com`) {
    return "The client Auth domain must belong to demo-black-diamond-local."
  }
  if (config.databaseURL !== LOCAL_FIREBASE_DATABASE_URL) {
    return "The client Realtime Database URL must belong to demo-black-diamond-local."
  }
  if (
    [config.projectId, config.authDomain, config.databaseURL]
      .some((value) => value?.includes("rmx-247"))
  ) {
    return "Production Firebase project rmx-247 is forbidden in emulator mode."
  }
  return null
}

export function validateLocalFirebaseAdminConfiguration(
  config: LocalFirebaseAdminConfiguration,
): string | null {
  const projectIds = [
    config.projectId,
    config.adminProjectId,
    config.gcloudProjectId,
    config.googleCloudProjectId,
  ]
  if (projectIds.some((projectId) => projectId !== LOCAL_FIREBASE_EMULATOR_PROJECT_ID)) {
    return "Client, Admin SDK, GCLOUD_PROJECT, and GOOGLE_CLOUD_PROJECT must all be demo-black-diamond-local."
  }
  if (config.authDomain !== `${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}.firebaseapp.com`) {
    return "The client Auth domain must belong to demo-black-diamond-local."
  }
  if (config.databaseURL !== LOCAL_FIREBASE_DATABASE_URL) {
    return "The Admin Realtime Database URL must belong to demo-black-diamond-local."
  }
  if (config.authEmulatorHost !== LOCAL_FIREBASE_AUTH_EMULATOR_HOST) {
    return "Firebase Auth must use the local emulator at 127.0.0.1:9099."
  }
  if (config.databaseEmulatorHost !== LOCAL_FIREBASE_DATABASE_EMULATOR_HOST) {
    return "Realtime Database must use the local emulator at 127.0.0.1:9000."
  }
  const allowedCredentialValues = new Set([
    undefined,
    "",
    LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
  ])
  if (
    !allowedCredentialValues.has(config.serviceAccountJson) ||
    !allowedCredentialValues.has(config.credentialsPath)
  ) {
    return "Service-account credentials are not allowed in emulator mode."
  }
  return null
}
