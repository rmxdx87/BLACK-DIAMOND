import { NextResponse } from "next/server"
import {
  CreateAdminAccountSchema,
} from "@/lib/platform/admin-account-schema"
import { getDefaultAdminPermissions } from "@/lib/platform/admin-permissions"
import {
  createAdminInvitation,
  listAdminAssignments,
} from "@/lib/server/admin-assignments"
import { recordAdminAccessAuditEvent } from "@/lib/server/admin-access-codes"
import { readPlatformJson, withPlatformAdmin } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

function toPublicAccount(assignment: Awaited<ReturnType<typeof listAdminAssignments>>[number]) {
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

export async function GET(request: Request) {
  return withPlatformAdmin(request, "manage_admin_accounts", async (actor) => {
    if (actor.role !== "super_admin") {
      return NextResponse.json({ error: "Super Admin access is required." }, { status: 403 })
    }
    const accounts = await listAdminAssignments()
    return NextResponse.json(
      { accounts: accounts.map(toPublicAccount), nextPageToken: null },
      { headers: { "Cache-Control": "no-store" } },
    )
  })
}

export async function POST(request: Request) {
  return withPlatformAdmin(request, "manage_admin_accounts", async (actor) => {
    if (actor.role !== "super_admin") {
      return NextResponse.json({ error: "Super Admin access is required." }, { status: 403 })
    }
    const parsed = CreateAdminAccountSchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Provide a valid email, display name, role, and role-allowed permissions." },
        { status: 400 },
      )
    }

    const result = await createAdminInvitation(actor.uid, {
      ...parsed.data,
      permissions: parsed.data.permissions ??
        getDefaultAdminPermissions(parsed.data.role),
    })
    await recordAdminAccessAuditEvent({
      action: "admin_invited",
      actorUid: actor.uid,
      targetUid: result.assignment.adminId,
      codeHash: null,
      outcome: "success",
      reason: "admin_invited",
      createdAt: Date.now(),
    })
    const origin = request.headers.get("origin")
    if (!origin) {
      return NextResponse.json(
        { error: "The invitation link could not be created for this request." },
        { status: 403 },
      )
    }
    const inviteUrl = new URL(
      `/admin/enroll?token=${encodeURIComponent(result.invitationToken)}`,
      origin,
    ).toString()
    return NextResponse.json(
      {
        account: toPublicAccount(result.assignment),
        inviteUrl,
        expiresAt: result.assignment.invitationExpiresAt,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    )
  })
}
