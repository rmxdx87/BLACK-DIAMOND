import assert from "node:assert/strict"
import test from "node:test"
import {
  AVAILABLE_THEMES,
  blackDiamondTheme,
} from "../lib/themes.ts"
import {
  AppearanceConfigurationSchema,
  createDefaultAppearanceDocument,
  updateAppearanceDocument,
} from "../lib/appearance-model.ts"

test("the built-in gallery contains 100 unique complete themes", () => {
  assert.equal(AVAILABLE_THEMES.length, 100)
  assert.equal(new Set(AVAILABLE_THEMES.map(({ id }) => id)).size, 100)

  for (const theme of AVAILABLE_THEMES) {
    assert.equal(AppearanceConfigurationSchema.safeParse({ theme, isDark: true }).success, true, theme.id)
  }
})

test("appearance validation rejects arbitrary CSS and incomplete palettes", () => {
  const valid = { theme: blackDiamondTheme, isDark: true }
  assert.equal(AppearanceConfigurationSchema.safeParse(valid).success, true)
  assert.equal(
    AppearanceConfigurationSchema.safeParse({
      ...valid,
      theme: {
        ...blackDiamondTheme,
        dark: { ...blackDiamondTheme.dark, background: "red; background-image:url(https://bad)" },
      },
    }).success,
    false,
  )

  const incompletePalette = { ...blackDiamondTheme.dark }
  delete incompletePalette.sidebarRing
  assert.equal(
    AppearanceConfigurationSchema.safeParse({
      ...valid,
      theme: { ...blackDiamondTheme, dark: incompletePalette },
    }).success,
    false,
  )
})

test("drafts stay unpublished until publication and rollback restores a prior revision", () => {
  const initial = createDefaultAppearanceDocument()
  const draftAppearance = {
    theme: AVAILABLE_THEMES.find(({ id }) => id === "ruby-glass"),
    isDark: false,
  }
  assert.ok(draftAppearance.theme)

  const draft = updateAppearanceDocument(
    initial,
    { action: "save-draft", appearance: draftAppearance },
    "draft-id",
    100,
  )
  assert.equal(draft.published.appearance.theme.id, "black-diamond")
  assert.equal(draft.draft.theme.id, "ruby-glass")

  const published = updateAppearanceDocument(
    draft,
    { action: "publish" },
    "published-id",
    200,
  )
  assert.equal(published.published.appearance.theme.id, "ruby-glass")
  assert.equal(published.history[0].revisionId, "initial")

  const rolledBack = updateAppearanceDocument(
    published,
    { action: "rollback", revisionId: "initial" },
    "rollback-id",
    300,
  )
  assert.equal(rolledBack.published.appearance.theme.id, "black-diamond")
  assert.equal(rolledBack.draft.theme.id, "black-diamond")
  assert.throws(
    () => updateAppearanceDocument(published, { action: "rollback", revisionId: "missing" }, "unused", 400),
    /revision is unavailable/,
  )
})
