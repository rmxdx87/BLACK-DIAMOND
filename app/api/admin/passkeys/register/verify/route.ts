import { z } from "zod"
import { NextResponse } from "next/server"
import { requireAdmin, AdminAuthorizationError } from "@/lib/server/admin-auth"
import { withAdminPasskeyErrors } from "@/lib/server/admin-passkey-routes"
import { verifyAdminPasskeyRegistration } from "@/lib/server/admin-passkeys"
import { readPlatformJson } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

const VerifyPasskeyRegistrationSchema = z.object({
  challengeId: z.string().regex(/^[a-f0-9]{32}$/),
  response: z.unknown(),
}).strict()

export async function POST(request: Request) {
  return withAdminPasskeyErrors(async () => {
    let admin
    try {
      admin = await requireAdmin(request)
    } catch (error) {
      if (error instanceof AdminAuthorizationError) {
        return NextResponse.json({ error: error.message }, { status: error.status })
      }
      throw error
    }
    const parsed = VerifyPasskeyRegistrationSchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "The passkey registration response is invalid." },
        { status: 400 },
      )
    }
    const result = await verifyAdminPasskeyRegistration(
      request,
      parsed.data.challengeId,
      null,
      parsed.data.response,
      admin.uid,
    )
    if (result.adminId !== admin.uid) {
      return NextResponse.json(
        { error: "The passkey registration request is not assigned to your account." },
        { status: 403 },
      )
    }
    return NextResponse.json(
      { registered: true },
      { headers: { "Cache-Control": "no-store" } },
    )
  })
}
