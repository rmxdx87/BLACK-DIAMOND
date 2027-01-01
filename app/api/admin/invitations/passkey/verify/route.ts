import { z } from "zod"
import { NextResponse } from "next/server"
import {
  ADMIN_SESSION_COOKIE,
  hashAdminSecret,
} from "@/lib/admin-access-codes"
import { verifyAdminPasskeyRegistration } from "@/lib/server/admin-passkeys"
import { withAdminPasskeyErrors } from "@/lib/server/admin-passkey-routes"
import { readPlatformJson } from "@/lib/server/platform-routes"
import { createAdminPasskeySession } from "@/lib/server/admin-access-codes"

export const runtime = "nodejs"

const VerifyInvitationSchema = z.object({
  invitationToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  challengeId: z.string().regex(/^[a-f0-9]{32}$/),
  response: z.unknown(),
}).strict()

export async function POST(request: Request) {
  return withAdminPasskeyErrors(async () => {
    const parsed = VerifyInvitationSchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "This passkey invitation request is invalid." },
        { status: 400 },
      )
    }
    const result = await verifyAdminPasskeyRegistration(
      request,
      parsed.data.challengeId,
      await hashAdminSecret(parsed.data.invitationToken),
      parsed.data.response,
    )
    const response = NextResponse.json(
      { adminId: result.adminId, status: result.status },
      { headers: { "Cache-Control": "no-store" } },
    )
    if (result.status === "active") {
      const session = await createAdminPasskeySession(
        result.adminId,
        result.credentialHash,
      )
      response.cookies.set(ADMIN_SESSION_COOKIE, session.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: Math.floor((session.expiresAt - Date.now()) / 1000),
      })
    }
    return response
  })
}
