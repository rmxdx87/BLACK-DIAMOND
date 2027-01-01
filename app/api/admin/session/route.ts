import { NextResponse } from "next/server"
import {
  AdminAuthenticationServiceError,
  AdminAuthorizationError,
  requireAdmin,
} from "@/lib/server/admin-auth"
import { FirebaseAdminConfigurationError } from "@/lib/server/firebase-admin"
import {
  assertAdminRequestOrigin,
  revokeCurrentAdminSession,
} from "@/lib/server/admin-access-codes"
import { ADMIN_SESSION_COOKIE } from "@/lib/admin-access-codes"

export const runtime = "nodejs"

export async function GET(request: Request) {
  try {
    const admin = await requireAdmin(request)
    return NextResponse.json(
      {
        session: {
          user: {
            id: admin.uid,
            username: admin.displayName,
            email: admin.email,
            role: admin.role,
          },
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof FirebaseAdminConfigurationError) {
      return NextResponse.json(
        { error: "Secure administrator sign-in is temporarily unavailable." },
        { status: 503 },
      )
    }
    if (error instanceof AdminAuthenticationServiceError) {
      console.error("[Admin session] Firebase Admin verification failed.", {
        code: error.diagnosticCode,
      })
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[Admin session] Unexpected verification failure.")
    return NextResponse.json(
      { error: "Admin authentication is temporarily unavailable." },
      { status: 500 },
    )
  }
}

export async function DELETE(request: Request) {
  try {
    assertAdminRequestOrigin(request)
    await revokeCurrentAdminSession(request)
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : ""
    return new NextResponse(null, {
      status: 204,
      headers: {
        "Set-Cookie": `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`,
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof FirebaseAdminConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    if (error instanceof AdminAuthenticationServiceError) {
      console.error("[Admin session] Session revocation failed.", {
        code: error.diagnosticCode,
      })
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[Admin session] Unexpected revocation failure.")
    return NextResponse.json(
      { error: "Admin sign-out is temporarily unavailable." },
      { status: 500 },
    )
  }
}
