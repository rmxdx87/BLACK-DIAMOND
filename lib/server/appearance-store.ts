import "server-only"

import { randomUUID } from "node:crypto"
import {
  AppearanceActionSchema,
  AppearanceConfigurationSchema,
  AppearanceDocumentSchema,
  DEFAULT_APPEARANCE,
  createDefaultAppearanceDocument,
  updateAppearanceDocument,
  type AppearanceConfiguration,
  type AppearanceDocument,
} from "@/lib/appearance-model"
import { THEME_MAP } from "@/lib/themes"
import { getFirebaseAdminDatabase } from "./firebase-admin"

const APPEARANCE_PATH = "settings/appearance"
const LEGACY_THEME_PATH = "settings/theme"

export class AppearanceStoreError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 503,
  ) {
    super(message)
    this.name = "AppearanceStoreError"
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function parseStoredDocument(value: unknown): AppearanceDocument {
  const parsed = AppearanceDocumentSchema.safeParse(value)
  if (!parsed.success) {
    throw new AppearanceStoreError("Saved appearance settings need administrator review.", 503)
  }
  return parsed.data
}

async function getLegacyAppearance(): Promise<AppearanceConfiguration> {
  const snapshot = await getFirebaseAdminDatabase().ref(LEGACY_THEME_PATH).get()
  if (!snapshot.exists()) return DEFAULT_APPEARANCE

  const value: unknown = snapshot.val()
  if (!isRecord(value) || typeof value.themeId !== "string") {
    throw new AppearanceStoreError("Saved shared appearance settings could not be migrated.", 503)
  }
  const theme = THEME_MAP[value.themeId]
  if (!theme) {
    throw new AppearanceStoreError("Saved shared appearance settings could not be migrated.", 503)
  }
  return {
    theme,
    isDark: value.isDark !== false,
  }
}

export async function getAppearanceDocument(): Promise<AppearanceDocument> {
  const snapshot = await getFirebaseAdminDatabase().ref(APPEARANCE_PATH).get()
  if (snapshot.exists()) return parseStoredDocument(snapshot.val())
  return createDefaultAppearanceDocument(await getLegacyAppearance())
}

export async function getPublishedAppearance(): Promise<AppearanceConfiguration> {
  const document = await getAppearanceDocument()
  return AppearanceConfigurationSchema.parse(document.published.appearance)
}

export async function updateAppearance(
  input: unknown,
): Promise<AppearanceDocument> {
  const parsedAction = AppearanceActionSchema.safeParse(input)
  if (!parsedAction.success) {
    throw new AppearanceStoreError(
      parsedAction.error.issues[0]?.message ?? "Review the appearance settings and try again.",
      400,
    )
  }

  const fallbackDocument = await getAppearanceDocument()
  const reference = getFirebaseAdminDatabase().ref(APPEARANCE_PATH)
  const revisionId = randomUUID()
  const now = Date.now()
  let operationError: AppearanceStoreError | null = null
  const result = await reference.transaction((current: unknown) => {
    operationError = null
    let document: AppearanceDocument
    try {
      document = current === null ? fallbackDocument : parseStoredDocument(current)
      const next = updateAppearanceDocument(
        document,
        parsedAction.data,
        revisionId,
        now,
      )
      const validated = AppearanceDocumentSchema.safeParse(next)
      if (!validated.success) {
        operationError = new AppearanceStoreError(
          "The appearance update could not be validated.",
          503,
        )
        return undefined
      }
      return validated.data
    } catch (error) {
      if (error instanceof AppearanceStoreError) {
        operationError = error
        return undefined
      }
      if (error instanceof RangeError) {
        operationError = new AppearanceStoreError(error.message, 404)
        return undefined
      }
      throw error
    }
  })

  if (operationError) throw operationError
  if (!result.committed) {
    throw new AppearanceStoreError("The appearance update could not be saved.", 503)
  }
  return parseStoredDocument(result.snapshot.val())
}
