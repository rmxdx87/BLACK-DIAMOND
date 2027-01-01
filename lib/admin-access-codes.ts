import { z } from "zod"

export const ADMIN_SESSION_COOKIE = "bd_admin_session"
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60
const ADMIN_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000

export const AdminAccessSessionRecordSchema = z.object({
  sessionHash: z.string().regex(/^[a-f0-9]{64}$/),
  authenticationFactor: z.enum(["passkey", "pin"]),
  credentialHash: z.string().regex(/^[a-f0-9]{64}$/),
  uid: z.string().min(1).max(128),
  createdAt: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
  revokedAt: z.number().int().positive().nullable().default(null),
}).strict()

export const AdminAccessAuditEventSchema = z.object({
  eventId: z.string().min(1).max(128),
  action: z.enum([
    "code_created",
    "code_redeemed",
    "email_link_sign_in",
    "otp_requested",
    "otp_delivery_succeeded",
    "otp_delivery_failed",
    "otp_verification_succeeded",
    "otp_verification_failed",
    "otp_rate_limited",
    "session_created",
    "session_revoked",
    "session_revoked_all",
    "code_revoked",
    "code_status_changed",
    "login_failed",
    "login_rate_limited",
    "bootstrap_failed",
    "super_admin_bootstrapped",
    "bootstrap_lock_recovered",
    "bootstrap_lock_recovery_failed",
    "admin_suspended",
    "admin_reactivated",
    "admin_auth_disabled",
    "admin_auth_enabled",
    "whatsapp_otp_disabled",
    "whatsapp_otp_enabled",
    "phone_enrollment_started",
    "phone_enrollment_verified",
    "phone_changed",
    "admin_invited",
    "admin_invitation_reissued",
    "admin_passkey_registered",
    "admin_approved",
    "admin_revoked",
    "admin_role_changed",
    "admin_permissions_changed",
    "passkey_authentication_succeeded",
    "passkey_authentication_failed",
    "passkey_rate_limited",
    "pin_authentication_succeeded",
    "pin_authentication_failed",
    "pin_rate_limited",
  ]),
  actorUid: z.string().min(1).max(128).nullable().optional().transform((value) => value ?? null),
  targetUid: z.string().min(1).max(128).nullable().optional().transform((value) => value ?? null),
  codeHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional().transform((value) => value ?? null),
  outcome: z.enum(["success", "rejected"]),
  reason: z.enum([
    "invalid",
    "expired",
    "revoked",
    "deactivated",
    "activated",
    "already_used",
    "not_assigned",
    "not_admin",
    "disabled",
    "mfa_required",
    "rate_limited",
    "created",
    "redeemed",
    "email_link_sign_in",
    "otp_requested",
    "otp_delivery_succeeded",
    "otp_delivery_failed",
    "otp_verification_succeeded",
    "otp_verification_failed",
    "otp_rate_limited",
    "session_created",
    "session_revoked",
    "session_revoked_all",
    "admin_suspended",
    "admin_reactivated",
    "admin_auth_disabled",
    "admin_auth_enabled",
    "whatsapp_otp_disabled",
    "whatsapp_otp_enabled",
    "phone_enrollment_started",
    "phone_enrollment_verified",
    "phone_changed",
    "logged_out",
    "bootstrap_approval_invalid",
    "bootstrap_identity_invalid",
    "bootstrap_locked",
    "bootstrap_existing_super_admin",
    "bootstrap_rate_limited",
    "bootstrap_failed",
    "bootstrapped",
    "bootstrap_lock_recovered",
    "bootstrap_recovery_rejected",
    "admin_invited",
    "invitation_reissued",
    "passkey_registered",
    "admin_approved",
    "admin_revoked",
    "admin_role_changed",
    "admin_permissions_changed",
    "passkey_authenticated",
    "passkey_invalid",
    "pin_authenticated",
    "pin_invalid",
  ]),
  correlationId: z.string().regex(/^[a-f0-9]{32}$/).nullable().optional(),
  ipHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
  phoneHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
  previousPhoneHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
  userAgent: z.string().max(256).nullable().optional(),
  createdAt: z.number().int().positive(),
}).strict()

export type AdminAccessSessionRecord = z.infer<typeof AdminAccessSessionRecordSchema>
export type AdminAccessAuditEvent = z.infer<typeof AdminAccessAuditEventSchema>

export function isAdminAccessSessionInactive(
  session: Pick<AdminAccessSessionRecord, "createdAt" | "expiresAt" | "revokedAt">,
  revokedBefore: number,
  now: number,
): boolean {
  return session.revokedAt !== null ||
    session.expiresAt <= now ||
    session.createdAt <= revokedBefore
}

export async function hashAdminSecret(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  )
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export function createRateLimitWindow(
  current: unknown,
  now: number,
  windowMs = ADMIN_RATE_LIMIT_WINDOW_MS,
): { windowStartedAt: number; attempts: number } {
  if (
    current &&
    typeof current === "object" &&
    "windowStartedAt" in current &&
    "attempts" in current &&
    typeof current.windowStartedAt === "number" &&
    typeof current.attempts === "number" &&
    now - current.windowStartedAt < windowMs
  ) {
    return {
      windowStartedAt: current.windowStartedAt,
      attempts: Math.max(0, Math.floor(current.attempts)) + 1,
    }
  }
  return { windowStartedAt: now, attempts: 1 }
}
