import type { AdminSession } from "./admin-auth"
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server"

export const ADMIN_SESSION_REQUEST_TIMEOUT_MS = 10_000

export type AdminSessionErrorKind =
  | "unauthenticated"
  | "forbidden"
  | "rate-limited"
  | "configuration"
  | "network"
  | "timeout"
  | "passkey"
  | "invalid-response"
  | "server"

export class AdminSessionError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly kind: AdminSessionErrorKind,
  ) {
    super(message)
    this.name = "AdminSessionError"
  }
}

export type AdminSessionRestoreResult =
  | { status: "unauthenticated" }
  | { status: "authenticated"; session: AdminSession }

interface SessionResponse {
  session: AdminSession
}

interface PasskeyOptionsResponse {
  challengeId: string
  options: PublicKeyCredentialRequestOptionsJSON
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function isPasskeyOptionsResponse(value: unknown): value is PasskeyOptionsResponse {
  if (!isRecord(value) || !isRecord(value.options)) return false
  const options = value.options
  return (
    typeof value.challengeId === "string" &&
    /^[a-f0-9]{32}$/.test(value.challengeId) &&
    typeof options.challenge === "string" &&
    (options.rpId === undefined || typeof options.rpId === "string") &&
    (options.userVerification === undefined ||
      options.userVerification === "required" ||
      options.userVerification === "preferred" ||
      options.userVerification === "discouraged")
  )
}

function isSessionResponse(value: unknown): value is SessionResponse {
  if (!value || typeof value !== "object" || !("session" in value)) return false
  const session = value.session
  if (!session || typeof session !== "object" || !("user" in session)) return false
  const user = session.user
  if (!user || typeof user !== "object") return false

  return (
    "id" in user &&
    typeof user.id === "string" &&
    "username" in user &&
    typeof user.username === "string" &&
    "email" in user &&
    typeof user.email === "string" &&
    "role" in user &&
    (user.role === "admin" || user.role === "super_admin" || user.role === "viewer")
  )
}

function getStatusError(status: number): AdminSessionError {
  switch (status) {
    case 401:
      return new AdminSessionError(
        "Your admin sign-in couldn't be verified. Check your PIN or use an assigned passkey.",
        status,
        "unauthenticated",
      )
    case 403:
      return new AdminSessionError(
        "You're not permitted as an admin. Contact your Super Admin if you need access.",
        status,
        "forbidden",
      )
    case 429:
      return new AdminSessionError(
        "Too many attempts. Please wait a few minutes before trying again.",
        status,
        "rate-limited",
      )
    case 503:
      return new AdminSessionError(
        "Secure administrator access is temporarily unavailable. Please try again shortly.",
        status,
        "configuration",
      )
    default:
      return new AdminSessionError(
        "We couldn't complete that request right now. Please try again shortly.",
        status,
        "server",
      )
  }
}

function makeTimeoutError(): AdminSessionError {
  return new AdminSessionError(
    "This is taking longer than expected. Please try again.",
    null,
    "timeout",
  )
}

async function fetchWithTimeout(
  fetcher: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = typeof AbortController === "undefined" ? undefined : new AbortController()
  let timedOut = false
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true
      controller?.abort()
      reject(makeTimeoutError())
    }, timeoutMs)
  })

  try {
    return await Promise.race([
      fetcher(input, {
        ...init,
        ...(controller ? { signal: controller.signal } : {}),
      }),
      timeout,
    ])
  } catch (error) {
    if (error instanceof AdminSessionError) throw error
    if (timedOut || controller?.signal.aborted) throw makeTimeoutError()
    throw new AdminSessionError(
      "We're having trouble connecting. Check your connection and try again.",
      null,
      "network",
    )
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId)
  }
}

export async function fetchAdminSession(
  fetcher: typeof fetch = fetch,
  timeoutMs = ADMIN_SESSION_REQUEST_TIMEOUT_MS,
): Promise<AdminSession> {
  const response = await fetchWithTimeout(
    fetcher,
    "/api/admin/session",
    {
      credentials: "same-origin",
      cache: "no-store",
    },
    timeoutMs,
  )

  if (!response.ok) throw getStatusError(response.status)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new AdminSessionError(
      "We couldn't verify your access right now. Please try again.",
      response.status,
      "invalid-response",
    )
  }
  if (!isSessionResponse(payload)) {
    throw new AdminSessionError(
      "We couldn't verify your access right now. Please try again.",
      response.status,
      "invalid-response",
    )
  }
  return payload.session
}

export async function restoreAdminSession(
  fetcher: typeof fetch = fetch,
  timeoutMs = ADMIN_SESSION_REQUEST_TIMEOUT_MS,
): Promise<AdminSessionRestoreResult> {
  try {
    return { status: "authenticated", session: await fetchAdminSession(fetcher, timeoutMs) }
  } catch (error) {
    if (error instanceof AdminSessionError && error.status === 401) {
      return { status: "unauthenticated" }
    }
    throw error
  }
}

export async function revokeAdminSession(
  fetcher: typeof fetch = fetch,
  timeoutMs = ADMIN_SESSION_REQUEST_TIMEOUT_MS,
): Promise<void> {
  const response = await fetchWithTimeout(
    fetcher,
    "/api/admin/session",
    {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store",
    },
    timeoutMs,
  )
  if (!response.ok) throw getStatusError(response.status)
}

export async function signInWithAdminPasskey(
  fetcher: typeof fetch = fetch,
  timeoutMs = ADMIN_SESSION_REQUEST_TIMEOUT_MS,
): Promise<void> {
  const optionsResponse = await fetchWithTimeout(
    fetcher,
    "/api/admin/auth/passkey/options",
    {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    },
    timeoutMs,
  )
  if (!optionsResponse.ok) throw getStatusError(optionsResponse.status)
  const payload = await optionsResponse.json().catch(() => null)
  if (!isPasskeyOptionsResponse(payload)) {
    throw new AdminSessionError(
      "We couldn't start passkey sign-in. Please try again.",
      optionsResponse.status,
      "invalid-response",
    )
  }

  let authenticationResponse
  try {
    const { startAuthentication } = await import("@simplewebauthn/browser")
    authenticationResponse = await startAuthentication({
      optionsJSON: payload.options,
    })
  } catch {
    throw new AdminSessionError(
      "Passkey sign-in was canceled or couldn't be completed.",
      null,
      "passkey",
    )
  }

  const verifyResponse = await fetchWithTimeout(
    fetcher,
    "/api/admin/auth/passkey/verify",
    {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        challengeId: payload.challengeId,
        response: authenticationResponse,
      }),
    },
    timeoutMs,
  )
  if (!verifyResponse.ok) throw getStatusError(verifyResponse.status)
  const result = await verifyResponse.json().catch(() => null)
  if (
    !result ||
    typeof result !== "object" ||
    !("expiresAt" in result) ||
    typeof result.expiresAt !== "number"
  ) {
    throw new AdminSessionError(
      "We couldn't confirm passkey sign-in. Please try again.",
      verifyResponse.status,
      "invalid-response",
    )
  }
}

export async function signInWithAdminPin(
  pin: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = ADMIN_SESSION_REQUEST_TIMEOUT_MS,
): Promise<void> {
  const response = await fetchWithTimeout(
    fetcher,
    "/api/admin/auth/pin",
    {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    },
    timeoutMs,
  )
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    if (
    response.status === 503 &&
    result &&
    typeof result === "object" &&
    "error" in result
    ) {
    if (result.error === "PIN sign-in is unavailable until the first Super Admin is enrolled.") {
      throw new AdminSessionError(
        "Complete first Super Admin enrollment before signing in with the PIN.",
        503,
        "configuration",
      )
    }
    if (result.error === "PIN sign-in is not configured. Contact your administrator.") {
      throw new AdminSessionError(
        "PIN sign-in hasn't been configured on this server.",
        503,
        "configuration",
      )
    }
    }
    throw getStatusError(response.status)
  }
  if (
    !result ||
    typeof result !== "object" ||
    !("expiresAt" in result) ||
    typeof result.expiresAt !== "number"
  ) {
    throw new AdminSessionError(
      "We couldn't confirm PIN sign-in. Please try again.",
      response.status,
      "invalid-response",
    )
  }
}
