import { NextResponse } from "next/server"
import { requireAdmin, AdminAuthorizationError } from "@/lib/server/admin-auth"
import { withAdminPasskeyErrors } from "@/lib/server/admin-passkey-routes"
import { createAuthenticatedPasskeyRegistrationOptions } from "@/lib/server/admin-passkeys"

export const runtime = "nodejs"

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
    const result = await createAuthenticatedPasskeyRegistrationOptions(request, admin.uid)
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    })
  })
}
