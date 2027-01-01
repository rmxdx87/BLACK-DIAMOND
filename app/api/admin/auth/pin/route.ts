import { z } from "zod"
import { NextResponse } from "next/server"
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_SECONDS,
  createRateLimitWindow,
  hashAdminSecret,
} from "@/lib/admin-access-codes"
import {
  createAdminPinSession,
  recordAdminAccessAuditEvent,
  assertAdminRequestOrigin,
} from "@/lib/server/admin-access-codes"
import {
  AdminAuthenticationServiceError,
  AdminAuthorizationError,
} from "@/lib/server/admin-auth-core"
import { listAdminAssignments } from "@/lib/server/admin-assignments"
import { FirebaseAdminConfigurationError } from "@/lib/server/firebase-admin"
import { getFirebaseAdminDatabase } from "@/lib/server/firebase-admin"
import { readPlatformJson } from "@/lib/server/platform-routes"
import { PlatformStoreError } from "@/lib/server/platform-store"
import { isValidAdminPinConfiguration, verifyAdminPin } from "@/lib/server/admin-pin"

export const runtime = "nodejs"

const PIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000
const PIN_RATE_LIMIT_MAX_ATTEMPTS = 5
const PinSchema = z.object({ pin: z.string().regex(/^\d{6}$/) }).strict()

class AdminPinError extends Error {
  constructor(
    readonly status: 400 | 429 | 503,
    message: string,
  ) {
    super(message)
    this.name = "AdminPinError"
  }
}

function getClientAddress(request: Request): string {
  return request.headers.get("cf-connecting-ip")?.trim() || "local-or-unavailable"
}

async function checkRateLimit(
  request: Request,
  now: number,
): Promise<string> {
  const addressHash = await hashAdminSecret(getClientAddress(request))
  const reference = getFirebaseAdminDatabase().ref(
    `adminManagement/rateLimits/pin-login/${addressHash}`,
  )
  let attempts = 0
  try {
    const result = await reference.transaction((current) => {
      const next = createRateLimitWindow(current, now, PIN_RATE_LIMIT_WINDOW_MS)
      attempts = next.attempts
      return next
    })
    if (!result.committed) {
      throw new AdminAuthenticationServiceError("admin-pin-rate-limit-transaction")
    }
  } catch (error) {
    if (error instanceof AdminAuthenticationServiceError) throw error
    throw new AdminAuthenticationServiceError("admin-pin-rate-limit-unavailable")
  }
  if (attempts > PIN_RATE_LIMIT_MAX_ATTEMPTS) {
    await recordAdminAccessAuditEvent({
      action: "pin_rate_limited",
      actorUid: null,
      targetUid: null,
      codeHash: null,
      outcome: "rejected",
      reason: "rate_limited",
      ipHash: addressHash,
      createdAt: now,
    })
    throw new AdminPinError(429, "Too many attempts. Wait a few minutes and try again.")
  }
  return addressHash
}

function getConfiguredPin(): string {
  const pin = process.env.ADMIN_LOGIN_PIN
  if (!isValidAdminPinConfiguration(pin)) {
    throw new AdminPinError(
      503,
      "PIN sign-in is not configured. Contact your administrator.",
    )
  }
  return pin
}

async function getBootstrapOwner(): Promise<{ uid: string; credentialHash: string }> {
  const bootstrapOwners = (await listAdminAssignments())
    .filter((assignment) => assignment.bootstrapOwner === true)
  if (
    bootstrapOwners.length !== 1 ||
    bootstrapOwners[0].status !== "active" ||
    bootstrapOwners[0].role !== "super_admin" ||
    Object.keys(bootstrapOwners[0].passkeys).length === 0
  ) {
    throw new AdminPinError(
      503,
      "PIN sign-in is unavailable until the first Super Admin is enrolled.",
    )
  }
  const assignment = bootstrapOwners[0]
  const credentialHash = Object.keys(assignment.passkeys).sort()[0]
  return { uid: assignment.adminId, credentialHash }
}

export async function POST(request: Request) {
  try {
    assertAdminRequestOrigin(request)
    const now = Date.now()
    const addressHash = await checkRateLimit(request, now)
    const configuredPin = getConfiguredPin()
    const parsed = PinSchema.safeParse(await readPlatformJson(request))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter the six-digit administrator PIN." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      )
    }
    if (!verifyAdminPin(parsed.data.pin, configuredPin)) {
      await recordAdminAccessAuditEvent({
        action: "pin_authentication_failed",
        actorUid: null,
        targetUid: null,
        codeHash: null,
        outcome: "rejected",
        reason: "pin_invalid",
        ipHash: addressHash,
        createdAt: now,
      })
      return NextResponse.json(
        { error: "The administrator PIN is incorrect." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      )
    }

    const owner = await getBootstrapOwner()
    const session = await createAdminPinSession(owner.uid, owner.credentialHash)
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
  } catch (error) {
    if (error instanceof AdminPinError || error instanceof AdminAuthorizationError) {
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
      console.error("[Admin PIN] A server-side verification step failed.", {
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
    console.error("[Admin PIN] The request could not be completed.")
    return NextResponse.json(
      { error: "PIN sign-in could not be completed." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    )
  }
}
