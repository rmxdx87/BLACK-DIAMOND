import { randomBytes } from "node:crypto"
import {
  getApps,
  initializeApp,
} from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { getDatabase } from "firebase-admin/database"
import {
  AdminAccessAuditEventSchema,
  createRateLimitWindow,
  hashAdminSecret,
} from "../lib/admin-access-codes.ts"
import {
  AdminAssignmentRecordSchema,
} from "../lib/platform/admin-assignment.ts"
import { getDefaultAdminPermissions } from "../lib/platform/admin-permissions.ts"
import {
  isVerifiedFirstAdminOwner,
  isVerifiedFirstAdminOwnerToken,
  normalizeFirstAdminOwnerEmail,
} from "../lib/first-admin-provisioning.ts"
import {
  LOCAL_FIREBASE_AUTH_EMULATOR_HOST,
  LOCAL_FIREBASE_DATABASE_EMULATOR_HOST,
  LOCAL_FIREBASE_DATABASE_URL,
  LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
  LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  validateLocalFirebaseAdminConfiguration,
} from "../lib/firebase-emulator-config.ts"
import {
  getLocalFirstAdminOriginConfigurationError,
  LOCAL_FIRST_ADMIN_ENROLLMENT_ORIGIN,
} from "../lib/local-first-admin-provisioning.ts"

const APP_NAME = "black-diamond-emulator-first-super-admin-provisioner"
const MANAGEMENT_ROOT = "adminManagement"
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_ATTEMPTS = 10
const RATE_LIMIT_PATH = "adminAccessCodes/bootstrap/localRateLimit"

class ProvisioningError extends Error {}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function getOptions() {
  const options = process.argv.slice(2)
  if (options.length !== 1 || options[0] !== "--confirm-write") {
    throw new ProvisioningError(
      "No changes were made. Review the local emulator target and pass only --confirm-write.",
    )
  }
}

function validateAndSetEmulatorEnvironment() {
  const expectedValues = new Map([
    ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", LOCAL_FIREBASE_EMULATOR_PROJECT_ID],
    ["FIREBASE_ADMIN_PROJECT_ID", LOCAL_FIREBASE_EMULATOR_PROJECT_ID],
    ["GCLOUD_PROJECT", LOCAL_FIREBASE_EMULATOR_PROJECT_ID],
    ["GOOGLE_CLOUD_PROJECT", LOCAL_FIREBASE_EMULATOR_PROJECT_ID],
    ["NEXT_PUBLIC_FIREBASE_DATABASE_URL", LOCAL_FIREBASE_DATABASE_URL],
    ["FIREBASE_ADMIN_DATABASE_URL", LOCAL_FIREBASE_DATABASE_URL],
    ["FIREBASE_AUTH_EMULATOR_HOST", LOCAL_FIREBASE_AUTH_EMULATOR_HOST],
    ["FIREBASE_DATABASE_EMULATOR_HOST", LOCAL_FIREBASE_DATABASE_EMULATOR_HOST],
  ])
  for (const [key, expected] of expectedValues) {
    const actual = process.env[key]?.trim()
    if (actual && actual !== expected) {
      throw new ProvisioningError(
        `Refusing to run because ${key} does not target the local Firebase emulator.`,
      )
    }
  }

  const allowedCredentialValues = new Set([
    undefined,
    "",
    LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
  ])
  if (
    !allowedCredentialValues.has(process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON) ||
    !allowedCredentialValues.has(process.env.GOOGLE_APPLICATION_CREDENTIALS)
  ) {
    throw new ProvisioningError(
      "Refusing to run with service-account credentials. This command is emulator-only.",
    )
  }

  const origin = process.env.ADMIN_WEBAUTHN_ORIGINS
    ?.split(",")[0]
    ?.trim() || LOCAL_FIRST_ADMIN_ENROLLMENT_ORIGIN
  const rpId = process.env.ADMIN_WEBAUTHN_RP_ID?.trim() ||
    new URL(origin).hostname
  const originError = getLocalFirstAdminOriginConfigurationError(origin, rpId)
  if (originError) throw new ProvisioningError(originError)

  const firebaseConfigError = validateLocalFirebaseAdminConfiguration({
    projectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    adminProjectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    gcloudProjectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    googleCloudProjectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    authDomain: `${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}.firebaseapp.com`,
    databaseURL: LOCAL_FIREBASE_DATABASE_URL,
    authEmulatorHost: LOCAL_FIREBASE_AUTH_EMULATOR_HOST,
    databaseEmulatorHost: LOCAL_FIREBASE_DATABASE_EMULATOR_HOST,
    serviceAccountJson: LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
    credentialsPath: LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
  })
  if (firebaseConfigError) throw new ProvisioningError(firebaseConfigError)

  Object.assign(process.env, {
    FIREBASE_EMULATOR_MODE: "true",
    NEXT_PUBLIC_FIREBASE_EMULATOR_MODE: "true",
    FIREBASE_ADMIN_PROJECT_ID: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    GCLOUD_PROJECT: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    GOOGLE_CLOUD_PROJECT: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    FIREBASE_ADMIN_DATABASE_URL: LOCAL_FIREBASE_DATABASE_URL,
    NEXT_PUBLIC_FIREBASE_DATABASE_URL: LOCAL_FIREBASE_DATABASE_URL,
    FIREBASE_AUTH_EMULATOR_HOST: LOCAL_FIREBASE_AUTH_EMULATOR_HOST,
    FIREBASE_DATABASE_EMULATOR_HOST: LOCAL_FIREBASE_DATABASE_EMULATOR_HOST,
    FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
    GOOGLE_APPLICATION_CREDENTIALS: LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
    ADMIN_WEBAUTHN_RP_ID: rpId,
    ADMIN_WEBAUTHN_ORIGINS: origin,
  })
  return { origin, rpId }
}

function getFirebaseAdminApp() {
  const existing = getApps().find((candidate) => candidate.name === APP_NAME)
  if (existing) return existing
  return initializeApp(
    {
      projectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
      databaseURL: LOCAL_FIREBASE_DATABASE_URL,
    },
    APP_NAME,
  )
}

async function checkRateLimit(database) {
  const reference = database.ref(RATE_LIMIT_PATH)
  const now = Date.now()
  let attempts = 0
  const result = await reference.transaction((current) => {
    const next = createRateLimitWindow(current, now, RATE_LIMIT_WINDOW_MS)
    attempts = next.attempts
    return next
  })
  if (!result.committed) {
    throw new ProvisioningError("The local bootstrap rate limit could not be updated.")
  }
  if (attempts > RATE_LIMIT_ATTEMPTS) {
    throw new ProvisioningError("Too many bootstrap attempts. Wait ten minutes before retrying.")
  }
}

async function verifyOwner(auth, ownerEmail) {
  const idToken = process.env.FIREBASE_FIRST_SUPER_ADMIN_ID_TOKEN
  if (!idToken || idToken.length > 8192) {
    throw new ProvisioningError(
      "Set FIREBASE_FIRST_SUPER_ADMIN_ID_TOKEN to a fresh ID token from the verified owner account in the local Auth emulator.",
    )
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  let decodedToken
  try {
    decodedToken = await auth.verifyIdToken(idToken, true)
  } catch {
    throw new ProvisioningError(
      "The supplied local owner sign-in proof is invalid, revoked, or expired.",
    )
  }
  if (!isVerifiedFirstAdminOwnerToken(
    decodedToken,
    LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
    ownerEmail,
    nowSeconds,
  )) {
    throw new ProvisioningError(
      "The owner proof must be fresh, email-verified, non-anonymous, and match the configured owner email.",
    )
  }

  let user
  try {
    user = await auth.getUser(decodedToken.uid)
  } catch {
    throw new ProvisioningError("The verified owner account no longer exists in the local Auth emulator.")
  }
  if (!isVerifiedFirstAdminOwner(user, ownerEmail) || user.uid !== decodedToken.uid) {
    throw new ProvisioningError(
      "The enabled, email-verified local Auth account must match the signed owner identity.",
    )
  }
  return user
}

async function createFirstOwnerInvitation(database, owner) {
  const now = Date.now()
  const adminId = `adm_${randomBytes(16).toString("hex")}`
  const invitationToken = randomBytes(32).toString("base64url")
  const invitationTokenHash = await hashAdminSecret(invitationToken)
  const emailHash = await hashAdminSecret(normalizeFirstAdminOwnerEmail(owner.email))
  const assignment = AdminAssignmentRecordSchema.parse({
    adminId,
    email: normalizeFirstAdminOwnerEmail(owner.email),
    displayName: owner.displayName?.trim() || owner.email,
    role: "super_admin",
    permissions: getDefaultAdminPermissions("super_admin"),
    status: "pending",
    createdBy: "bootstrap",
    createdAt: now,
    updatedAt: now,
    approvedBy: null,
    approvedAt: null,
    invitationTokenHash,
    invitationExpiresAt: now + INVITATION_TTL_MS,
    bootstrapOwner: true,
    passkeys: {},
  })

  let rejection = "seed-exists"
  const result = await database.ref(MANAGEMENT_ROOT).transaction((current) => {
    rejection = "seed-exists"
    const root = current ?? {}
    if (!isRecord(root)) {
      rejection = "invalid-root"
      return
    }
    const assignments = root.assignments ?? {}
    const emailIndex = root.emailIndex ?? {}
    const invitationIndex = root.invitationIndex ?? {}
    const bootstrap = root.bootstrap ?? {}
    if (
      !isRecord(assignments) ||
      !isRecord(emailIndex) ||
      !isRecord(invitationIndex) ||
      !isRecord(bootstrap)
    ) {
      rejection = "invalid-index"
      return
    }
    const existingAssignments = Object.entries(assignments)
    for (const [existingAdminId, existingValue] of existingAssignments) {
      const existingAssignment = AdminAssignmentRecordSchema.safeParse(existingValue)
      if (
        !existingAssignment.success ||
        existingAssignment.data.adminId !== existingAdminId
      ) {
        rejection = "invalid-index"
        return
      }
      if (
        existingAssignment.data.role === "super_admin" ||
        normalizeFirstAdminOwnerEmail(existingAssignment.data.email) ===
          normalizeFirstAdminOwnerEmail(owner.email)
      ) {
        rejection = "seed-exists"
        return
      }
    }
    if (
      bootstrap.localOwnerSeed ||
      bootstrap.productionOwnerSeed ||
      emailIndex[emailHash] ||
      Object.hasOwn(assignments, adminId) ||
      Object.hasOwn(invitationIndex, invitationTokenHash)
    ) {
      return
    }

    rejection = ""
    return {
      ...root,
      assignments: { ...assignments, [adminId]: assignment },
      emailIndex: { ...emailIndex, [emailHash]: adminId },
      invitationIndex: { ...invitationIndex, [invitationTokenHash]: adminId },
      bootstrap: {
        ...bootstrap,
        localOwnerSeed: {
          status: "complete",
          uid: owner.uid,
          adminId,
          createdAt: now,
        },
      },
    }
  })
  if (!result.committed) {
    const message = rejection === "invalid-root" || rejection === "invalid-index"
      ? "The local administrator database has an invalid shape. No owner was created."
      : "First-owner setup was not applied. A bootstrap marker or Super Admin assignment already exists; inspect the local emulator before retrying."
    throw new ProvisioningError(message)
  }
  return { assignment, invitationToken }
}

async function writeAudit(database, event) {
  const reference = database.ref("adminAccessCodes/auditLogs").push()
  if (!reference.key) throw new ProvisioningError("A local bootstrap audit event ID could not be created.")
  const parsed = AdminAccessAuditEventSchema.safeParse({
    ...event,
    eventId: reference.key,
  })
  if (!parsed.success) throw new ProvisioningError("A local bootstrap audit event was invalid.")
  await reference.set(parsed.data)
}

async function main() {
  getOptions()
  const email = process.env.FIREBASE_FIRST_SUPER_ADMIN_EMAIL?.trim()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ProvisioningError(
      "Set FIREBASE_FIRST_SUPER_ADMIN_EMAIL to the pre-authorized owner's email in the local Auth emulator.",
    )
  }
  const { origin } = validateAndSetEmulatorEnvironment()
  const app = getFirebaseAdminApp()
  const auth = getAuth(app)
  const database = getDatabase(app)

  const owner = await verifyOwner(auth, normalizeFirstAdminOwnerEmail(email))
  await checkRateLimit(database)
  const result = await createFirstOwnerInvitation(database, owner)

  try {
    await writeAudit(database, {
      action: "admin_invited",
      actorUid: owner.uid,
      targetUid: result.assignment.adminId,
      codeHash: null,
      outcome: "success",
      reason: "admin_invited",
      createdAt: Date.now(),
    })
  } catch {
    console.error(
      "The local owner assignment was created, but its audit event could not be saved. Preserve the enrollment link and review the local emulator audit database.",
    )
  }

  const enrollUrl = new URL(
    `/admin/enroll?token=${encodeURIComponent(result.invitationToken)}`,
    origin,
  )
  console.log("The verified first-owner assignment is ready for local passkey enrollment.")
  console.log(`Firebase emulator project: ${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}`)
  console.log(`WebAuthn RP ID: ${process.env.ADMIN_WEBAUTHN_RP_ID}`)
  console.log(`Exact allowed origin: ${process.env.ADMIN_WEBAUTHN_ORIGINS}`)
  console.log(`Enrollment URL: ${enrollUrl.toString()}`)
  console.log("The one-time invitation expires after seven days and is shown only once.")
  console.log("No production Firebase project, custom claims, passwords, OTPs, or access codes were used.")
}

main().catch((error) => {
  console.error(
    error instanceof ProvisioningError
      ? error.message
      : "Local provisioning failed without displaying credentials. Check emulator readiness and inspect the local bootstrap state before retrying.",
  )
  process.exitCode = 1
})
