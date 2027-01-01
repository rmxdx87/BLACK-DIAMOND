import assert from "node:assert/strict"
import test from "node:test"
import {
  LOCAL_FIREBASE_AUTH_EMULATOR_HOST,
  LOCAL_FIREBASE_DATABASE_EMULATOR_HOST,
  LOCAL_FIREBASE_DATABASE_URL,
  LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
  LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  validateLocalFirebaseAdminConfiguration,
  validateLocalFirebaseClientConfiguration,
} from "../lib/firebase-emulator-config.ts"

const clientConfiguration = {
  projectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  authDomain: `${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}.firebaseapp.com`,
  databaseURL: LOCAL_FIREBASE_DATABASE_URL,
}

const adminConfiguration = {
  ...clientConfiguration,
  adminProjectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  gcloudProjectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  googleCloudProjectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  authEmulatorHost: LOCAL_FIREBASE_AUTH_EMULATOR_HOST,
  databaseEmulatorHost: LOCAL_FIREBASE_DATABASE_EMULATOR_HOST,
  serviceAccountJson: LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
  credentialsPath: LOCAL_FIREBASE_EMULATOR_NO_CREDENTIALS,
}

test("local Firebase client accepts only the configured demo project", () => {
  assert.equal(validateLocalFirebaseClientConfiguration(clientConfiguration), null)
  assert.match(
    validateLocalFirebaseClientConfiguration({
      ...clientConfiguration,
      projectId: "rmx-247",
    }),
    /project ID/,
  )
  assert.match(
    validateLocalFirebaseClientConfiguration({
      ...clientConfiguration,
      databaseURL: "https://rmx-247-default-rtdb.firebaseio.com",
    }),
    /Realtime Database URL/,
  )
})

test("Admin SDK emulator config requires matching local hosts and no service credentials", () => {
  assert.equal(validateLocalFirebaseAdminConfiguration(adminConfiguration), null)
  assert.match(
    validateLocalFirebaseAdminConfiguration({
      ...adminConfiguration,
      adminProjectId: "rmx-247",
    }),
    /must all be/,
  )
  assert.match(
    validateLocalFirebaseAdminConfiguration({
      ...adminConfiguration,
      databaseEmulatorHost: "127.0.0.1:9001",
    }),
    /127\.0\.0\.1:9000/,
  )
  assert.match(
    validateLocalFirebaseAdminConfiguration({
      ...adminConfiguration,
      credentialsPath: "D:\\service-account.json",
    }),
    /Service-account credentials/,
  )
})
