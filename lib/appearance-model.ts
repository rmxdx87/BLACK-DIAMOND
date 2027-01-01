import { z } from "zod"
import {
  AVAILABLE_THEMES,
  blackDiamondTheme,
  type Theme,
  type ThemeColors,
} from "./themes.ts"

export const THEME_COLOR_KEYS = [
  "background",
  "foreground",
  "card",
  "cardForeground",
  "primary",
  "primaryForeground",
  "secondary",
  "secondaryForeground",
  "muted",
  "mutedForeground",
  "accent",
  "accentForeground",
  "destructive",
  "destructiveForeground",
  "border",
  "input",
  "ring",
  "chart1",
  "chart2",
  "chart3",
  "chart4",
  "chart5",
  "sidebar",
  "sidebarForeground",
  "sidebarPrimary",
  "sidebarPrimaryForeground",
  "sidebarAccent",
  "sidebarAccentForeground",
  "sidebarBorder",
  "sidebarRing",
] as const satisfies readonly (keyof ThemeColors)[]

const SAFE_COLOR = /^(?:#[\da-f]{3}(?:[\da-f]{3})?(?:[\da-f]{2})?|(?:rgba?|hsla?)\([\d.,%\s/+-]+\))$/i
const SAFE_LENGTH = /^(?:0|(?:\d+(?:\.\d+)?|\.\d+))(?:px|rem|em)$/i
const SAFE_DURATION = /^(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i
const SAFE_EASING = /^(?:ease|ease-in|ease-out|ease-in-out|linear|cubic-bezier\(-?(?:\d+(?:\.\d+)?|\.\d+),\s*-?(?:\d+(?:\.\d+)?|\.\d+),\s*-?(?:\d+(?:\.\d+)?|\.\d+),\s*-?(?:\d+(?:\.\d+)?|\.\d+)\))$/i
const knownThemeIds = new Set(AVAILABLE_THEMES.map(({ id }) => id))

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isThemeColors(value: unknown): value is ThemeColors {
  if (!isRecord(value) || Object.keys(value).length !== THEME_COLOR_KEYS.length) return false
  return THEME_COLOR_KEYS.every(
    (key) => typeof value[key] === "string" && SAFE_COLOR.test(value[key]),
  )
}

const ThemeColorsSchema = z.custom<ThemeColors>(isThemeColors, {
  message: "Theme colors must use supported color values.",
})

const ThemeSchema = z.object({
  id: z.string().min(1).max(64).refine((id) => knownThemeIds.has(id), "Choose a supported theme."),
  name: z.string().min(1).max(80),
  description: z.string().max(240),
  light: ThemeColorsSchema,
  dark: ThemeColorsSchema,
  animations: z.object({
    primaryDuration: z.string().regex(SAFE_DURATION),
    secondaryDuration: z.string().regex(SAFE_DURATION),
    easingFunction: z.string().regex(SAFE_EASING),
  }).strict(),
  borderRadius: z.string().regex(SAFE_LENGTH),
  fontSize: z.object({
    xs: z.string().regex(SAFE_LENGTH),
    sm: z.string().regex(SAFE_LENGTH),
    base: z.string().regex(SAFE_LENGTH),
    lg: z.string().regex(SAFE_LENGTH),
    xl: z.string().regex(SAFE_LENGTH),
    "2xl": z.string().regex(SAFE_LENGTH),
  }).strict(),
}).strict() satisfies z.ZodType<Theme>

export const AppearanceConfigurationSchema = z.object({
  theme: ThemeSchema,
  isDark: z.boolean(),
}).strict()

export type AppearanceConfiguration = z.infer<typeof AppearanceConfigurationSchema>

export interface AppearanceRevision {
  revisionId: string
  publishedAt: number
  appearance: AppearanceConfiguration
}

export interface AppearanceDocument {
  published: AppearanceRevision
  draft: AppearanceConfiguration
  history: AppearanceRevision[]
}

const AppearanceRevisionSchema = z.object({
  revisionId: z.string().min(1).max(80),
  publishedAt: z.number().int().nonnegative(),
  appearance: AppearanceConfigurationSchema,
}).strict() satisfies z.ZodType<AppearanceRevision>

export const AppearanceDocumentSchema = z.object({
  published: AppearanceRevisionSchema,
  draft: AppearanceConfigurationSchema,
  history: z.array(AppearanceRevisionSchema).max(20),
}).strict() satisfies z.ZodType<AppearanceDocument>

export const AppearanceActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save-draft"),
    appearance: AppearanceConfigurationSchema,
  }).strict(),
  z.object({
    action: z.literal("publish"),
  }).strict(),
  z.object({
    action: z.literal("rollback"),
    revisionId: z.string().min(1).max(80).regex(/^[\w-]+$/),
  }).strict(),
])

export type AppearanceAction = z.infer<typeof AppearanceActionSchema>

export const DEFAULT_APPEARANCE: AppearanceConfiguration = {
  theme: blackDiamondTheme,
  isDark: true,
}

export function createDefaultAppearanceDocument(
  appearance: AppearanceConfiguration = DEFAULT_APPEARANCE,
): AppearanceDocument {
  const initialRevision: AppearanceRevision = {
    revisionId: "initial",
    publishedAt: 0,
    appearance,
  }
  return {
    published: initialRevision,
    draft: appearance,
    history: [],
  }
}

export function updateAppearanceDocument(
  document: AppearanceDocument,
  action: AppearanceAction,
  revisionId: string,
  now: number,
): AppearanceDocument {
  if (action.action === "save-draft") {
    return { ...document, draft: action.appearance }
  }

  if (action.action === "publish") {
    return {
      published: { revisionId, publishedAt: now, appearance: document.draft },
      draft: document.draft,
      history: [document.published, ...document.history].slice(0, 20),
    }
  }

  const selectedRevision = document.history.find(
    (revision) => revision.revisionId === action.revisionId,
  )
  if (!selectedRevision) throw new RangeError("The selected appearance revision is unavailable.")

  return {
    published: {
      revisionId,
      publishedAt: now,
      appearance: selectedRevision.appearance,
    },
    draft: selectedRevision.appearance,
    history: [document.published, ...document.history.filter(
      (revision) => revision.revisionId !== action.revisionId,
    )].slice(0, 20),
  }
}
