import { NextResponse } from "next/server"
import { z } from "zod"
import { revokeAllAdminSessions } from "@/lib/server/admin-access-codes"
import { readPlatformJson, withPlatformAdmin } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

const RevokeAllSchema = z.object({
  uid: z.string().trim().min(1).max(128),
}).strict()

export async function POST(request: Request) {
  return withPlatformAdmin(request, "manage_admin_accounts", async (admin) => {
    if (admin.role !== "super_admin") {
      return NextResponse.json({ error: "Super Admin access is required." }, { status: 403 })
    }
    const parsed = RevokeAllSchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json({ error: "Choose a valid administrator account." }, { status: 400 })
    }
    await revokeAllAdminSessions(admin, parsed.data.uid)
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  })
}
