import assert from "node:assert/strict"
import test from "node:test"
import {
  LOCAL_FIRST_ADMIN_ENROLLMENT_ORIGIN,
  getLocalFirstAdminOriginConfigurationError,
} from "../lib/local-first-admin-provisioning.ts"
import {
  isVerifiedFirstAdminOwner,
  isVerifiedFirstAdminOwnerToken,
} from "../lib/first-admin-provisioning.ts"

test("local bootstrap enrollment pins the WebAuthn RP ID to an exact loopback origin", () => {
  assert.equal(LOCAL_FIRST_ADMIN_ENROLLMENT_ORIGIN, "http://localhost:3001")
  assert.equal(
    getLocalFirstAdminOriginConfigurationError("http://localhost:3001", "localhost"),
    null,
  )
  assert.equal(
    getLocalFirstAdminOriginConfigurationError("http://127.0.0.1:3001", "127.0.0.1"),
    null,
  )
  assert.match(
    getLocalFirstAdminOriginConfigurationError("http://localhost:3001/admin", "localhost"),
    /exact localhost or loopback origin/,
  )
  assert.match(
    getLocalFirstAdminOriginConfigurationError("https://example.com", "example.com"),
    /exact localhost or loopback origin/,
  )
  assert.match(
    getLocalFirstAdminOriginConfigurationError("http://localhost:3001", "localhost:3001"),
    /RP ID must match/,
  )
})

test("local first-owner bootstrap still requires a fresh verified identity and enabled Auth account", () => {
  const projectId = "demo-black-diamond-local"
  const ownerEmail = "owner@example.com"
  const nowSeconds = 1_800_000_000
  const token = {
    uid: "verified-owner-uid",
    aud: projectId,
    email: ownerEmail,
    email_verified: true,
    auth_time: nowSeconds - 60,
    firebase: { sign_in_provider: "password" },
  }
  assert.equal(
    isVerifiedFirstAdminOwnerToken(token, projectId, ownerEmail, nowSeconds),
    true,
  )
  assert.equal(
    isVerifiedFirstAdminOwnerToken(
      { ...token, firebase: { sign_in_provider: "anonymous" } },
      projectId,
      ownerEmail,
      nowSeconds,
    ),
    false,
  )
  assert.equal(
    isVerifiedFirstAdminOwner(
      {
        uid: "verified-owner-uid",
        email: ownerEmail,
        emailVerified: true,
        disabled: false,
      },
      ownerEmail,
    ),
    true,
  )
  assert.equal(
    isVerifiedFirstAdminOwner(
      {
        uid: "verified-owner-uid",
        email: ownerEmail,
        emailVerified: true,
        disabled: true,
      },
      ownerEmail,
    ),
    false,
  )
})
