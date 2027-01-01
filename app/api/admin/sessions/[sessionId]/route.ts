import { NextResponse } from "next/server"
import {
  AdminSessionInputError,
  revokeAdminSession,
} from "@/lib/server/admin-access-codes"
import { withPlatformAdmin } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

interface RouteContext {
  params: Promise<{ sessionId: string }>
}

export async function DELETE(request: Request, context: RouteContext) {
  return withPlatformAdmin(request, "manage_admin_accounts", async (admin) => {
    if (admin.role !== "super_admin") {
      return NextResponse.json({ error: "Super Admin access is required." }, { status: 403 })
    }
    const { sessionId } = await context.params
    try {
      await revokeAdminSession(admin, sessionId)
      return new NextResponse(null, { status: 204 })
    } catch (error) {
      if (error instanceof AdminSessionInputError) {
        return NextResponse.json({ error: error.message }, { status: error.status })
      }
      throw error
    }
  })
}
