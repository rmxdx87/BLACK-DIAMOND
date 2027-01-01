import { NextResponse } from "next/server"
import { UpdateAdminAccountSchema } from "@/lib/platform/admin-account-schema"
import { getDefaultAdminPermissions } from "@/lib/platform/admin-permissions"
import { getAdminAssignment, updateAdminAssignment } from "@/lib/server/admin-assignments"
import {
  recordAdminAccessAuditEvent,
  revokeAllAdminSessions,
} from "@/lib/server/admin-access-codes"
import { readPlatformJson, withPlatformAdmin } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

interface RouteContext {
  params: Promise<{ uid: string }>
}

function toPublicAccount(assignment: Awaited<ReturnType<typeof getAdminAssignment>>) {
  if (!assignment) return null
  return {
    adminId: assignment.adminId,
    uid: assignment.adminId,
    email: assignment.email,
    displayName: assignment.displayName,
    role: assignment.role,
    permissions: assignment.permissions,
    status: assignment.status,
    passkeyCount: Object.keys(assignment.passkeys).length,
    passkeys: Object.values(assignment.passkeys).map((passkey) => ({
      createdAt: passkey.createdAt,
      lastUsedAt: passkey.lastUsedAt ?? null,
      deviceType: passkey.deviceType,
      backedUp: passkey.backedUp,
    })),
    createdBy: assignment.createdBy,
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
    approvedBy: assignment.approvedBy ?? null,
    approvedAt: assignment.approvedAt ?? null,
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  return withPlatformAdmin(request, "manage_admin_accounts", async (actor) => {
    if (actor.role !== "super_admin") {
      return NextResponse.json({ error: "Super Admin access is required." }, { status: 403 })
    }
    const { uid: adminId } = await context.params
    if (!/^adm_[a-f0-9]{32}$/.test(adminId)) {
      return NextResponse.json({ error: "That administrator assignment was not found." }, { status: 404 })
    }
    const parsed = UpdateAdminAccountSchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Provide a valid status, role, or role-allowed permissions." },
        { status: 400 },
      )
    }
    const previous = await getAdminAssignment(adminId)
    if (!previous) {
      return NextResponse.json({ error: "That administrator assignment was not found." }, { status: 404 })
    }
    const targetRole = parsed.data.role ?? previous.role
    const changes = {
      ...parsed.data,
      ...(parsed.data.role && !parsed.data.permissions
        ? { permissions: getDefaultAdminPermissions(targetRole) }
        : {}),
    }
    const permitted = new Set(getDefaultAdminPermissions(targetRole))
    if (changes.permissions?.some((permission) => !permitted.has(permission))) {
      return NextResponse.json(
        { error: "Choose only permissions allowed for the administrator's role." },
        { status: 400 },
      )
    }
    if (
      targetRole === "super_admin" &&
      changes.permissions?.length !== getDefaultAdminPermissions("super_admin").length
    ) {
      return NextResponse.json(
        { error: "Super Admin assignments must retain all permissions." },
        { status: 400 },
      )
    }
    const updated = await updateAdminAssignment(adminId, changes, actor.uid)
    await revokeAllAdminSessions(actor, adminId)

    const events: Array<{
      action:
        | "admin_approved"
        | "admin_suspended"
        | "admin_reactivated"
        | "admin_revoked"
        | "admin_role_changed"
        | "admin_permissions_changed"
      reason:
        | "admin_approved"
        | "admin_suspended"
        | "admin_reactivated"
        | "admin_revoked"
        | "admin_role_changed"
        | "admin_permissions_changed"
    }> = []
    if (changes.status === "active" && previous.status === "pending") {
      events.push({ action: "admin_approved", reason: "admin_approved" })
    }
    if (changes.status === "suspended" && previous.status !== "suspended") {
      events.push({ action: "admin_suspended", reason: "admin_suspended" })
    }
    if (changes.status === "active" && previous.status === "suspended") {
      events.push({ action: "admin_reactivated", reason: "admin_reactivated" })
    }
    if (changes.status === "revoked" && previous.status !== "revoked") {
      events.push({ action: "admin_revoked", reason: "admin_revoked" })
    }
    if (changes.role && changes.role !== previous.role) {
      events.push({ action: "admin_role_changed", reason: "admin_role_changed" })
    }
    if (changes.permissions) {
      events.push({
        action: "admin_permissions_changed",
        reason: "admin_permissions_changed",
      })
    }
    for (const event of events) {
      await recordAdminAccessAuditEvent({
        action: event.action,
        actorUid: actor.uid,
        targetUid: adminId,
        codeHash: null,
        outcome: "success",
        reason: event.reason,
        createdAt: Date.now(),
      })
    }

    return NextResponse.json(
      { account: toPublicAccount(updated) },
      { headers: { "Cache-Control": "no-store" } },
    )
  })
}
