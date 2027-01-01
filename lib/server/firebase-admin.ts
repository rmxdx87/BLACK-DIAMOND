import "server-only"

import { readFileSync } from "node:fs"
import {
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { getDatabase } from "firebase-admin/database"
import {
  DEFAULT_FIREBASE_PROJECT_ID,
  FirebaseProjectMismatchError,
  resolveFirebaseProjectId,
} from "../firebase-project"
import {
  LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  LOCAL_FIREBASE_DATABASE_URL,
  validateLocalFirebaseAdminConfiguration,
} from "../firebase-emulator-config"
import { FirebaseAdminConfigurationError } from "./admin-auth-core"
import { parseFirebaseAdminServiceAccount } from "./firebase-admin-config"
export { FirebaseAdminConfigurationError } from "./admin-auth-core"

const APP_NAME = "black-diamond-admin"

function getServiceAccount() {
  const raw = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON
  if (raw?.trim()) return parseFirebaseAdminServiceAccount(raw)

  const credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
  if (!credentialsPath || process.env.NODE_ENV === "production") return undefined

  let credentialsJson: string
  try {
    credentialsJson = readFileSync(credentialsPath, "utf8")
  } catch {
    throw new FirebaseAdminConfigurationError(
      "GOOGLE_APPLICATION_CREDENTIALS could not be read in this Node.js environment.",
    )
  }

  return parseFirebaseAdminServiceAccount(credentialsJson)
}

function getFirebaseAdminApp() {
  const emulatorMode = process.env.FIREBASE_EMULATOR_MODE === "true"
  const publicEmulatorMode =
    process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE === "true"

  if (emulatorMode) {
    const configError = validateLocalFirebaseAdminConfiguration({
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim(),
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim(),
      databaseURL: process.env.FIREBASE_ADMIN_DATABASE_URL?.trim(),
      adminProjectId: process.env.FIREBASE_ADMIN_PROJECT_ID?.trim(),
      gcloudProjectId: process.env.GCLOUD_PROJECT?.trim(),
      googleCloudProjectId: process.env.GOOGLE_CLOUD_PROJECT?.trim(),
      authEmulatorHost: process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim(),
      databaseEmulatorHost: process.env.FIREBASE_DATABASE_EMULATOR_HOST?.trim(),
      serviceAccountJson: process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON,
      credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS,
    })
    if (configError) {
      throw new FirebaseAdminConfigurationError(
        `Firebase emulator configuration error: ${configError}`,
      )
    }

    const existing = getApps().find((app) => app.name === APP_NAME)
    if (existing) {
      if (
        existing.options.projectId !== LOCAL_FIREBASE_EMULATOR_PROJECT_ID ||
        existing.options.databaseURL !== LOCAL_FIREBASE_DATABASE_URL
      ) {
        throw new FirebaseAdminConfigurationError(
          "The initialized Firebase Admin app is not using the local emulator project.",
        )
      }
      return existing
    }

    return initializeApp(
      {
        projectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
        databaseURL: LOCAL_FIREBASE_DATABASE_URL,
      },
      APP_NAME,
    )
  }

  if (publicEmulatorMode) {
    throw new FirebaseAdminConfigurationError(
      "Firebase client emulator mode is enabled without server emulator mode.",
    )
  }
  if (
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    process.env.FIREBASE_DATABASE_EMULATOR_HOST
  ) {
    throw new FirebaseAdminConfigurationError(
      "Firebase emulator hosts require explicit server emulator mode.",
    )
  }

  const serviceAccount = getServiceAccount()
  let projectId: string
  try {
    projectId = resolveFirebaseProjectId({
      clientProjectId:
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID,
      adminProjectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
      serviceAccountProjectId: serviceAccount?.projectId,
      googleCloudProjectId: process.env.GOOGLE_CLOUD_PROJECT,
    })
  } catch (error) {
    if (!(error instanceof FirebaseProjectMismatchError)) throw error
    throw new FirebaseAdminConfigurationError(
      "Firebase Admin and client project IDs must match.",
    )
  }

  const existing = getApps().find((app) => app.name === APP_NAME)
  if (existing) {
    if (existing.options.projectId !== projectId) {
      throw new FirebaseAdminConfigurationError(
        "The initialized Firebase Admin app uses a different project.",
      )
    }
    return existing
  }

  const databaseURL = (
    process.env.FIREBASE_ADMIN_DATABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL?.trim() ||
    (projectId ? `https://${projectId}-default-rtdb.firebaseio.com` : "")
  ).replace(/\/+$/, "")

  if (!serviceAccount) {
    throw new FirebaseAdminConfigurationError(
      "FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON is required for Firebase Admin initialization.",
    )
  }

  let credential
  try {
    credential = cert(serviceAccount)
  } catch {
    throw new FirebaseAdminConfigurationError(
      "Firebase Admin credentials are invalid or unavailable.",
    )
  }

  try {
    return initializeApp({ credential, databaseURL, projectId }, APP_NAME)
  } catch (error) {
    if (error instanceof FirebaseAdminConfigurationError) throw error
    throw new FirebaseAdminConfigurationError(
      "Firebase Admin could not initialize. Configure a valid service account.",
    )
  }
}

export function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp())
}

export function getFirebaseAdminDatabase() {
  return getDatabase(getFirebaseAdminApp())
}
