import { createPrivateKey } from "node:crypto"
import { FirebaseAdminConfigurationError } from "./admin-auth-core.ts"

export interface ParsedFirebaseAdminServiceAccount {
  projectId: string
  clientEmail: string
  privateKey: string
}

export function parseFirebaseAdminServiceAccount(
  raw: string | undefined,
): ParsedFirebaseAdminServiceAccount | undefined {
  if (!raw?.trim()) return undefined

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new FirebaseAdminConfigurationError(
      "FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON must contain valid JSON.",
    )
  }

  if (!parsed || typeof parsed !== "object") {
    throw new FirebaseAdminConfigurationError(
      "The Firebase service account JSON is missing required fields.",
    )
  }

  const record = parsed as Record<string, unknown>
  if (
    typeof record.project_id !== "string" ||
    typeof record.client_email !== "string" ||
    typeof record.private_key !== "string" ||
    !record.project_id.trim() ||
    !record.client_email.trim() ||
    !record.private_key.trim()
  ) {
    throw new FirebaseAdminConfigurationError(
      "The Firebase service account JSON is missing required fields.",
    )
  }

  const privateKey = record.private_key
    .replace(/\\r?\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .trim()

  try {
    const key = createPrivateKey(privateKey)
    if (key.asymmetricKeyType !== "rsa") {
      throw new Error("Unsupported service-account key type.")
    }
  } catch {
    throw new FirebaseAdminConfigurationError(
      "The Firebase service account private key is invalid.",
    )
  }

  return {
    projectId: record.project_id.trim(),
    clientEmail: record.client_email.trim(),
    privateKey,
  }
}
