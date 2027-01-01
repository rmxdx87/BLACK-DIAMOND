import { NextResponse } from "next/server"
import { createAdminPasskeyAuthenticationOptions } from "@/lib/server/admin-passkeys"
import { withAdminPasskeyErrors } from "@/lib/server/admin-passkey-routes"

export const runtime = "nodejs"

export async function POST(request: Request) {
  return withAdminPasskeyErrors(async () => {
    const result = await createAdminPasskeyAuthenticationOptions(request)
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    })
  })
}
