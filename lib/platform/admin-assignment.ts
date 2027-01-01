import { z } from "zod"
import {
  ADMIN_PERMISSIONS,
  getAdminPermissions,
  hasAdminPermission,
  type AdminPermission,
} from "./admin-permissions.ts"
import type { VerifiedAdmin } from "../server/admin-auth-core.ts"

const AdminPermissionSchema = z.enum(
  ADMIN_PERMISSIONS as [AdminPermission, ...AdminPermission[]],
)

const AdminPasskeyRecordSchema = z.object({
  credentialId: z.string().min(1).max(2048).regex(/^[A-Za-z0-9_-]+$/),
  publicKey: z.string().min(1).max(4096).regex(/^[A-Za-z0-9_-]+$/),
  counter: z.number().int().nonnegative(),
  transports: z.array(
    z.enum(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]),
  ).max(8),
  deviceType: z.enum(["singleDevice", "multiDevice"]),
  backedUp: z.boolean(),
  createdAt: z.number().int().positive(),
  lastUsedAt: z.number().int().positive().nullable().optional(),
}).strict()

export type AdminPasskeyRecord = z.infer<typeof AdminPasskeyRecordSchema>

export const AdminRegistrationChallengeSchema = z.object({
  adminId: z.string().min(1).max(128),
  challenge: z.string().min(1).max(2048),
  invitationTokenHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().default(null),
  expiresAt: z.number().int().positive(),
  consumedAt: z.number().int().positive().nullable().default(null),
}).strict()

export const AdminAssignmentStatusSchema = z.enum([
  "pending",
  "active",
  "suspended",
  "revoked",
])

export const AdminAssignmentRecordSchema = z.object({
  adminId: z.string().regex(/^adm_[a-f0-9]{32}$/),
  email: z.string().email().max(254).transform((value) => value.trim().toLowerCase()),
  displayName: z.string().trim().min(1).max(120),
  role: z.enum(["super_admin", "admin", "viewer"]),
  permissions: z.array(AdminPermissionSchema).max(ADMIN_PERMISSIONS.length)
    .refine((permissions) => new Set(permissions).size === permissions.length),
  status: AdminAssignmentStatusSchema,
  createdBy: z.string().min(1).max(128),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
  approvedBy: z.string().min(1).max(128).nullable().optional(),
  approvedAt: z.number().int().positive().nullable().optional(),
  invitationTokenHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
  invitationExpiresAt: z.number().int().positive().nullable().optional(),
  bootstrapOwner: z.boolean().optional(),
  passkeys: z.record(
    z.string().regex(/^[a-f0-9]{64}$/),
    AdminPasskeyRecordSchema,
  ).default({}),
}).strict().superRefine((assignment, context) => {
  const allowed = getAdminPermissions(assignment.role, assignment.permissions)
  const isApproved =
    assignment.approvedBy != null && assignment.approvedAt != null
  if (allowed.length !== assignment.permissions.length) {
    context.addIssue({
      code: "custom",
      path: ["permissions"],
      message: "The assignment contains permissions that are not allowed for its role.",
    })
  }

  if ((assignment.approvedBy != null) !== (assignment.approvedAt != null)) {
    context.addIssue({
      code: "custom",
      path: ["approvedAt"],
      message: "Approval actor and timestamp must be stored together.",
    })
  }
  if (assignment.status === "active" && !isApproved && !assignment.bootstrapOwner) {
    context.addIssue({
      code: "custom",
      path: ["status"],
      message: "Only approved assignments can become active.",
    })
  }
  if (
    assignment.status === "active" &&
    Object.keys(assignment.passkeys).length === 0
  ) {
    context.addIssue({
      code: "custom",
      path: ["passkeys"],
      message: "Active administrators must have at least one passkey.",
    })
  }
  if (assignment.status === "revoked" && assignment.invitationTokenHash) {
    context.addIssue({
      code: "custom",
      path: ["invitationTokenHash"],
      message: "Revoked assignments cannot retain a valid invitation.",
    })
  }
})

export type AdminAssignmentRecord = z.infer<typeof AdminAssignmentRecordSchema>

export type AdminAssignmentDenialReason =
  | "invalid_assignment"
  | "not_assigned"
  | "not_active"
  | "passkey_not_registered"
  | "permission_denied"

export type AdminAssignmentAuthorization =
  | { ok: true; admin: VerifiedAdmin }
  | { ok: false; reason: AdminAssignmentDenialReason }

export function authorizeAdminAssignment(
  value: unknown,
  sessionCredentialHash: string,
  permission?: AdminPermission,
): AdminAssignmentAuthorization {
  const parsed = AdminAssignmentRecordSchema.safeParse(value)
  if (!parsed.success) {
    return {
      ok: false,
      reason: value == null ? "not_assigned" : "invalid_assignment",
    }
  }

  const assignment = parsed.data
  if (assignment.status !== "active") {
    return { ok: false, reason: "not_active" }
  }

  if (
    !/^[a-f0-9]{64}$/.test(sessionCredentialHash) ||
    !Object.hasOwn(assignment.passkeys, sessionCredentialHash)
  ) {
    return { ok: false, reason: "passkey_not_registered" }
  }

  const admin: VerifiedAdmin = {
    uid: assignment.adminId,
    email: assignment.email,
    displayName: assignment.displayName,
    role: assignment.role,
    permissions: getAdminPermissions(assignment.role, assignment.permissions),
  }
  if (permission && !hasAdminPermission(admin.role, admin.permissions, permission)) {
    return { ok: false, reason: "permission_denied" }
  }
  return { ok: true, admin }
}

export function canApproveAdminAssignment(
  assignment: AdminAssignmentRecord,
): boolean {
  return assignment.status === "pending" &&
    Object.keys(assignment.passkeys).length > 0
}

export function normalizeAdminEmail(value: string): string {
  return value.trim().toLowerCase()
}
