import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import {
  AdminSessionError,
  fetchAdminSession,
  restoreAdminSession,
  revokeAdminSession,
  signInWithAdminPin,
} from "../lib/admin-session-client.ts"
import {
  AdminRegistrationChallengeSchema,
  AdminAssignmentRecordSchema,
  authorizeAdminAssignment,
} from "../lib/platform/admin-assignment.ts"
import { getDefaultAdminPermissions } from "../lib/platform/admin-permissions.ts"
import { parseFirebaseAdminServiceAccount } from "../lib/server/firebase-admin-config.ts"
import {
  DEFAULT_FIREBASE_PROJECT_ID,
  FirebaseProjectMismatchError,
  resolveFirebaseProjectId,
} from "../lib/firebase-project.ts"

const adminSession = {
  user: {
    id: "admin-uid",
    username: "Admin",
    email: "admin@example.com",
    role: "admin",
  },
}

test("Firebase client and Admin project configuration resolve consistently", () => {
  assert.equal(DEFAULT_FIREBASE_PROJECT_ID, "rmx-247")
  assert.equal(
    resolveFirebaseProjectId({
      serviceAccountProjectId: "rmx-247",
      clientProjectId: "rmx-247",
    }),
    "rmx-247",
  )
  assert.throws(
    () =>
      resolveFirebaseProjectId({
        clientProjectId: "rmx-247",
        adminProjectId: "another-project",
      }),
    FirebaseProjectMismatchError,
  )
  assert.throws(
    () =>
      resolveFirebaseProjectId({
        clientProjectId: "rmx-247",
        serviceAccountProjectId: "another-project",
      }),
    FirebaseProjectMismatchError,
  )
})

test("Firebase Admin service-account configuration fails closed for missing or malformed credentials", () => {
  assert.equal(parseFirebaseAdminServiceAccount(undefined), undefined)
  assert.throws(() => parseFirebaseAdminServiceAccount("{"), /must contain valid JSON/)
  assert.throws(
    () => parseFirebaseAdminServiceAccount(JSON.stringify({ project_id: "rmx-247" })),
    /missing required fields/,
  )
  assert.throws(
    () =>
      parseFirebaseAdminServiceAccount(
        JSON.stringify({
          project_id: "rmx-247",
          client_email: "service-account@example.iam.gserviceaccount.com",
          private_key: "not a private key",
        }),
      ),
    /private key is invalid/,
  )
})

test("Cloudflare production configuration pins the project and requires the Admin secret", () => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"))
  assert.equal(config.vars.FIREBASE_ADMIN_PROJECT_ID, "rmx-247")
  assert.ok(config.secrets.required.includes("FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON"))
  assert.ok(config.secrets.required.includes("ADMIN_LOGIN_PIN"))
})

test("session restoration treats an absent HttpOnly session cookie as unauthenticated", async () => {
  let fetchCalls = 0
  const result = await restoreAdminSession(async (input, init) => {
    fetchCalls += 1
    assert.equal(input, "/api/admin/session")
    assert.equal(init.credentials, "same-origin")
    return Response.json({ error: "technical details" }, { status: 401 })
  })

  assert.deepEqual(result, { status: "unauthenticated" })
  assert.equal(fetchCalls, 1)
})

test("valid cookie session restores without a Firebase bearer token", async () => {
  let request
  const result = await fetchAdminSession(async (input, init) => {
    request = { input, init }
    return Response.json({ session: adminSession })
  })

  assert.equal(request.input, "/api/admin/session")
  assert.equal(request.init.credentials, "same-origin")
  assert.equal(request.init.cache, "no-store")
  assert.equal(new Headers(request.init.headers).has("Authorization"), false)
  assert.deepEqual(result, adminSession)
})

test("admin access requires an active server assignment and a registered passkey", () => {
  const credentialHash = "a".repeat(64)
  const assignment = {
    adminId: `adm_${"b".repeat(32)}`,
    email: "admin@example.com",
    displayName: "Admin",
    role: "admin",
    permissions: ["view_games"],
    status: "active",
    createdBy: "bootstrap",
    createdAt: 1,
    updatedAt: 1,
    approvedBy: "super-admin",
    approvedAt: 1,
    invitationTokenHash: null,
    invitationExpiresAt: null,
    passkeys: {
      [credentialHash]: {
        credentialId: "credential-id",
        publicKey: "AQ",
        counter: 0,
        transports: ["internal"],
        deviceType: "singleDevice",
        backedUp: false,
        createdAt: 1,
        lastUsedAt: null,
      },
    },
  }

  assert.equal(authorizeAdminAssignment(null, credentialHash).ok, false)
  assert.equal(
    authorizeAdminAssignment({ subscription: "premium", role: "admin" }, credentialHash).ok,
    false,
  )
  assert.equal(authorizeAdminAssignment(assignment, "c".repeat(64)).ok, false)
  for (const status of ["pending", "suspended", "revoked"]) {
    assert.equal(
      authorizeAdminAssignment({ ...assignment, status }, credentialHash).ok,
      false,
    )
  }
  assert.equal(
    authorizeAdminAssignment(assignment, credentialHash, "manage_admin_accounts").ok,
    false,
  )
  assert.equal(authorizeAdminAssignment(assignment, credentialHash, "view_games").ok, true)
})

test("pending bootstrap assignments remain valid when Realtime Database omits empty passkeys", () => {
  const pendingAssignment = {
    adminId: `adm_${"b".repeat(32)}`,
    email: "owner@example.com",
    displayName: "Owner",
    role: "super_admin",
    permissions: getDefaultAdminPermissions("super_admin"),
    status: "pending",
    createdBy: "bootstrap",
    createdAt: 1_000,
    updatedAt: 1_000,
    invitationTokenHash: "c".repeat(64),
    invitationExpiresAt: 10_000,
    bootstrapOwner: true,
  }

  const parsedPending = AdminAssignmentRecordSchema.safeParse(pendingAssignment)
  assert.equal(parsedPending.success, true)
  if (parsedPending.success) assert.deepEqual(parsedPending.data.passkeys, {})

  test("registration challenges default null fields omitted by Realtime Database", () => {
    const parsed = AdminRegistrationChallengeSchema.safeParse({
      adminId: `adm_${"a".repeat(32)}`,
      challenge: "web-authn-challenge",
      expiresAt: 10_000,
    })

    assert.equal(parsed.success, true)
    if (parsed.success) {
      assert.equal(parsed.data.invitationTokenHash, null)
      assert.equal(parsed.data.consumedAt, null)
    }
  })

  const parsedActive = AdminAssignmentRecordSchema.safeParse({
    ...pendingAssignment,
    status: "active",
    invitationTokenHash: null,
    invitationExpiresAt: null,
  })
  assert.equal(parsedActive.success, false)
  if (!parsedActive.success) {
    assert.ok(parsedActive.error.issues.some((issue) => issue.path[0] === "passkeys"))
  }
})

test("forbidden and unavailable session responses remain distinct", async (t) => {
  const cases = [
    [403, "forbidden", "You're not permitted as an admin. Contact your Super Admin if you need access."],
    [503, "configuration", "Secure administrator access is temporarily unavailable. Please try again shortly."],
  ]

  for (const [status, kind, message] of cases) {
    await t.test(`HTTP ${status}`, async () => {
      await assert.rejects(
        fetchAdminSession(async () => Response.json({ error: "internal detail" }, { status })),
        (error) =>
          error instanceof AdminSessionError &&
          error.status === status &&
          error.kind === kind &&
          error.message === message &&
          !error.message.includes("internal detail"),
      )
    })
  }
})

test("malformed session response fails closed", async () => {
  await assert.rejects(
    fetchAdminSession(async () => Response.json({ session: { user: { role: "admin" } } })),
    (error) => error instanceof AdminSessionError && error.kind === "invalid-response",
  )
})

test("network failure returns a safe retryable error", async () => {
  await assert.rejects(
    fetchAdminSession(async () => {
      throw new Error("transport details must not reach the UI")
    }),
    (error) =>
      error instanceof AdminSessionError &&
      error.kind === "network" &&
      !error.message.includes("transport details"),
  )
})

test("request timeout aborts the HTTP request and rejects instead of hanging", async () => {
  let requestSignal
  await assert.rejects(
    fetchAdminSession(
      async (_input, init) => {
        requestSignal = init.signal
        return new Promise(() => {})
      },
      10,
    ),
    (error) => error instanceof AdminSessionError && error.kind === "timeout",
  )
  assert.equal(requestSignal.aborted, true)
})

test("logout revokes the current same-origin cookie session", async () => {
  let request
  await revokeAdminSession(async (input, init) => {
    request = { input, init }
    return new Response(null, { status: 204 })
  })

  assert.equal(request.input, "/api/admin/session")
  assert.equal(request.init.method, "DELETE")
  assert.equal(request.init.credentials, "same-origin")
})

test("PIN sign-in sends the PIN only to the same-origin server endpoint", async () => {
  let request
  await signInWithAdminPin("123456", async (input, init) => {
    request = { input, init }
    return Response.json({ expiresAt: 10_000 })
  })

  assert.equal(request.input, "/api/admin/auth/pin")
  assert.equal(request.init.method, "POST")
  assert.equal(request.init.credentials, "same-origin")
  assert.equal(request.init.cache, "no-store")
  assert.deepEqual(JSON.parse(request.init.body), { pin: "123456" })
})

test("PIN sign-in fails closed when the server rejects the PIN", async () => {
  await assert.rejects(
    signInWithAdminPin("123456", async () =>
      Response.json({ error: "internal detail" }, { status: 401 }),
    ),
    (error) =>
      error instanceof AdminSessionError &&
      error.kind === "unauthenticated" &&
      !error.message.includes("internal detail"),
  )
})

test("PIN sign-in explains that first Super Admin enrollment is required", async () => {
  await assert.rejects(
    signInWithAdminPin("123456", async () =>
      Response.json(
        { error: "PIN sign-in is unavailable until the first Super Admin is enrolled." },
        { status: 503 },
      ),
    ),
    (error) =>
      error instanceof AdminSessionError &&
      error.kind === "configuration" &&
      error.message === "Complete first Super Admin enrollment before signing in with the PIN.",
  )
})
