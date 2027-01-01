import "server-only"

import { randomBytes } from "node:crypto"
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server"
import { createRateLimitWindow, hashAdminSecret } from "@/lib/admin-access-codes"
import type { AdminPasskeyRecord } from "@/lib/platform/admin-assignment"
import {
  AdminAssignmentError,
  addAdminPasskey,
  consumeAdminAuthenticationChallenge,
  consumeAdminRegistrationChallenge,
  createAdminAuthenticationChallenge,
  createAdminRegistrationChallenge,
  findPendingInvitation,
  getAdminAssignment,
  getAdminAssignmentForCredential,
  updateAdminPasskeyCounter,
} from "./admin-assignments"
import {
  AdminAuthenticationServiceError,
  AdminAuthorizationError,
} from "./admin-auth-core"
import {
  assertAdminRequestOrigin,
  createAdminPasskeySession,
  recordAdminAccessAuditEvent,
} from "./admin-access-codes"
import { getFirebaseAdminDatabase } from "./firebase-admin"

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX_ATTEMPTS = 10
const CHALLENGE_ID_PATTERN = /^[a-f0-9]{32}$/
const PASSKEY_TRANSPORTS = new Set([
  "ble",
  "cable",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
])

function isPasskeyTransport(
  value: string,
): value is AdminPasskeyRecord["transports"][number] {
  return PASSKEY_TRANSPORTS.has(value)
}

export class AdminPasskeyError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 410 | 429 | 503,
    message: string,
  ) {
    super(message)
    this.name = "AdminPasskeyError"
  }
}

interface RelyingPartyConfig {
  rpId: string
  rpName: string
  origins: string[]
  requestOrigin: string
}

function getAddress(request: Request): string {
  const address = request.headers.get("cf-connecting-ip")?.trim() ||
    "local-or-unavailable"
  return address.slice(0, 128)
}

function isAllowedOrigin(value: string): boolean {
  try {
    const origin = new URL(value)
    return origin.origin === value &&
      (origin.protocol === "https:" ||
        (origin.protocol === "http:" &&
          (origin.hostname === "localhost" ||
            origin.hostname === "127.0.0.1" ||
            origin.hostname === "[::1]"))) &&
      !origin.username &&
      !origin.password
  } catch {
    return false
  }
}

function getRelyingPartyConfig(request: Request): RelyingPartyConfig {
  assertAdminRequestOrigin(request)
  const requestOrigin = request.headers.get("origin")
  if (!requestOrigin || !isAllowedOrigin(requestOrigin)) {
    throw new AdminAuthorizationError("The request origin could not be verified.", 403)
  }

  const configuredOrigins = process.env.ADMIN_WEBAUTHN_ORIGINS
    ?.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
  const origins = configuredOrigins?.length
    ? configuredOrigins
    : process.env.NODE_ENV !== "production" &&
        new URL(requestOrigin).hostname.match(/^(localhost|127\.0\.0\.1|\[::1\])$/)
      ? [requestOrigin]
      : []
  if (
    origins.length === 0 ||
    origins.some((origin) => !isAllowedOrigin(origin)) ||
    !origins.includes(requestOrigin)
  ) {
    throw new AdminPasskeyError(
      503,
      "Passkey sign-in is not configured for this site. Contact your administrator.",
    )
  }

  const rpId = process.env.ADMIN_WEBAUTHN_RP_ID?.trim() ||
    (process.env.NODE_ENV !== "production" ? new URL(requestOrigin).hostname : "")
  let rpIdValid = false
  try {
    const parsedRpId = new URL(`https://${rpId}`)
    rpIdValid = parsedRpId.hostname === rpId &&
      !parsedRpId.username &&
      !parsedRpId.password &&
      !parsedRpId.port
  } catch {
    rpIdValid = false
  }
  if (
    !rpId ||
    !rpIdValid ||
    origins.some((origin) => {
      const hostname = new URL(origin).hostname
      return hostname !== rpId && !hostname.endsWith(`.${rpId}`)
    })
  ) {
    throw new AdminPasskeyError(
      503,
      "Passkey sign-in is not configured for this site. Contact your administrator.",
    )
  }
  return {
    rpId,
    rpName: process.env.ADMIN_WEBAUTHN_RP_NAME?.trim() || "BLACK DIAMOND",
    origins,
    requestOrigin,
  }
}

async function checkRateLimit(
  request: Request,
  action: "options" | "verify",
  now = Date.now(),
): Promise<void> {
  const addressHash = await hashAdminSecret(getAddress(request))
  const reference = getFirebaseAdminDatabase().ref(
    `adminManagement/rateLimits/passkey-${action}/${addressHash}`,
  )
  let attempts = 0
  try {
    const result = await reference.transaction((current) => {
      const next = createRateLimitWindow(current, now, RATE_LIMIT_WINDOW_MS)
      attempts = next.attempts
      return next
    })
    if (!result.committed) {
      throw new AdminAuthenticationServiceError("admin-passkey-rate-limit-transaction")
    }
  } catch (error) {
    if (error instanceof AdminAuthenticationServiceError) throw error
    throw new AdminAuthenticationServiceError("admin-passkey-rate-limit-unavailable")
  }
  if (attempts > RATE_LIMIT_MAX_ATTEMPTS) {
    await recordAdminAccessAuditEvent({
      action: "passkey_rate_limited",
      actorUid: null,
      targetUid: null,
      codeHash: null,
      outcome: "rejected",
      reason: "rate_limited",
      ipHash: addressHash,
      createdAt: now,
    })
    throw new AdminPasskeyError(429, "Too many attempts. Wait a few minutes and try again.")
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function isRegistrationResponse(value: unknown): value is RegistrationResponseJSON {
  if (!isRecord(value)) return false
  const candidate = value
  const response = candidate.response
  return (
    candidate.type === "public-key" &&
    typeof candidate.id === "string" &&
    /^[A-Za-z0-9_-]{1,2048}$/.test(candidate.id) &&
    typeof candidate.rawId === "string" &&
    /^[A-Za-z0-9_-]{1,2048}$/.test(candidate.rawId) &&
    isRecord(response) &&
    typeof response.clientDataJSON === "string" &&
    typeof response.attestationObject === "string" &&
    isRecord(candidate.clientExtensionResults)
  )
}

function isAuthenticationResponse(value: unknown): value is AuthenticationResponseJSON {
  if (!isRecord(value)) return false
  const candidate = value
  const response = candidate.response
  return (
    candidate.type === "public-key" &&
    typeof candidate.id === "string" &&
    /^[A-Za-z0-9_-]{1,2048}$/.test(candidate.id) &&
    typeof candidate.rawId === "string" &&
    /^[A-Za-z0-9_-]{1,2048}$/.test(candidate.rawId) &&
    isRecord(response) &&
    typeof response.clientDataJSON === "string" &&
    typeof response.authenticatorData === "string" &&
    typeof response.signature === "string" &&
    isRecord(candidate.clientExtensionResults)
  )
}

function validateRegistrationResponse(value: unknown): RegistrationResponseJSON {
  if (!isRegistrationResponse(value)) {
    throw new AdminPasskeyError(400, "The passkey registration response is invalid.")
  }
  return value
}

function validateAuthenticationResponse(value: unknown): AuthenticationResponseJSON {
  if (!isAuthenticationResponse(value)) {
    throw new AdminPasskeyError(400, "The passkey sign-in response is invalid.")
  }
  return value
}

async function createRegistrationOptions(
  request: Request,
  assignment: Awaited<ReturnType<typeof getAdminAssignment>>,
  invitationTokenHash: string | null,
): Promise<{ challengeId: string; options: Awaited<ReturnType<typeof generateRegistrationOptions>> }> {
  if (!assignment) {
    throw new AdminPasskeyError(404, "This administrator invitation is no longer valid.")
  }
  const config = getRelyingPartyConfig(request)
  const options = await generateRegistrationOptions({
    rpName: config.rpName,
    rpID: config.rpId,
    userID: new TextEncoder().encode(assignment.adminId),
    userName: assignment.email,
    userDisplayName: assignment.displayName,
    attestationType: "none",
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "required",
    },
    excludeCredentials: Object.entries(assignment.passkeys).map(([, passkey]) => ({
      id: passkey.credentialId,
      transports: passkey.transports,
    })),
  })
  const challengeId = randomBytes(16).toString("hex")
  await createAdminRegistrationChallenge(
    challengeId,
    options.challenge,
    assignment.adminId,
    invitationTokenHash,
  )
  return { challengeId, options }
}

export async function createInvitationPasskeyRegistrationOptions(
  request: Request,
  invitationToken: string,
): Promise<{ challengeId: string; options: Awaited<ReturnType<typeof generateRegistrationOptions>> }> {
  getRelyingPartyConfig(request)
  const invitation = await findPendingInvitation(invitationToken)
  if (!invitation) {
    throw new AdminPasskeyError(410, "This administrator invitation is invalid or expired.")
  }
  return createRegistrationOptions(
    request,
    invitation.assignment,
    invitation.invitationTokenHash,
  )
}

export async function createAuthenticatedPasskeyRegistrationOptions(
  request: Request,
  adminId: string,
): Promise<{ challengeId: string; options: Awaited<ReturnType<typeof generateRegistrationOptions>> }> {
  getRelyingPartyConfig(request)
  const assignment = await getAdminAssignment(adminId)
  if (!assignment || assignment.status !== "active") {
    throw new AdminAuthorizationError("This administrator assignment is not active.", 403)
  }
  return createRegistrationOptions(request, assignment, null)
}

export async function verifyAdminPasskeyRegistration(
  request: Request,
  challengeId: string,
  invitationTokenHash: string | null,
  responseValue: unknown,
  expectedAdminId?: string,
): Promise<{
  adminId: string
  status: "pending" | "active"
  credentialHash: string
}> {
  getRelyingPartyConfig(request)
  if (!CHALLENGE_ID_PATTERN.test(challengeId)) {
    throw new AdminPasskeyError(400, "The passkey registration request is invalid.")
  }
  const response = validateRegistrationResponse(responseValue)
  const consumed = await consumeAdminRegistrationChallenge(
    challengeId,
    invitationTokenHash,
    expectedAdminId,
  )
  let verification
  try {
    const config = getRelyingPartyConfig(request)
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: consumed.challenge,
      expectedOrigin: config.origins,
      expectedRPID: config.rpId,
      requireUserVerification: true,
    })
  } catch {
    await recordAdminAccessAuditEvent({
      action: "passkey_authentication_failed",
      actorUid: null,
      targetUid: consumed.adminId,
      codeHash: null,
      outcome: "rejected",
      reason: "passkey_invalid",
      createdAt: Date.now(),
    })
    throw new AdminPasskeyError(401, "The passkey could not be verified. Start again and retry.")
  }
  if (!verification.verified || !verification.registrationInfo.userVerified) {
    throw new AdminPasskeyError(401, "The passkey could not be verified. Start again and retry.")
  }

  const credential = verification.registrationInfo.credential
  const credentialHash = await hashAdminSecret(credential.id)
  const assignment = await addAdminPasskey(
    consumed.adminId,
    invitationTokenHash,
    credentialHash,
    {
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: (credential.transports ?? []).filter(isPasskeyTransport),
      deviceType: verification.registrationInfo.credentialDeviceType,
      backedUp: verification.registrationInfo.credentialBackedUp,
      createdAt: Date.now(),
      lastUsedAt: null,
    },
  )
  if (assignment.status !== "pending" && assignment.status !== "active") {
    throw new AdminAssignmentError(403, "This administrator assignment is no longer active.")
  }
  await recordAdminAccessAuditEvent({
    action: "admin_passkey_registered",
    actorUid: invitationTokenHash === null ? consumed.adminId : null,
    targetUid: consumed.adminId,
    codeHash: null,
    outcome: "success",
    reason: "passkey_registered",
    createdAt: Date.now(),
  })
  return { adminId: assignment.adminId, status: assignment.status, credentialHash }
}

export async function createAdminPasskeyAuthenticationOptions(
  request: Request,
): Promise<{ challengeId: string; options: Awaited<ReturnType<typeof generateAuthenticationOptions>> }> {
  getRelyingPartyConfig(request)
  await checkRateLimit(request, "options")
  const config = getRelyingPartyConfig(request)
  const options = await generateAuthenticationOptions({
    rpID: config.rpId,
    userVerification: "required",
  })
  const challengeId = randomBytes(16).toString("hex")
  await createAdminAuthenticationChallenge(challengeId, options.challenge)
  return { challengeId, options }
}

export async function verifyAdminPasskeyAuthentication(
  request: Request,
  challengeId: string,
  responseValue: unknown,
): Promise<{ token: string; expiresAt: number }> {
  getRelyingPartyConfig(request)
  await checkRateLimit(request, "verify")
  if (!CHALLENGE_ID_PATTERN.test(challengeId)) {
    throw new AdminPasskeyError(400, "The passkey sign-in request is invalid.")
  }
  const response = validateAuthenticationResponse(responseValue)
  const expectedChallenge = await consumeAdminAuthenticationChallenge(challengeId)
  const credentialHash = await hashAdminSecret(response.id)
  const stored = await getAdminAssignmentForCredential(credentialHash)
  if (!stored || stored.assignment.status !== "active") {
    await recordAdminAccessAuditEvent({
      action: "passkey_authentication_failed",
      actorUid: null,
      targetUid: stored?.assignment.adminId ?? null,
      codeHash: null,
      outcome: "rejected",
      reason: "passkey_invalid",
      createdAt: Date.now(),
    })
    throw new AdminAuthorizationError("The passkey is not assigned to an active administrator.", 401)
  }

  const config = getRelyingPartyConfig(request)
  const credential: WebAuthnCredential = {
    id: stored.passkey.credentialId,
    publicKey: Buffer.from(stored.passkey.publicKey, "base64url"),
    counter: stored.passkey.counter,
    transports: stored.passkey.transports,
  }
  let verification
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: config.origins,
      expectedRPID: config.rpId,
      credential,
      requireUserVerification: true,
    })
  } catch {
    await recordAdminAccessAuditEvent({
      action: "passkey_authentication_failed",
      actorUid: null,
      targetUid: stored.assignment.adminId,
      codeHash: null,
      outcome: "rejected",
      reason: "passkey_invalid",
      createdAt: Date.now(),
    })
    throw new AdminAuthorizationError("The passkey could not be verified.", 401)
  }
  if (!verification.verified || !verification.authenticationInfo.userVerified) {
    throw new AdminAuthorizationError("The passkey could not be verified.", 401)
  }

  await updateAdminPasskeyCounter(
    stored.assignment.adminId,
    credentialHash,
    verification.authenticationInfo.newCounter,
  )
  return createAdminPasskeySession(stored.assignment.adminId, credentialHash)
}
