import { NextResponse } from "next/server"
import { z } from "zod"
import {
  getCurrentAdminSessionHash,
  listAdminSessions,
} from "@/lib/server/admin-access-codes"
import { withPlatformAdmin } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

const UidSchema = z.string().trim().min(1).max(128)

export async function GET(request: Request) {
  return withPlatformAdmin(request, "manage_admin_accounts", async (admin) => {
    if (admin.role !== "super_admin") {
      return NextResponse.json({ error: "Super Admin access is required." }, { status: 403 })
    }
    const uidValue = new URL(request.url).searchParams.get("uid") ?? admin.uid
    const parsedUid = UidSchema.safeParse(uidValue)
    if (!parsedUid.success) {
      return NextResponse.json({ error: "Choose a valid administrator account." }, { status: 400 })
    }
    const sessions = await listAdminSessions(
      admin,
      parsedUid.data,
      await getCurrentAdminSessionHash(request),
    )
    return NextResponse.json(
      { sessions },
      { headers: { "Cache-Control": "no-store" } },
    )
  })
}
