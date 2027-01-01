import "server-only"

import { randomBytes } from "node:crypto"
import { z } from "zod"
import {
  AdminAssignmentRecordSchema,
  AdminRegistrationChallengeSchema,
  canApproveAdminAssignment,
  normalizeAdminEmail,
  type AdminAssignmentRecord,
  type AdminAssignmentStatusSchema,
  type AdminPasskeyRecord,
} from "@/lib/platform/admin-assignment"
import type { AdminPermission, AdminRole } from "@/lib/platform/admin-permissions"
import { hashAdminSecret } from "@/lib/admin-access-codes"
import { AdminAuthenticationServiceError } from "./admin-auth-core"
import { getFirebaseAdminDatabase } from "./firebase-admin"

const ROOT_PATH = "adminManagement"
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const REGISTRATION_CHALLENGE_TTL_MS = 5 * 60 * 1000
const AUTHENTICATION_CHALLENGE_TTL_MS = 2 * 60 * 1000

type AssignmentStatus = z.infer<typeof AdminAssignmentStatusSchema>

interface AuthenticationChallenge {
  challenge: string
  expiresAt: number
  consumedAt: number | null
}

interface AdminManagementRoot {
  assignments?: Record<string, unknown>
  emailIndex?: Record<string, string>
  invitationIndex?: Record<string, string>
  credentialIndex?: Record<string, string>
  registrationChallenges?: Record<string, unknown>
  authenticationChallenges?: Record<string, AuthenticationChallenge>
  rateLimits?: Record<string, { windowStartedAt: number; attempts: number }>
}

export interface AdminInviteInput {
  email: string
  displayName: string
  role: AdminRole
  permissions: AdminPermission[]
}

export class AdminAssignmentError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 410 | 429,
    message: string,
  ) {
    super(message)
    this.name = "AdminAssignmentError"
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function getRoot(current: unknown): AdminManagementRoot {
  if (current === null || current === undefined) return {}
  if (!isRecord(current)) {
    throw new AdminAuthenticationServiceError("admin-management-root-invalid")
  }
  return current as AdminManagementRoot
}

async function transactRoot(
  update: (root: AdminManagementRoot) => AdminManagementRoot | undefined,
  diagnosticCode: string,
): Promise<AdminManagementRoot> {
  let invalidRoot = false
  let result
  try {
    const reference = getFirebaseAdminDatabase().ref(ROOT_PATH)
    const initial = await reference.get()
    result = await reference.transaction((current) => {
      invalidRoot = false
      try {
        return update(getRoot(current ?? initial.val()))
      } catch {
        invalidRoot = true
        return
      }
    })
  } catch {
    throw new AdminAuthenticationServiceError(diagnosticCode)
  }
  if (invalidRoot) throw new AdminAuthenticationServiceError("admin-management-root-invalid")
  return getRoot(result.snapshot.val())
}

async function readRoot(diagnosticCode: string): Promise<AdminManagementRoot> {
  try {
    return getRoot((await getFirebaseAdminDatabase().ref(ROOT_PATH).get()).val())
  } catch (error) {
    if (error instanceof AdminAuthenticationServiceError) throw error
    throw new AdminAuthenticationServiceError(diagnosticCode)
  }
}

function parseAssignment(value: unknown): AdminAssignmentRecord {
  const parsed = AdminAssignmentRecordSchema.safeParse(value)
  if (!parsed.success) {
    throw new AdminAuthenticationServiceError("admin-assignment-record-invalid")
  }
  return parsed.data
}

function getAssignments(root: AdminManagementRoot): Record<string, unknown> {
  const value = root.assignments ?? {}
  if (!isRecord(value)) throw new AdminAuthenticationServiceError("admin-assignment-index-invalid")
  return value
}

export async function getAdminAssignment(
  adminId: string,
): Promise<AdminAssignmentRecord | null> {
  const root = await readRoot("admin-assignment-read-failed")
  const value = getAssignments(root)[adminId]
  return value === undefined ? null : parseAssignment(value)
}

export async function listAdminAssignments(): Promise<AdminAssignmentRecord[]> {
  const root = await readRoot("admin-assignment-list-failed")
  const assignments = getAssignments(root)
  return Object.entries(assignments).map(([adminId, value]) => {
    const assignment = parseAssignment(value)
    if (assignment.adminId !== adminId) {
      throw new AdminAuthenticationServiceError("admin-assignment-index-mismatch")
    }
    return assignment
  }).sort((left, right) => right.createdAt - left.createdAt)
}

export async function createAdminInvitation(
  actorAdminId: string,
  input: AdminInviteInput,
  now = Date.now(),
): Promise<{ assignment: AdminAssignmentRecord; invitationToken: string }> {
  const email = normalizeAdminEmail(input.email)
  const adminId = `adm_${randomBytes(16).toString("hex")}`
  const invitationToken = randomBytes(32).toString("base64url")
  const invitationTokenHash = await hashAdminSecret(invitationToken)
  const emailHash = await hashAdminSecret(email)
  const expiresAt = now + INVITATION_TTL_MS
  const assignment = AdminAssignmentRecordSchema.parse({
    adminId,
    email,
    displayName: input.displayName.trim(),
    role: input.role,
    permissions: input.permissions,
    status: "pending",
    createdBy: actorAdminId,
    createdAt: now,
    updatedAt: now,
    approvedBy: null,
    approvedAt: null,
    invitationTokenHash,
    invitationExpiresAt: expiresAt,
    bootstrapOwner: false,
    passkeys: {},
  })

  let duplicateEmail = false
  const root = await transactRoot((current) => {
    duplicateEmail = false
    const assignments = getAssignments(current)
    const emailIndex = current.emailIndex ?? {}
    if (!isRecord(emailIndex)) throw new AdminAuthenticationServiceError("admin-email-index-invalid")
    if (emailIndex[emailHash] || Object.hasOwn(assignments, adminId)) {
      duplicateEmail = true
      return current
    }
    const invitations = current.invitationIndex ?? {}
    if (!isRecord(invitations) || Object.hasOwn(invitations, invitationTokenHash)) {
      throw new AdminAuthenticationServiceError("admin-invitation-index-invalid")
    }
    return {
      ...current,
      assignments: { ...assignments, [adminId]: assignment },
      emailIndex: { ...emailIndex, [emailHash]: adminId },
      invitationIndex: { ...invitations, [invitationTokenHash]: adminId },
    }
  }, "admin-invitation-create-failed")
  if (duplicateEmail) {
    throw new AdminAssignmentError(409, "An administrator invitation already exists for that email.")
  }
  return { assignment: parseAssignment(getAssignments(root)[adminId]), invitationToken }
}

export async function findPendingInvitation(
  invitationToken: string,
  now = Date.now(),
): Promise<{ assignment: AdminAssignmentRecord; invitationTokenHash: string } | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(invitationToken)) return null
  const invitationTokenHash = await hashAdminSecret(invitationToken)
  const root = await readRoot("admin-invitation-read-failed")
  const invitationIndex = root.invitationIndex ?? {}
  if (!isRecord(invitationIndex)) {
    throw new AdminAuthenticationServiceError("admin-invitation-index-invalid")
  }
  const adminId = invitationIndex[invitationTokenHash]
  if (typeof adminId !== "string") return null
  const assignment = parseAssignment(getAssignments(root)[adminId])
  if (
    assignment.status !== "pending" ||
    assignment.invitationTokenHash !== invitationTokenHash ||
    (assignment.invitationExpiresAt ?? 0) <= now
  ) {
    return null
  }
  return { assignment, invitationTokenHash }
}

export async function createAdminRegistrationChallenge(
  challengeId: string,
  challenge: string,
  adminId: string,
  invitationTokenHash: string | null,
  now = Date.now(),
): Promise<void> {
  const expiresAt = now + REGISTRATION_CHALLENGE_TTL_MS
  let rejected = false
  await transactRoot((current) => {
    rejected = false
    const assignments = getAssignments(current)
    const assignment = AdminAssignmentRecordSchema.safeParse(assignments[adminId])
    const invitations = current.invitationIndex ?? {}
    const challenges = current.registrationChallenges ?? {}
    const validInvitation = invitationTokenHash !== null &&
      assignment.success &&
      assignment.data.status === "pending" &&
      assignment.data.invitationTokenHash === invitationTokenHash &&
      (assignment.data.invitationExpiresAt ?? 0) > now &&
      isRecord(invitations) &&
      invitations[invitationTokenHash] === adminId
    const validAuthenticatedAdmin = invitationTokenHash === null &&
      assignment.success &&
      assignment.data.status === "active"
    if (
      (!validInvitation && !validAuthenticatedAdmin) ||
      !isRecord(challenges) ||
      Object.hasOwn(challenges, challengeId)
    ) {
      rejected = true
      return
    }
    return {
      ...current,
      registrationChallenges: {
        ...challenges,
        [challengeId]: AdminRegistrationChallengeSchema.parse({
          adminId,
          challenge,
          invitationTokenHash,
          expiresAt,
          consumedAt: null,
        }),
      },
    }
  }, "admin-registration-challenge-create-failed")
  if (rejected) throw new AdminAssignmentError(410, "This administrator invitation is no longer valid.")
}

export async function consumeAdminRegistrationChallenge(
  challengeId: string,
  invitationTokenHash: string | null,
  expectedAdminId?: string,
  now = Date.now(),
): Promise<{ adminId: string; challenge: string }> {
  let consumed: { adminId: string; challenge: string } | null = null
  await transactRoot((current) => {
    consumed = null
    const challenges = current.registrationChallenges ?? {}
    const assignments = getAssignments(current)
    if (!isRecord(challenges)) throw new AdminAuthenticationServiceError("admin-registration-challenges-invalid")
    const parsedChallenge = AdminRegistrationChallengeSchema.safeParse(challenges[challengeId])
    if (!parsedChallenge.success) return
    const challenge = parsedChallenge.data
    if (challenge.consumedAt !== null ||
      challenge.expiresAt <= now ||
      challenge.invitationTokenHash !== invitationTokenHash ||
      (expectedAdminId !== undefined && challenge.adminId !== expectedAdminId)) return
    const assignment = AdminAssignmentRecordSchema.safeParse(assignments[challenge.adminId])
    const validInvitation = invitationTokenHash !== null &&
      assignment.success &&
      assignment.data.status === "pending" &&
      assignment.data.invitationTokenHash === invitationTokenHash &&
      (assignment.data.invitationExpiresAt ?? 0) > now
    const validAuthenticatedAdmin = invitationTokenHash === null &&
      assignment.success &&
      assignment.data.status === "active"
    if (!validInvitation && !validAuthenticatedAdmin) return
    consumed = { adminId: challenge.adminId, challenge: challenge.challenge }
    return {
      ...current,
      registrationChallenges: {
        ...challenges,
        [challengeId]: { ...challenge, consumedAt: now },
      },
    }
  }, "admin-registration-challenge-consume-failed")
  if (!consumed) {
    throw new AdminAssignmentError(410, "This passkey setup request has expired. Start again from your invitation.")
  }
  return consumed
}

export async function addAdminPasskey(
  adminId: string,
  invitationTokenHash: string | null,
  credentialHash: string,
  passkey: AdminPasskeyRecord,
  now = Date.now(),
): Promise<AdminAssignmentRecord> {
  let rejection: "invalid" | "already-registered" | null = null
  const root = await transactRoot((current) => {
    rejection = null
    const assignments = getAssignments(current)
    const parsed = AdminAssignmentRecordSchema.safeParse(assignments[adminId])
    const invitations = current.invitationIndex ?? {}
    const credentials = current.credentialIndex ?? {}
    if (!isRecord(invitations) || !isRecord(credentials)) {
      throw new AdminAuthenticationServiceError("admin-passkey-index-invalid")
    }
    const validInvitation = invitationTokenHash !== null &&
      parsed.success &&
      parsed.data.status === "pending" &&
      parsed.data.invitationTokenHash === invitationTokenHash &&
      (parsed.data.invitationExpiresAt ?? 0) > now
    const validAuthenticatedAdmin = invitationTokenHash === null &&
      parsed.success &&
      parsed.data.status === "active"
    if (!validInvitation && !validAuthenticatedAdmin) {
      rejection = "invalid"
      return
    }
    if (credentials[credentialHash]) {
      rejection = "already-registered"
      return
    }
    const nextPasskeys = { ...parsed.data.passkeys, [credentialHash]: passkey }
    const nextAssignment = {
      ...parsed.data,
      passkeys: nextPasskeys,
      ...(validInvitation
        ? { invitationTokenHash: null, invitationExpiresAt: null }
        : {}),
      updatedAt: now,
      ...(parsed.data.bootstrapOwner
        ? { status: "active" as const, approvedBy: "bootstrap", approvedAt: now }
        : {}),
    }
    const validAssignment = AdminAssignmentRecordSchema.safeParse(nextAssignment)
    if (!validAssignment.success) {
      throw new AdminAuthenticationServiceError("admin-passkey-assignment-validation")
    }
    const nextInvitations = { ...invitations }
    if (invitationTokenHash) delete nextInvitations[invitationTokenHash]
    return {
      ...current,
      assignments: { ...assignments, [adminId]: validAssignment.data },
      invitationIndex: nextInvitations,
      credentialIndex: { ...credentials, [credentialHash]: adminId },
    }
  }, "admin-passkey-registration-failed")
  if (rejection === "already-registered") {
    throw new AdminAssignmentError(409, "This passkey is already registered.")
  }
  if (rejection) throw new AdminAssignmentError(410, "This invitation can no longer register a passkey.")
  return parseAssignment(getAssignments(root)[adminId])
}

export async function createAdminAuthenticationChallenge(
  challengeId: string,
  challenge: string,
  now = Date.now(),
): Promise<void> {
  let collision = false
  await transactRoot((current) => {
    collision = false
    const existing = current.authenticationChallenges ?? {}
    if (!isRecord(existing)) {
      throw new AdminAuthenticationServiceError("admin-authentication-challenges-invalid")
    }
    if (Object.hasOwn(existing, challengeId)) {
      collision = true
      return current
    }
    return {
      ...current,
      authenticationChallenges: {
        ...existing,
        [challengeId]: {
          challenge,
          expiresAt: now + AUTHENTICATION_CHALLENGE_TTL_MS,
          consumedAt: null,
        },
      },
    }
  }, "admin-authentication-challenge-create-failed")
  if (collision) {
    throw new AdminAuthenticationServiceError("admin-authentication-challenge-collision")
  }
}

export async function consumeAdminAuthenticationChallenge(
  challengeId: string,
  now = Date.now(),
): Promise<string> {
  let consumedChallenge: string | null = null
  await transactRoot((current) => {
    consumedChallenge = null
    const challenges = current.authenticationChallenges ?? {}
    if (!isRecord(challenges)) {
      throw new AdminAuthenticationServiceError("admin-authentication-challenges-invalid")
    }
    const challenge = challenges[challengeId] as AuthenticationChallenge | undefined
    if (!challenge || challenge.consumedAt !== null || challenge.expiresAt <= now) return
    consumedChallenge = challenge.challenge
    return {
      ...current,
      authenticationChallenges: {
        ...challenges,
        [challengeId]: { ...challenge, consumedAt: now },
      },
    }
  }, "admin-authentication-challenge-consume-failed")
  if (!consumedChallenge) {
    throw new AdminAssignmentError(410, "This sign-in request has expired. Start again.")
  }
  return consumedChallenge
}

export async function getAdminAssignmentForCredential(
  credentialHash: string,
): Promise<{ assignment: AdminAssignmentRecord; passkey: AdminPasskeyRecord } | null> {
  const root = await readRoot("admin-passkey-read-failed")
  const credentials = root.credentialIndex ?? {}
  if (!isRecord(credentials)) {
    throw new AdminAuthenticationServiceError("admin-passkey-index-invalid")
  }
  const adminId = credentials[credentialHash]
  if (typeof adminId !== "string") return null
  const assignment = parseAssignment(getAssignments(root)[adminId])
  const passkey = assignment.passkeys[credentialHash]
  if (!passkey) throw new AdminAuthenticationServiceError("admin-passkey-index-mismatch")
  return { assignment, passkey }
}

export async function updateAdminPasskeyCounter(
  adminId: string,
  credentialHash: string,
  counter: number,
  now = Date.now(),
): Promise<void> {
  let updated = false
  await transactRoot((current) => {
    updated = false
    const assignments = getAssignments(current)
    const assignment = AdminAssignmentRecordSchema.safeParse(assignments[adminId])
    if (!assignment.success || assignment.data.status !== "active") return
    const passkey = assignment.data.passkeys[credentialHash]
    if (!passkey || counter < passkey.counter) return
    updated = true
    return {
      ...current,
      assignments: {
        ...assignments,
        [adminId]: {
          ...assignment.data,
          updatedAt: now,
          passkeys: {
            ...assignment.data.passkeys,
            [credentialHash]: { ...passkey, counter, lastUsedAt: now },
          },
        },
      },
    }
  }, "admin-passkey-counter-update-failed")
  if (!updated) {
    throw new AdminAssignmentError(403, "This passkey is no longer authorized.")
  }
}

export async function updateAdminAssignment(
  adminId: string,
  changes: {
    status?: AssignmentStatus
    role?: AdminRole
    permissions?: AdminPermission[]
  },
  actorAdminId: string,
  now = Date.now(),
): Promise<AdminAssignmentRecord> {
  let invalidTransition: "not-found" | "not-enrolled" | "revoked" | null = null
  const root = await transactRoot((current) => {
    invalidTransition = null
    const assignments = getAssignments(current)
    const currentRecord = AdminAssignmentRecordSchema.safeParse(assignments[adminId])
    if (!currentRecord.success) {
      invalidTransition = "not-found"
      return
    }
    const assignment = currentRecord.data
    if (assignment.status === "revoked") {
      invalidTransition = "revoked"
      return
    }
    if (
      changes.status === "active" &&
      assignment.status === "pending" &&
      !canApproveAdminAssignment(assignment)
    ) {
      invalidTransition = "not-enrolled"
      return
    }
    const nextStatus = changes.status ?? assignment.status
    const nextRecord = {
      ...assignment,
      ...(changes.role ? { role: changes.role } : {}),
      ...(changes.permissions ? { permissions: changes.permissions } : {}),
      status: nextStatus,
      updatedAt: now,
      ...(nextStatus === "active" && assignment.status !== "active"
        ? { approvedBy: actorAdminId, approvedAt: now }
        : {}),
      ...(nextStatus === "revoked"
        ? { invitationTokenHash: null, invitationExpiresAt: null }
        : {}),
    }
    const parsedNext = AdminAssignmentRecordSchema.safeParse(nextRecord)
    if (!parsedNext.success) {
      throw new AdminAssignmentError(400, "The role or permissions are not valid for this administrator.")
    }
    const nextInvitations = { ...(current.invitationIndex ?? {}) }
    if (assignment.invitationTokenHash) delete nextInvitations[assignment.invitationTokenHash]
    return {
      ...current,
      assignments: { ...assignments, [adminId]: parsedNext.data },
      invitationIndex: nextInvitations,
    }
  }, "admin-assignment-update-failed")
  if (invalidTransition === "not-found") {
    throw new AdminAssignmentError(404, "That administrator assignment was not found.")
  }
  if (invalidTransition === "not-enrolled") {
    throw new AdminAssignmentError(409, "An administrator must register a passkey before approval.")
  }
  if (invalidTransition === "revoked") {
    throw new AdminAssignmentError(409, "Revoked administrator assignments cannot be reactivated.")
  }
  return parseAssignment(getAssignments(root)[adminId])
}
