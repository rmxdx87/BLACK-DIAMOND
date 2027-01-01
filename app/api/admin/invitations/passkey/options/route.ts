import { z } from "zod"
import { NextResponse } from "next/server"
import { createInvitationPasskeyRegistrationOptions } from "@/lib/server/admin-passkeys"
import { withAdminPasskeyErrors } from "@/lib/server/admin-passkey-routes"
import { readPlatformJson } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

const InvitationSchema = z.object({
  invitationToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
}).strict()

export async function POST(request: Request) {
  return withAdminPasskeyErrors(async () => {
    const parsed = InvitationSchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "This administrator invitation is invalid or expired." },
        { status: 410 },
      )
    }
    const result = await createInvitationPasskeyRegistrationOptions(
      request,
      parsed.data.invitationToken,
    )
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    })
  })
}
