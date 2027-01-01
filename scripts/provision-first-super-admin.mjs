import { randomBytes } from "node:crypto"
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { getDatabase } from "firebase-admin/database"
import { AdminAccessAuditEventSchema, createRateLimitWindow, hashAdminSecret } from "../lib/admin-access-codes.ts"
import { getDefaultAdminPermissions } from "../lib/platform/admin-permissions.ts"
import { AdminAssignmentRecordSchema } from "../lib/platform/admin-assignment.ts"
import {
  FIRST_ADMIN_BOOTSTRAP_RATE_LIMIT_PATH,
  FIRST_ADMIN_PRODUCTION_PROJECT_ID,
  getFirstAdminProductionConfigurationError,
  isVerifiedFirstAdminOwner,
  isVerifiedFirstAdminOwnerToken,
  normalizeFirstAdminOwnerEmail,
} from "../lib/first-admin-provisioning.ts"
import { parseFirebaseAdminServiceAccount } from "../lib/server/firebase-admin-config.ts"

const APP_NAME = "black-diamond-first-super-admin-provisioner"
const MANAGEMENT_ROOT = "adminManagement"
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_ATTEMPTS = 10

class ProvisioningError extends Error {}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function getOptions() {
  const options = process.argv.slice(2)
  if (options.length !== 1 || options[0] !== "--confirm-write") {
    throw new ProvisioningError(
      "No changes were made. Review the production target and pass only --confirm-write.",
    )
  }
}

function getFirebaseConfiguration() {
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID?.trim()
  const databaseURL = process.env.FIREBASE_ADMIN_DATABASE_URL?.trim()
  const ownerEmail = process.env.FIREBASE_FIRST_SUPER_ADMIN_EMAIL?.trim()
  const origin = process.env.ADMIN_WEBAUTHN_ORIGINS?.split(",")[0]?.trim()
  const configError = getFirstAdminProductionConfigurationError({
    projectId,
    databaseURL,
    clientProjectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim(),
    gcloudProjectId: process.env.GCLOUD_PROJECT?.trim(),
    googleCloudProjectId: process.env.GOOGLE_CLOUD_PROJECT?.trim(),
    firebaseEmulatorMode: process.env.FIREBASE_EMULATOR_MODE,
    nextPublicFirebaseEmulatorMode: process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE,
    authEmulatorHost: process.env.FIREBASE_AUTH_EMULATOR_HOST,
    databaseEmulatorHost: process.env.FIREBASE_DATABASE_EMULATOR_HOST,
  })
  if (configError) throw new ProvisioningError(configError)
  if (!ownerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    throw new ProvisioningError(
      "Set FIREBASE_FIRST_SUPER_ADMIN_EMAIL to the pre-authorized owner's verified Firebase Auth email.",
    )
  }
  if (!origin) {
    throw new ProvisioningError(
      "Set ADMIN_WEBAUTHN_ORIGINS to the production origin that will host passkey enrollment.",
    )
  }
  let parsedOrigin
  try {
    parsedOrigin = new URL(origin)
  } catch {
    throw new ProvisioningError("ADMIN_WEBAUTHN_ORIGINS must start with a valid HTTPS origin.")
  }
  if (
    parsedOrigin.protocol !== "https:" ||
    parsedOrigin.origin !== origin ||
    parsedOrigin.username ||
    parsedOrigin.password
  ) {
    throw new ProvisioningError("ADMIN_WEBAUTHN_ORIGINS must start with a valid HTTPS origin.")
  }
  if (projectId !== FIRST_ADMIN_PRODUCTION_PROJECT_ID || !databaseURL) {
    throw new ProvisioningError("Production Firebase configuration is incomplete.")
  }
  return {
    projectId,
    databaseURL,
    ownerEmail: normalizeFirstAdminOwnerEmail(ownerEmail),
    origin,
  }
}

function createFirebaseApp({ projectId, databaseURL }) {
  const rawServiceAccount = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON
  let credential
  if (rawServiceAccount?.trim()) {
    const serviceAccount = parseFirebaseAdminServiceAccount(rawServiceAccount)
    if (serviceAccount.projectId !== projectId) {
      throw new ProvisioningError(
        "The service account does not belong to the configured production project.",
      )
    }
    credential = cert({
      projectId: serviceAccount.projectId,
      clientEmail: serviceAccount.clientEmail,
      privateKey: serviceAccount.privateKey,
    })
  } else {
    credential = applicationDefault()
  }

  const existing = getApps().find((candidate) => candidate.name === APP_NAME)
  if (existing) {
    if (
      existing.options.projectId !== projectId ||
      existing.options.databaseURL !== databaseURL
    ) {
      throw new ProvisioningError(
        "The initialized Firebase Admin app does not match the production project and database URL.",
      )
    }
    return existing
  }
  return initializeApp({ credential, projectId, databaseURL }, APP_NAME)
}

async function writeAudit(database, event) {
  const reference = database.ref("adminAccessCodes/auditLogs").push()
  if (!reference.key) throw new ProvisioningError("An audit event ID could not be created.")
  const parsed = AdminAccessAuditEventSchema.safeParse({
    ...event,
    eventId: reference.key,
  })
  if (!parsed.success) throw new ProvisioningError("A bootstrap audit event was invalid.")
  await reference.set(parsed.data)
}

async function checkRateLimit(database) {
  const reference = database.ref(FIRST_ADMIN_BOOTSTRAP_RATE_LIMIT_PATH)
  const now = Date.now()
  let attempts = 0
  const result = await reference.transaction((current) => {
    const next = createRateLimitWindow(current, now, RATE_LIMIT_WINDOW_MS)
    attempts = next.attempts
    return next
  })
  if (!result.committed) {
    throw new ProvisioningError("The production bootstrap rate limit could not be updated.")
  }
  if (attempts > RATE_LIMIT_ATTEMPTS) {
    throw new ProvisioningError("Too many bootstrap attempts. Wait ten minutes before retrying.")
  }
}

async function getOwner(auth, database, ownerEmail, projectId) {
  const idToken = process.env.FIREBASE_FIRST_SUPER_ADMIN_ID_TOKEN
  if (!idToken || idToken.length > 8192) {
    throw new ProvisioningError(
      "Set FIREBASE_FIRST_SUPER_ADMIN_ID_TOKEN to a fresh, securely obtained Firebase ID token for the verified owner.",
    )
  }

  let decodedToken
  try {
    decodedToken = await auth.verifyIdToken(idToken, true)
  } catch {
    throw new ProvisioningError("The supplied owner sign-in proof is invalid, revoked, or expired.")
  }
  if (!isVerifiedFirstAdminOwnerToken(
    decodedToken,
    projectId,
    ownerEmail,
    Math.floor(Date.now() / 1000),
  )) {
    throw new ProvisioningError(
      "The owner sign-in proof must be recent, email-verified, non-anonymous, and match the configured production owner.",
    )
  }

  let user
  try {
    user = await auth.getUser(decodedToken.uid)
  } catch {
    throw new ProvisioningError("The verified owner Firebase Auth account no longer exists.")
  }
  if (
    !isVerifiedFirstAdminOwner(user, ownerEmail) ||
    user.uid !== decodedToken.uid
  ) {
    throw new ProvisioningError(
      "The verified owner account must be enabled and match the signed Firebase identity.",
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

  const result = await database.ref(MANAGEMENT_ROOT).transaction((current) => {
    const root = current ?? {}
    if (!isRecord(root)) return
    const assignments = root.assignments ?? {}
    const emailIndex = root.emailIndex ?? {}
    const invitationIndex = root.invitationIndex ?? {}
    const bootstrap = root.bootstrap ?? {}
    if (
      !isRecord(assignments) ||
      !isRecord(emailIndex) ||
      !isRecord(invitationIndex) ||
      !isRecord(bootstrap) ||
      bootstrap.productionOwnerSeed ||
      Object.values(assignments).some(
        (candidate) => isRecord(candidate) && candidate.role === "super_admin",
      ) ||
      emailIndex[emailHash] ||
      Object.hasOwn(assignments, adminId) ||
      Object.hasOwn(invitationIndex, invitationTokenHash)
    ) {
      return
    }
    return {
      ...root,
      assignments: { ...assignments, [adminId]: assignment },
      emailIndex: { ...emailIndex, [emailHash]: adminId },
      invitationIndex: { ...invitationIndex, [invitationTokenHash]: adminId },
      bootstrap: {
        ...bootstrap,
        productionOwnerSeed: {
          status: "complete",
          uid: owner.uid,
          adminId,
          createdAt: now,
        },
      },
    }
  })
  if (!result.committed) {
    throw new ProvisioningError(
      "First-owner setup was not applied. An owner seed or Super Admin assignment may already exist; inspect Firebase state before retrying.",
    )
  }
  return { assignment, invitationToken }
}

async function main() {
  getOptions()
  const config = getFirebaseConfiguration()
  const app = createFirebaseApp(config)
  const auth = getAuth(app)
  const database = getDatabase(app)

  await checkRateLimit(database)
  const owner = await getOwner(auth, database, config.ownerEmail, config.projectId)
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
      "The owner assignment was created, but its audit event could not be saved. Preserve the enrollment link and have an authorized Firebase operator review the audit database.",
    )
  }

  const enrollUrl = new URL(
    `/admin/enroll?token=${encodeURIComponent(result.invitationToken)}`,
    config.origin,
  )
  console.log("The verified first-owner assignment is ready for passkey enrollment.")
  console.log(`Firebase project: ${config.projectId}`)
  console.log(`Enrollment URL: ${enrollUrl.toString()}`)
  console.log("Open the link on the device that will hold the owner's passkey. It expires in seven days and is shown only once.")
  console.log("No Firebase custom claims, passwords, OTPs, or access codes were created.")
}

main().catch((error) => {
  console.error(
    error instanceof ProvisioningError
      ? error.message
      : "Provisioning failed. No credentials were displayed. Check Firebase configuration and inspect the recorded owner-seed state before retrying.",
  )
  process.exitCode = 1
})
