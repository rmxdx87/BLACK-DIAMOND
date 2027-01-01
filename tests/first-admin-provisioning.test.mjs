import assert from "node:assert/strict"
import test from "node:test"
import {
  FIRST_ADMIN_BOOTSTRAP_RATE_LIMIT_PATH,
  FIRST_ADMIN_PRODUCTION_PROJECT_ID,
  getFirstAdminProductionConfigurationError,
  isVerifiedFirstAdminOwner,
  isVerifiedFirstAdminOwnerToken,
  normalizeFirstAdminOwnerEmail,
} from "../lib/first-admin-provisioning.ts"

const uid = "verified-owner-uid"

test("first-owner provisioning is pinned to the production Firebase project", () => {
  const config = {
    projectId: FIRST_ADMIN_PRODUCTION_PROJECT_ID,
    databaseURL: "https://rmx-247-default-rtdb.firebaseio.com",
  }
  assert.equal(getFirstAdminProductionConfigurationError(config), null)
  assert.match(
    getFirstAdminProductionConfigurationError({
      ...config,
      projectId: "demo-black-diamond-local",
    }),
    /restricted to Firebase project rmx-247/,
  )
  assert.match(
    getFirstAdminProductionConfigurationError({
      ...config,
      firebaseEmulatorMode: "true",
    }),
    /cannot run with Firebase Emulator/,
  )
  assert.match(
    getFirstAdminProductionConfigurationError({
      ...config,
      databaseURL: "http://rmx-247-default-rtdb.firebaseio.com",
    }),
    /HTTPS endpoint/,
  )
  assert.match(
    getFirstAdminProductionConfigurationError({
      ...config,
      databaseURL: "https://other-project-default-rtdb.firebaseio.com",
    }),
    /HTTPS endpoint/,
  )
  assert.equal(
    FIRST_ADMIN_BOOTSTRAP_RATE_LIMIT_PATH,
    "adminAccessCodes/bootstrap/productionRateLimit",
  )
})

test("only the configured, verified, enabled Firebase owner identity is eligible", () => {
  const identity = {
    uid,
    email: "OWNER@example.com",
    emailVerified: true,
    disabled: false,
  }
  assert.equal(normalizeFirstAdminOwnerEmail(identity.email), "owner@example.com")
  assert.equal(isVerifiedFirstAdminOwner(identity, "owner@example.com"), true)
  assert.equal(
    isVerifiedFirstAdminOwner({ ...identity, emailVerified: false }, "owner@example.com"),
    false,
  )
  assert.equal(
    isVerifiedFirstAdminOwner({ ...identity, disabled: true }, "owner@example.com"),
    false,
  )
  assert.equal(
    isVerifiedFirstAdminOwner({ ...identity, email: "other@example.com" }, "owner@example.com"),
    false,
  )
})

test("owner authorization requires a fresh, verified Firebase ID token", () => {
  const nowSeconds = 1_800_000_000
  const token = {
    uid,
    aud: FIRST_ADMIN_PRODUCTION_PROJECT_ID,
    email: "owner@example.com",
    email_verified: true,
    auth_time: nowSeconds - 60,
    firebase: { sign_in_provider: "password" },
  }
  assert.equal(
    isVerifiedFirstAdminOwnerToken(
      token,
      FIRST_ADMIN_PRODUCTION_PROJECT_ID,
      "owner@example.com",
      nowSeconds,
    ),
    true,
  )
  assert.equal(
    isVerifiedFirstAdminOwnerToken(
      { ...token, aud: "other-project" },
      FIRST_ADMIN_PRODUCTION_PROJECT_ID,
      "owner@example.com",
      nowSeconds,
    ),
    false,
  )
  assert.equal(
    isVerifiedFirstAdminOwnerToken(
      { ...token, email_verified: false },
      FIRST_ADMIN_PRODUCTION_PROJECT_ID,
      "owner@example.com",
      nowSeconds,
    ),
    false,
  )
  assert.equal(
    isVerifiedFirstAdminOwnerToken(
      { ...token, auth_time: nowSeconds - 901 },
      FIRST_ADMIN_PRODUCTION_PROJECT_ID,
      "owner@example.com",
      nowSeconds,
    ),
    false,
  )
  assert.equal(
    isVerifiedFirstAdminOwnerToken(
      { ...token, firebase: { sign_in_provider: "anonymous" } },
      FIRST_ADMIN_PRODUCTION_PROJECT_ID,
      "owner@example.com",
      nowSeconds,
    ),
    false,
  )
})
