export const FIRST_ADMIN_PRODUCTION_PROJECT_ID = "rmx-247"
export const FIRST_ADMIN_BOOTSTRAP_RATE_LIMIT_PATH =
  "adminAccessCodes/bootstrap/productionRateLimit"

export interface FirstAdminOwnerIdentity {
  uid?: unknown
  email?: unknown
  emailVerified?: unknown
  disabled?: unknown
}

export interface FirstAdminOwnerToken {
  uid?: unknown
  aud?: unknown
  email?: unknown
  email_verified?: unknown
  auth_time?: unknown
  firebase?: { sign_in_provider?: unknown }
}

export interface FirstAdminProductionConfiguration {
  projectId?: string
  databaseURL?: string
  clientProjectId?: string
  gcloudProjectId?: string
  googleCloudProjectId?: string
  firebaseEmulatorMode?: string
  nextPublicFirebaseEmulatorMode?: string
  authEmulatorHost?: string
  databaseEmulatorHost?: string
}

export function normalizeFirstAdminOwnerEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function isVerifiedFirstAdminOwner(
  user: FirstAdminOwnerIdentity,
  configuredEmail: string,
): user is FirstAdminOwnerIdentity & { uid: string; email: string } {
  const expectedEmail = normalizeFirstAdminOwnerEmail(configuredEmail)
  return (
    typeof user.uid === "string" &&
    user.uid.length > 0 &&
    user.uid.length <= 128 &&
    typeof user.email === "string" &&
    normalizeFirstAdminOwnerEmail(user.email) === expectedEmail &&
    expectedEmail.length > 0 &&
    user.emailVerified === true &&
    user.disabled === false
  )
}

export function isVerifiedFirstAdminOwnerToken(
  token: FirstAdminOwnerToken,
  projectId: string,
  configuredEmail: string,
  nowSeconds: number,
  maximumAuthAgeSeconds = 15 * 60,
): token is FirstAdminOwnerToken & { uid: string; email: string } {
  const expectedEmail = normalizeFirstAdminOwnerEmail(configuredEmail)
  const provider = token.firebase?.sign_in_provider
  return (
    token.aud === projectId &&
    typeof token.uid === "string" &&
    token.uid.length > 0 &&
    token.uid.length <= 128 &&
    typeof token.email === "string" &&
    normalizeFirstAdminOwnerEmail(token.email) === expectedEmail &&
    expectedEmail.length > 0 &&
    token.email_verified === true &&
    typeof provider === "string" &&
    provider.length > 0 &&
    provider !== "anonymous" &&
    typeof token.auth_time === "number" &&
    Number.isSafeInteger(token.auth_time) &&
    Number.isSafeInteger(nowSeconds) &&
    token.auth_time <= nowSeconds &&
    nowSeconds - token.auth_time <= maximumAuthAgeSeconds
  )
}

export function getFirstAdminProductionConfigurationError(
  config: FirstAdminProductionConfiguration,
): string | null {
  if (config.projectId !== FIRST_ADMIN_PRODUCTION_PROJECT_ID) {
    return `Provisioning is restricted to Firebase project ${FIRST_ADMIN_PRODUCTION_PROJECT_ID}.`
  }
  if (
    config.clientProjectId &&
    config.clientProjectId !== FIRST_ADMIN_PRODUCTION_PROJECT_ID
  ) {
    return "The configured client Firebase project does not match production."
  }
  if (
    config.gcloudProjectId &&
    config.gcloudProjectId !== FIRST_ADMIN_PRODUCTION_PROJECT_ID
  ) {
    return "The configured GCLOUD_PROJECT does not match production."
  }
  if (
    config.googleCloudProjectId &&
    config.googleCloudProjectId !== FIRST_ADMIN_PRODUCTION_PROJECT_ID
  ) {
    return "The configured Google Cloud project does not match production."
  }
  if (
    config.firebaseEmulatorMode === "true" ||
    config.nextPublicFirebaseEmulatorMode === "true" ||
    config.authEmulatorHost ||
    config.databaseEmulatorHost
  ) {
    return "Production provisioning cannot run with Firebase Emulator settings."
  }
  if (!config.databaseURL) {
    return "Set the production Realtime Database URL explicitly."
  }
  try {
    const url = new URL(config.databaseURL)
    const host = url.hostname.toLowerCase()
    const databaseHost =
      host.endsWith(".firebaseio.com") ||
      host.endsWith(".firebasedatabase.app")
    const hostProject = host.split(".")[0]
    const matchesProject =
      hostProject === FIRST_ADMIN_PRODUCTION_PROJECT_ID ||
      hostProject.startsWith(`${FIRST_ADMIN_PRODUCTION_PROJECT_ID}-`)
    if (
      url.protocol !== "https:" ||
      !databaseHost ||
      !matchesProject ||
      url.username ||
      url.password ||
      url.port ||
      (url.pathname !== "" && url.pathname !== "/") ||
      url.search ||
      url.hash
    ) {
      return "The Realtime Database URL must be an HTTPS endpoint for the production project."
    }
  } catch {
    return "The production Realtime Database URL is invalid."
  }
  return null
}
