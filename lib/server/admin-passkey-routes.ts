import "server-only"

import { NextResponse } from "next/server"
import { AdminAssignmentError } from "./admin-assignments"
import { AdminPasskeyError } from "./admin-passkeys"
import {
  AdminAuthenticationServiceError,
  AdminAuthorizationError,
} from "./admin-auth-core"
import { FirebaseAdminConfigurationError } from "./firebase-admin"
import { PlatformStoreError } from "./platform-store"

export async function withAdminPasskeyErrors(
  action: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await action()
  } catch (error) {
    if (
      error instanceof AdminAssignmentError ||
      error instanceof AdminPasskeyError ||
      error instanceof AdminAuthorizationError
    ) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      )
    }
    if (error instanceof FirebaseAdminConfigurationError) {
      return NextResponse.json(
        { error: "Secure administrator access is temporarily unavailable." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      )
    }
    if (error instanceof AdminAuthenticationServiceError) {
      console.error("[Admin passkey] A server-side verification step failed.", {
        code: error.diagnosticCode,
      })
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      )
    }
    if (error instanceof PlatformStoreError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      )
    }
    console.error("[Admin passkey] The request could not be completed.")
    return NextResponse.json(
      { error: "The passkey request could not be completed." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    )
  }
}
