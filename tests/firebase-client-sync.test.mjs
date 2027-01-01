import assert from "node:assert/strict"
import test from "node:test"
import { isFirebaseClientDataSyncEnabled } from "../lib/firebase-client-sync.ts"

test("Firebase client data sync is disabled for the local emulator only", () => {
  const originalValue = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE

  try {
    process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE = "true"
    assert.equal(isFirebaseClientDataSyncEnabled(), false)

    process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE = "false"
    assert.equal(isFirebaseClientDataSyncEnabled(), true)
  } finally {
    if (originalValue === undefined) {
      delete process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE
    } else {
      process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE = originalValue
    }
  }
})
