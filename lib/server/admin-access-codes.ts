import "server-only"

import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_SECONDS,
  AdminAccessAuditEventSchema,
  AdminAccessSessionRecordSchema,
  hashAdminSecret,
  isAdminAccessSessionInactive,
  type AdminAccessAuditEvent,
  type AdminAccessSessionRecord,
} from "@/lib/admin-access-codes"
import type { AdminPermission } from "@/lib/platform/admin-permissions"
import { getFirebaseAdminDatabase } from "./firebase-admin"
import { AdminAuthenticationServiceError, AdminAuthorizationError, type VerifiedAdmin } from "./admin-auth-core"
import { authorizeAdminAssignment } from "@/lib/platform/admin-assignment"
import { getAdminAssignment } from "./admin-assignments"

const ROOT = "adminAccessCodes"
const SESSION_PATH = `${ROOT}/sessions`
const SESSION_REVOKED_BEFORE_PATH = `${ROOT}/sessionRevokedBefore`
const AUDIT_PATH = `${ROOT}/auditLogs`

export class AdminSessionInputError extends Error {
  readonly status = 400

  constructor(message: string) {
    super(message)
    this.name = "AdminSessionInputError"
  }
}

function getCookieValue(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie")
  if (!cookie) return null
  for (const part of cookie.split(";")) {
    const [key, ...valueParts] = part.trim().split("=")
    if (key === name) return valueParts.join("=") || null
  }
  return null
}

function createRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function writeAudit(
  event: Omit<AdminAccessAuditEvent, "eventId">,
): Promise<AdminAccessAuditEvent> {
  const reference = getFirebaseAdminDatabase().ref(AUDIT_PATH).push()
  if (!reference.key) throw new AdminAuthenticationServiceError("admin-access-audit-id")
  const parsed = AdminAccessAuditEventSchema.safeParse({ ...event, eventId: reference.key })
  if (!parsed.success) throw new AdminAuthenticationServiceError("admin-access-audit-validation")
  try {
    await reference.set(parsed.data)
  } catch {
    throw new AdminAuthenticationServiceError("admin-access-audit-write")
  }
  return parsed.data
}

export async function recordAdminAccessAuditEvent(
  event: Omit<AdminAccessAuditEvent, "eventId">,
): Promise<AdminAccessAuditEvent> {
  return writeAudit(event)
}

export async function revokeCurrentAdminSession(request: Request): Promise<void> {
  const token = getCookieValue(request, ADMIN_SESSION_COOKIE)
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return
  const sessionHash = await hashAdminSecret(token)
  const reference = getFirebaseAdminDatabase().ref(`${SESSION_PATH}/${sessionHash}`)
  try {
    const result = await reference.transaction((current) => {
      const parsed = AdminAccessSessionRecordSchema.safeParse(current)
      if (!parsed.success || parsed.data.revokedAt !== null) return
      return { ...parsed.data, revokedAt: Date.now() }
    })
    const session = AdminAccessSessionRecordSchema.safeParse(result.snapshot.val())
    if (result.committed && session.success) {
      await writeAudit({
        action: "session_revoked",
        actorUid: session.data.uid,
        targetUid: session.data.uid,
        codeHash: null,
        outcome: "success",
        reason: "logged_out",
        createdAt: Date.now(),
      })
    }
  } catch {
    throw new AdminAuthenticationServiceError("admin-session-revoke-failed")
  }
}

async function getSessionRevokedBefore(uid: string): Promise<number> {
  try {
    const snapshot = await getFirebaseAdminDatabase()
      .ref(`${SESSION_REVOKED_BEFORE_PATH}/${await hashAdminSecret(uid)}`)
      .get()
    const value = snapshot.val()
    if (value === null) return 0
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      throw new AdminAuthenticationServiceError("admin-session-revocation-record-invalid")
    }
    return value
  } catch (error) {
    if (error instanceof AdminAuthenticationServiceError) throw error
    throw new AdminAuthenticationServiceError("admin-session-revocation-read-failed")
  }
}

export interface AdminSessionSummary {
  id: string
  authenticationFactor: AdminAccessSessionRecord["authenticationFactor"]
  createdAt: number
  expiresAt: number
  revokedAt: number | null
  current: boolean
}

export async function listAdminSessions(
  actor: VerifiedAdmin,
  uid: string,
  currentSessionHash: string | null = null,
): Promise<AdminSessionSummary[]> {
  if (actor.uid !== uid && actor.role !== "super_admin") {
    throw new AdminAuthorizationError("Only a Super Admin can view another administrator's sessions.", 403)
  }
  let snapshot
  try {
    snapshot = await getFirebaseAdminDatabase()
      .ref(SESSION_PATH)
      .orderByChild("uid")
      .equalTo(uid)
      .get()
  } catch {
    throw new AdminAuthenticationServiceError("admin-session-list-failed")
  }
  const revokedBefore = await getSessionRevokedBefore(uid)
  const value = snapshot.val()
  if (!value) return []
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new AdminAuthenticationServiceError("admin-session-list-shape")
  }
  const now = Date.now()
  return Object.entries(value as Record<string, unknown>)
    .reduce<AdminSessionSummary[]>((sessions, [sessionHash, candidate]) => {
      const parsed = AdminAccessSessionRecordSchema.safeParse(candidate)
      if (
        !parsed.success ||
        parsed.data.sessionHash !== sessionHash ||
        parsed.data.uid !== uid
      ) {
        return sessions
      }
      const revokedAt = parsed.data.revokedAt ??
        (parsed.data.createdAt <= revokedBefore ? revokedBefore : null)
      if (parsed.data.expiresAt <= now || revokedAt !== null) return sessions
      sessions.push({
        id: sessionHash,
        authenticationFactor: parsed.data.authenticationFactor,
        createdAt: parsed.data.createdAt,
        expiresAt: parsed.data.expiresAt,
        revokedAt,
        current: sessionHash === currentSessionHash,
      })
      return sessions
    }, [])
    .sort((left, right) => right.createdAt - left.createdAt)
}

export async function getCurrentAdminSessionHash(
  request: Request,
): Promise<string | null> {
  const token = getCookieValue(request, ADMIN_SESSION_COOKIE)
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null
  return hashAdminSecret(token)
}

export async function revokeAdminSession(
  actor: VerifiedAdmin,
  sessionHash: string,
): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(sessionHash)) {
    throw new AdminSessionInputError("Choose a valid administrator session.")
  }
  const reference = getFirebaseAdminDatabase().ref(`${SESSION_PATH}/${sessionHash}`)
  let before
  try {
    before = await reference.get()
  } catch {
    throw new AdminAuthenticationServiceError("admin-session-read-failed")
  }
  const existing = AdminAccessSessionRecordSchema.safeParse(before.val())
  if (!before.exists() || !existing.success || existing.data.sessionHash !== sessionHash) {
    throw new AdminSessionInputError("That administrator session was not found.")
  }
  if (actor.uid !== existing.data.uid && actor.role !== "super_admin") {
    throw new AdminAuthorizationError("Only a Super Admin can revoke another administrator's session.", 403)
  }
  let result
  try {
    result = await reference.transaction((current) => {
      const parsed = AdminAccessSessionRecordSchema.safeParse(current)
      if (
        !parsed.success ||
        parsed.data.sessionHash !== sessionHash ||
        parsed.data.revokedAt !== null
      ) {
        return
      }
      return { ...parsed.data, revokedAt: Date.now() }
    })
  } catch {
    throw new AdminAuthenticationServiceError("admin-session-revoke-failed")
  }
  if (result.committed) {
    await writeAudit({
      action: "session_revoked",
      actorUid: actor.uid,
      targetUid: existing.data.uid,
      codeHash: null,
      outcome: "success",
      reason: "session_revoked",
      createdAt: Date.now(),
    })
  }
}

export async function revokeAllAdminSessions(
  actor: VerifiedAdmin,
  uid: string,
): Promise<void> {
  if (actor.uid !== uid && actor.role !== "super_admin") {
    throw new AdminAuthorizationError("Only a Super Admin can revoke another administrator's sessions.", 403)
  }
  const now = Date.now()
  try {
    await getFirebaseAdminDatabase()
      .ref(`${SESSION_REVOKED_BEFORE_PATH}/${await hashAdminSecret(uid)}`)
      .transaction((current) => Math.max(
        typeof current === "number" && Number.isSafeInteger(current) ? current : 0,
        now,
      ))
  } catch {
    throw new AdminAuthenticationServiceError("admin-session-revoke-all-failed")
  }
  await writeAudit({
    action: "session_revoked_all",
    actorUid: actor.uid,
    targetUid: uid,
    codeHash: null,
    outcome: "success",
    reason: "session_revoked_all",
    createdAt: now,
  })
}

export function assertAdminRequestOrigin(request: Request): void {
  const origin = request.headers.get("origin")
  if (!origin) throw new AdminAuthorizationError("The request origin could not be verified.", 403)
  try {
    if (new URL(origin).origin !== new URL(request.url).origin) {
      throw new AdminAuthorizationError("The request origin could not be verified.", 403)
    }
  } catch (error) {
    if (error instanceof AdminAuthorizationError) throw error
    throw new AdminAuthorizationError("The request origin could not be verified.", 403)
  }
}

export async function listAdminAccessAuditEvents(limit = 100): Promise<AdminAccessAuditEvent[]> {
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)))
  let snapshot
  try {
    snapshot = await getFirebaseAdminDatabase()
      .ref(AUDIT_PATH)
      .orderByChild("createdAt")
      .limitToLast(safeLimit)
      .get()
  } catch {
    throw new AdminAuthenticationServiceError("admin-access-audit-list-failed")
  }
  const value = snapshot.val()
  if (!value) return []
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new AdminAuthenticationServiceError("admin-access-audit-shape")
  }
  return Object.entries(value as Record<string, unknown>)
    .map(([eventId, candidate]) => {
      const parsed = AdminAccessAuditEventSchema.safeParse(candidate)
      return parsed.success && parsed.data.eventId === eventId ? parsed.data : null
    })
    .filter((event): event is AdminAccessAuditEvent => event !== null)
    .sort((left, right) => right.createdAt - left.createdAt)
}

export async function getAdminForSession(
  request: Request,
  permission?: AdminPermission,
): Promise<VerifiedAdmin> {
  const token = getCookieValue(request, ADMIN_SESSION_COOKIE)
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    throw new AdminAuthorizationError("Admin authentication is required.", 401)
  }
  const sessionHash = await hashAdminSecret(token)
  let sessionSnapshot
  try {
    sessionSnapshot = await getFirebaseAdminDatabase().ref(`${SESSION_PATH}/${sessionHash}`).get()
  } catch {
    throw new AdminAuthenticationServiceError("admin-session-read-failed")
  }
  const parsedSession = AdminAccessSessionRecordSchema.safeParse(sessionSnapshot.val())
  if (!sessionSnapshot.exists() || !parsedSession.success || parsedSession.data.sessionHash !== sessionHash) {
    throw new AdminAuthorizationError("Your admin session has expired. Sign in again.", 401)
  }

  const session = parsedSession.data
  const now = Date.now()
  const revokedBefore = await getSessionRevokedBefore(session.uid)
  if (isAdminAccessSessionInactive(session, revokedBefore, now)) {
    throw new AdminAuthorizationError("Your admin session has expired. Sign in again.", 401)
  }
  const assignment = await getAdminAssignment(session.uid)
  const authorization = authorizeAdminAssignment(
    assignment,
    session.credentialHash,
    permission,
  )
  if (!authorization.ok) {
    throw new AdminAuthorizationError(
      authorization.reason === "permission_denied"
        ? "This administrator lacks the required permission."
        : "This administrator assignment is not active or no longer authorized.",
      403,
    )
  }
  return authorization.admin
}

async function createAdminSession(
  uid: string,
  credentialHash: string,
  authenticationFactor: AdminAccessSessionRecord["authenticationFactor"],
): Promise<{ token: string; expiresAt: number }> {
  const assignment = await getAdminAssignment(uid)
  if (authenticationFactor === "pin" && assignment?.bootstrapOwner !== true) {
    throw new AdminAuthorizationError("PIN sign-in is limited to the bootstrap Super Admin.", 403)
  }
  const authorization = authorizeAdminAssignment(assignment, credentialHash)
  if (!authorization.ok) {
    throw new AdminAuthorizationError("This administrator assignment is not active or no longer authorized.", 403)
  }

  const now = Date.now()
  const token = createRandomHex(32)
  const sessionHash = await hashAdminSecret(token)
  const expiresAt = now + ADMIN_SESSION_TTL_SECONDS * 1000
  const parsedSession = AdminAccessSessionRecordSchema.safeParse({
    sessionHash,
    authenticationFactor,
    credentialHash,
    uid,
    createdAt: now,
    expiresAt,
    revokedAt: null,
  })
  if (!parsedSession.success) {
    throw new AdminAuthenticationServiceError("admin-session-validation")
  }

  try {
    await getFirebaseAdminDatabase()
      .ref(`${SESSION_PATH}/${sessionHash}`)
      .set(parsedSession.data)
    await writeAudit({
      action: authenticationFactor === "pin"
        ? "pin_authentication_succeeded"
        : "passkey_authentication_succeeded",
      actorUid: uid,
      targetUid: uid,
      codeHash: null,
      outcome: "success",
      reason: authenticationFactor === "pin"
        ? "pin_authenticated"
        : "passkey_authenticated",
      createdAt: now,
    })
  } catch (error) {
    await getFirebaseAdminDatabase()
      .ref(`${SESSION_PATH}/${sessionHash}`)
      .remove()
      .catch(() => undefined)
    if (error instanceof AdminAuthenticationServiceError) throw error
    throw new AdminAuthenticationServiceError("admin-session-create-failed")
  }
  return { token, expiresAt }
}

export async function createAdminPasskeySession(
  uid: string,
  credentialHash: string,
): Promise<{ token: string; expiresAt: number }> {
  return createAdminSession(uid, credentialHash, "passkey")
}

export async function createAdminPinSession(
  uid: string,
  credentialHash: string,
): Promise<{ token: string; expiresAt: number }> {
  return createAdminSession(uid, credentialHash, "pin")
}

