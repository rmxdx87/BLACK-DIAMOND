import { z } from "zod"
import { NextResponse } from "next/server"
import { ADMIN_SESSION_COOKIE, ADMIN_SESSION_TTL_SECONDS } from "@/lib/admin-access-codes"
import { verifyAdminPasskeyAuthentication } from "@/lib/server/admin-passkeys"
import { withAdminPasskeyErrors } from "@/lib/server/admin-passkey-routes"
import { readPlatformJson } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

const VerifyPasskeySchema = z.object({
  challengeId: z.string().regex(/^[a-f0-9]{32}$/),
  response: z.unknown(),
}).strict()

export async function POST(request: Request) {
  return withAdminPasskeyErrors(async () => {
    const parsed = VerifyPasskeySchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "The passkey sign-in response is invalid." },
        { status: 400 },
      )
    }
    const session = await verifyAdminPasskeyAuthentication(
      request,
      parsed.data.challengeId,
      parsed.data.response,
    )
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : ""
    return NextResponse.json(
      { expiresAt: session.expiresAt },
      {
        headers: {
          "Set-Cookie": `${ADMIN_SESSION_COOKIE}=${session.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${ADMIN_SESSION_TTL_SECONDS}${secure}`,
          "Cache-Control": "no-store",
        },
      },
    )
  })
}
