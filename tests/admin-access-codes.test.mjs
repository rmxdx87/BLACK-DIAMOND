import assert from "node:assert/strict"
import test from "node:test"
import {
  AdminAccessAuditEventSchema,
  AdminAccessSessionRecordSchema,
  createRateLimitWindow,
  hashAdminSecret,
  isAdminAccessSessionInactive,
} from "../lib/admin-access-codes.ts"
import {
  isValidAdminPinConfiguration,
  verifyAdminPin,
} from "../lib/server/admin-pin.ts"

function makeSession(overrides = {}) {
  return {
    sessionHash: "a".repeat(64),
    authenticationFactor: "passkey",
    credentialHash: "b".repeat(64),
    uid: "admin-uid",
    createdAt: 1_000,
    expiresAt: 10_000,
    revokedAt: null,
    ...overrides,
  }
}

test("server sessions accept passkey and PIN factors but no unsupported factors", () => {
  assert.equal(AdminAccessSessionRecordSchema.safeParse(makeSession()).success, true)
  const storedSession = makeSession()
  delete storedSession.revokedAt
  const parsedStoredSession = AdminAccessSessionRecordSchema.safeParse(storedSession)
  assert.equal(parsedStoredSession.success, true)
  if (parsedStoredSession.success) {
    assert.equal(parsedStoredSession.data.revokedAt, null)
  }
  assert.equal(
    AdminAccessSessionRecordSchema.safeParse(
      makeSession({ authenticationFactor: "pin" }),
    ).success,
    true,
  )
  assert.equal(
    AdminAccessSessionRecordSchema.safeParse(
      makeSession({ authenticationFactor: "whatsapp_otp" }),
    ).success,
    false,
  )
  assert.equal(
    AdminAccessSessionRecordSchema.safeParse(
      makeSession({ authenticationFactor: "emulator_code" }),
    ).success,
    false,
  )
  assert.equal(
    AdminAccessSessionRecordSchema.safeParse(
      makeSession({ credentialHash: null }),
    ).success,
    false,
  )
  assert.equal(
    AdminAccessSessionRecordSchema.safeParse({
      ...makeSession(),
      codeHash: null,
    }).success,
    false,
  )
})

test("admin PIN configuration and verification require exactly six digits", () => {
  assert.equal(isValidAdminPinConfiguration(undefined), false)
  assert.equal(isValidAdminPinConfiguration("12345"), false)
  assert.equal(isValidAdminPinConfiguration("1234567"), false)
  assert.equal(isValidAdminPinConfiguration("12345a"), false)
  assert.equal(isValidAdminPinConfiguration("123456"), true)
  assert.equal(verifyAdminPin("123456", "123456"), true)
  assert.equal(verifyAdminPin("123457", "123456"), false)
  assert.equal(verifyAdminPin(" 123456", "123456"), false)
})

test("session epochs revoke existing sessions without invalidating later sessions", () => {
  const session = makeSession()
  assert.equal(isAdminAccessSessionInactive(session, 999, 2_000), false)
  assert.equal(isAdminAccessSessionInactive(session, 1_000, 2_000), true)
  assert.equal(
    isAdminAccessSessionInactive({ ...session, createdAt: 1_001 }, 1_000, 2_000),
    false,
  )
  assert.equal(
    isAdminAccessSessionInactive({ ...session, expiresAt: 2_000 }, 0, 2_000),
    true,
  )
  assert.equal(
    isAdminAccessSessionInactive({ ...session, revokedAt: 1_500 }, 0, 2_000),
    true,
  )
})

test("stored invitation secrets are one-way SHA-256 hashes", async () => {
  const firstHash = await hashAdminSecret("first-invitation-token")
  const secondHash = await hashAdminSecret("second-invitation-token")
  assert.match(firstHash, /^[a-f0-9]{64}$/)
  assert.notEqual(firstHash, secondHash)
  assert.equal(await hashAdminSecret("stable"), await hashAdminSecret("stable"))
})

test("rate-limit windows reset after expiry and increment within the window", () => {
  assert.deepEqual(createRateLimitWindow(null, 1_000), {
    windowStartedAt: 1_000,
    attempts: 1,
  })
  assert.deepEqual(
    createRateLimitWindow({ windowStartedAt: 1_000, attempts: 3 }, 2_000),
    { windowStartedAt: 1_000, attempts: 4 },
  )
  assert.deepEqual(
    createRateLimitWindow({ windowStartedAt: 1_000, attempts: 3 }, 601_000),
    { windowStartedAt: 601_000, attempts: 1 },
  )
})

test("security audit schema accepts passkey events without recording secret material", () => {
  const event = {
    eventId: "-event-id",
    action: "passkey_authentication_succeeded",
    actorUid: "admin-id",
    targetUid: "admin-id",
    codeHash: null,
    outcome: "success",
    reason: "passkey_authenticated",
    createdAt: 1_800_000_000_000,
  }
  assert.equal(AdminAccessAuditEventSchema.safeParse(event).success, true)
  assert.equal(
    AdminAccessAuditEventSchema.safeParse({
      ...event,
      action: "pin_authentication_succeeded",
      reason: "pin_authenticated",
    }).success,
    true,
  )
  assert.equal(
    AdminAccessAuditEventSchema.safeParse({
      ...event,
      sessionToken: "must-not-be-recorded",
    }).success,
    false,
  )
  assert.equal(
    AdminAccessAuditEventSchema.safeParse({
      ...event,
      action: "admin_invitation_reissued",
      reason: "invitation_reissued",
    }).success,
    true,
  )
})
